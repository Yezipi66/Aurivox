'use strict'

//  名片的 language 段：语种那一格的落点与取值范围
//
// 这一格要消灭的是一类很安静的错：下拉画在界面上、值也发出去了，但那台引擎根本没有
// 语种这个键（或者那个键不叫这个名字）。症状是「换了语种，声音没变，也不报错」。
// 探测器（tools/engine-wizard/core/langProbe.js）负责找出落点叫什么、能吃哪几个值；
// 本文件负责的是写进名片之后的那一段：读得准不准、说不圆的时候拦不拦，
// 以及「不指定」这一档走到 HTTP 请求体那一个出口时是不是真的不发那个键。
//
// 夹具都落在临时目录里造的假名片上，不碰仓库里真的 engines/（同 profile.node.test.js）。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// ENGINES_DIR 必须在 require 之前设好：lib/paths.js 在模块加载时就把它算成常量了。
const FAKE_ENGINES = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-language-'))
process.env.ENGINES_DIR = FAKE_ENGINES

const { resolveEngineProfile } = require('./profile')
const { parseLanguages, languageFromMaps, LANGUAGE_KEYS } = require('./profile/languages')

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
    // 语种的值发得出去的唯一路径是 maps.text_lang，所以「写了 language」的名片都要带上它。
    maps: { text: 'text', text_lang: 'text_lang' },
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

const CHOICES = [
  { value: 'auto_zh_ja_yue', label: 'Auto' },
  { value: 'all_zh', label: 'Mandarin' },
]

//  缺省即不存在

test('没写 language 段、也没映射 maps.text_lang ⇒ language 是 null（语言栏不开）', () => {
  const id = plant(baseManifest(), (m) => { delete m.maps.text_lang })
  assert.strictEqual(resolveEngineProfile(id, {}).language, null)
})

test('⭐ 老名片只有 maps.text_lang（请求体时代的写法）⇒ 照样派生出一个落点', () => {
  const id = plant(baseManifest())
  const lang = resolveEngineProfile(id, {}).language
  assert.deepEqual(lang, {
    param: 'text_lang', choices: null, default: null, via: 'maps',
  })
})

test('派生出来的那一格没有取值范围：平台不替引擎编一串值', () => {
  assert.strictEqual(languageFromMaps({ text_lang: 'language' }).choices, null)
})

test('maps 里没映射 text_lang ⇒ languageFromMaps 给 null，不给一个空壳', () => {
  assert.strictEqual(languageFromMaps({ text: 'text' }), null)
  assert.strictEqual(languageFromMaps(null), null)
})

//  写全了

test('写全了逐字读出来：落点名 / 一排取值 / 默认值', () => {
  const id = plant(baseManifest({
    language: { param: 'text_lang', choices: CHOICES, default: 'auto_zh_ja_yue' },
  }))
  assert.deepStrictEqual(resolveEngineProfile(id, {}).language, {
    param: 'text_lang', choices: CHOICES, default: 'auto_zh_ja_yue',
  })
})

test('⭐ 这一段不写「什么时候吃进去」：写了 phase 当场拦，并把人指到 params.load_time', () => {
  // 「语种什么时候吃进去」在名片里早就有说法了：格子层面的 params.load_time / call_time，
  // 权重位层面的 applies_at。这一段再立第三个词，界面就得写两套判断，
  // 而名片作者必须猜哪一处说了算。所以这里的判据不是「phase 值对不对」，而是「不许出现」。
  const id = plant(baseManifest({ language: { param: 'text_lang', phase: 'call' } }))
  assert.throws(() => resolveEngineProfile(id, {}), (e) => {
    assert.equal(e.code, 'ENGINE_MANIFEST_INVALID_VALUE')
    assert.match(e.message, /language 段没有 phase 这个键/)
    assert.match(e.message, /params\.load_time/,
      '报错要说清开进程才吃进语种的引擎该写哪一行，否则作者只会删掉 phase 再猜')
    return true
  })
})

test('写一个别的拼错的键也拦，但不许假指 load_time（指路只对 phase 开）', () => {
  const id = plant(baseManifest({ language: { param: 'text_lang', phases: 'call' } }))
  assert.throws(() => resolveEngineProfile(id, {}), (e) => {
    assert.match(e.message, /language 段没有 phases 这个键/)
    assert.ok(!/params\.load_time/.test(e.message),
      '跟相位无关的拼错硬给一条相位指引，会把人带去改错的那一行')
    return true
  })
})

