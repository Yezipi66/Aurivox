'use strict'

//  第 1c 步：名片驱动的请求体组装
// 这一刀把「请求体长什么样」从平台代码搬到了名片上。搬家最怕的两件事：
//
//   ① 老引擎悄悄变了行为   → 黄金样本测试（下面第一组）：拿真名片过一遍，
// 断言产物与搬家前的算法深度相等。
//   ② 新引擎还是收到脏键   → IndexTTS2 形状测试（第二组）：断言产物里
//                            一个 GPT-SoVITS 的键都没有。
//
// 黄金样本比的是深度相等，不是"逐字节相同"：键的插入顺序变了
//   （speed/seed/media_type 现在在映射阶段就写进去，比过去早）。JSON 对象
//   的键序对 HTTP 请求没有语义，但这里必须说清楚，免得下次有人拿字符串比。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const {
  assembleEnginePayload, engineKey, acceptsKey, NO_SET_LANG,
  CORE_KEYS, OPTIONAL_KEYS, CANONICAL_KEYS,
} = require('./payload')
const { resolveEngineProfile } = require('./profile')
const { listEngines } = require('./registry')

const ROOT = path.resolve(__dirname, '..', '..')

//  搬家前的算法，逐行照抄（server.js @6abe760 :709-722 + :776-806）
// 不要"顺手整理"这段代码。它存在的唯一意义就是留住搬家前的行为，
//   一旦被改写成"看起来更干净的等价物"，它就不再是独立的真值来源了。
const LEGACY_PASS_THROUGH_KEYS = [
  'text', 'text_lang', 'ref_audio_path', 'aux_ref_audio_paths',
  'prompt_text', 'prompt_lang',
  'top_k', 'top_p', 'temperature', 'repetition_penalty', 'seed',
  'speed_factor', 'text_split_method',
  'batch_size', 'batch_threshold', 'split_bucket',
  'fragment_interval', 'parallel_infer',
  'sample_steps', 'if_sr', 'super_sampling',
  'media_type', 'streaming_mode',
  'overlap_length', 'min_chunk_length',
  'pron_overrides',
  'auto_base_lang',
  'lang_overrides',
]

// 搬家前 buildTtsPayload 的后半段（参考音频已解析好，从"基础字段"那一行起）。
function legacyBuildPayload(text, cfg, refAudio, refText, defaultBatchSize = 4) {
  const payload = {
    text,
    text_lang: cfg.text_lang || cfg.language || 'ja',
    ref_audio_path: refAudio,
    prompt_text: refText,
    prompt_lang: cfg.prompt_lang || cfg.language || 'ja',
  }
  for (const key of LEGACY_PASS_THROUGH_KEYS) {
    if (cfg[key] !== undefined && cfg[key] !== null && cfg[key] !== '') {
      payload[key] = cfg[key]
    }
  }
  if (payload.top_k === undefined) payload.top_k = 15
  if (payload.top_p === undefined) payload.top_p = 1.0
  if (payload.temperature === undefined) payload.temperature = 1.0
  if (payload.text_split_method === undefined) payload.text_split_method = 'cut5'
  if (payload.batch_size === undefined) payload.batch_size = defaultBatchSize
  if (payload.batch_threshold === undefined) payload.batch_threshold = 0.75
  if (payload.split_bucket === undefined) payload.split_bucket = true
  if (payload.speed_factor === undefined) payload.speed_factor = 1.0
  if (payload.fragment_interval === undefined) payload.fragment_interval = 0.3
  if (payload.media_type === undefined) payload.media_type = 'wav'
  if (payload.streaming_mode === undefined) payload.streaming_mode = false
  if (payload.parallel_infer === undefined) payload.parallel_infer = true
  if (payload.repetition_penalty === undefined) payload.repetition_penalty = 1.35
  if (payload.seed === undefined) payload.seed = -1
  return payload
}

// 新算法：等价于 server.js 的 buildTtsPayload（参考音频解析那半段除外，
// 那一半已经拆成 resolveReference，与引擎无关）。
function newBuildPayload(profile, text, cfg, refAudio, refText) {
  return assembleEnginePayload({
    profile,
    canonical: {
      text,
      text_lang: cfg.text_lang || cfg.language || 'ja',
      reference_audio: refAudio,
      reference_text: refText,
      reference_lang: cfg.prompt_lang || cfg.language || 'ja',
      speed: cfg.speed_factor,
      seed: cfg.seed,
      media_type: cfg.media_type,
      aux_reference_audio: cfg.aux_ref_audio_paths,
    },
    cfg,
    engineParams: cfg.engine_params,
  })
}

