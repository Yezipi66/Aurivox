// 配方存取这条路，用一台假引擎走一遍。
//
// 要守的那句话（用户能观察到的）：
//   「存一个配方，关掉，再打开：每一格都还在原来的值上。」
// 不管是哪台引擎。
//
// 这条路断得无声：存进去了，打开时读不回来，
// 界面上不报错，参数悄悄变回默认值。原因是这个模块当年把 GPT-SoVITS 的
// 二十来个参数名写死在了一行里。

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { recipeToGenerateParams, recipeParamBag, recipePath, recipeWeightPreview,
         recipeWeightsOf, recipeWeightFields } from './recipes.js'

// 一台假引擎。参数名故意跟盘上任何一台都不重合：只要这些值能原样往返，
// 就说明这个模块真的不认识键名。
const FAKE = 'silent-fake'
const FAKE_PARAMS = {
  wobble: 0.42,
  flavour: 'umami',
  goose_count: 7,
  upside_down: true,
}

// 假名片的三个模型位，位名同样跟盘上任何一台都不重合。
// 第三个位没有 param：它在开进程那一刻才载入，只能走平台那个键，不能塞进某个参数名。
const FAKE_SLOTS = [
  { name: 'acoustic', label: 'Acoustic', param: 'acoustic_file', applies_at: 'call' },
  { name: 'vocoder', label: 'Vocoder', param: 'vocoder_file', applies_at: 'call' },
  { name: 'codec', label: 'Codec', param: null, applies_at: 'launch' },
]

function v4Recipe(extra = {}) {
  return {
    id: 'fake/calm',
    role: 'fake',
    name: 'calm',
    schema_version: 4,
    engine_id: FAKE,
    language: 'zh',
    reference_audio: { base: 'asset', path: 'fake/ref.wav' },
    reference_text: '参考文本',
    params: { seed: 1234 },
    engine_params: { [FAKE]: { ...FAKE_PARAMS } },
    gpt_ckpt: '',
    sovits_pth: '',
    ...extra,
  }
}

test('存进去的参数，打开配方时一个不少地回来', () => {
  const out = recipeToGenerateParams(v4Recipe(), '正文', FAKE, FAKE_SLOTS)
  for (const [k, v] of Object.entries(FAKE_PARAMS)) {
    assert.equal(out[k], v, `${k} 没有回来，用户会看到这一格变回默认值，且没有任何提示`)
  }
})

test('平台自己的通用键也回来（seed 存在 params 里，不在引擎格子里）', () => {
  const out = recipeToGenerateParams(v4Recipe(), '正文', FAKE, FAKE_SLOTS)
  assert.equal(out.seed, 1234)
})

test('引擎格子压过 params，同一个键两边都有时以引擎格子为准', () => {
  // 后端为兼容仍会往 params 里写一份。两份漂了的时候，权威是引擎格子。
  const r = v4Recipe({ params: { seed: 1234, wobble: 999 } })
  assert.equal(recipeToGenerateParams(r, '', FAKE, FAKE_SLOTS).wobble, 0.42)
})

test('没说是哪台引擎时，退到配方自己记的那台', () => {
  const out = recipeToGenerateParams(v4Recipe(), '', '', FAKE_SLOTS)
  assert.equal(out.wobble, 0.42)
})

test('引擎未知时后端收进的 _unassigned 占位格，也读得回来', () => {
  // recipeStore 在 engine_id 为空时把参数收进 "_unassigned"。那批值不能丢。
  const r = v4Recipe({ engine_id: '', engine_params: { _unassigned: { ...FAKE_PARAMS } } })
  assert.equal(recipeToGenerateParams(r, '', FAKE, FAKE_SLOTS).goose_count, 7)
})

test('v3 老配方（根本没有 engine_params）仍然读得回来', () => {
  const r = {
    id: 'x/y', role: 'x', schema_version: 3, language: 'ja',
    reference_audio: 'assets/x/ref.wav',
    params: { top_k: 20, temperature: 0.8, speed: 1.2, seed: -1 },
  }
  const out = recipeToGenerateParams(r, '', FAKE, FAKE_SLOTS)
  assert.equal(out.top_k, 20)
  assert.equal(out.temperature, 0.8)
  // v3 存的是平台通用的 speed；老引擎界面上那一格叫 speed_factor。
  assert.equal(out.speed_factor, 1.2, 'v3 配方的语速丢了')
})

