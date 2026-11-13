'use strict'

//  broker 走配方时：引擎跟着配方走，参考音频校验由名片说了算
//
//  这个文件解决一个具体的困难：routes/synthesis.js 需要 express，而 CI 沙箱里
//  没有 node_modules ： 整个路由模块在沙箱里根本 require 不进来，于是这条
//  代码路径一条测试都跑不到。
//
//  就栽在「测不到 = 不测」上：1b 那个 requires_engine_params 死代码，
//  正是因为测试塞了假名片绕过真实模块，才一路绿着交付出去的。
//
//  所以这里不绕过被测代码，只替掉 express 本身：往 require 缓存里塞一个
//  最小的假 express（只需要 Router().post/get 能登记 handler），然后把
//  真实的 createRouter 加载进来，拿到真实的 handler 去调。
//  被测的是 lib/routes/synthesis.js 里一个字没改的原代码。

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')

// ---- 假 express：只做 handler 登记 ----------------------------------------
const routes = []
function fakeRouter () {
  const r = {}
  for (const m of ['get', 'post', 'put', 'delete', 'use', 'all']) {
    r[m] = (p, ...handlers) => { routes.push({ method: m, path: p, handlers }); return r }
  }
  return r
}
const fakeExpress = () => fakeRouter()
fakeExpress.Router = fakeRouter
fakeExpress.json = () => (req, res, next) => next()
fakeExpress.static = () => (req, res, next) => next()

// 只在本进程内、只对 'express' 生效。
const origResolve = Module._resolveFilename
Module._resolveFilename = function (request, ...rest) {
  if (request === 'express') return 'express'
  return origResolve.call(this, request, ...rest)
}
require.cache.express = { id: 'express', filename: 'express', loaded: true, exports: fakeExpress }

const createRouter = require('./synthesis')

//  ctx

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-broker-'))
const realWav = path.join(tmp, 'ref.wav')
fs.writeFileSync(realWav, Buffer.alloc(64))

const profile = (over = {}) => Object.assign({
  id: 'engine-a',
  label: 'Engine A',
  base_url: 'http://127.0.0.1:9880',
  timeout_ms: 120000,
  max_chars: 45,
  requires_reference_audio: true,
  reference_clip_seconds: { min: 3, max: 10 },
  hot_swap_models: true,
  param_keys: [],
}, over)

function makeCtx (over = {}, engineOver = {}) {
  const seen = { cfg: [], engine: [] }
  const ctx = {
    APP_DIR: tmp, ASSETS_DIR: tmp, ASSETS_ROOT: tmp,
    AUDIO_FORMATS: { wav: 'audio/wav' },
    baseVoiceReg: () => null,
    // 观察点在这里，不在 generateOneSegment：按配方分发这一支自己组好 cfg 交给
    // buildTtsPayload，分段合成那条路根本不走。
    buildTtsPayload: (t, cfg, engine) => {
      seen.cfg.push(cfg); seen.engine.push(engine)
      return { ref_audio_path: cfg.reference_audio, prompt_text: cfg.reference_text, text: t }
    },
    checkFfmpeg: () => true,
    clientError: (e, f) => String((e && e.message) || f),
    computeSegmentBounds: () => [],
    concatWavFiles: async () => Buffer.alloc(64),
    fs,
    genAssetDir: (g) => path.join(tmp, g),
    genBaseName: (p) => String(p || '').split(/[\\/]/).pop(),
    generateOneSegment: async () => Buffer.alloc(64),
    gsvPost: async () => ({ status: 200, body: Buffer.alloc(64) }),
    gsvStream: async () => { throw new Error('not used') },
    isBaseVoice: (v) => v === '__base__',
    loadAdvancedParams: () => ({}),
    loadVoices: () => ({ alice: { language: 'ja' } }),
    newGenId: () => 'GENID',
    normSource: (s) => (s ? String(s) : 'speech'),
    path,
    pathResolver: { resolveManagedRef: (v) => ({ ok: true, path: typeof v === 'string' ? v : (v && v.path ? path.join(tmp, v.path) : '') }) },
    pickBestCkpt: () => ({}),
    recipeStore: { get: () => null, resolveVoice: () => null },
    requireApiKey: (req, res, next) => next(),
    resolveRefPath: (p) => p,
    resolveSeed: () => 123456,
    splitJapaneseText: (t) => [t],
    switchModels: async () => {},
    toPcm16Wav: (b) => b,
    transcodeAudio: async (b) => b,
    wavDurationSec: () => 5,
    withGenerationLock: (fn) => fn(),
    writeGenMeta: () => {},
    // 只认得装了的引擎；其余一律抛 ： 和 profile.js 真实行为一致
    // （ 不静默回落：回落会把「名片写错」表现成「声音不对」）。
    resolveEngineProfile: (id) => {
      const installed = ['engine-a', 'engine-b']
      if (id && !installed.includes(id)) throw new Error(`unknown engine '${id}'`)
      return profile(Object.assign({ id: id || 'engine-a' }, engineOver))
    },
    findLegacyDefaultId: () => 'engine-a',
  }
  return { ctx: Object.assign(ctx, over), seen }
}