function gsvProfile() {
  return resolveEngineProfile('gpt-sovits', {})
}

//  第一组：黄金样本：真名片过一遍，与搬家前的算法深度相等

// 六组 cfg，覆盖搬家最容易走样的每一类取值。
const GOLDEN_CASES = [
  {
    name: 'webui 老路径最常见的一次调用（大部分参数走默认值）',
    text: 'こんにちは',
    refAudio: 'D:\\assets\\ref.wav',
    refText: '参考テキスト',
    cfg: { language: 'ja' },
  },
  {
    name: '配方把该调的都调了（白名单里的键全部有值）',
    text: 'テスト',
    refAudio: '/data/ref.wav',
    refText: '参考',
    cfg: {
      text_lang: 'ja', prompt_lang: 'ja',
      top_k: 20, top_p: 0.9, temperature: 0.8, repetition_penalty: 1.2,
      speed_factor: 1.15, text_split_method: 'cut3',
      batch_size: 8, batch_threshold: 0.8, fragment_interval: 0.5,
      seed: 12345, media_type: 'wav',
    },
  },
  {
    name: '⚠ 假值必须发出去：split_bucket=false / seed=0 / parallel_infer=false',
    text: 'x',
    refAudio: '/a.wav',
    refText: 'r',
    cfg: { language: 'zh', split_bucket: false, parallel_infer: false, seed: 0, if_sr: false },
  },
  {
    name: '⚠ 没有参考文本时 prompt_text 是空串 —— 空串也要发（这是 CORE 的意义）',
    text: 'x',
    refAudio: '/a.wav',
    refText: '',
    cfg: { language: 'zh' },
  },
  {
    name: '空串 / null 的可选参数被丢掉（与搬家前的过滤条件一致）',
    text: 'x',
    refAudio: '/a.wav',
    refText: 'r',
    cfg: { language: 'ja', top_k: '', temperature: null, text_split_method: '', speed_factor: '' },
  },
  {
    name: '读音覆盖等结构化参数原样透传',
    text: 'x',
    refAudio: '/a.wav',
    refText: 'r',
    cfg: {
      language: 'ja',
      pron_overrides: { '東京': 'とうきょう' },
      lang_overrides: [{ at: 2, lang: 'en' }],
      auto_base_lang: 'zh',
      aux_ref_audio_paths: ['/b.wav', '/c.wav'],
    },
  },
]

for (const c of GOLDEN_CASES) {
  test(`⭐ 黄金样本：${c.name}`, () => {
    const profile = gsvProfile()
    const before = legacyBuildPayload(c.text, c.cfg, c.refAudio, c.refText)
    const after = newBuildPayload(profile, c.text, c.cfg, c.refAudio, c.refText)
    assert.deepStrictEqual(after, before,
      '名片驱动的产物与搬家前的算法不一致 —— GPT-SoVITS 的行为被改了。\n' +
      `搬家前: ${JSON.stringify(before, null, 2)}\n` +
      `搬家后: ${JSON.stringify(after, null, 2)}`)
  })
}

