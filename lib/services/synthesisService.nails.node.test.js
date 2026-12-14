'use strict'

//  合成服务（generateService）的钉子测试。
//
// 这个文件钉的是「服务怎么用它的零件」：纯函数本身在 textSplit.nails.node.test.js 里单独钉，
// 两者合起来才是完整的网。
//
// 全部依赖都是注入的（createSynthesisService(ctx)），所以这里不起服务、不连引擎、不碰真实资产目录。

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const createSynthesisService = require('./synthesisService')
const { toPcm16Wav, computeSegmentBounds, wavDurationSec } = require('../audio/wav')

//  夹具

// 一个结构合法的 16 位单声道 PCM WAV。nSamples 决定时长。
function makeWav (nSamples = 16000, sampleRate = 16000) {
  const data = Buffer.alloc(nSamples * 2)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVE', 8)
  head.write('fmt ', 12)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(sampleRate, 24)
  head.writeUInt32LE(sampleRate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}

function tmpDir (tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `aurivox-nail-${tag}-`))
}

// 建一个完整的 ctx，所有对外副作用都被记录下来供断言。
// overrides 只覆盖需要变化的那几个键。
function makeCtx (overrides = {}) {
  const root = tmpDir('gen')
  const refPath = path.join(root, 'ref.wav')
  fs.writeFileSync(refPath, makeWav())

  const calls = {
    root,
    refPath,
    switchModels: [],
    generateOneSegment: [],   // { text, cfg }
    concat: [],               // { files, out, silenceMs }
    meta: [],                 // { genId, meta }
    resolveSeed: 0,
    lockDepth: 0,
    maxLockDepth: 0,
  }

  const ctx = {
    fs,
    path,
    // ---- 引擎侧（全部记录，不真的推理）----
    switchModels: async (cfg) => { calls.switchModels.push({ cfg, afterSegments: calls.generateOneSegment.length }) },
    generateOneSegment: async (text, cfg) => {
      calls.generateOneSegment.push({ text, cfg: JSON.parse(JSON.stringify(cfg)) })
      return makeWav(8000) // 0.5 秒
    },
    toPcm16Wav,                       // 真实现
    computeSegmentBounds,             // 真实现
    wavDurationSec: () => 5,          // 默认参考音频 5 秒（落在 3–10s 内）
    concatWavFiles: async (files, out, silenceMs) => {
      calls.concat.push({ files: [...files], out, silenceMs })
      fs.writeFileSync(out, Buffer.concat(files.map((f) => fs.readFileSync(f))))
      return { method: 'node' }
    },
    // ---- 分段（真算法在 textSplit.nails 里单独钉，这里钉「服务怎么用它」）----
    splitJapaneseText: (text, opts) => {
      calls.split = { text, opts }
      const { softLimit } = opts
      const out = []
      for (let i = 0; i < text.length; i += softLimit) out.push(text.slice(i, i + softLimit))
      return out
    },
    // ---- 资产 / 元数据 ----
    loadVoices: () => ({ v1: { language: 'zh' } }),
    isBaseVoice: () => false,
    baseVoiceReg: () => ({ language: 'zh' }),
    // 夹具同时提供 resolveReference 与 buildTtsPayload：服务读的是 resolveReference 返回的
    //   reference_audio / reference_text（平台自己的词），不是 buildTtsPayload 的引擎私有键名。
    //   buildTtsPayload 已不在服务里被调用（只留在 ctx 解构里），留着是为了不改动注入契约。
    resolveReference: () => ({ reference_audio: refPath, reference_text: '参考文本' }),
    buildTtsPayload: () => ({ ref_audio_path: refPath, prompt_text: '参考文本' }),
    newGenId: () => 'GENID',
    normSource: (s) => (s ? String(s) : 'generate'),
    genAssetDir: (genId) => path.join(root, genId),
    genBaseName: (p) => (p && typeof p === 'string' ? p.replace(/\\/g, '/').split('/').pop() : ''),
    writeGenMeta: (genId, meta) => { calls.meta.push({ genId, meta: JSON.parse(JSON.stringify(meta)) }) },
    resolveSeed: (seed) => {
      calls.resolveSeed++
      const n = typeof seed === 'number' ? seed : parseInt(seed, 10)
      return (Number.isInteger(n) && n >= 0) ? n : 123456
    },
    clientError: (err, fallback) => String((err && err.message) || fallback),
    // ---- 生成锁：记录嵌套深度，用来验证串行 ----
    withGenerationLock: (() => {
      let tail = Promise.resolve()
      return (fn) => {
        const run = tail.then(async () => {
          calls.lockDepth++
          calls.maxLockDepth = Math.max(calls.maxLockDepth, calls.lockDepth)
          try { return await fn() } finally { calls.lockDepth-- }
        })
        tail = run.catch(() => {})
        return run
      }
    })(),
    ...overrides,
  }
  return { ctx, calls }
}

//  每一次合成都必须点名引擎 ： 服务不再替人认领 legacy_default 那台。
//  这些用例关心的不是「哪一台」，只是「有一台」，所以这里问盘上装了谁，
//  不写死任何一台引擎的 id（写死了，换一批引擎目录整个文件就红）。
const SOME_ENGINE_ID = (() => {
  const { listEngines } = require('../engines/registry')
  const list = listEngines()
  if (!list.length) throw new Error('这些用例需要盘上至少装着一台引擎（engines/ 下一张名片都没有）')
  //  顺序稳定即可：listEngines() 按 id 排序（registry.js 的 listEngines）。
  return list[0].id
})()

// 引擎专属规则的用例要挑声明了那条规则的引擎，不是「盘上第一台」。
//
//  这三条量的规则本身是引擎专属的（名片上写着 applies_at 与 max_chars 的含义），
//  而 synthesisService.js 读的是 engine（profile）上的
//  engine.reference_clip_seconds 与 engine.max_chars ：
//  平台侧是通用的，规则来自名片。拿一台没有那条规则的引擎去跑，当然不成立。
//
//  所以：问「谁声明了那条规则」，用它。别把断言改成「任意引擎都该 400」
//  ： 那是把引擎的规矩提成平台的规矩，真接第三台引擎时又得回滚一次。
//
//  查的是 resolveEngineProfile(id) 的结果，不是 manifest 顶层：这两个键由
//  profile.js 装配。而且它收的是 id 字符串，不是 manifest 对象（传对象会
//  抛「这台服务器上没有装引擎」： 错误信息里还把已装的都列出来，很容易看错）。
const ENGINE_WITH_RULE = (ruleOf) => (() => {
  const { listEngines } = require('../engines/registry')
  const { resolveEngineProfile } = require('../engines/profile')
  for (const m of listEngines()) {
    let p = null
    try { p = resolveEngineProfile(m.id) } catch (_) { continue }
    if (ruleOf(p) != null) return m.id
  }
  throw new Error('这些用例需要盘上至少一台声明了这条规则的引擎')
})()

const body = (extra = {}) => ({ voice: 'v1', text: '你好', engine_id: SOME_ENGINE_ID, ...extra })

//  入口校验（已有覆盖，这里补齐边界）