function speechHandler (ctx) {
  routes.length = 0
  createRouter(ctx)
  const r = routes.find((x) => x.method === 'post' && String(x.path).includes('/v1/audio/speech'))
  assert.ok(r, '没有登记 /v1/audio/speech —— 假 express 的接法失效了')
  return r.handlers[r.handlers.length - 1]
}

// asyncHandler 把错误交给 next(err)，而它自己的 promise 照样 resolve ： 两边
//  这里的 next(err) 可能在 handler 内部尚未完成时就被调用；
//  先暂存错误，待 handler 结束后再统一抛出，避免竞态影响断言。
async function call (ctx, body) {
  const h = speechHandler(ctx)
  let nextErr = null
  const out = {}
  const res = {
    set: () => res, setHeader: () => res, status: (s) => { out.status = s; return res },
    json: (b) => { out.json = b; return res },
    send: (b) => { out.body = b; return res },
    end: (b) => { out.body = b; return res },
    write: () => true, on: () => res, headersSent: false,
  }
  const req = { body, headers: {}, on: () => {}, get: () => undefined }
  await Promise.resolve(h(req, res, (err) => { if (err) nextErr = err }))
  // 等 asyncHandler 的 .catch(next) 完成后再继续断言，
  // 以确保错误路径已走到位。
  await new Promise((r) => setImmediate(r))
  if (nextErr) throw nextErr
  // asyncHandler 的翻译契约：HttpError -> res.status(s).json({ error })。
  // 它不走 next()，所以错误落在响应体里而不是异常里。这里翻回异常，
  // 让每条测试都能直接断言 status / message。
  if (out.status && out.status >= 400) {
    const e = new Error(typeof (out.json && out.json.error) === 'string' ? out.json.error : JSON.stringify(out.json))
    e.status = out.status
    e.code = out.json && out.json.code
    throw e
  }
  return out
}

//  （）：夹具补了 `engine_id: 'engine-a'`。
//  在这一刀之前它可以不写 ： findLegacyDefaultId() 会替它认领一台。
//  那个认领已删（），没写引擎的配方现在在更早的地方就被
//  400 RECIPE_NO_ENGINE 拦掉，根本走不到本文件真正要测的
//  `requires_reference_audio` 那一段。
//  这不是"为了让测试变绿而改夹具" ： 「配方必须自己说出引擎」现在是前置
//  条件，夹具不写就是在测一个不可达的分支。
//  少了 engine_id 会怎样，由 synthesis.engineRequired.node.test.js 专门守。
const recipe = (over = {}) => Object.assign({
  schema_version: 3,
  engine_id: 'engine-a',
  id: 'alice/calm',
  role: 'alice',
  name: 'calm',
  reference_audio: 'ref.wav',
  reference_text: '参考文本',
  language: 'all_ja',
  params: { speed: 1.2, seed: 42, top_k: 15, text_split_method: 'cut5' },
}, over)

//  参考音频校验：名片说了算，不是写死必填

test('⭐ 名片 requires_reference_audio=false ⇒ 配方没有参考音频也放行', async () => {
  // 这是 Kokoro 那一类（50+ 预设音色包、根本没有参考音频这个概念）能不能
  // 进 broker 的分水岭。写死必填 = 这类引擎的配方永远调不出去。
  const { ctx, seen } = makeCtx({
    recipeStore: { resolveVoice: () => recipe({ reference_audio: '', reference_text: '' }) },
  }, { requires_reference_audio: false, reference_clip_seconds: null })
  const out = await call(ctx, { voice: 'alice/calm', input: '你好' })
  assert.ok(out, '本该放行却抛了')
  // 「放行」要走到真的去合成，不是只没抛：cfg 交到了组请求体那一步才算。
  assert.equal(seen.cfg.length, 1, '放行了却没走到合成')
})