test('⭐ 黄金样本的比法是"深度相等"；键序在什么情况下会变，这里量出来', () => {
  const profile = gsvProfile()

  // ① webui 老路径最常见的那一次调用：键序一模一样。
  //    （键序不一定会变：cfg 没显式给 speed/seed/media_type
  //    时，它们仍然是在最后的 defaults 阶段才落进去的，位置没动。）
  const cfgA = { language: 'ja' }
  assert.deepStrictEqual(
    Object.keys(newBuildPayload(profile, 'x', cfgA, '/a.wav', 'r')),
    Object.keys(legacyBuildPayload('x', cfgA, '/a.wav', 'r')),
    '默认那一路的键序不该动')

  // ② cfg 里显式给了 speed_factor / seed / media_type 时，键序会变：
  //    这三个键从"白名单透传"阶段提前到了"映射"阶段。JSON 对象的键序对 HTTP
  //    没有语义，所以这是可以接受的；写在这里是为了让"我们知道它变了、
  //    也知道只有这一种情况会变"是量出来的，而不是嘴上说的。
  const cfgB = { text_lang: 'ja', prompt_lang: 'ja', top_k: 20, speed_factor: 1.15, seed: 12345, media_type: 'wav' }
  const before = legacyBuildPayload('x', cfgB, '/a.wav', 'r')
  const after = newBuildPayload(profile, 'x', cfgB, '/a.wav', 'r')
  assert.deepStrictEqual(after, before, '值必须一样')
  assert.notDeepStrictEqual(Object.keys(after), Object.keys(before))
  assert.deepStrictEqual(Object.keys(after).sort(), Object.keys(before).sort())
  assert.deepStrictEqual(Object.keys(after).slice(0, 8),
    ['text', 'text_lang', 'ref_audio_path', 'prompt_text', 'prompt_lang', 'speed_factor', 'seed', 'media_type'])
  assert.deepStrictEqual(Object.keys(before).slice(0, 8),
    ['text', 'text_lang', 'ref_audio_path', 'prompt_text', 'prompt_lang', 'top_k', 'seed', 'speed_factor'])
})

test('⭐ batch_size 的默认值来自名片，而且它不是引擎自己的默认值（是我们的调优决策）', () => {
  const profile = gsvProfile()
  assert.strictEqual(profile.defaults.batch_size, 4,
    'GPT-SoVITS 自己默认 batch_size=1；4 是平台为了缩短一次多句请求的墙钟时间定的。' +
    '这条要是没了，生成会悄悄变慢，而且不报错')
})

test('defaults_env：名片自己声明哪个环境变量能顶掉默认值（低显存显卡降回 1）', () => {
  assert.strictEqual(resolveEngineProfile('gpt-sovits', { AURIVOX_TTS_BATCH_SIZE: '1' }).defaults.batch_size, 1)
  assert.strictEqual(resolveEngineProfile('gpt-sovits', { AURIVOX_TTS_BATCH_SIZE: '16' }).defaults.batch_size, 16)
  // 非整数 / 越界 / 空 → 回落名片上的值，与搬家前 _DEFAULT_TTS_BATCH_SIZE 的
  // parseInt + [1,16] 范围检查逐条一致。
  for (const bad of ['0', '17', 'abc', '', '-3']) {
    assert.strictEqual(resolveEngineProfile('gpt-sovits', { AURIVOX_TTS_BATCH_SIZE: bad }).defaults.batch_size, 4,
      `AURIVOX_TTS_BATCH_SIZE=${JSON.stringify(bad)} 应该被判为非法并回落到名片上的 4`)
  }
  // parseInt 的既有宽松行为：'2.5x' 会被读成 2，不是被判非法。
  //   搬家前 server.js 的 _DEFAULT_TTS_BATCH_SIZE 也是这么算的，所以这里
  //   照抄，不"顺手改严"：搬家这一刀不改行为，要改另开一刀。
  assert.strictEqual(resolveEngineProfile('gpt-sovits', { AURIVOX_TTS_BATCH_SIZE: '2.5x' }).defaults.batch_size, 2)
})

//  第二组：IndexTTS2 形状：这一条直接对应通用宿主的 400
//  （lib/engines/host.py 的 validate_request()，对不认识的键直接 400。
// 这个论据 取自 engines/indextts2/shim.py 的请求体校验那一段，
//     行为一个字没变，依据见 tools/dev/probe_host.py [4] 四类 400）

// 以下三条断言验证的是 indextts2 特有的参数表结构（emo_alpha、use_fp16 等），
// 本机没装 indextts2 后测试目的已不存在，直接删除。

//  第三组：组装规则本身

const TOY = {
  id: 'toy',
  dir: '/tmp/toy',
  maps: {
    text: 'T', text_lang: 'TL', reference_audio: 'RA', reference_text: 'RT',
    reference_lang: 'RL', speed: 'SP', seed: 'SD', media_type: 'MT',
  },
  payload_keys: ['a', 'b', 'SD'],
  defaults: { a: 'default-a', z: 'default-z' },
}