test('nail: 缺 voice / 缺 text / 超 5000 字分别是 400', async () => {
  const { ctx } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await assert.rejects(() => generateService({ body: {} }), (e) => e.status === 400 && /Missing 'voice'/.test(e.message))
  await assert.rejects(() => generateService({ body: { voice: 'v1' } }), (e) => e.status === 400 && /Missing 'text'/.test(e.message))
  await assert.rejects(
    () => generateService({ body: body({ text: 'x'.repeat(5001) }) }),
    (e) => e.status === 400 && /Text too long/.test(e.message),
  )
  // 边界：正好 5000 字放行（不是 400）
  await assert.doesNotReject(() => generateService({ body: body({ text: 'x'.repeat(5000), split: false }) }))
})

//  钉子 6：参考音频 3–10 秒这条校验今天确实拦下什么
//  为什么是它：第 1 步要把它改成读名片，得先知道原样。

test('nail: 参考音频不存在 ⇒ 400，且没有调用过引擎', async () => {
  const { ctx, calls } = makeCtx({ resolveReference: () => ({ reference_audio: '', reference_text: '' }) })
  const { generateService } = createSynthesisService(ctx)
  await assert.rejects(() => generateService({ body: body() }), (e) => e.status === 400 && /Reference audio is missing/.test(e.message))
  assert.equal(calls.switchModels.length, 0)
  assert.equal(calls.generateOneSegment.length, 0)
})

test('nail: 参考音频 <3s 或 >10s ⇒ 400，报错文案点名这台引擎自己的 label', async () => {
  //  这条量的是「某台引擎声明的 3–10s 规矩」，所以挑声明了它的那台跑
  //  （见上面 ENGINE_WITH_RULE 的注释）。盘上声明这条规矩的引擎可能不止一台，
  //  挑到哪台就按那台的 label 断言，不写死某一台的牌子。
  const clipEngine = ENGINE_WITH_RULE((m) => m.reference_clip_seconds)
  const label = require('../engines/profile').resolveEngineProfile(clipEngine).label
  const clipRe = new RegExp(
    label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' requires a 3–10s reference clip')
  for (const seconds of [2.9, 10.1]) {
    const { ctx } = makeCtx({ wavDurationSec: () => seconds })
    const { generateService } = createSynthesisService(ctx)
    await assert.rejects(
      () => generateService({ body: body({ engine_id: clipEngine }) }),
      (e) => e.status === 400 && clipRe.test(e.message),
    )
  }
})

test('nail: 边界 3.0s 与 10.0s 放行；测不出时长（返回 0）也放行', async () => {
  for (const seconds of [3, 10, 0]) {
    const { ctx, calls } = makeCtx({ wavDurationSec: () => seconds })
    const { generateService } = createSynthesisService(ctx)
    await generateService({ body: body({ split: false }) })
    assert.equal(calls.generateOneSegment.length, 1, `${seconds}s 时应放行`)
  }
})

//  钉子 4：种子

test('nail: 种子只解析一次，且四处取值完全一致（返回值 / meta / recipe / 引擎入参）', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  const res = await generateService({ body: body({ seed: -1, split: false }) })

  assert.equal(calls.resolveSeed, 1, '种子解析了不止一次 —— 会出现两个不同的种子')
  const meta = calls.meta[0].meta
  assert.equal(res.seed, 123456)
  assert.equal(meta.seed, 123456)
  assert.equal(meta.recipe.seed, 123456, 'recipe 里必须是解析后的具体值，否则 Rerun 会重新随机')
  assert.equal(calls.generateOneSegment[0].cfg.seed, 123456)
})

test('nail: 多段合成时每段用的是同一个种子', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({ body: body({ text: 'x'.repeat(30), max_chars: 10 }) })
  const seeds = new Set(calls.generateOneSegment.map((c) => c.cfg.seed))
  assert.equal(seeds.size, 1, `各段种子不一致: ${[...seeds]}`)
})

//  钉子 2：生成档案（meta.json）的字段与取值
//  为什么是它：画布、历史、批量都读它，字段名一改就静默断。

test('nail: meta 的字段集合与关键取值', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({
    body: body({
      split: false, voice_label: '小明', gpt_model: 'D:\\m\\GPT_x.ckpt', sovits_model: '/m/SoVITS_y.pth',
      recipe_id: 'r-1', source: 'compare', text_lang: 'zh',
    }),
  })
  const { genId, meta } = calls.meta[0]
  assert.equal(genId, 'GENID')

  // 字段集合本身就是契约的一部分：少一个键，下游就少一块显示。
  //
  //  引擎私有的词汇（某个引擎的两个位名与两个参数名）不进 meta：
  //  留在 meta 上的代价是：每一处显示代码都会把它们当成"平台的字段"再抄
  //  一遍。完整请求参数照旧在 meta.recipe 里。
  //
  //  platform_warnings / engine_output 是条件字段（见 transparency()）：有警告、
  //   有窗口增量才出现，否则连键都不给。它们不能放进「必有集合」——那会让这条
  //   用例的结果取决于盘上第一台引擎的名片写了什么（例如没声明 call.seed 就会
  //   多出一条警告），换一台引擎就假红。下面单独钉它们的形状。
  const ALWAYS = [
    'audio_url', 'batch', 'concat', 'createdAt', 'engine_id', 'engine_label', 'files',
    'id', 'lang', 'recipe', 'recipe_id', 'ref_audio', 'ref_text', 'reuse', 'seed',
    'segments', 'source', 'split', 'status', 'text', 'voice', 'voiceLabel', 'weights',
  ]
  const CONDITIONAL = ['engine_output', 'engine_output_truncated', 'platform_warnings']
  const present = Object.keys(meta).sort()
  assert.deepEqual(present.filter((k) => !CONDITIONAL.includes(k)), ALWAYS.sort())
  //   有警告的话值必须是非空字符串数组：把一个 undefined 的键挂在 meta 上等于
  //   「看起来透明、其实什么都没说」，和没带这个键一样坏，但更难查。判据用
  //   Object.keys 里有没有这个键，不能用值 !== undefined —— 后者放过了空键。
  if (present.includes('platform_warnings')) {
    assert.ok(Array.isArray(meta.platform_warnings) && meta.platform_warnings.length > 0,
      'platform_warnings 这个键在 meta 上，却是空的')
    assert.ok(meta.platform_warnings.every((w) => typeof w === 'string' && w.trim()))
  }
  if ('engine_output' in meta) assert.equal(typeof meta.engine_output, 'string')

  assert.equal(meta.id, 'GENID')
  assert.equal(meta.status, 'ok')
  assert.equal(meta.voice, 'v1')
  assert.equal(meta.voiceLabel, '小明')
  assert.equal(meta.recipe_id, 'r-1')
  assert.equal(meta.batch, null, '非批量生成时 batch 必须是 null，不是 undefined')
  // 这一次用了哪台引擎，如实记下来（不写死是哪一台：夹具挑的是盘上第一台）。
  assert.equal(meta.engine_id, SOME_ENGINE_ID)
  assert.ok(meta.engine_label, 'engine_label 不能是空 —— 界面就靠它说"这条是谁跑的"')

  // 模型位：个数和名字来自名片，不写死是两个。
  const { resolveEngineProfile } = require('../engines/profile')
  const slots = resolveEngineProfile(SOME_ENGINE_ID).weight_slots || []
  assert.equal(meta.weights.length, slots.length,
    '位一个不漏 —— 没选的位也要在，否则界面上那个位会凭空消失')
  assert.deepEqual(meta.weights.map((w) => w.name), slots.map((s) => s.name))
  // 每个位：短名给人看，全路径留证（正反斜杠都要吃）。
  for (const w of meta.weights) {
    assert.equal(typeof w.label, 'string')
    assert.ok(w.label, '位的显示名不能空')
    assert.equal(w.value, w.path.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop())
  }
  // 这条请求带的是那两个参数名；若被挑中的引擎正好用它们，值要落到位上。
  const byParam = new Map(slots.map((s) => [s.name, s.param]))
  for (const w of meta.weights) {
    if (byParam.get(w.name) === 'gpt_model') assert.equal(w.path, 'D:\\m\\GPT_x.ckpt')
    if (byParam.get(w.name) === 'sovits_model') assert.equal(w.path, '/m/SoVITS_y.pth')
  }
  assert.equal(meta.ref_text, '参考文本')
  assert.ok(Number.isInteger(meta.createdAt))
})

