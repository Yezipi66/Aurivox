'use strict'

// 名片的 pron 段：读音那一格的投递方式、记法与内联模板。
//
// 这一格要消灭的是「面板给了入口、引擎收不到」：校对面板原先假设每台引擎都收 GPT-SoVITS
// 那种带外覆盖，换一台只认文本内联标记的引擎，值照样发出去，引擎读到的是没改过的原文，
// 症状是「改了读音、声音没变、也不报错」。
//
// 夹具都落在临时目录里造的假名片上，不碰仓库里真的 engines/（同 languageField.node.test.js）。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// ENGINES_DIR 必须在 require 之前设好：lib/paths.js 在模块加载时就把它算成常量了。
const FAKE_ENGINES = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-pron-'))
process.env.ENGINES_DIR = FAKE_ENGINES

const { resolveEngineProfile } = require('./profile')
const { parsePron, PRON_KEYS, DELIVERY_MODES, NOTATIONS } = require('./profile/pron')

function baseManifest(over = {}) {
  return Object.assign({
    id: 'demo',
    label: 'Demo Engine',
    contract_version: 2,
    default_base_url: 'http://127.0.0.1:9999',
    timeout_ms: 300000,
    timeout_ms_source: 'measured',
    max_chars: 30,
    max_chars_source: 'measured',
    param_keys: [],
    capabilities: {
      requires_reference_audio: true,
      reference_clip_seconds: null,
      streaming: false,
      output_sample_rate: 22050,
      supports_finetune: false,
    },
    maps: { text: 'text' },
  }, over)
}

let seq = 0
function plant(manifest, mutate) {
  const id = `demo${++seq}`
  const dir = path.join(FAKE_ENGINES, id)
  fs.mkdirSync(dir, { recursive: true })
  const m = Object.assign({}, manifest, { id })
  if (mutate) mutate(m)
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m, null, 2))
  return id
}

function resolvePron(pron, over) {
  const id = plant(baseManifest(Object.assign({ pron }, over || {})))
  return resolveEngineProfile(id, {}).pron
}

//  缺省即不存在

test('没写 pron 段 ⇒ 读出来是 null（校对面板不开，并要说为什么不开）', () => {
  const id = plant(baseManifest())
  assert.strictEqual(resolveEngineProfile(id, {}).pron, null)
})

test('⭐ pron=null 与 pron.modes=[] 是两件事：空排是声明了又不收，当场拦', () => {
  // 「不写」= 这台引擎没有读音落点，合法。
  // 「写了空一排」= 名片说自己收读音、又哪种都不收，那是把缺省写成另一种写法。
  assert.throws(() => resolvePron({ modes: [] }), (e) => {
    assert.equal(e.code, 'ENGINE_MANIFEST_INCOMPLETE')
    assert.match(e.message, /别写 pron 这一段/)
    return true
  })
})

//  写全了

test('三种投递方式各自读得出来，逐字原样', () => {
  assert.deepStrictEqual(resolvePron({ modes: ['overrides'] }),
    { modes: ['overrides'], notation: null, inline_template: null })
  assert.deepStrictEqual(
    resolvePron({ modes: ['inline'], inline_template: '{word}[{reading}]' }),
    { modes: ['inline'], notation: null, inline_template: '{word}[{reading}]' })
  assert.deepStrictEqual(resolvePron({ modes: ['phonemes'] }),
    { modes: ['phonemes'], notation: null, inline_template: null })
})

test('一台引擎同时收带外与内联是合法的：modes 是一排，不是一个单选', () => {
  const p = resolvePron({ modes: ['overrides', 'inline'], inline_template: '{word}（{reading}）' })
  assert.deepStrictEqual(p.modes, ['overrides', 'inline'])
})

test('记法按语言桶读出来，键是什么语言平台不管', () => {
  const p = resolvePron({
    modes: ['overrides'],
    notation: { zh: 'pinyin', yue: 'jyutping', en: 'arpabet' },
  })
  assert.deepStrictEqual(p.notation, { zh: 'pinyin', yue: 'jyutping', en: 'arpabet' })
})

//  拦