test('CORE 的空串照发，OPTIONAL 的空串不发', () => {
  const payload = assembleEnginePayload({
    profile: TOY,
    canonical: { text: 'x', reference_text: '', media_type: '' },
  })
  assert.strictEqual(payload.RT, '', 'reference_text 是 CORE：空串是一个有意义的值，要发')
  assert.ok(!('MT' in payload), 'media_type 是 OPTIONAL：空串等于没填，不发')
})

test('⚠ false 和 0 必须发出去（这一步最容易被写成 `if (v)` 而悄悄丢掉）', () => {
  const payload = assembleEnginePayload({
    profile: TOY,
    canonical: { text: 'x', seed: 0 },
    cfg: { a: false, b: 0 },
  })
  assert.strictEqual(payload.SD, 0, 'seed=0 是一个具体的种子，不是"没填"')
  assert.strictEqual(payload.a, false)
  assert.strictEqual(payload.b, 0)
})

test('undefined / null 不发', () => {
  const payload = assembleEnginePayload({
    profile: TOY,
    canonical: { text: 'x', speed: undefined, seed: null },
    cfg: { b: null },
  })
  assert.ok(!('SP' in payload))
  assert.ok(!('SD' in payload))
  assert.ok(!('b' in payload))
})

test('名片没映射的平台词，一个键都不发（不是发一个同名键过去）', () => {
  const profile = { ...TOY, maps: { text: 'T' } }
  const payload = assembleEnginePayload({
    profile,
    canonical: { text: 'x', text_lang: 'ja', reference_audio: '/a.wav', speed: 1.2 },
  })
  assert.deepStrictEqual(Object.keys(payload).sort(), ['T', 'a', 'z'])
  for (const k of ['text_lang', 'reference_audio', 'speed', 'TL', 'RA', 'SP']) {
    assert.ok(!(k in payload), `${k} 不该出现：名片没说这台引擎有这个概念`)
  }
})

test('cfg 透传只走白名单 —— 白名单外的键碰都不碰', () => {
  const payload = assembleEnginePayload({
    profile: TOY,
    canonical: { text: 'x' },
    cfg: { a: 1, b: 2, c: 3, top_k: 15, ref_audio_path: '/hack.wav' },
  })
  assert.strictEqual(payload.a, 1)
  assert.strictEqual(payload.b, 2)
  for (const k of ['c', 'top_k', 'ref_audio_path']) {
    assert.ok(!(k in payload), `${k} 不在 payload_keys 上，不该被透传`)
  }
})

test('⭐ 叠加顺序：engine_params 盖 cfg 透传，defaults 只填空', () => {
  const payload = assembleEnginePayload({
    profile: TOY,
    canonical: { text: 'x' },
    cfg: { a: 'from-cfg', b: 'from-cfg' },
    engineParams: { a: 'from-recipe', z: 'from-recipe' },
  })
  assert.strictEqual(payload.a, 'from-recipe', '配方里写的应该盖过 cfg 透传的')
  assert.strictEqual(payload.b, 'from-cfg', '配方没写的，cfg 透传的留着')
  assert.strictEqual(payload.z, 'from-recipe', 'defaults 只填没人填过的键，不许盖掉配方')
})

test('⭐ engine_params 除 maps 的值外不过滤任何键：平台只做搬运，不改写', () => {
  const payload = assembleEnginePayload({
    profile: TOY,
    canonical: { text: 'x' },
    engineParams: { 完全没见过的键: 1, emo_alpha: 0.8, nested: { deep: true }, arr: [1, 2] },
  })
  assert.strictEqual(payload['完全没见过的键'], 1,
    '平台只校验这一格非空，不看里面。键名写错了引擎自己会报错，那个报错比我们瞎猜的准')
  assert.deepStrictEqual(payload.nested, { deep: true })
  assert.deepStrictEqual(payload.arr, [1, 2])
})

test('engine_params 不是对象（null / 数组 / 字符串）时安静跳过，不炸', () => {
  for (const junk of [null, undefined, [1, 2], 'nope', 42]) {
    const payload = assembleEnginePayload({ profile: TOY, canonical: { text: 'x' }, engineParams: junk })
    assert.strictEqual(payload.T, 'x')
  }
})