test('复用留痕: meta.reuse 如实记录哪几段是复用的', async () => {
  // 假 generateOneSegment 通过第 4 个出参汇报「这段是复用的」：
  // 让第 0、2 段命中，第 1 段真推。
  const { ctx, calls } = makeCtx()
  let n = 0
  ctx.generateOneSegment = async (text, cfg, engine, out) => {
    if (out) out.cached = (n !== 1)
    n++
    return makeWav(8000)
  }
  const { generateService } = createSynthesisService(ctx)
  await generateService({ body: body({ split: true, max_chars: 10, text: 'あ'.repeat(30) }) })

  const meta = calls.meta[0].meta
  assert.equal(meta.reuse.total_segments, meta.segments)
  assert.equal(meta.reuse.reused_segments, meta.segments - 1, '只有 1 段是真推的')
  assert.equal(meta.reuse.forced, false)
})

test('复用留痕: 一段都没复用时如实记 0（不是省略字段）', async () => {
  //  这条钉的是「出参没人写 ⇒ undefined」那个缝：老 harness 不写 out，
  //  读到 undefined 必须落成 false/0，绝不能变成 true 或让字段消失。
  const { ctx, calls } = makeCtx()   // 默认 harness 不写 out
  const { generateService } = createSynthesisService(ctx)
  await generateService({ body: body({ split: true, max_chars: 10, text: 'あ'.repeat(30) }) })

  const meta = calls.meta[0].meta
  assert.equal(meta.reuse.reused_segments, 0)
  assert.ok(meta.reuse.total_segments > 1)
})

test('复用留痕: 勾了强制重推时 meta 记 forced:true', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({ body: body({ split: false, force_resynth: true }) })
  assert.equal(calls.meta[0].meta.reuse.forced, true)
  // 而且这个开关必须真的传到引擎调用那一层去（否则它谁也管不着）
  assert.equal(calls.generateOneSegment[0].cfg.force_resynth, true)
})

test('复用留痕: 分段那一支也记 forced（两支的 meta 形状必须一致）', async () => {
  // 两条支路各写各的 reuse 对象，很容易只改一支。这条专钉分段支。
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({ body: body({ split: true, max_chars: 10, text: 'あ'.repeat(30), force_resynth: true }) })
  const meta = calls.meta[0].meta
  assert.equal(meta.reuse.forced, true)
  assert.ok(meta.reuse.total_segments > 1, '这一趟必须真的走了分段支')
})

test('⛔ force_resynth 不进 recipe：Rerun 不该被永久钉成强制重推', async () => {
  // 它是一次性动作，不是配方的属性。存进 recipe 的话，Rerun（最该命中缓存的
  // 那个按钮 ： 同一份配方原样再跑）会永远绕开缓存。
  // 照 batch 字段的先例剥掉；现场取值照旧记在 meta.reuse.forced 上。
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({ body: body({ split: false, force_resynth: true }) })
  const meta = calls.meta[0].meta
  assert.ok(!('force_resynth' in meta.recipe), 'recipe 里不该留下 force_resynth')
  assert.equal(meta.reuse.forced, true, '但这次确实强制过，meta 要查得到')
})

test('⛔⛔ force_resynth 绝不能进 payload（进了就等于把整张缓存表作废）', () => {
  // 它是平台自己的词：一台引擎都没装的时候它依然有意义。若被当成引擎参数
  // 发出去，它就会进指纹 ： 而勾选状态是持久化的，等于用户
  // 勾一次就再也命中不了任何缓存，这一刀直接白做。
  //
  //  这里走真路：拿盘上每一张真名片，真拼一次 payload、真过一次
  //  applyEngineKnobs，然后看键在不在。只断言「它登记在 PLATFORM_REQUEST_KEYS
  //  上」是不够的 ： 那只证明词表写对了，不证明拼装那条路真的读了词表。
  const { assembleEnginePayload } = require('../engines/payload')
  const { resolveEngineProfile } = require('../engines/profile')
  const { applyEngineKnobs, PLATFORM_REQUEST_KEYS } = require('../engines/paramTable')

  assert.ok(PLATFORM_REQUEST_KEYS.includes('force_resynth'),
    'force_resynth 必须登记在平台词表上')

  const ids = fs.readdirSync(path.join(__dirname, '..', '..', 'engines'))
    .filter((d) => !d.startsWith('_'))
  assert.ok(ids.length >= 1, '一张名片都没读到，这条守卫等于没跑')

  let checked = 0
  for (const id of ids) {
    let profile
    try { profile = resolveEngineProfile(id, {}) } catch { continue }
    const cfg = { text_lang: 'zh', top_k: 15, seed: 1, force_resynth: true }
    const payload = assembleEnginePayload({
      profile,
      canonical: { text: 'hello', text_lang: 'zh', reference_audio: '/tmp/a.wav',
        reference_text: 'hi', reference_lang: 'zh', seed: 1 },
      cfg,
      engineParams: {},
    })
    applyEngineKnobs(payload, profile, cfg)
    assert.ok(!Object.prototype.hasOwnProperty.call(payload, 'force_resynth'),
      `引擎 ${id} 的 payload 里混进了 force_resynth`)
    checked++
  }
  assert.ok(checked >= 1, '没有一台引擎真的拼出过 payload，这条守卫等于没跑')
})

test('nail: 一个权重都没给，位照样一个不少地记下来（空值，不是位消失）', async () => {
  //  现在钉的是形状：位表来自名片，没选的位 value/path 是空串，**位本身
  //  不许消失**。横杠是显示层的事（web/src/lib/modelPickers.pure.js 的
  //  describeGeneration）， 不再由存储层写死。
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({ body: body({ split: false }) })
  const { resolveEngineProfile } = require('../engines/profile')
  const slots = resolveEngineProfile(SOME_ENGINE_ID).weight_slots || []
  const w = calls.meta[0].meta.weights
  assert.deepEqual(w.map((x) => x.name), slots.map((s) => s.name))
  for (const x of w) {
    assert.equal(x.value, '', '没选就是空串')
    assert.equal(x.path, '')
    assert.ok(x.label, '空的位也要有显示名，否则界面上写不出这一格')
  }
})