test('新配方里引擎自己的语速键不会被兼容那一条盖掉', () => {
  const r = v4Recipe({ engine_params: { [FAKE]: { speed: 9, speed_factor: 1.5 } } })
  assert.equal(recipeToGenerateParams(r, '', FAKE, FAKE_SLOTS).speed_factor, 1.5)
})

test('平台自己那几样：路径要解析，缺省要给空容器不能给 undefined', () => {
  const out = recipeToGenerateParams(v4Recipe(), '正文', FAKE, FAKE_SLOTS)
  assert.equal(out.ref_audio, 'assets/fake/ref.wav')
  assert.equal(out.reference_text, '参考文本')
  assert.equal(out.text_lang, 'zh')
  assert.equal(out.voice, 'fake')
  assert.equal(out.text, '正文')
  assert.deepEqual(out.aux_ref_audio_paths, [])
  assert.deepEqual(out.pron_overrides, {})
  assert.deepEqual(out.lang_overrides, {})
  assert.deepEqual(out.han_readings, {})
})

test('辅助参考音频这一串路径也要解析', () => {
  const r = v4Recipe({
    params: { aux_ref_audio_paths: [{ base: 'asset', path: 'fake/a.wav' }, 'D:/外部/b.wav', null] },
  })
  assert.deepEqual(recipeToGenerateParams(r, '', FAKE, FAKE_SLOTS).aux_ref_audio_paths,
    ['assets/fake/a.wav', 'D:/外部/b.wav'])
})

test('平台自己的键不会被当成引擎参数漏进袋子', () => {
  // 漏进去的后果：它们会被当成引擎参数发给引擎，宽松的静默忽略、严格的 400。
  const r = v4Recipe({ params: { pron_overrides: { 行: 'xing' }, seed: 1 } })
  const out = recipeToGenerateParams(r, '', FAKE, FAKE_SLOTS)
  assert.deepEqual(out.pron_overrides, { 行: 'xing' })
  // 它只能以整形过的那一份出现，不能再有第二份没整形的。
  assert.equal(Object.keys(out).filter(k => k === 'pron_overrides').length, 1)
})

test('空配方 / 缺字段不炸', () => {
  for (const r of [null, undefined, {}, { params: null }, { engine_params: 'nope' }]) {
    const out = recipeToGenerateParams(r, '', FAKE, FAKE_SLOTS)
    assert.equal(typeof out, 'object')
    assert.equal(out.voice, '')
  }
})

test('recipePath 三种形状', () => {
  assert.equal(recipePath({ base: 'asset', path: 'a/b.wav' }), 'assets/a/b.wav')
  assert.equal(recipePath({ base: 'asset', path: 'assets/a/b.wav' }), 'assets/a/b.wav')
  assert.equal(recipePath({ base: 'external', path: 'D:/x.wav' }), 'D:/x.wav')
  assert.equal(recipePath('已经是字符串.wav'), '已经是字符串.wav')
  assert.equal(recipePath(null), '')
  assert.equal(recipePath({ base: 'asset' }), '')
})

test('recipeParamBag 只合并，不加工', () => {
  assert.deepEqual(recipeParamBag(v4Recipe(), FAKE), { seed: 1234, ...FAKE_PARAMS })
})

// ---- 守住「不认识键名」这件事本身 -----------------------------------------

const SRC = readFileSync(fileURLToPath(new URL('./recipes.js', import.meta.url)), 'utf8')
const CODE = SRC.split('\n').filter(l => !l.trim().startsWith('//') && !l.trim().startsWith('*')).join('\n')

test('⛔ 这个模块的代码里不许再出现任何一台引擎的参数名', () => {
  // 这一条就是那个洞的形状：一行写死二十来个 GSV 参数名。
  // speed / speed_factor 是例外，它们是 v3 老配方的兼容那一条，有注释说明。
  const banned = [
    'top_k', 'top_p', 'temperature', 'repetition_penalty', 'text_split_method',
    'sample_steps', 'if_sr', 'batch_size', 'batch_threshold', 'split_bucket',
    'fragment_interval', 'parallel_infer', 'streaming_mode', 'overlap_length',
    'min_chunk_length', 'emo_alpha', 'interval_silence', 'max_text_tokens_per_segment',
  ]
  const found = banned.filter(k => CODE.includes(k))
  assert.deepEqual(found, [], `这些引擎参数名又被写死进来了：${found.join(', ')}`)
})