test('名片写了 language 段 ⇒ 用它，不再打 via:maps 那个标记', () => {
  const id = plant(baseManifest({
    language: { param: 'text_lang', choices: CHOICES },
  }))
  const lang = resolveEngineProfile(id, {}).language
  assert.ok(!('via' in lang), '两段都在时以 language 段为准，派生标记就不该出现')
  assert.equal(lang.choices.length, 2)
})

test('取值范围允许裸字符串：["zh","en"] 折成 {value,label}', () => {
  const id = plant(baseManifest({ language: { param: 'text_lang', choices: ['zh', 'en'] } }))
  const lang = resolveEngineProfile(id, {}).language
  assert.deepStrictEqual(lang.choices, [
    { value: 'zh', label: 'zh' }, { value: 'en', label: 'en' },
  ])
})

test('CLI 型引擎的落点：maps.text_lang 指到哪个键，language.param 就写哪个键', () => {
  // 这一条钉的是「CLI 引擎也能有真的语言栏」：值走 maps.text_lang，
  // 再由 call.args 那一格拼成命令行上的开关。落点和发送路径必须同名，否则框是假的。
  const id = plant(baseManifest({ maps: { text: 'text', text_lang: 'lang' } }),
    (m) => { m.language = { param: 'lang', choices: ['zh', 'en'] } })
  assert.equal(resolveEngineProfile(id, {}).language.param, 'lang')
})

//  拦：说不圆的名片装不上，比装上了更省事