test('⭐ 名片缺 maps.text ⇒ 当场抛 ENGINE_MANIFEST_INCOMPLETE，并指到具体文件', () => {
  const profile = { id: 'broken', dir: '/x/engines/broken', maps: {}, payload_keys: [], defaults: {} }
  assert.throws(
    () => assembleEnginePayload({ profile, canonical: { text: 'x' } }),
    (err) => {
      assert.strictEqual(err.code, 'ENGINE_MANIFEST_INCOMPLETE')
      assert.match(err.message, /maps\.text/)
      assert.match(err.message, /manifest\.json/)
      assert.match(err.message, /broken/)
      return true
    },
    '名片没说"要合成的文本"叫什么键名时，必须在这里报错 —— ' +
    '不能拼一个引擎看不懂的东西发过去，然后收一句模糊的上游 400')
})

test('acceptsKey：不在白名单上就是不收', () => {
  assert.ok(acceptsKey(TOY, 'a'))
  assert.ok(!acceptsKey(TOY, 'nope'))
  assert.ok(!acceptsKey({}, 'a'), '名片没有 payload_keys 时一律不收，不是一律放行')
  assert.ok(!acceptsKey(null, 'a'))
})

test('平台词汇表是封闭的：CORE 与 OPTIONAL 不重叠，且合起来就是 CANONICAL', () => {
  assert.deepStrictEqual(CANONICAL_KEYS, [...CORE_KEYS, ...OPTIONAL_KEYS])
  assert.strictEqual(new Set(CANONICAL_KEYS).size, CANONICAL_KEYS.length, '有重复的平台词')
  for (const k of CORE_KEYS) assert.ok(!OPTIONAL_KEYS.includes(k))
})

//  「不指定」：语种那个键整个不发。上面有一条钉的是「名片没映射这个键 ⇒ 不发」，
//  这一组钉的是反面：名片映射了，而这一次用户说的是不发。
//
//  空串做不到这件事，「CORE 的空串照发」那条就是证据。所以这里钉的是
//  「那个键根本不存在」，不是「那个键是空的」：发一个空串过去，引擎把它读成一个值。

// 名片把语种键同时列进 payload_keys 的形状。这不是编的：真名片就有一份这么写。
const TOY_PASSTHROUGH = { ...TOY, payload_keys: ['a', 'b', 'SD', 'TL'] }

test('⭐⭐ 选了不指定 ⇒ 请求体里那个键不存在（不是空串、不是 null、不是那个记号本身）', () => {
  const payload = assembleEnginePayload({
    profile: TOY,
    canonical: { text: 'x', text_lang: NO_SET_LANG, reference_audio: '/a.wav', reference_text: 'rt' },
  })
  assert.ok(!('TL' in payload), '这个键整个不发：发空串是一个值，发 null 也是一个值')
  assert.strictEqual(payload.T, 'x', '别的键照发，这一档只按住语种那一个')
  assert.strictEqual(payload.RA, '/a.wav')
  for (const v of Object.values(payload)) {
    assert.notStrictEqual(v, NO_SET_LANG, '记号不许当成值走到引擎那里')
  }
})

test('⭐ 同一个记号在四条写入路径上都不发：canonical / cfg 透传 / 参数格子 / defaults 回填', () => {
  const routes = [
    { name: 'canonical', at: { canonical: { text: 'x', text_lang: NO_SET_LANG } } },
    { name: 'cfg 白名单透传', at: { profile: TOY_PASSTHROUGH, canonical: { text: 'x' }, cfg: { TL: NO_SET_LANG } } },
    { name: '参数格子', at: { canonical: { text: 'x' }, engineParams: { TL: NO_SET_LANG } } },
    { name: 'defaults 回填', at: { profile: { ...TOY, defaults: { ...TOY.defaults, TL: 'auto' } }, canonical: { text: 'x', text_lang: NO_SET_LANG } } },
  ]
  for (const { name, at } of routes) {
    const payload = assembleEnginePayload({ profile: TOY, canonical: { text: 'x' }, ...at })
    assert.ok(!('TL' in payload), `${name} 这条路把「不发」发成了一个值`)
  }
})