//  钉子 3：批次字段

test('nail: 有 batch_id 才有 batch；seq/total 转整数，label 截断 200，id 截断 80', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({
    body: body({
      split: false,
      batch_id: `  ${'b'.repeat(100)}  `, batch_seq: '2', batch_total: 3.9, batch_label: 'L'.repeat(300),
    }),
  })
  const b = calls.meta[0].meta.batch
  assert.equal(b.id.length, 80, 'batch_id 必须先 trim 再截到 80')
  assert.equal(b.seq, 2)
  assert.equal(b.total, 3, '非整数 total 走 parseInt')
  assert.equal(b.label.length, 200)
})

test('nail: 空白 batch_id 视为没有批次', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({ body: body({ split: false, batch_id: '   ' }) })
  assert.equal(calls.meta[0].meta.batch, null)
})

test('nail: ⭐ 存进 recipe 的配方必须剥掉全部 batch_* 字段', async () => {
  // 不剥的话，Rerun 会静默重新加入一个早已结束的旧批次。
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({
    body: body({ split: false, batch_id: 'B', batch_seq: 1, batch_total: 2, batch_label: 'L' }),
  })
  const recipe = calls.meta[0].meta.recipe
  for (const k of ['batch_id', 'batch_seq', 'batch_total', 'batch_label']) {
    assert.ok(!(k in recipe), `recipe 里不该有 ${k}`)
  }
  assert.equal(calls.meta[0].meta.batch.id, 'B', '批次信息只应活在 meta.batch 一处')
})

//  换权重的时机

test('nail: switchModels 在锁内、在任何一次推理之前、每个请求只调一次', async () => {
  //  switchModels 由 callSlots(engine).length 驱动（synthesisService.js 的 switchModels 调用处），
  //  而 callSlots 是按名片 weights[].applies_at 算的（lib/engines/residency.js）。
  //  拿一台没有「请求期可切的权重」的引擎跑，它压根不会调 ⇒ calls 数组是空的，
  //  断言读到 undefined。
  const { callSlots } = require('../engines/residency')
  const wEngine = ENGINE_WITH_RULE((p) => (callSlots(p).length ? true : null))
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({ body: body({ engine_id: wEngine, text: 'x'.repeat(30), max_chars: 10 }) })
  assert.equal(calls.generateOneSegment.length, 3)
  assert.equal(calls.switchModels.length, 1, '⚠ 今天是每个请求一次（不是每段一次）')
  assert.equal(calls.switchModels[0].afterSegments, 0, 'switchModels 必须发生在第一段推理之前')
})

//  钉子 7：生成锁

test('nail: 两个请求同时进来会被串行化（锁内并发深度恒为 1）', async () => {
  const { ctx, calls } = makeCtx({
    generateOneSegment: async (text, cfg) => {
      await new Promise((r) => setTimeout(r, 20))
      return makeWav(8000)
    },
  })
  // 上面覆盖掉了记录，这里单独补一层记录
  const inner = ctx.generateOneSegment
  ctx.generateOneSegment = async (text, cfg) => { calls.generateOneSegment.push({ text, cfg }); return inner(text, cfg) }

  const { generateService } = createSynthesisService(ctx)
  await Promise.all([
    generateService({ body: body({ split: false }) }),
    generateService({ body: body({ split: false }) }),
  ])
  assert.equal(calls.maxLockDepth, 1, '两个请求同时进了锁 —— 单卡会互相踩')
})

//  钉子 1'：服务怎么用分段器（真算法在 textSplit.nails 里钉）

test('nail: hardLimit 恒为 softLimit 的两倍；max_chars 下限 10、默认取名片', async () => {
  //  「默认 45」是某台引擎名片里的 max_chars，不是平台的常数。
  //  这条过去把 45 写死在断言里，盘上第一台一变就红。softLimit 那行
  //  synthesisService.js 的 softLimit 读的是 engine.max_chars ： 名片驱动，通用。
  //  别把断言改成「任意引擎默认都一样」：那是把某台引擎的数提成平台常数。
  const { resolveEngineProfile } = require('../engines/profile')
  const mEngine = ENGINE_WITH_RULE((p) => p.max_chars)
  const mMax = resolveEngineProfile(mEngine).max_chars
  //  文本必须比名片默认长，否则走 synthesisService.js 的
  //  `text.length <= softLimit` 短路，整段一次调用 ⇒ calls.split 压根没被写，
  //  断言读 undefined。
  //  长度按「这一轮里最大的那个上限」算，不按 mMax 算：
  //  这一轮还有 max_chars=120 那个用例，它的 softLimit 是 120，
  //  而 mMax 可能只有 45
  //  ⇒ 按 mMax 算出来的文本比 120 短 ⇒ 那个用例短路 ⇒ 断言读到 undefined。
  const text = 'x'.repeat(Math.max(mMax, 120) * 2 + 10)
  for (const [maxChars, expected] of [[undefined, mMax], [10, 10], [1, 10], ['abc', mMax], [120, 120]]) {
    const { ctx, calls } = makeCtx()
    const { generateService } = createSynthesisService(ctx)
    await generateService({ body: body({ engine_id: mEngine, text, max_chars: maxChars }) })
    assert.equal(calls.split.opts.softLimit, expected, `max_chars=${maxChars}`)
    assert.equal(calls.split.opts.hardLimit, expected * 2)
  }
})

test('nail: 分段文件名是 seg000 起的三位补零，且 meta.files 与返回段一一对应', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  const res = await generateService({ body: body({ text: 'x'.repeat(25), max_chars: 10 }) })

  assert.equal(res.segments.length, 3)
  assert.deepEqual(res.segments.map((s) => s.audio_url.split('/').pop()), ['seg000.wav', 'seg001.wav', 'seg002.wav'])
  assert.deepEqual(res.segments.map((s) => s.index), [0, 1, 2])
  assert.deepEqual(res.segments.map((s) => s.source_start), [0, 10, 20], 'source_start 是段在全文里的起点')

  const files = calls.meta[0].meta.files
  assert.equal(files[0].role, 'combined')
  assert.deepEqual(files.slice(1).map((f) => f.role), ['segment', 'segment', 'segment'])
  // 盘上真的落了这些文件
  for (const s of res.segments) assert.ok(fs.existsSync(path.join(calls.root, 'GENID', s.audio_url.split('/').pop())))
})

test('nail: 单段路径写 audio.wav，split/concat 均为 false', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  const res = await generateService({ body: body({ text: '短文本' }) })
  assert.equal(res.split, false)
  assert.equal(res.concat, false)
  assert.equal(res.audio_url, '/outputs/generate/GENID/audio.wav')
  assert.ok(fs.existsSync(path.join(calls.root, 'GENID', 'audio.wav')))
  assert.deepEqual(calls.meta[0].meta.files, [{ role: 'single', name: 'audio.wav', url: '/outputs/generate/GENID/audio.wav' }])
})