for (const [name, language, maps, code] of [
  ['param 漏写', { choices: CHOICES }, undefined, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['param 是空串', { param: '  ' }, undefined, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['param 不是字符串', { param: 42 }, undefined, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['language 写成数组', ['text_lang'], undefined, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['落点和 maps.text_lang 不是同一个键', { param: 'language' }, { text: 'text', text_lang: 'text_lang' }, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['声明了落点却没映射 maps.text_lang', { param: 'lang' }, { text: 'text' }, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['default 不在 choices 里', { param: 'text_lang', choices: CHOICES, default: 'all_ja' }, undefined, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['choices 是空数组', { param: 'text_lang', choices: [] }, undefined, 'ENGINE_MANIFEST_INCOMPLETE'],
  ['choices 里有重复的 value', { param: 'text_lang', choices: ['zh', 'zh'] }, undefined, 'ENGINE_MANIFEST_INVALID_VALUE'],
  ['choices 的项缺 value', { param: 'text_lang', choices: [{ label: '中文' }] }, undefined, 'ENGINE_MANIFEST_INCOMPLETE'],
]) {
  test(`拦下来：${name}`, () => {
    const id = plant(baseManifest({ language, ...(maps ? { maps } : {}) }))
    assert.throws(() => resolveEngineProfile(id, {}), (e) => {
      assert.equal(e.code, code, `${name} 的错误码不对：${e.code} / ${e.message}`)
      return true
    })
  })
}

test('⭐ 落点发不出去时报错要说清「值只会按 maps.text_lang 发出去」', () => {
  // 这一格是本刀唯一的新守卫：它的存在理由就是那种「不报错」的失败，
  // 所以报错必须把「为什么拦」讲到作者能照着改的程度。
  const id = plant(baseManifest({ language: { param: 'lang' }, maps: { text: 'text', text_lang: 'text_lang' } }))
  assert.throws(() => resolveEngineProfile(id, {}), (e) => {
    assert.match(e.message, /maps\.text_lang/)
    assert.match(e.message, /语言栏选出来的值只会按 maps\.text_lang 发出去/)
    assert.equal(e.mapped, 'text_lang', '现值要能被程序读到，方便向导直接指出改哪')
    return true
  })
})

test('没映射 maps.text_lang 时，报错要说「没映射」而不是「写的是 undefined」', () => {
  const id = plant(baseManifest({ language: { param: 'lang' }, maps: { text: 'text' } }))
  assert.throws(() => resolveEngineProfile(id, {}), (e) => {
    assert.match(e.message, /没映射/)
    assert.ok(!/undefined/.test(e.message), `报错里出现了 undefined：${e.message}`)
    return true
  })
})

test('拦下来的那几条都不许把名片装上半截再说 null', () => {
  // 抛就是抛：resolveEngineProfile 不许吞掉错误，否则语言栏会按一个不存在的那格画出来。
  const id = plant(baseManifest({ language: { param: 42 } }))
  assert.throws(() => resolveEngineProfile(id, {}))
})

//  这一段认识的键是一张明表

test('⭐ LANGUAGE_KEYS 是写死并冻起来的明表，⛔ 里头不许有 phase', () => {
  // 「以解析结果的键为准」那种自举写法会让白名单随实现漂移：哪天返回值里少了一个字段，
  // 那个键就悄悄变成「不认识」，症状是一台一直好好的引擎突然装不上。
  const src = fs.readFileSync(path.join(__dirname, 'profile', 'languages.js'), 'utf8')
  assert.match(src, /const LANGUAGE_KEYS = Object\.freeze\(\[/,
    'LANGUAGE_KEYS 必须是一张写死的、冻起来的表')
  assert.deepEqual([...LANGUAGE_KEYS], ['param', 'choices', 'default'])
  assert.ok(!LANGUAGE_KEYS.includes('phase'),
    'phase 一旦回到这张表，「什么时候吃进去」就在名片里有两个说法了')
})

test('探测器的分流：报 load 的引擎这一段不收，报错要给出它能做的事', () => {
  // langProbe 测出的相位只有 call / load 两个值；这一段只收 call 那一支。
  // 这一条钉住分流对得上：探测器报 load 时，向导作者看到的应该是 params.load_time，
  // 而不是「phase 值不合法」这种把他引回这一段的话。
  const id = plant(baseManifest({ language: { param: 'text_lang', phase: 'load' } }))
  assert.throws(() => resolveEngineProfile(id, {}), (e) => {
    assert.match(e.message, /params\.load_time/)
    assert.match(e.message, /maps\.text_lang/)
    return true
  })
})

//  纪律与透出

test('守卫：languages.js 的代码里不许出现任何具体引擎的名字或私有取值', () => {
  const src = fs.readFileSync(path.join(__dirname, 'profile', 'languages.js'), 'utf8')
  // 注释里作为「搬家前写死在哪」的历史说明提到引擎名是允许的（同 profile.node.test.js 那条），
  // 所以只检查去掉注释后的代码本体。
  const code = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
  for (const name of ['gpt-sovits', 'gpt_sovits', 'sovits', 'indextts', 'all_zh', 'auto_zh_ja_yue']) {
    assert.ok(!code.toLowerCase().includes(name.toLowerCase()),
      `languages.js 的代码里出现了 ${name} —— 一台引擎的私有写法不属于平台`)
  }
})

test('parseLanguages 直接调用（不经 resolveEngineProfile）时同样按 maps 核对落点', () => {
  assert.throws(() => parseLanguages({ id: 'demo' }, { param: 'lang' }, { text_lang: 'other' }),
    (e) => e.code === 'ENGINE_MANIFEST_INVALID_VALUE')
  assert.deepStrictEqual(
    parseLanguages({ id: 'demo' }, { param: 'lang' }, { text_lang: 'lang' }),
    { param: 'lang', choices: null, default: null })
})

//  HTTP 请求体那一个出口：「不指定」走到那里就不发那个键
//
//  buildTtsPayload 里那一串 `||` 是「没人填的时候平台给一个可用的语种」。
// 「不指定」不是没人填：它是有人填了一个「不发」。两条回落都能把它接住
// （cfg.text_lang 那一条、cfg.language 那一条），所以两条都要钉。
// 钉的形式是不许存在那个键，不是「那个键是空的」。

const { createSynthesisModule } = require('../server/synthesis')
const { NO_SET_LANG } = require('./payload')
const synthesis = createSynthesisModule({})

// 一张够用就好的名片：落点叫什么，是它自己说的。
function outboundProfile (over = {}) {
  return {
    id: over.id || 'fake-outbound',
    base_url: 'http://127.0.0.1:9999',
    maps: {
      text: 'txt', text_lang: 'lang', reference_audio: 'ref',
      reference_text: 'ref_text', reference_lang: 'ref_lang',
    },
    payload_keys: over.payload_keys || [],
    defaults: over.defaults || {},
    language: { param: 'lang', choices: null, default: null },
  }
}

test('⭐⭐ 选了不指定 ⇒ 发出去的那份请求体里那个键不存在（不是空串、不是 null）', () => {
  const p = synthesis.buildTtsPayload('你好', { text_lang: NO_SET_LANG, prompt_lang: 'ja' }, outboundProfile())
  assert.ok(!('lang' in p), '那个键发出去了：它带着一个没人选的语种')
  assert.equal(p.ref_lang, 'ja', '参考位那一格照发：这一档只管语种这一栏')
  assert.equal(p.txt, '你好')
})

test('Auto 在那份请求体里是一个值，不指定是没有那个键：两档在同一个出口上也得分开', () => {
  const auto = synthesis.buildTtsPayload('你好', { text_lang: 'auto_zh_ja_yue' }, outboundProfile())
  assert.equal(auto.lang, 'auto_zh_ja_yue')
  const noSet = synthesis.buildTtsPayload('你好', { text_lang: NO_SET_LANG }, outboundProfile())
  assert.ok(!('lang' in noSet))
})

test('配方形状（只有 cfg.language，没有 text_lang）也一样不发：两条回落都接不住它', () => {
  const p = synthesis.buildTtsPayload('你好', { language: NO_SET_LANG }, outboundProfile())
  assert.ok(!('lang' in p), 'cfg.language 那一条回落把它接住了，于是「不发」变成「发配方里那个语种」')
})

test('没人填语种时那条回落一个字都没变：还是 ja（这一刀只加「有人填了不发」这一支）', () => {
  const p = synthesis.buildTtsPayload('你好', {}, outboundProfile())
  assert.equal(p.lang, 'ja')
})

test('cfg 透传那第二条路也按住（名片把落点键同时列进 payload_keys 是真实形状）', () => {
  const p = synthesis.buildTtsPayload('你好', { text_lang: NO_SET_LANG },
    outboundProfile({ payload_keys: ['lang'] }))
  assert.ok(!('lang' in p), '白名单透传把第 1 步不发的键又补回去了')
})

test('defaults 不许回填那个键：名片写的语种默认值不是用户选的语种', () => {
  const p = synthesis.buildTtsPayload('你好', { text_lang: NO_SET_LANG },
    outboundProfile({ defaults: { lang: 'auto_zh_ja_yue' } }))
  assert.ok(!('lang' in p), 'defaults 把「不发」填成了「发名片的默认语种」')
})

test('⭐ 三份 NO_SET_LANG 是同一个词：各处各写一份，拼错的那半不报错，只是这一档发不出去', () => {
  const webSrc = fs.readFileSync(
    path.resolve(__dirname, '..', '..', 'web', 'src', 'lib', 'langOptions.js'), 'utf8')
  const m = webSrc.match(/const NO_SET_LANG = '([^']+)'/)
  assert.ok(m, '前端那份记号找不到了：它的取值变了，还是那一档整个被拿掉了？')
  assert.equal(m[1], NO_SET_LANG,
    `前端发的是 ${m[1]}，后端认的是 ${NO_SET_LANG}：这一档在界面上选得到，在路上等于一个语种取值`)

  // 宿主那一份是 python 的，本机没有解释器跑不了它，所以这一侧只能按文本对表：
  // 拼错的那个词在宿主里不会被认成「不发」，它会被原样拼上命令行或塞进反射参数，
  // 于是这一档变成「发一个引擎没听过的语种」——又是一次静默。
  const hostSrc = fs.readFileSync(path.resolve(__dirname, 'host.py'), 'utf8')
  const py = hostSrc.match(/^NO_SET_LANG = "([^"]+)"/m)
  assert.ok(py, '宿主那份记号找不到了：argv 与反射那两条出口还认它吗？')
  assert.equal(py[1], NO_SET_LANG,
    `宿主认的是 ${py[1]}，Node 发的是 ${NO_SET_LANG}：记号走到宿主等于一个语种取值`)
})

//  盘上的真名片由 routes/engines.node.test.js 与 realManifests.node.test.js 那一侧体检：
//  本文件顶部把 ENGINES_DIR 指到了临时目录，这里读不到仓库里的那几张名片。