test('名片 requires_reference_audio=true ⇒ 配方缺参考音频仍然 400（GSV 用户的清晰报错不丢）', async () => {
  const { ctx } = makeCtx({
    recipeStore: { resolveVoice: () => recipe({ reference_audio: 'nope.wav' }) },
  }, { requires_reference_audio: true })
  await assert.rejects(
    () => call(ctx, { voice: 'alice/calm', input: '你好' }),
    (e) => e.status === 400 && /reference_audio not found/.test(e.message),
  )
})

test('名片说不要，但配方填了一个指不到文件的路径 ⇒ 照样 400（配方坏了就是坏了）', async () => {
  const { ctx } = makeCtx({
    recipeStore: { resolveVoice: () => recipe({ reference_audio: 'nope.wav' }) },
  }, { requires_reference_audio: false, reference_clip_seconds: null })
  await assert.rejects(
    () => call(ctx, { voice: 'alice/calm', input: '你好' }),
    (e) => e.status === 400 && /reference_audio not found/.test(e.message),
  )
})

test('名片 requires_reference_audio=true 但配方没有参考文本 ⇒ 400', async () => {
  const { ctx } = makeCtx({
    recipeStore: { resolveVoice: () => recipe({ reference_audio: realWav, reference_text: '' }) },
  }, { requires_reference_audio: true })
  await assert.rejects(
    () => call(ctx, { voice: 'alice/calm', input: '你好' }),
    (e) => e.status === 400 && /no reference_text/.test(e.message),
  )
})

//  引擎跟着配方走

test('配方的 engine_id 指向没装的引擎 ⇒ 400，且明确说是配方的问题', async () => {
  const { ctx } = makeCtx({
    recipeStore: { resolveVoice: () => recipe({ engine_id: 'not-installed' }) },
  })
  await assert.rejects(
    () => call(ctx, { voice: 'alice/calm', input: '你好' }),
    (e) => e.status === 400 && /engine unavailable/i.test(e.message) && /not-installed/.test(e.message),
  )
})

//  钉住的权重按名片的位与 param 送

// 两位引擎，param 名故意不是 GSV 那两个：这条路径以前写死 gpt_model / sovits_model，
// 换一台引擎就把权重挂到没人读的键上，现象是「以为换了模型而声音没变」。
const twoSlots = [
  { name: 'acoustic', label: 'Acoustic', param: 'model_path' },
  { name: 'vocoder', label: 'Vocoder', param: 'voice_pack' },
]
const noRefAudio = { requires_reference_audio: false, reference_clip_seconds: null }
const pinnedRecipe = (over = {}) => recipe(Object.assign({
  reference_audio: '', reference_text: '',
  gpt_ckpt: realWav, sovits_pth: realWav,
}, over))

test('⭐ 权重按名片声明的 param 名发出去，不是写死的那两个引擎参数名', async () => {
  const { ctx, seen } = makeCtx({
    recipeStore: { resolveVoice: () => pinnedRecipe() },
  }, Object.assign({ weight_slots: twoSlots }, noRefAudio))
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  const cfg = seen.cfg[0]
  assert.equal(cfg.model_path, realWav, '第 0 位该按名片的 param 发')
  assert.equal(cfg.voice_pack, realWav, '第 1 位该按名片的 param 发')
  assert.ok(!('gpt_model' in cfg), '不许再出现写死的引擎参数名')
  assert.ok(!('sovits_model' in cfg), '不许再出现写死的引擎参数名')
})

test('⭐ 按位序对，不按字段名对：名片把两位调个头，值跟着位走', async () => {
  const a = path.join(tmp, 'a.wav'); const b = path.join(tmp, 'b.wav')
  fs.writeFileSync(a, Buffer.alloc(64)); fs.writeFileSync(b, Buffer.alloc(64))
  const { ctx, seen } = makeCtx({
    recipeStore: { resolveVoice: () => pinnedRecipe({ gpt_ckpt: a, sovits_pth: b }) },
  }, Object.assign({ weight_slots: [twoSlots[1], twoSlots[0]] }, noRefAudio))
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  const cfg = seen.cfg[0]
  assert.equal(cfg.voice_pack, a, '存量配方第一个字段是第 0 位，名片第 0 位现在是 vocoder')
  assert.equal(cfg.model_path, b, '存量配方第二个字段是第 1 位')
})