test('nail: engine_batch 打开时整段文本一次调用（不分段），"true" 字符串也算开', async () => {
  for (const flag of [true, 'true']) {
    const { ctx, calls } = makeCtx()
    const { generateService } = createSynthesisService(ctx)
    const res = await generateService({ body: body({ text: 'x'.repeat(200), engine_batch: flag }) })
    assert.equal(calls.generateOneSegment.length, 1, 'engine_batch 下必须只有一次 /tts')
    assert.equal(calls.generateOneSegment[0].text.length, 200)
    assert.equal(res.engine_batch, true)
    assert.equal(calls.meta[0].meta.engine_batch, true)
  }
})

test('nail: split=false 时整段一次调用', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({ body: body({ text: 'x'.repeat(200), split: false }) })
  assert.equal(calls.generateOneSegment.length, 1)
})

//  钉子 5：读音重映射的介入时机
//  为什么是它：时机变了，多音字会在段边界上出错。

test('nail: ⭐ 重映射发生在分段之后、逐段进行，@N 位置按段内坐标重编号', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  // 全文 30 字，每 10 字一段；覆盖挂在第 2 段（全文 @12）上。
  await generateService({
    body: body({
      text: '甲'.repeat(12) + '乙' + '丙'.repeat(17),
      max_chars: 10,
      // 形状：{ 语言: { "@绝对位置:字": 读音 } }
      pron_overrides: { zh: { '@12:乙': 'yi3' } },
    }),
  })
  assert.equal(calls.generateOneSegment.length, 3)
  const withOverride = calls.generateOneSegment.filter((c) => c.cfg.pron_overrides)
  assert.equal(withOverride.length, 1, '覆盖应该只落在它所属的那一段上，不该被每段重复套用')
  assert.ok(withOverride[0].text.includes('乙'))
  assert.deepEqual(withOverride[0].cfg.pron_overrides, { zh: { '@2:乙': 'yi3' } }, '段内坐标应重编号为 @2')
})

test('nail: 不带位置的词级读音覆盖每段都要透传（它与分段无关）', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({
    body: body({ text: 'x'.repeat(30), max_chars: 10, pron_overrides: { zh: { 银行: 'yin2 hang2' } } }),
  })
  assert.equal(calls.generateOneSegment.length, 3)
  for (const c of calls.generateOneSegment) {
    assert.deepEqual(c.cfg.pron_overrides, { zh: { 银行: 'yin2 hang2' } })
  }
})

test('nail: 段内没有任何位置覆盖时，不给引擎留一个空壳', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({
    body: body({ text: 'x'.repeat(30), max_chars: 10, pron_overrides: { zh: { '@0:x': 'ex' } } }),
  })
  assert.deepEqual(calls.generateOneSegment[1].cfg.pron_overrides, undefined)
  assert.deepEqual(calls.generateOneSegment[2].cfg.pron_overrides, undefined)
})

test('nail: 空的 pron_overrides / lang_overrides 不透传（不是传空对象）', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({ body: body({ split: false, pron_overrides: {}, lang_overrides: {} }) })
  assert.equal(calls.generateOneSegment[0].cfg.pron_overrides, undefined)
  assert.equal(calls.generateOneSegment[0].cfg.lang_overrides, undefined)
})

//  段边界（波形分隔线的来源）

test('nail: 段边界按 silence_ms 累加，且写进 meta 与返回值', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  const res = await generateService({ body: body({ text: 'x'.repeat(20), max_chars: 10, silence_ms: 500 }) })

  // 每段 0.5 秒 + 中间 0.5 秒静音
  assert.deepEqual(res.segment_bounds, [{ index: 0, start: 0, end: 0.5 }, { index: 1, start: 1, end: 1.5 }])
  assert.equal(res.duration, 1.5)
  assert.deepEqual(calls.meta[0].meta.segment_bounds, res.segment_bounds)
  assert.equal(res.silence_ms, 500)
  assert.equal(res.concat_method, 'node')
  // 返回的 segments 也带上了 start/end
  assert.deepEqual(res.segments.map((s) => [s.start, s.end]), [[0, 0.5], [1, 1.5]])
})

test('nail: silence_ms 夹在 0–2000；⚠ 0 与非法值回落 300，但负数变 0', async () => {
  //  记录实际表现：`parseInt(v,10) || 300` 让 0 和 NaN 都回落 300，
  //  而 -5 是真值 ⇒ 走 Math.max(0,-5) ⇒ 0。
  //  于是「想要没有间隔」得传 -1，传 0 反而得到 300ms。第 0 步只钉不修。
  for (const [given, expected] of [[undefined, 300], [0, 300], [-5, 0], [99999, 2000], [800, 800], ['abc', 300]]) {
    const { ctx, calls } = makeCtx()
    const { generateService } = createSynthesisService(ctx)
    await generateService({ body: body({ text: 'x'.repeat(20), max_chars: 10, silence_ms: given }) })
    assert.equal(calls.concat[0].silenceMs, expected, `silence_ms=${given}`)
  }
})

test('nail: concat=false 时不拼接，audio_url 指向第一段', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  const res = await generateService({ body: body({ text: 'x'.repeat(20), max_chars: 10, concat: false }) })
  assert.equal(calls.concat.length, 0)
  assert.equal(res.concat, false)
  assert.equal(res.audio_url.split('/').pop(), 'seg000.wav')
})

test('nail: 分段器只切出一段时不拼接，并带 warning', async () => {
  // 文本长于 softLimit（所以走了分段路径），但分段器只给回一段。
  const { ctx, calls } = makeCtx({ splitJapaneseText: (text) => [text] })
  const { generateService } = createSynthesisService(ctx)
  const res = await generateService({ body: body({ text: 'x'.repeat(30), max_chars: 10 }) })
  assert.equal(calls.concat.length, 0)
  assert.match(res.warning, /one segment/)
})

//  失败路径

test('nail: 某段失败 ⇒ 502，带段号、带已完成的段，且不写 meta', async () => {
  const { ctx, calls } = makeCtx()
  let n = 0
  const inner = ctx.generateOneSegment
  ctx.generateOneSegment = async (text, cfg) => {
    if (n++ === 1) throw new Error('GPT-SoVITS /tts failed (500): {"detail":"CUDA out of memory"}')
    return inner(text, cfg)
  }
  const { generateService } = createSynthesisService(ctx)
  await assert.rejects(
    () => generateService({ body: body({ text: 'x'.repeat(30), max_chars: 10 }) }),
    (e) => {
      assert.equal(e.status, 502)
      assert.match(e.message, /^Segment 1 failed: /)
      // 上游 JSON 里的 detail 被提出来，不是整坨 JSON
      assert.match(e.message, /CUDA out of memory/)
      assert.equal(e.extra.segments.length, 1, '已完成的段要带回去')
      return true
    },
  )
  assert.equal(calls.meta.length, 0, '失败时不该写 meta')
})