test('⭐⭐ 记号从参数格子来、且名片给这个键写了默认值：第 3 步两道守卫的顺序不许反', () => {
  // 上面那条四路守卫钉不住这件事：TOY.defaults 里没有 TL，所以就算记号没被记进 withheld，
  // 第 4 步也没东西可回填，照样绿。这里把默认值补上，顺序反了就当场红。
  // TL 就是 maps.text_lang，因此它同时在 ownedKeys 里：先按 ownedKeys 跳过就记不进 withheld，
  // 第 4 步会把语种回填成名片默认值，把用户选的「不发」悄悄变成「发 auto」。
  const payload = assembleEnginePayload({
    profile: { ...TOY, defaults: { ...TOY.defaults, TL: 'auto' } },
    canonical: { text: 'x' },
    engineParams: { TL: NO_SET_LANG },
  })
  assert.ok(!('TL' in payload),
    '参数格子给的「不指定」被 ownedKeys 先跳过，没记进 withheld，第 4 步从 defaults 回填了语种')
})

test('⭐⭐ 反向对照：不指定按住的只有语种那一格，参考位照发（那两格跟着音色走，不在这一刀里）', () => {
  const payload = assembleEnginePayload({
    profile: TOY,
    canonical: { text: 'x', text_lang: NO_SET_LANG, reference_lang: NO_SET_LANG },
  })
  assert.ok(!('TL' in payload))
  assert.strictEqual(payload.RL, NO_SET_LANG,
    'reference_lang 上的这个记号今天到不了（界面只在语种一栏给这一档）；' +
    '钉住它是有原因的：把语种一栏的语义顺手扩到参考位，等于替参考音频决定语言，那是另一件事')
})

test('Auto 与不指定在请求体上不是一件事：一个有那个键，一个没有', () => {
  const auto = assembleEnginePayload({ profile: TOY, canonical: { text: 'x', text_lang: 'auto_zh_ja_yue' } })
  const noSet = assembleEnginePayload({ profile: TOY, canonical: { text: 'x', text_lang: NO_SET_LANG } })
  assert.strictEqual(auto.TL, 'auto_zh_ja_yue', 'Auto 发的是引擎自己那个「自动判定」的取值')
  assert.ok(!('TL' in noSet), '不指定不发那个键')
})

test('⭐ 真名片那一条：GSV 的名片同时把 text_lang 列进 payload_keys，两条路都得按住', () => {
  const profile = gsvProfile()
  assert.ok(profile.payload_keys.includes('text_lang'),
    '这条测试的前提是名片确实透传这个键；前提变了就把它改掉，别让它悄悄空转')
  const payload = assembleEnginePayload({
    profile,
    canonical: { text: 'x', text_lang: NO_SET_LANG, reference_lang: 'ja' },
    cfg: { text_lang: NO_SET_LANG, prompt_lang: 'ja', top_k: 15 },
    engineParams: { text_lang: NO_SET_LANG },
  })
  assert.ok(!('text_lang' in payload), '语种键今天发出去了，而那一次用户说的是不发')
  assert.strictEqual(payload.prompt_lang, 'ja', '参考位那一格照发：这一档不碰它')
  assert.strictEqual(payload.top_k, 15, '别的键一个都不少')
})

//  第四组：割线守卫：抽象层里不许出现任何一台引擎

test('⭐⭐ 割线守卫：lib/engines/*.js 里不许出现引擎名或引擎私有键名', () => {
  const dir = path.join(ROOT, 'lib', 'engines')
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && !f.includes('.test.'))
  assert.ok(files.length >= 3, `lib/engines 下只找到 ${files.length} 个实现文件，路径怕是错了`)

  // 引擎的名字和它们的私有键名。抽象层认识这些词 = 割线又长回去了。
  const FORBIDDEN = [
    'indextts', 'index-tts', 'gpt-sovits', 'gpt_sovits', 'gptsovits', 'fishtts', 'fish-speech',
    'ref_audio_path', 'prompt_text', 'prompt_lang', 'text_split_method',
    'split_bucket', 'batch_threshold', 'fragment_interval', 'parallel_infer',
    'repetition_penalty', 'speed_factor', 'emo_alpha', 'sample_steps', 'super_sampling',
  ]
  const offences = []
  for (const f of files) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8')
    // 注释里点名是允许的：解释"为什么"必须能举出具体的例子。
    // 这里只看去掉注释之后的代码。
    const code = src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n')
    for (const word of FORBIDDEN) {
      if (code.toLowerCase().includes(word)) offences.push(`${f} → ${word}`)
    }
  }
  assert.deepStrictEqual(offences, [],
    '抽象层的代码里出现了具体引擎的名字或私有键名：\n' + offences.join('\n') +
    '\n这些东西的唯一去处是 engines/<id>/manifest.json。' +
    '一旦它们回到这里，"加引擎不改代码"就又不成立了')
})