// 「保存为配方」的预览：按名片的位序列出钉住了的权重，空位不占行。
//   空位若显示成「（无）」，等于对用户说"你没有模型"，而这一位只是没有指定。
test('⭐ 钉住了才列出来，标签用名片上的位标签', () => {
  const p = recipeWeightPreview({ weights: { acoustic: 'a/b/x.ckpt', vocoder: 'a/b/y.pth' } }, FAKE_SLOTS)
  assert.deepEqual(p.rows, [
    { key: 'acoustic', label: 'Acoustic', path: 'a/b/x.ckpt' },
    { key: 'vocoder', label: 'Vocoder', path: 'a/b/y.pth' },
  ])
})

test('⭐ 只钉住一个位 ⇒ 只列一行，⛔ 另外两行不显示成"无"', () => {
  const p = recipeWeightPreview({ weights: { acoustic: 'a/b/x.ckpt', vocoder: '', codec: null } }, FAKE_SLOTS)
  assert.equal(p.rows.length, 1)
  assert.equal(p.rows[0].key, 'acoustic')
})

test('⭐ 一个位都没钉 ⇒ 一行都不列（没有"存不下"这种状态了）', () => {
  assert.deepEqual(recipeWeightPreview({}, FAKE_SLOTS), { rows: [] })
  assert.deepEqual(recipeWeightPreview(null, FAKE_SLOTS), { rows: [] })
  assert.deepEqual(recipeWeightPreview({ weights: {} }, FAKE_SLOTS), { rows: [] })
})

test('位没有 label 时用位名当标签；名片没有位 ⇒ 一行都不列', () => {
  const bare = [{ name: 'acoustic', param: 'acoustic_file', applies_at: 'call' }]
  assert.deepEqual(recipeWeightPreview({ weights: { acoustic: 'x.ckpt' } }, bare).rows,
    [{ key: 'acoustic', label: 'acoustic', path: 'x.ckpt' }])
  assert.deepEqual(recipeWeightPreview({ weights: { acoustic: 'x.ckpt' } }, []), { rows: [] })
})

// ---- 按位名存取权重 -------------------------------------------------------

test('⭐ recipeWeightsOf 按位名读 weights 表，两种受管引用都解析成路径', () => {
  const r = v4Recipe({
    weights: {
      acoustic: { base: 'asset', path: 'fake/models/acoustic/a.ckpt' },
      vocoder: 'D:/外部/v.pth',
      codec: { base: 'external', path: 'D:/外部/c.bin' },
    },
  })
  assert.deepEqual(recipeWeightsOf(r, FAKE_SLOTS), {
    acoustic: 'assets/fake/models/acoustic/a.ckpt',
    vocoder: 'D:/外部/v.pth',
    codec: 'D:/外部/c.bin',
  })
})

test('⛔ weights 表里不属于这张名片的键被忽略，不许落到别的位上', () => {
  const r = v4Recipe({ weights: { acoustic: 'a.ckpt', 不存在的位: 'x.ckpt' } })
  assert.deepEqual(recipeWeightsOf(r, FAKE_SLOTS), { acoustic: 'a.ckpt' })
})

test('⭐ 存量配方（只有那两个字段）按位序落到前两位，第三位保持没有', () => {
  const r = v4Recipe({ gpt_ckpt: { base: 'asset', path: 'fake/a.ckpt' }, sovits_pth: 'D:/外部/b.pth' })
  const sel = recipeWeightsOf(r, FAKE_SLOTS)
  assert.deepEqual(sel, { acoustic: 'assets/fake/a.ckpt', vocoder: 'D:/外部/b.pth' })
  assert.equal(sel.codec, undefined, '第三位没有存量字段可对，不许编一个值出来')
})

test('存量字段只有一位有值 ⇒ 只落一位；名片只有两个位 ⇒ 第三个字段无处可落', () => {
  const r = v4Recipe({ sovits_pth: 'b.pth' })
  assert.deepEqual(recipeWeightsOf(r, FAKE_SLOTS), { vocoder: 'b.pth' })
  assert.deepEqual(recipeWeightsOf(v4Recipe({ gpt_ckpt: 'a.ckpt', sovits_pth: 'b.pth' }), FAKE_SLOTS.slice(0, 2)),
    { acoustic: 'a.ckpt', vocoder: 'b.pth' })
})

test('weights 表非空时它是权威，存量那两个字段不再参与', () => {
  // 后端保证两者互斥；真同时出现时按位名那张表读，位序那一份是旧数据。
  const r = v4Recipe({ weights: { codec: 'c.bin' }, gpt_ckpt: 'a.ckpt', sovits_pth: 'b.pth' })
  assert.deepEqual(recipeWeightsOf(r, FAKE_SLOTS), { codec: 'c.bin' })
})