//  读音投递的请求级错误（lib/engines/pronDelivery.js 的三个 code）
//
// 上面那条 502 的下一步是去看引擎日志。这三个 code 说的却是这一次请求：
// 要改的是请求里选的那一档，或者那一段覆盖落的位置。混进 502 就把人支到错误的地方去了。
// code 的清单只在一处定义（PRON_REQUEST_CODES），这里钉的是服务认它、不再自己抄一份。

test('nail: ⭐ 整段支：投递方式没在名片里 ⇒ 400 带 code，原文案不被盖成上游失败', async () => {
  const { ctx, calls } = makeCtx()
  ctx.generateOneSegment = async () => {
    throw Object.assign(
      new Error('这台引擎的 pron.modes 声明的是 overrides，而这次要按 "inline" 投递。'),
      { code: 'PRON_MODE_NOT_DECLARED' },
    )
  }
  const { generateService } = createSynthesisService(ctx)
  await assert.rejects(
    () => generateService({ body: body({ split: false }) }),
    (e) => {
      assert.equal(e.status, 400)
      assert.equal(e.extra.code, 'PRON_MODE_NOT_DECLARED')
      assert.match(e.message, /pron\.modes/, '要带着「去哪儿补」那句话，不许换成通用兜底文案')
      return true
    },
  )
  assert.equal(calls.meta.length, 0)
})

test('nail: ⭐ 分段支同样认这三个 code（长文本是更常见的走法）', async () => {
  const { ctx } = makeCtx()
  const inner = ctx.generateOneSegment
  let n = 0
  ctx.generateOneSegment = async (text, cfg, engine, out) => {
    if (n++ === 0) return inner(text, cfg, engine, out)
    throw Object.assign(
      new Error('按 inline 投递读音时，1 处覆盖一处都没套上："乙"（位置不符）'),
      { code: 'PRON_SPAN_NOT_FOUND' },
    )
  }
  const { generateService } = createSynthesisService(ctx)
  await assert.rejects(
    () => generateService({ body: body({ text: '甲'.repeat(20), max_chars: 10 }) }),
    (e) => {
      assert.equal(e.status, 400, '不许被 Segment i failed 的 502 兜底盖掉')
      assert.equal(e.extra.code, 'PRON_SPAN_NOT_FOUND')
      assert.ok(!/^Segment /.test(e.message), '段号是上游失败的说法；这里是请求的事')
      return true
    },
  )
})

test('nail: 不在这三个 code 里的失败仍旧走 502（门控只认清单，不按文案猜）', async () => {
  const { ctx } = makeCtx()
  ctx.generateOneSegment = async () => {
    throw Object.assign(new Error('上游返回 422'), { code: 'UPSTREAM_REJECTED' })
  }
  const { generateService } = createSynthesisService(ctx)
  await assert.rejects(
    () => generateService({ body: body({ split: false }) }),
    (e) => e.status === 502,
  )
})

test('nail: 报错文案里的绝对路径被抹成 [path]，且长度截到 600', async () => {
  const { ctx } = makeCtx()
  ctx.generateOneSegment = async () => { throw new Error(`boom D:\\Project\\secret\\a.py and /home/u/x/y/z.py ${'z'.repeat(900)}`) }
  const { generateService } = createSynthesisService(ctx)
  await assert.rejects(
    () => generateService({ body: body({ text: 'x'.repeat(30), max_chars: 10 }) }),
    (e) => {
      assert.ok(!/D:\\Project/.test(e.message), '泄露了 Windows 绝对路径')
      assert.ok(!/\/home\/u/.test(e.message), '泄露了 POSIX 绝对路径')
      assert.match(e.message, /\[path\]/)
      assert.ok(e.message.length <= 600 + 'Segment 0 failed: '.length)
      return true
    },
  )
})

test('nail: 拼接失败 ⇒ 500，带 warning 说明段文件仍可播', async () => {
  const { ctx } = makeCtx({ concatWavFiles: async () => { throw new Error('ffmpeg died') } })
  const { generateService } = createSynthesisService(ctx)
  await assert.rejects(
    () => generateService({ body: body({ text: 'x'.repeat(20), max_chars: 10 }) }),
    (e) => e.status === 500 && /Segment files are still available/.test(e.extra.warning),
  )
})

test('nail: voices.json 读不出来 ⇒ 500（不是 404，也不是崩）', async () => {
  const { ctx } = makeCtx({ loadVoices: () => { throw new Error('bad json') } })
  const { generateService } = createSynthesisService(ctx)
  await assert.rejects(() => generateService({ body: body() }), (e) => e.status === 500)
})

//  参数默认值只保存在名片里

test('nail: 引擎参数默认值只保存在名片里：未填写时保持 undefined', async () => {
  const { resolveEngineProfile } = require('../engines/profile')
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({ body: body({ split: false }) })
  const cfg = calls.generateOneSegment[0].cfg
  const profile = resolveEngineProfile(SOME_ENGINE_ID)
  // 平台占用的键由 platform 段填写，其余 schema 键不得凭空出现：
  // 一旦出现说明服务层又长出了第二份默认值表，它会与名片各自漂移。
  // 平台词只有 paramTable.PLATFORM_REQUEST_KEYS 一个出处，这里不另抄一份名单。
  const { PLATFORM_REQUEST_KEYS } = require('../engines/paramTable')
  const platformKeys = new Set(PLATFORM_REQUEST_KEYS)
  for (const entry of (profile.param_schema || [])) {
    if (platformKeys.has(entry.name)) continue
    assert.equal(cfg[entry.name], undefined,
      `${entry.name} 没有出现在请求里，服务层不应替名片填写默认值`)
  }
  assert.equal(cfg.speed_factor, undefined, '语速未填写时同样保持 undefined：默认值在名片 defaults 里')
})

test('nail: 语言回落链 —— 显式值 > 音色登记 > "auto"', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({ body: body({ split: false, text_lang: 'ja' }) })
  assert.equal(calls.generateOneSegment[0].cfg.text_lang, 'ja')

  const b = makeCtx()
  const svc2 = createSynthesisService(b.ctx)
  await svc2.generateService({ body: body({ split: false }) })
  assert.equal(b.calls.generateOneSegment[0].cfg.text_lang, 'zh', '应回落到音色登记的语言')

  const c = makeCtx({ loadVoices: () => ({ v1: {} }) })
  const svc3 = createSynthesisService(c.ctx)
  await svc3.generateService({ body: body({ split: false }) })
  assert.equal(c.calls.generateOneSegment[0].cfg.text_lang, 'auto')
})