for (const [name, pron, code] of [
  ['modes 漏写', { notation: { zh: 'pinyin' } }, 'ENGINE_MANIFEST_INCOMPLETE'],
  ['modes 不是数组', { modes: 'overrides' }, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['modes 里有平台不认识的投递方式', { modes: ['ssml'] }, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['modes 里有服务端词典（云的形状）', { modes: ['dictionary'] }, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['modes 里有重复', { modes: ['inline', 'inline'] }, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['声明了 inline 却没给模板', { modes: ['inline'] }, 'ENGINE_MANIFEST_INCOMPLETE'],
  ['模板是空串', { modes: ['inline'], inline_template: '  ' }, 'ENGINE_MANIFEST_INCOMPLETE'],
  ['模板缺 {reading}', { modes: ['inline'], inline_template: '{word}[]' }, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['模板缺 {word}', { modes: ['inline'], inline_template: '[{reading}]' }, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['给了模板却没声明 inline', { modes: ['overrides'], inline_template: '{word}[{reading}]' }, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['记法用了引擎文档里的名字', { modes: ['overrides'], notation: { zh: 'zhuyin,fonetic' } }, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['pron 写成数组', ['overrides'], 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['pron 段里多写一个认识的键也没有的键', { modes: ['overrides'], phase: 'call' }, 'ENGINE_MANIFEST_INVALID_VALUE'],
]) {
  test(`拦下来：${name}`, () => {
    const id = plant(baseManifest({ pron }))
    assert.throws(() => resolveEngineProfile(id, {}), (e) => {
      assert.equal(e.code, code, `${name} 的错误码不对：${e.code} / ${e.message}`)
      return true
    })
  })
}

test('modes 拼错时报错要把三个认识的值列出来', () => {
  const id = plant(baseManifest({ pron: { modes: ['override'] } }))
  assert.throws(() => resolveEngineProfile(id, {}), (e) => {
    for (const m of DELIVERY_MODES) assert.ok(e.message.includes(m), `报错里没列 ${m}：${e.message}`)
    return true
  })
})

test('⭐ inline 缺模板时报错要说「平台不替引擎编语法」', () => {
  // 这一条是这一格里最贵的一种拦法：模板编错了不会报错，只会把一串引擎不认的标记念出来。
  const id = plant(baseManifest({ pron: { modes: ['inline'] } }))
  assert.throws(() => resolveEngineProfile(id, {}), (e) => {
    assert.match(e.message, /不替引擎编/)
    assert.match(e.message, /\{word\}\[\{reading\}\]/, '要给一个能照着改的例子')
    return true
  })
})

test('记法拼错时报错要列出平台认识的记法，并说清这里填的不是引擎的名字', () => {
  const id = plant(baseManifest({ pron: { modes: ['overrides'], notation: { zh: 'pinyin_tone3' } } }))
  assert.throws(() => resolveEngineProfile(id, {}), (e) => {
    for (const n of ['pinyin', 'jyutping', 'ipa']) {
      assert.ok(e.message.includes(n), `报错里没列 ${n}：${e.message}`)
    }
    assert.match(e.message, /不是引擎文档里/)
    return true
  })
})

test('未知键的报错要指路：读音用什么参数名进引擎是 parameters / call.args 的事', () => {
  // 挡掉的是「在这一段里再声明一份引擎参数名」那种写法：两处声明同一个事实，迟早漂移。
  const id = plant(baseManifest({ pron: { modes: ['overrides'], key: 'pron_overrides' } }))
  assert.throws(() => resolveEngineProfile(id, {}), (e) => {
    assert.match(e.message, /pron 段没有 key 这个键/)
    assert.match(e.message, /call\.args/)
    return true
  })
})

//  明表与纪律

test('⭐ PRON_KEYS / DELIVERY_MODES / NOTATIONS 必须是写死并冻起来的明表', () => {
  const src = fs.readFileSync(path.join(__dirname, 'profile', 'pron.js'), 'utf8')
  for (const name of ['PRON_KEYS', 'DELIVERY_MODES', 'NOTATIONS']) {
    assert.match(src, new RegExp(`const ${name} = Object\\.freeze\\(`),
      `${name} 必须是冻起来的表：随实现漂移的白名单会让一台一直好好的引擎突然装不上`)
  }
  assert.deepEqual([...DELIVERY_MODES], ['overrides', 'inline', 'phonemes'])
})

test('守卫：pron.js 的代码里不许出现任何具体引擎的名字或私有取值', () => {
  // 名单里全是引擎侧的原话（不是平台的词）：text_lang 不在这里，它是平台词，
  // languages.js 的代码本来就要拿它核对落点。
  const pronSrc = fs.readFileSync(path.join(__dirname, 'profile', 'pron.js'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
  for (const name of ['gpt-sovits', 'gpt_sovits', 'sovits', 'indextts', 'pron_overrides', 'lang_overrides', 'all_zh', 'auto_zh_ja_yue', 'pinyin_tone3']) {
    assert.ok(!pronSrc.toLowerCase().includes(name.toLowerCase()),
      `pron.js 的代码里出现了 ${name}：一台引擎的私有写法不属于平台`)
  }
})

test('parsePron 直接调用（不经 resolveEngineProfile）时行为一致', () => {
  assert.strictEqual(parsePron({ id: 'demo' }, null), null)
  assert.deepStrictEqual(
    parsePron({ id: 'demo' }, { modes: ['overrides'], notation: { zh: 'pinyin' } }),
    { modes: ['overrides'], notation: { zh: 'pinyin' }, inline_template: null })
})

test('⭐ 顶层白名单收了 pron：写 prons（多个 s）必须拦，写 pron 必须装得上', () => {
  // 名单漏加的表现不是「这一格不开」，是那台引擎整个装不上，所以这条要在这里钉住，
  // 而不是等装引擎的人去查（同 profileTopKeys.node.test.js 那一侧的判据）。
  const ok = plant(baseManifest({ pron: { modes: ['overrides'] } }))
  assert.deepStrictEqual(resolveEngineProfile(ok, {}).pron.modes, ['overrides'])

  const bad = plant(baseManifest(), (m) => { m.prons = { modes: ['overrides'] } })
  assert.throws(() => resolveEngineProfile(bad, {}), (e) => {
    assert.equal(e.code, 'ENGINE_MANIFEST_INVALID_VALUE')
    assert.equal(e.did_you_mean, 'pron', '差一个字母的那个词就在名单里，说出来')
    return true
  })
})