test('名片有三位、配方只钉了两位 ⇒ 第三位不发（没钉就是没钉，不替它挑）', async () => {
  const { ctx, seen } = makeCtx({
    recipeStore: { resolveVoice: () => pinnedRecipe() },
  }, Object.assign({
    weight_slots: twoSlots.concat([{ name: 'third', param: 'third_path' }]),
  }, noRefAudio))
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  assert.ok(!('third_path' in seen.cfg[0]), '没钉的位不许凭空出现')
})

test('⛔ 钉了第 1 位而这台引擎只声明一位 ⇒ 400，不悄悄不发', async () => {
  const { ctx } = makeCtx({
    recipeStore: { resolveVoice: () => pinnedRecipe() },
  }, Object.assign({ weight_slots: [twoSlots[0]] }, noRefAudio))
  await assert.rejects(
    () => call(ctx, { voice: 'alice/calm', input: '你好' }),
    (e) => e.status === 400 && /model slot 2/.test(e.message) && /engine-a/.test(e.message) &&
      /declares no such slot/.test(e.message),
  )
})

test('⛔ 那一位名片没写 param（运行中换不了权重）⇒ 400，说的是这一位发不出去，不是叫用户重挑', async () => {
  const { ctx } = makeCtx({
    recipeStore: { resolveVoice: () => pinnedRecipe() },
  }, Object.assign({
    weight_slots: [twoSlots[0], { name: 'vocoder', label: 'Vocoder' }],
  }, noRefAudio))
  await assert.rejects(
    () => call(ctx, { voice: 'alice/calm', input: '你好' }),
    (e) => e.status === 400 && /model slot 2/.test(e.message) && /vocoder/.test(e.message) &&
      /no call-time parameter/.test(e.message) && !/Re-bind/.test(e.message),
  )
})

test('⛔ 钉住的文件不在了 ⇒ 400，报的是第几位而不是引擎的字段名', async () => {
  const { ctx } = makeCtx({
    recipeStore: { resolveVoice: () => pinnedRecipe({ sovits_pth: path.join(tmp, 'gone.wav') }) },
  }, Object.assign({ weight_slots: twoSlots }, noRefAudio))
  await assert.rejects(
    () => call(ctx, { voice: 'alice/calm', input: '你好' }),
    (e) => e.status === 400 && /pinned model slot 2 is missing/.test(e.message),
  )
})

test('一位都没钉 ⇒ 一个权重键都不发（名片有几位都一样）', async () => {
  const { ctx, seen } = makeCtx({
    recipeStore: { resolveVoice: () => pinnedRecipe({ gpt_ckpt: '', sovits_pth: '' }) },
  }, Object.assign({ weight_slots: twoSlots }, noRefAudio))
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  assert.ok(!('model_path' in seen.cfg[0]) && !('voice_pack' in seen.cfg[0]))
})

test('⛔ 路由源码里不许出现写死的引擎权重参数名', () => {
  const src = fs.readFileSync(path.join(__dirname, 'synthesis.js'), 'utf-8')
  const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  for (const name of ['gpt_model', 'sovits_model']) {
    assert.ok(!code.includes(name), `路由里又写死了引擎参数名 ${name}：该由名片的 weight_slots[].param 说`)
  }
  // 存量配方那两个字段名是盘上的格式，不是引擎参数名，留着是对的。
  assert.ok(code.includes('recipe.gpt_ckpt') && code.includes('recipe.sovits_pth'),
    '存量配方的两个权重字段仍要读得出来')
})

//  按位名钉的权重（weights）：位数不限，与位序无关
//
//  存量配方顶层只有两个权重字段，三位引擎的第三位根本没有地方写。weights 的键是
//  名片的位名，所以这一组用三位引擎，且三份文件各不相同：按位序发或对错位都会当场露出来。

const threeSlots = twoSlots.concat([{ name: 'codec', label: 'Codec', param: 'codec_path' }])
const slotFile = (n) => { const p = path.join(tmp, n); fs.writeFileSync(p, Buffer.alloc(64)); return p }
const wA = slotFile('slot-acoustic.wav')
const wB = slotFile('slot-vocoder.wav')
const wC = slotFile('slot-codec.wav')
const namedRecipe = (weights, over = {}) => recipe(Object.assign({
  reference_audio: '', reference_text: '', weights,
}, over))