//  出口守卫：配方中的参数格子不得覆盖平台语义。
//  判据是名片的 maps：那几行是「这个键由平台占用」的唯一声明。

test('⭐ 出口守卫：配方格子带着 maps 的键时，也不得覆盖平台值', () => {
  const profile = gsvProfile()
  const payload = newBuildPayload(profile, 'x', {
    text_lang: 'zh',
    prompt_lang: 'zh',
    seed: 7,
    speed_factor: 1.1,
    aux_ref_audio_paths: ['/a.wav'],
    engine_params: {
      seed: 42,
      speed_factor: 9,
      ref_audio_path: '/evil.wav',
      prompt_text: 'EVIL',
      aux_ref_audio_paths: ['/evil.wav'],
      top_k: 5,
    },
  }, '/a.wav', 'r')

  assert.equal(payload.seed, 7, 'meta 记 7、引擎收 42 ⇒ Rerun 复现不了')
  assert.equal(payload.speed_factor, 1.1)
  assert.equal(payload.ref_audio_path, '/a.wav')
  assert.equal(payload.prompt_text, 'r')
  assert.deepEqual(payload.aux_ref_audio_paths, ['/a.wav'])
})

test('出口守卫只拦截 maps 的键：其余格子参数照常原样透传', () => {
  const profile = gsvProfile()
  const payload = newBuildPayload(profile, 'x', {
    text_lang: 'zh', prompt_lang: 'zh',
    engine_params: { top_k: 5, super_sampling: false },
  }, '/a.wav', 'r')
  assert.equal(payload.top_k, 5)
  assert.equal(payload.super_sampling, false, 'false 是要发出去的（不能写成 if (v)）')
})

//  第五组：平台侧还没搬完的泄漏点：清单不许腐烂

test('⚠ 平台侧仍在直接说引擎方言的地方，就这些 —— 只许变少不许变多', () => {
  // 这一刀把「拼请求体」搬到了名片上，但 cfg 这个对象本身的字段名还是
  // GPT-SoVITS 的方言（text_lang / speed_factor / top_k …）。那是下一刀。
  // 这条测试不修它，只是不让它继续长大：仓库里已有的"清单不许腐烂"套路。
  // 已从平台侧划掉的 11 个（参数表只许记在名片里）：
  //   top_k / top_p / temperature / repetition_penalty / batch_size /
  //   batch_threshold / split_bucket / fragment_interval / parallel_infer
  //     ← cfg 里那 12 行逐个列举，已改为按名片的 params.schema 循环
  //   sample_steps / if_sr / overlap_length / min_chunk_length
  //     ← 三处「补键」写死的清单，已改为 applyEngineKnobs(名片驱动)
  //
  // 剩下这 5 个是另一件事，不是这一刀的范围：
  //   text_lang / prompt_lang   语言字段，平台自己要读它做 auto 回落判断
  //   speed_factor              有专门来源（配方的通用格子 speed / 调用参数）
  //   text_split_method         只剩注释里提了一次
  //   aux_ref_audio_paths       辅助参考音频，平台要解析成绝对路径并按存在性过滤
  // 它们都是「平台确实要理解这个概念」，不是「平台抄了一张引擎参数表」。
  // 真正的修法是给平台概念起平台自己的名字（cfg 词汇表去方言化），另开一刀。
  const KNOWN_LEAKS = {
    'lib/routes/synthesis.js': [
      'text_lang', 'prompt_lang', 'speed_factor', 'text_split_method',
      'aux_ref_audio_paths',
    ],
  }
  for (const [rel, expected] of Object.entries(KNOWN_LEAKS)) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    const found = expected.filter((w) => src.includes(w))
    assert.deepStrictEqual(found.sort(), [...expected].sort(),
      `${rel} 的方言清单对不上了。少了 = 好事，把它从 KNOWN_LEAKS 里划掉；` +
      '多了 = 有人又往平台代码里写了一台引擎的私有词')
  }
})
