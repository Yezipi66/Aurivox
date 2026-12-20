'use strict'

//  /v1/audio/speech：请求发给哪台引擎、请求体里能有哪些键
//
// 契约 v2 第 1c 步。这条路由过去有两处硬伤，两处都不会报错，只会"声音不对"
// 或者"上游 400 但看不出为什么"：
//
//  ① 请求体拼完之后，这里还会直接写引擎的键名再补几刀
//  （sample_steps / if_sr / speed_factor / media_type / streaming_mode）。
//  对一台不认识这些键的引擎，通用宿主（lib/engines/host.py 的 validate_request）会返回 400，
//  宽松的会静默忽略 ： 后者更糟。
//
//  ② 更要命的：调 gsvPost / gsvStream 时根本没带地址。配方明明写了
//  engine_id、上面也解析出了引擎档案，请求却照样打到老路径引擎那台上。
//  也就是说 v4「配方是闭合的调用目标」在这条路由上是断的。
//
// 这个文件把两件事都钉住。接假 express 的手法与 synthesis.recipeEngine
// 那个文件相同（沙箱没有 node_modules），被测的是真实的路由代码。

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')
const { Readable } = require('node:stream')

const { assembleEnginePayload, NO_SET_LANG } = require('../engines/payload')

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

const origResolve = Module._resolveFilename
Module._resolveFilename = function (request, ...rest) {
  if (request === 'express') return 'express'
  return origResolve.call(this, request, ...rest)
}
require.cache.express = { id: 'express', filename: 'express', loaded: true, exports: fakeExpress }

const createRouter = require('./synthesis')

//  两台引擎：一台像 GPT-SoVITS（键多、地址 9880），一台像 IndexTTS2（键少、地址 9881）

const RICH = {
  id: 'engine-rich',
  label: 'Rich',
  base_url: 'http://127.0.0.1:9880',
  timeout_ms: 120000,
  max_chars: 45,
  requires_reference_audio: true,
  reference_clip_seconds: { min: 3, max: 10 },
  hot_swap_models: true,
  param_keys: [],
  maps: {
    text: 'text', text_lang: 'text_lang',
    reference_audio: 'ref_audio_path', reference_text: 'prompt_text',
    reference_lang: 'prompt_lang',
    speed: 'speed_factor', seed: 'seed', media_type: 'media_type', streaming: 'streaming_mode',
  },
  payload_keys: ['top_k', 'sample_steps', 'if_sr', 'overlap_length', 'min_chunk_length'],
  defaults: {},
  // 名片声明的可调旋钮。平台按这一份把 cfg 里的值补进请求体
  // ： 不是按 payload_keys 遍历：那里面还有 aux_ref_audio_paths 这种平台
  // 已经解析成绝对路径的结构化字段，照抄一遍会把它打回项目相对路径
  // （server.js 那条注释警告的正是这个）。schema 里只会有标量旋钮。
  param_schema: [
    { name: 'top_k', type: 'integer', tier: 'common' },
    { name: 'sample_steps', type: 'integer', tier: 'advanced' },
    { name: 'if_sr', type: 'boolean', tier: 'advanced' },
    { name: 'overlap_length', type: 'integer', tier: 'advanced' },
    { name: 'min_chunk_length', type: 'integer', tier: 'advanced' },
  ],
}

const LEAN = {
  id: 'engine-lean',
  label: 'Lean',
  base_url: 'http://127.0.0.1:9881',
  timeout_ms: 90000,
  max_chars: 120,
  requires_reference_audio: true,
  reference_clip_seconds: null,
  hot_swap_models: false,
  param_keys: [],
  // 这台引擎只有四个概念 ： 没有语言、没有参考文本、没有语速、不支持流式。
  maps: { text: 'text', reference_audio: 'ref_audio_path', seed: 'seed', media_type: 'media_type' },
  payload_keys: ['emo_alpha'],
  defaults: {},
  param_schema: [{ name: 'emo_alpha', type: 'number', tier: 'common' }],
}

const ENGINES = { 'engine-rich': RICH, 'engine-lean': LEAN }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-enginepayload-'))
fs.writeFileSync(path.join(tmp, 'ref.wav'), Buffer.alloc(64))
fs.mkdirSync(path.join(tmp, 'alice'), { recursive: true })
fs.writeFileSync(path.join(tmp, 'alice', 'segments.json'), JSON.stringify({
  segments: [{ matched: true, audio: path.join(tmp, 'ref.wav'), text: '参考文本' }],
}))