test('nail: 「不指定」在 cfg 那一串回落里活着，也不被收敛成一个具体语言', async () => {
  const { NO_SET_LANG } = require('../engines/payload')
  // 这一串回落说的是「前端没填」，而选中「不指定」是前端填了、填的是「不发」。
  // 音色登记那个值（上面一条量的就是它）如果把这一档接走，界面说的「不发」
  // 就变成「发这个音色的语言」，而那正是这一档要避开的那件事。
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({ body: body({ split: false, text_lang: NO_SET_LANG }) })
  const cfg = calls.generateOneSegment[0].cfg
  assert.equal(cfg.text_lang, NO_SET_LANG, 'cfg 里那个记号被回落换掉了一个语种')

  // 基底语言那一段只认 auto 那两个写法：给它补一个具体语言等于把这一档送回「发一个平台定的值」。
  assert.equal(cfg.auto_base_lang, undefined, 'auto_base_lang 被补成了一个具体语言')

  // 前端也不会替它补：auto_base_lang 只在选中 Auto 那一次才带上。
  const withAuto = makeCtx()
  const svc2 = createSynthesisService(withAuto.ctx)
  await svc2.generateService({ body: body({ split: false, text_lang: 'auto_zh_ja_yue', auto_base_lang: 'ja' }) })
  assert.equal(withAuto.calls.generateOneSegment[0].cfg.auto_base_lang, 'ja',
    '对照：auto 那一档的基底语言照旧收敛，这一刀没碰它')
})

test('nail: auto_zh_ja_yue 的基底语言被收敛到具体集合，非法值回落 zh', async () => {
  for (const [given, expected] of [['ja', 'ja'], ['yue', 'yue'], ['auto', 'zh'], ['xx', 'zh'], [undefined, 'zh']]) {
    const { ctx, calls } = makeCtx({ loadVoices: () => ({ v1: {} }) })
    const { generateService } = createSynthesisService(ctx)
    await generateService({ body: body({ split: false, text_lang: 'auto_zh_ja_yue', auto_base_lang: given }) })
    assert.equal(calls.generateOneSegment[0].cfg.auto_base_lang, expected, `auto_base_lang=${given}`)
    // meta 里存的必须是收敛后的值，不是原始 UI 值
    assert.equal(calls.meta[0].meta.auto_base_lang, expected)
    assert.equal(calls.meta[0].meta.recipe.auto_base_lang, expected)
  }
})

//  按语种的第一次切段（lib/server/langRuns.js 折出的族在这里接进切段合成）
//
//  折族本身（族边界、空白族、码点下标）在 lib/server/langRuns.node.test.js 里钉；
//  这一节只钉「服务怎么用这份产物」：什么时候让路、段序列怎么汇平、每段带哪个语种。
//  按长度的第二把刀本身在 textSplit.nails.node.test.js 里钉。

test('nail: ⭐ 框选的语种各成一段，每段带自己那一个 text_lang（没框的那一段仍带语言栏的值）', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  const res = await generateService({
    body: body({
      // 码点：你0 好1 世2 界3 h4 e5 l6 l7 o8。框住 你好（zh）与 hello（ja），中间那两个留白。
      text: '你好世界hello',
      max_chars: 100,
      text_lang: 'all_zh',
      lang_overrides: { '@0': 'zh', '@1': 'zh', '@4': 'ja', '@5': 'ja', '@6': 'ja', '@7': 'ja', '@8': 'ja' },
    }),
  })
  assert.deepEqual(calls.generateOneSegment.map((c) => c.text), ['你好', '世界', 'hello'])
  assert.deepEqual(calls.generateOneSegment.map((c) => c.cfg.text_lang), ['zh', 'all_zh', 'ja'])
  // 段序列是扁平的一条：拼接仍然只有一次，段间空隙仍然是那一个 silence_ms 管的。
  assert.equal(calls.concat.length, 1)
  assert.equal(calls.concat[0].files.length, 3)
  // 返回值里也带得回来：界面要能说「这一段发出去时带的是哪个语种」。
  assert.deepEqual(res.segments.map((s) => s.text_lang), ['zh', 'all_zh', 'ja'])
})

test('nail: ⭐ 平台不换算：族里那个写法逐字进段，取值词表不在这条链路上', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({
    body: body({
      text: '你好世界', max_chars: 100, text_lang: 'all_zh',
      lang_overrides: { '@0': 'zh-CN', '@1': 'zh-CN', '@2': '全部中文', '@3': '全部中文' },
    }),
  })
  assert.deepEqual(calls.generateOneSegment.map((c) => c.cfg.text_lang), ['zh-CN', '全部中文'])
})

test('nail: 「不指定」那个记号作为一族的取值时，段带的就是那个记号（删键是 payload.js 那一层的事）', async () => {
  const { NO_SET_LANG } = require('../engines/payload')
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  // 同一次合成里：中文那段带 zh，另一段整个不发那个键。这正是第 1 刀那条「必须能按段带」。
  await generateService({
    body: body({
      text: '你好世界', max_chars: 100, text_lang: 'zh',
      lang_overrides: { '@2': NO_SET_LANG, '@3': NO_SET_LANG },
    }),
  })
  assert.deepEqual(calls.generateOneSegment.map((c) => c.cfg.text_lang), ['zh', NO_SET_LANG])
})

test('nail: 每段的 lang_overrides 仍然换算成段内坐标（第一次切段不改第二套坐标）', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({
    body: body({
      text: '你好世界', max_chars: 100, text_lang: 'all_zh',
      lang_overrides: { '@0': 'zh', '@1': 'zh', '@2': 'ja', '@3': 'ja' },
    }),
  })
  assert.deepEqual(calls.generateOneSegment[0].cfg.lang_overrides, { '@0': 'zh', '@1': 'zh' })
  assert.deepEqual(calls.generateOneSegment[1].cfg.lang_overrides, { '@0': 'ja', '@1': 'ja' },
    '整段上的绝对 @N 直接留给引擎的话，后一段会重新套上前一段的位置')
})

test('nail: 恰好一族时整条链路逐字节照今天走：短文本仍是一次整段请求，语种仍是语言栏那个值', async () => {
  // 整篇框成同一个写法也是恰好一族：那没有「语种换写」要表达，引擎自己的混说不被抢。
  for (const overrides of [undefined, { '@0': 'ja', '@1': 'ja' }]) {
    const { ctx, calls } = makeCtx()
    const { generateService } = createSynthesisService(ctx)
    const res = await generateService({
      body: body({ text: '你好', max_chars: 100, text_lang: 'all_zh', lang_overrides: overrides }),
    })
    assert.equal(calls.generateOneSegment.length, 1, JSON.stringify(overrides))
    assert.equal(calls.generateOneSegment[0].text, '你好')
    assert.equal(calls.generateOneSegment[0].cfg.text_lang, 'all_zh', '恰好一族时不许把语种换成框选的那个写法')
    assert.equal(res.split, false)
    assert.equal('lang_runs' in calls.meta[0].meta, false, '没折出多族就不许多一个 meta 键')
  }
})

test('nail: ⭐ 族数大于一时整段那一支让路，连 split=false 与 engine_batch 一起让', async () => {
  // 短路条件今天读的是「文本短于 softLimit」：短而混说的一篇照那一支走就没有第一次切段，
  // 框选会静默失效（症状是改了语种而声音没变）。三条短路都排在混说后面。
  for (const extra of [{}, { split: false }, { engine_batch: true }]) {
    const { ctx, calls } = makeCtx()
    const { generateService } = createSynthesisService(ctx)
    const res = await generateService({
      body: body({
        text: '你好世界', max_chars: 100, text_lang: 'all_zh',
        lang_overrides: { '@0': 'zh', '@1': 'zh', '@2': 'ja', '@3': 'ja' }, ...extra,
      }),
    })
    assert.equal(calls.generateOneSegment.length, 2, JSON.stringify(extra))
    assert.deepEqual(calls.generateOneSegment.map((c) => c.cfg.text_lang), ['zh', 'ja'], JSON.stringify(extra))
    assert.equal(res.split, true, JSON.stringify(extra))
  }
})