test('空配方 / 没有位 / 值解析不出来 ⇒ 空表，不炸', () => {
  for (const r of [null, undefined, {}, { weights: null }, { weights: [] }, { weights: 'nope' }, { weights: {} }]) {
    assert.deepEqual(recipeWeightsOf(r, FAKE_SLOTS), {})
  }
  assert.deepEqual(recipeWeightsOf(v4Recipe({ weights: { acoustic: 'a.ckpt' } }), []), {})
  assert.deepEqual(recipeWeightsOf(v4Recipe({ weights: { acoustic: { base: 'asset' } } }), FAKE_SLOTS), {})
})

test('⭐ recipeWeightFields 的键是位名，空值的位不写', () => {
  assert.deepEqual(recipeWeightFields(FAKE_SLOTS, { acoustic: 'a.ckpt', vocoder: '', codec: null }),
    { weights: { acoustic: 'a.ckpt' } })
})

test('⭐ weights 键总是出现：整表替换，空表也要送出去', () => {
  // 不送这个键时后端沿用盘上那张表，「这一位不再指定」就表达不出来。
  assert.deepEqual(recipeWeightFields(FAKE_SLOTS, {}), { weights: {} })
  assert.deepEqual(recipeWeightFields([], { acoustic: 'a.ckpt' }), { weights: {} })
  assert.deepEqual(recipeWeightFields(FAKE_SLOTS, null), { weights: {} })
})

test('⛔ 不在名片上的位不写进表里', () => {
  assert.deepEqual(recipeWeightFields(FAKE_SLOTS, { acoustic: 'a.ckpt', 不存在的位: 'x.ckpt' }),
    { weights: { acoustic: 'a.ckpt' } })
})

test('存进去再读回来：每一位都在原来的值上', () => {
  const sel = { acoustic: 'assets/fake/a.ckpt', vocoder: 'D:/外部/v.pth', codec: 'D:/外部/c.bin' }
  const fields = recipeWeightFields(FAKE_SLOTS, sel)
  assert.deepEqual(recipeWeightsOf(v4Recipe(fields), FAKE_SLOTS), sel)
})

test('⭐ 每个位按名片说的参数名发，没有参数名的位走 launch_weights', () => {
  const r = v4Recipe({
    weights: { acoustic: 'assets/fake/a.ckpt', vocoder: 'assets/fake/v.pth', codec: 'assets/fake/c.bin' },
  })
  const out = recipeToGenerateParams(r, '正文', FAKE, FAKE_SLOTS)
  assert.equal(out.acoustic_file, 'assets/fake/a.ckpt')
  assert.equal(out.vocoder_file, 'assets/fake/v.pth')
  assert.deepEqual(out.launch_weights, { codec: 'assets/fake/c.bin' })
  // 位名不是参数名：按位名发出去引擎不认，而且不报错。
  assert.equal(out.acoustic, undefined)
  assert.equal(out.codec, undefined)
})

test('⭐ 存量配方的两份权重落到前两个位各自的参数名上', () => {
  const r = v4Recipe({ gpt_ckpt: { base: 'asset', path: 'fake/a.ckpt' }, sovits_pth: 'D:/外部/v.pth' })
  const out = recipeToGenerateParams(r, '', FAKE, FAKE_SLOTS)
  assert.equal(out.acoustic_file, 'assets/fake/a.ckpt')
  assert.equal(out.vocoder_file, 'D:/外部/v.pth')
  assert.deepEqual(out.launch_weights, {})
})

test('没钉住的位一个字节都不发（发空值等于指定了一个空模型）', () => {
  const out = recipeToGenerateParams(v4Recipe({ weights: { vocoder: 'v.pth' } }), '', FAKE, FAKE_SLOTS)
  assert.equal(out.acoustic_file, undefined)
  assert.equal(out.vocoder_file, 'v.pth')
  assert.deepEqual(out.launch_weights, {})
})

test('⛔ 位表漏传 ⇒ 当场抛，不许静默把每一位的权重丢掉', () => {
  assert.throws(() => recipeToGenerateParams(v4Recipe(), '', FAKE), /slots/)
})

test('⛔ 也不许出现任何一台引擎的 id', () => {
  for (const id of ['gpt-sovits', 'indextts2', 'GPT-SoVITS', 'IndexTTS2']) {
    assert.ok(!CODE.includes(id), `${id} 被写死进了配方搬运层`)
  }
})