function makeCtx (over = {}) {
  const seen = { post: [], stream: [] }
  const ctx = {
    APP_DIR: tmp, ASSETS_DIR: tmp, ASSETS_ROOT: tmp,
    AUDIO_FORMATS: { wav: 'audio/wav' },
    baseVoiceReg: () => null,
    //  用真实的组装器，不是 stub ： 这个文件测的就是请求体的形状，
    //  stub 掉它等于什么都没测。
    buildTtsPayload: (text, cfg, engine) => assembleEnginePayload({
      profile: engine,
      canonical: {
        text,
        text_lang: cfg.text_lang || cfg.language || 'ja',
        reference_audio: cfg.reference_audio,
        reference_text: cfg.reference_text,
        reference_lang: cfg.prompt_lang || cfg.language || 'ja',
        speed: cfg.speed_factor, seed: cfg.seed, media_type: cfg.media_type,
      },
      cfg,
      engineParams: cfg.engine_params,
    }),
    checkFfmpeg: () => true,
    clientError: (e, f) => String((e && e.message) || f),
    computeSegmentBounds: () => [],
    concatWavFiles: async () => Buffer.alloc(64),
    fs,
    genAssetDir: (g) => path.join(tmp, g),
    genBaseName: (p) => String(p || '').split(/[\\/]/).pop(),
    generateOneSegment: async () => Buffer.alloc(64),
    gsvPost: async (p, payload, opts) => { seen.post.push({ path: p, payload, opts }); return { statusCode: 200, body: Buffer.alloc(64) } },
    gsvStream: async (p, payload, timeout, opts) => { seen.stream.push({ path: p, payload, timeout, opts }); throw new Error('stream not exercised here') },
    isBaseVoice: (v) => v === '__base__',
    loadAdvancedParams: () => ({}),
    loadVoices: () => ({ alice: { language: 'ja' } }),
    newGenId: () => 'GENID',
    normSource: (s) => (s ? String(s) : 'speech'),
    path,
    pathResolver: { resolveManagedRef: (v) => ({ ok: true, path: typeof v === 'string' ? path.join(tmp, v) : path.join(tmp, (v && v.path) || '') }) },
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
    resolveEngineProfile: (id) => {
      const p = ENGINES[id || 'engine-rich']
      if (!p) throw new Error(`unknown engine '${id}'`)
      return p
    },
    findLegacyDefaultId: () => 'engine-rich',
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

async function call (ctx, body) {
  const h = speechHandler(ctx)
  let nextErr = null
  const out = {}
  const res = {
    set: () => res, setHeader: () => res, status: (s) => { out.status = s; return res },
    json: (b) => { out.json = b; return res },
    send: (b) => { out.body = b; return res },
    end: (b) => { if (b !== undefined) out.body = b; return res },
    write: () => true, on: () => res, once: () => res, emit: () => true,
    removeListener: () => res, writable: true, destroyed: false, headersSent: false,
  }
  const req = { body, headers: {}, on: () => {}, get: () => undefined }
  await Promise.resolve(h(req, res, (err) => { if (err) nextErr = err }))
  await new Promise((r) => setImmediate(r))
  if (nextErr) throw nextErr
  if (out.status && out.status >= 400) {
    const e = new Error(typeof (out.json && out.json.error) === 'string' ? out.json.error : JSON.stringify(out.json))
    e.status = out.status
    throw e
  }
  return out
}

const recipe = (over = {}) => Object.assign({
  schema_version: 4,
  id: 'alice/calm',
  role: 'alice',
  name: 'calm',
  reference_audio: 'ref.wav',
  reference_text: '参考文本',
  language: 'all_ja',
  engine_id: 'engine-rich',
  engine_params: { 'engine-rich': { top_k: 20 } },
  params: { speed: 1.2, seed: 42 },
}, over)

//  配方选了哪台引擎，请求就打到哪台 ： 这一条过去是断的

test('⭐⭐ 配方指向另一台引擎 ⇒ 请求发到那台的地址（过去无论如何都发给老路径引擎）', async () => {
  const { ctx, seen } = makeCtx({
    recipeStore: {
      resolveVoice: () => recipe({
        engine_id: 'engine-lean',
        engine_params: { 'engine-lean': { emo_alpha: 0.8 } },
      }),
    },
  })
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  assert.equal(seen.post.length, 1)
  assert.equal(seen.post[0].opts.baseUrl, 'http://127.0.0.1:9881',
    '配方写了 engine-lean，请求却没打到它的地址上 —— ' +
    '配方作为「闭合的调用目标」在运输层断了')
  assert.equal(seen.post[0].opts.reqTimeout, 90000, '超时也该来自那台引擎的名片')
})

test('配方走老路径引擎时，地址仍然是老路径引擎的（行为不变）', async () => {
  const { ctx, seen } = makeCtx({
    recipeStore: { resolveVoice: () => recipe() },
  })
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  assert.equal(seen.post[0].opts.baseUrl, 'http://127.0.0.1:9880')
  assert.equal(seen.post[0].opts.reqTimeout, 120000)
})

test('中断信号照旧传给运输层（加地址没有把它挤掉）', async () => {
  const { ctx, seen } = makeCtx({ recipeStore: { resolveVoice: () => recipe() } })
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  assert.ok('signal' in seen.post[0].opts, 'opts 里少了 signal —— 客户端断开就停不下来了')
})

//  请求体里只出现这台引擎认识的键

test('⭐⭐ 键少的那台引擎：请求体里一个它不认识的键都没有', async () => {
  const { ctx, seen } = makeCtx({
    recipeStore: {
      resolveVoice: () => recipe({
        engine_id: 'engine-lean',
        engine_params: { 'engine-lean': { emo_alpha: 0.8 } },
      }),
    },
    // 高级参数页里存着一堆 GPT-SoVITS 的参数 ： 它们过去会照单全收地拼进去。
    loadAdvancedParams: () => ({ top_k: 15, sample_steps: 32, if_sr: true }),
  })
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  const payload = seen.post[0].payload
  for (const k of ['text_lang', 'prompt_text', 'prompt_lang', 'speed_factor',
    'top_k', 'sample_steps', 'if_sr', 'streaming_mode', 'overlap_length', 'min_chunk_length']) {
    assert.ok(!(k in payload),
      `${k} 漏进了 engine-lean 的请求体。它的名片里没有这个概念，` +
      '严格的引擎会当场 400，宽松的会静默忽略 —— 两种都不是我们要的')
  }
  assert.equal(payload.text, '你好')
  assert.equal(payload.emo_alpha, 0.8, '配方里这台引擎的那一格必须原样送到')
})

test('键多的那台引擎：该有的键一个不少（门控没有把 GPT-SoVITS 的功能砍掉）', async () => {
  const { ctx, seen } = makeCtx({
    recipeStore: { resolveVoice: () => recipe() },
    loadAdvancedParams: () => ({ sample_steps: 32, if_sr: true }),
  })
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  const payload = seen.post[0].payload
  assert.equal(payload.sample_steps, 32)
  assert.equal(payload.if_sr, true)
  assert.equal(payload.media_type, 'wav', '非流式这条路径固定收 WAV，转码在 broker 这边做')
  assert.ok('speed_factor' in payload)
  assert.equal(payload.top_k, 20, '配方里这台引擎那一格的值要盖过默认')
})

test('⭐ 连"容器格式"这种看起来人人都有的概念，名片没写也不发', async () => {
  // 这一条是突变验证逼出来的：我原本以为「非流式固定收 WAV」这行改不坏，
  // 结果发现两台测试引擎的名片里都有 media_type，于是"写死键名"和
  // "问名片要"produce 出一样的东西 ： 测试当时测了个寂寞。
  //
  // 真实世界里这台引擎是存在的：只吐一种格式、没有 media_type 这个参数的
  // TTS 服务很常见（IndexTTS2 的名片 output_formats 就只写了 wav）。给它塞一个 media_type
  // 就是一次必然失败的调用。
  const NO_MEDIA = { ...LEAN, id: 'engine-nomedia', base_url: 'http://127.0.0.1:9882',
    maps: { text: 'text', reference_audio: 'ref_audio_path', seed: 'seed' } }
  const { ctx, seen } = makeCtx({
    recipeStore: {
      resolveVoice: () => recipe({ engine_id: 'engine-nomedia', engine_params: { 'engine-nomedia': { emo_alpha: 0.5 } } }),
    },
    resolveEngineProfile: (id) => {
      const p = { ...ENGINES, 'engine-nomedia': NO_MEDIA }[id || 'engine-rich']
      if (!p) throw new Error(`unknown engine '${id}'`)
      return p
    },
  })
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  const payload = seen.post[0].payload
  assert.ok(!('media_type' in payload),
    '名片里没有 media_type 这个概念，却还是被塞了进去 —— ' +
    '"人人都有的键"这种直觉正是割线长回去的方式')
  assert.deepEqual(Object.keys(payload).sort(), ['emo_alpha', 'ref_audio_path', 'seed', 'text'])
})

test('⭐ 裸音色路径的 engine_params 格子进入 /v1 流式请求体（与 9886 同一口径）', async () => {
  // 这一条盯的是 9886 与 v1 两条入口的分格参数是否同源。过去 v1 只读配方里的格子，
  // 请求自己的 engine_params 被静默丢掉：顶层写的参数生效，界面发的那一袋不生效。
  const { ctx, seen } = makeCtx({
    // 界面记忆里存着另一个值：格子必须盖过它，而不是被它补刀盖回去。
    loadAdvancedParams: () => ({ top_k: 1 }),
    gsvStream: async (p, payload, timeout, opts) => {
      seen.stream.push({ path: p, payload, timeout, opts })
      return { statusCode: 200, stream: Readable.from([Buffer.alloc(64)]) }
    },
  })
  await call(ctx, {
    voice: 'alice',
    input: '你好',
    engine_id: 'engine-rich',
    stream: true,
    engine_params: { 'engine-rich': { top_k: 9 } },
  })
  assert.equal(seen.stream.length, 1, '流式请求没有走到运输层')
  assert.equal(seen.stream[0].payload.top_k, 9,
    'engine_params 里的格子没有盖过界面记忆 —— 9886 与 v1 两套参数口径')
})

test('v1 分格参数点名别的引擎 ⇒ 400，不静默忽略', async () => {
  const { ctx, seen } = makeCtx()
  await assert.rejects(
    () => call(ctx, {
      voice: 'alice',
      input: '你好',
      engine_id: 'engine-rich',
      engine_params: { 'engine-lean': { emo_alpha: 0.5 } },
    }),
    (e) => e.status === 400 && /engine-rich/.test(e.message) && /engine-lean/.test(e.message),
  )
  assert.equal(seen.post.length, 0)
})

test('engine_params 只取自己那一格 —— 别的引擎的格子不许串过来', async () => {
  const { ctx, seen } = makeCtx({
    recipeStore: {
      resolveVoice: () => recipe({
        engine_id: 'engine-lean',
        engine_params: {
          'engine-lean': { emo_alpha: 0.8 },
          'engine-rich': { top_k: 99, text_split_method: 'cut5' },
        },
      }),
    },
  })
  await call(ctx, { voice: 'alice/calm', input: '你好' })
  const payload = seen.post[0].payload
  assert.equal(payload.emo_alpha, 0.8)
  assert.ok(!('top_k' in payload), '换引擎时上一台的参数要留在配方里，但不许发出去')
  assert.ok(!('text_split_method' in payload))
})

//  语种这一格：出口不做语种之间的换算
//
//  这里用真的请求体组装器（makeCtx 的 buildTtsPayload 就是它），所以断言的是那台引擎
//  实际收到的键与值，不是路由里某个中间变量：换算只要发生在拼请求体之前的任何一步，
//  这一组都看得见。
//  「不指定」那个哨兵也归这一组管：它走到出口时只是一个取值，出口把它换成任何一个
//  取值，「这一次根本不发那个键」就变成「发一个没人选的语种」。

test('⭐⭐ 请求写的语种原样进请求体，一个字母都不改（少了这条：调用方写的 zh 到引擎那里换了写法，声音和请求不再是同一件事）', async () => {
  const { ctx, seen } = makeCtx({ recipeStore: { resolveVoice: () => recipe() } })
  await call(ctx, { voice: 'alice/calm', input: '你好', language: 'zh' })
  assert.equal(seen.post[0].payload.text_lang, 'zh',
    '出口把调用方那个写法换成了别的说法：语种之间的换算不属于这一层')
})

test('⭐⭐ 清单之外的语种照原样发出去，出口不判它（少了这条：一个平台没听过的取值被换成 auto，界面显示的语种和实际读的不是一个）', async () => {
  const { ctx, seen } = makeCtx({ recipeStore: { resolveVoice: () => recipe() } })
  await call(ctx, { voice: 'alice/calm', input: '你好', language: 'fr' })
  assert.equal(seen.post[0].payload.text_lang, 'fr',
    '某个取值某台引擎认不认，是那次调用的引擎判的事')

  // 大小写也属于「原样」的一部分：归一化一步就是替调用方改写了取值。
  const upper = makeCtx({ recipeStore: { resolveVoice: () => recipe() } })
  await call(upper.ctx, { voice: 'alice/calm', input: '你好', language: 'ZH' })
  assert.equal(upper.seen.post[0].payload.text_lang, 'ZH',
    '那个语种被改成小写了：大小写同样是调用方写下的那一个字符')
})

test('⭐⭐ 选了不指定：那个键整个不出现在请求体里，参考位那一格照发（少了这条：第四个出口不收这个记号，它被当成一个真语种发出去）', async () => {
  const { ctx, seen } = makeCtx({ recipeStore: { resolveVoice: () => recipe() } })
  await call(ctx, { voice: 'alice/calm', input: '你好', language: NO_SET_LANG })
  const payload = seen.post[0].payload
  assert.ok(payload.text !== undefined, '这一次调用根本没走到拼请求体')
  assert.ok(!('text_lang' in payload),
    '那个键带着一个值发出去了：这一档要的是整个不发，不是发空值也不是发 auto')
  assert.equal(payload.prompt_lang, 'ja', '参考音频的语言跟着音色走，「不指定」说的不是它')
})

test('⭐ 不指定也按得住白名单透传与名片默认那两条路（同一个键在这条出口上有四条写入路径）', async () => {
  // 名片把语种那个落点同时列进 payload_keys，并给一个语种默认值：这是盘上真实存在的
  // 形状（一张把多语模式列进 choices 的常用名片就是如此）。四条路径里按住三条都会从这个
  // 出口再漏回去一份，而现象只是「用户选了不指定，引擎还是收到了一个语种」。
  const LEAKY = {
    ...RICH,
    id: 'engine-lang-default',
    base_url: 'http://127.0.0.1:9883',
    payload_keys: [...RICH.payload_keys, 'text_lang'],
    defaults: { text_lang: 'all_ja' },
  }
  const { ctx, seen } = makeCtx({
    recipeStore: { resolveVoice: () => recipe({ engine_id: 'engine-lang-default' }) },
    resolveEngineProfile: (id) => {
      const p = { ...ENGINES, 'engine-lang-default': LEAKY }[id || 'engine-rich']
      if (!p) throw new Error(`unknown engine '${id}'`)
      return p
    },
  })
  await call(ctx, { voice: 'alice/calm', input: '你好', language: NO_SET_LANG })
  assert.ok(!('text_lang' in seen.post[0].payload),
    '白名单透传或名片默认把那一条路不发的键又补回去了')
})

test('auto_zh_ja 走到语种那一格时原样交下去，撞的是同一处早就在的读取（少了这条：把那次 500 误当成换算换了写法造成的）', async () => {
  // 换算还在的时候，调用方写 auto_zh_ja 会先被换成另一个多语写法，再拿去碰「无假名回落」
  // 那个门。撤表之后它带着调用方自己那个写法去碰：门里第二支列的就是这个写法，所以两边
  // 都命中，命中之后读音色登记那一行读的是两个分支各自块里声明的变量，在这里取不到，
  // 于是一次 500。那个门与它读的那一行都不归这一刀动，这里只把「换算没了、门照旧命中」
  // 这件事记成可跑的：现象没变，变的是走到门之前的那个值。
  const cfgs = []
  const { ctx } = makeCtx({
    recipeStore: { resolveVoice: () => recipe() },
    switchModels: async (cfg) => { cfgs.push({ ...cfg }) },
  })
  await assert.rejects(() => call(ctx, { voice: 'alice/calm', input: '你好', language: 'auto_zh_ja' }),
    /voiceReg is not defined/)
  assert.deepEqual(cfgs, [], '那次调用根本没走到投递')
})