test('nail: 第二次切段的输入是每个语种段，产物汇成一条扁平段序列（边界相接、拼起来等于原文）', async () => {
  const seen = []
  const { ctx, calls } = makeCtx({
    splitJapaneseText: (text, opts) => {
      seen.push(text)
      const out = []
      for (let i = 0; i < text.length; i += opts.softLimit) out.push(text.slice(i, i + opts.softLimit))
      return out
    },
  })
  const text = '甲'.repeat(12) + '乙'.repeat(3)
  const overrides = {}
  Array.from(text).forEach((_, i) => { overrides[`@${i}`] = i < 12 ? 'zh' : 'ja' })
  const { generateService } = createSynthesisService(ctx)
  const res = await generateService({
    body: body({ text, max_chars: 10, text_lang: 'all_zh', lang_overrides: overrides }),
  })
  assert.deepEqual(seen, [text.slice(0, 12), text.slice(12)], '第二把刀要按族下，整篇一刀会把语种边界切掉')
  assert.deepEqual(calls.generateOneSegment.map((c) => c.text), ['甲'.repeat(10), '甲甲', '乙乙乙'])
  assert.deepEqual(calls.generateOneSegment.map((c) => c.cfg.text_lang), ['zh', 'zh', 'ja'])
  assert.deepEqual(res.segments.map((s) => s.source_start), [0, 10, 12])
  assert.equal(res.segments.map((s) => s.text).join(''), text)
  // 三次投递，一次拼接：段数涨了，但汇成的仍然是一条序列交给现成的那一步。
  assert.equal(calls.concat.length, 1)
  assert.equal(calls.concat[0].files.length, 3)
})

test('nail: 接上真分段器（不用夹具）：语种边界与句子边界同时在场时仍是一条序列、逐段带语种', async () => {
  const { splitJapaneseText } = require('../server/text')
  const { ctx, calls } = makeCtx({ splitJapaneseText })
  const { generateService } = createSynthesisService(ctx)
  const res = await generateService({
    body: body({
      // 标点框进哪一族就属于哪一族：折族并掉的只有整族都是空白或标点的那种，而这里两个标点
      // 都框在族里，跟着那一个字一起发出去。
      text: '你好。世界！', max_chars: 10, text_lang: 'all_zh',
      lang_overrides: { '@0': 'zh', '@1': 'zh', '@2': 'zh', '@3': 'ja', '@4': 'ja', '@5': 'ja' },
    }),
  })
  assert.deepEqual(calls.generateOneSegment.map((c) => c.text), ['你好。', '世界！'])
  assert.deepEqual(calls.generateOneSegment.map((c) => c.cfg.text_lang), ['zh', 'ja'])
  assert.equal(res.segments.map((s) => s.text).join(''), '你好。世界！')
  assert.equal(calls.concat.length, 1)
})

test('nail: ⭐⭐ 段上那个语种真的走到请求体：每段各拼一次 payload（名片 maps 说键叫什么）', async () => {
  // 上面那些用例断言的是 cfg；这一条把真出口接上，否则「段带了语种」与「引擎收到语种」
  // 是两件事，而这一刀要的正是后者。假的只有投递那一步，拼请求体用的是真的 buildTtsPayload。
  const { createSynthesisModule } = require('../server/synthesis')
  const synthesis = createSynthesisModule({})
  const { NO_SET_LANG } = require('../engines/payload')
  const fakeProfile = {
    id: 'fake-engine', label: 'Fake', base_url: 'http://127.0.0.1:9999', timeout_ms: 5000, max_chars: 200,
    maps: { text: 'txt', text_lang: 'lang', reference_audio: 'ref', reference_text: 'ref_text', reference_lang: 'ref_lang' },
    payload_keys: [], defaults: {}, pron: null,
  }
  const seen = []
  const { ctx } = makeCtx({
    generateOneSegment: async (text, cfg) => {
      seen.push(synthesis.buildTtsPayload(text, cfg, fakeProfile))
      return makeWav(8000)
    },
  })
  const { generateService } = createSynthesisService(ctx)
  await generateService({
    body: body({
      text: '你好世界', max_chars: 100, text_lang: 'all_zh',
      lang_overrides: { '@0': 'zh', '@1': 'zh', '@2': NO_SET_LANG, '@3': NO_SET_LANG },
    }),
  })
  assert.deepEqual(seen.map((p) => p.txt), ['你好', '世界'])
  assert.equal(seen[0].lang, 'zh', '族写法要逐字进请求体，平台不换算')
  assert.ok(!('lang' in seen[1]), '那一段选的是「不指定」：那个键整个不许出现，而不是带一个空值')
})

test('nail: 留痕 meta.lang_runs 记的是族边界与语种，只在大于一族时写', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await generateService({
    body: body({
      text: '你好世界', max_chars: 100, text_lang: 'all_zh',
      lang_overrides: { '@0': 'zh', '@1': 'zh', '@2': 'ja', '@3': 'ja' },
    }),
  })
  assert.deepEqual(calls.meta[0].meta.lang_runs, [
    { start: 0, end: 2, lang: 'zh' },
    { start: 2, end: 4, lang: 'ja' },
  ])
  // metaBase 那一份全局语种不动：它说的是请求语言栏带的值，不是每段带出去的值。
  assert.equal(calls.meta[0].meta.lang, 'all_zh')
})

// 整段音素那条入口：给了串而名片没有落点，必须当场拒，不能让它走到「上游把未知参数
// 静默丢掉」那条路上 —— 那种症状是「改了读音而声音没变」，查不出来。
// 反选一台没有 phonemes 槽位的引擎，别写死牌子：本机装了哪台都能跑。
const ENGINE_WITHOUT_PHONEMES = (() => {
  const { listEngines } = require('../engines/registry')
  const { resolveEngineProfile } = require('../engines/profile')
  for (const m of listEngines()) {
    let p = null
    try { p = resolveEngineProfile(m.id) } catch (_) { continue }
    if (!(p.call && p.call.bind && p.call.bind.phonemes)) return m.id
  }
  throw new Error('这些用例需要盘上至少一台没有 call.bind.phonemes 的引擎')
})()

test('nail: 带整段音素而名片没有 call.bind.phonemes ⇒ 400，且没有调用过引擎', async () => {
  const { ctx, calls } = makeCtx()
  const { generateService } = createSynthesisService(ctx)
  await assert.rejects(
    () => generateService({ body: body({ engine_id: ENGINE_WITHOUT_PHONEMES, phonemes: 'həˈloʊ' }) }),
    (e) => e.status === 400 && e.extra && e.extra.code === 'PHONEMES_NO_LANDING')
  assert.equal(calls.generateOneSegment.length, 0, '拒在平台这一层，不该走到引擎')
})