test('⭐⭐ 三位引擎：配方按位名钉三份 ⇒ 三个 param 各收到自己那一份', async () => {
  const { ctx, seen } = makeCtx({
    recipeStore: { resolveVoice: () => namedRecipe({ acoustic: wA, vocoder: wB, codec: wC }) },
  }, Object.assign({ weight_slots: threeSlots }, noRefAudio))
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  const cfg = seen.cfg[0]
  assert.equal(cfg.model_path, wA, 'acoustic 位该收到自己那一份')
  assert.equal(cfg.voice_pack, wB, 'vocoder 位该收到自己那一份')
  assert.equal(cfg.codec_path, wC, '第三位以前根本存不下来，现在必须发得出去')
})

test('⭐ 位名与位序无关：名片的位顺序倒过来，按位名钉的配方仍然每一位发对', async () => {
  const { ctx, seen } = makeCtx({
    recipeStore: { resolveVoice: () => namedRecipe({ acoustic: wA, vocoder: wB, codec: wC }) },
  }, Object.assign({ weight_slots: [threeSlots[2], threeSlots[1], threeSlots[0]] }, noRefAudio))
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  const cfg = seen.cfg[0]
  assert.equal(cfg.codec_path, wC)
  assert.equal(cfg.voice_pack, wB)
  assert.equal(cfg.model_path, wA)
})

test('只钉其中一位 ⇒ 只有那一个 param 出现，其余不出现', async () => {
  const { ctx, seen } = makeCtx({
    recipeStore: { resolveVoice: () => namedRecipe({ codec: wC }) },
  }, Object.assign({ weight_slots: threeSlots }, noRefAudio))
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  const cfg = seen.cfg[0]
  assert.equal(cfg.codec_path, wC)
  assert.ok(!('model_path' in cfg), '没钉的位不许凭空出现')
  assert.ok(!('voice_pack' in cfg), '没钉的位不许凭空出现')
})

test('⛔ 钉了名片上没有的位名 ⇒ 400，错误里带那个位名与引擎 id，且提示 Re-bind', async () => {
  const { ctx } = makeCtx({
    recipeStore: { resolveVoice: () => namedRecipe({ acoustic: wA, nosuchslot: wC }) },
  }, Object.assign({ weight_slots: threeSlots }, noRefAudio))
  await assert.rejects(
    () => call(ctx, { voice: 'alice/calm', input: '你好' }),
    (e) => e.status === 400 && e.code === 'RECIPE_SLOT_NOT_DELIVERABLE' &&
      /'nosuchslot'/.test(e.message) && /engine-a/.test(e.message) &&
      /declares no such slot/.test(e.message) && /Re-bind/.test(e.message),
  )
})

test('⛔ 钉的那一位名片没声明 param ⇒ 400，说的是这一位发不出去，不提示 Re-bind', async () => {
  const { ctx } = makeCtx({
    recipeStore: { resolveVoice: () => namedRecipe({ vocoder: wB }) },
  }, Object.assign({
    weight_slots: [threeSlots[0], { name: 'vocoder', label: 'Vocoder' }, threeSlots[2]],
  }, noRefAudio))
  await assert.rejects(
    () => call(ctx, { voice: 'alice/calm', input: '你好' }),
    (e) => e.status === 400 && e.code === 'RECIPE_SLOT_NOT_DELIVERABLE' &&
      /'vocoder'/.test(e.message) && /no call-time parameter/.test(e.message) &&
      !/Re-bind/.test(e.message),
  )
})

test('⛔ 钉住的文件不在盘上 ⇒ 400，错误里带那个位名', async () => {
  const gone = path.join(tmp, 'gone-codec.wav')
  const { ctx } = makeCtx({
    recipeStore: { resolveVoice: () => namedRecipe({ acoustic: wA, codec: gone }) },
  }, Object.assign({ weight_slots: threeSlots }, noRefAudio))
  await assert.rejects(
    () => call(ctx, { voice: 'alice/calm', input: '你好' }),
    (e) => e.status === 400 && /'codec'/.test(e.message) && /is missing/.test(e.message) &&
      e.message.includes(gone),
  )
})

test('⭐ 存量配方（只有那两个字段）在三位引擎上仍按位序发前两位，第三位不发', async () => {
  const { ctx, seen } = makeCtx({
    recipeStore: { resolveVoice: () => pinnedRecipe({ gpt_ckpt: wA, sovits_pth: wB }) },
  }, Object.assign({ weight_slots: threeSlots }, noRefAudio))
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  const cfg = seen.cfg[0]
  assert.equal(cfg.model_path, wA, '存量第一个字段是第 0 位')
  assert.equal(cfg.voice_pack, wB, '存量第二个字段是第 1 位')
  assert.ok(!('codec_path' in cfg), '存量配方没有第三位，不许凭空造一份出来')
})
