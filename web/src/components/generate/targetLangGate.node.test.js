//  语言栏：显隐、取值范围与初值都跟着名片的 language 声明走
//
// 起因是 IndexTTS 那一类引擎：它的调用形状里没有任何语言落点（CLI 没有 --lang 开关，
// 名片 maps 是空的），可界面上的 Target language 下拉照旧画着、照旧发出去，值在宿主里
// 被交集丢掉，一声不响。用户换了语种、声音没变、也不报错。
//
// 这一格里有四件事，各自的事实来源不同，钉住的方式也不同：
//   开不开    = 名片有没有声明语种落点（language 段，或老名片的 maps.text_lang）
//   能选什么  = 名片声明的取值范围；没声明时暂时沿用平台那份表。
//              另外一档「不指定」由平台接在 Auto 后面：它说的不是语种写法，是那个键这一次不发
//   初值是什么 = 音色推出来的值，但它必须落在取值范围里
//   能不能自己打 = 能，且和候选在同一个控件里；打进去的值平台不校验，说明要跟着出来
// 后端那一半（读名片、校验落点发得出去）在 lib/engines/languageField.node.test.js 里。

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { hasLanguageBar, languageChoices, withNoSetChoice, initialTextLang, mergeLangCandidates, languageBarNote } from '../../lib/engines.js'
import { NO_SET_LANG, TARGET_LANG_OPTIONS, normalizeLangFamily, langLabel } from '../../lib/langOptions.js'

const HERE = fileURLToPath(new URL('./GenerateTab.jsx', import.meta.url))

// 三种真实形状：声明了取值范围的名片 / 只映射了 text_lang 的老名片 / 根本没有落点的 CLI 型。
const DECLARED = {
  id: 'gpt-sovits',
  mapped_keys: ['text', 'text_lang', 'reference_audio'],
  language: {
    param: 'text_lang', default: 'auto_zh_ja_yue',
    choices: [
      { value: 'auto_zh_ja_yue', label: 'Auto' },
      { value: 'all_zh', label: 'Mandarin' },
    ],
  },
}
const ONLY_MAPS = {
  id: 'legacy-http-engine',
  mapped_keys: ['text', 'text_lang'],
  language: { param: 'text_lang', choices: null, default: null, via: 'maps' },
}
const NO_LANDING = { id: 'indextts2.5', mapped_keys: ['text'], language: null }

//  开不开

test('⭐ 名片声明了语种落点才开语言栏；没声明就不开', () => {
  assert.equal(hasLanguageBar(DECLARED), true)
  assert.equal(hasLanguageBar(ONLY_MAPS), true, '只有 maps.text_lang 的老名片照旧开，不能整台下线')
  assert.equal(hasLanguageBar(NO_LANDING), false)
})

test('后端还没给 language 这个键时退回 mapped_keys：版本错位不许把语言栏整个吃掉', () => {
  assert.equal(hasLanguageBar({ id: 'old-backend', mapped_keys: ['text', 'text_lang'] }), true)
  assert.equal(hasLanguageBar({ id: 'old-backend', mapped_keys: ['text'] }), false)
  // 引擎还没读出来时照常显示：漏一个控件比多一个控件难发现。
  assert.equal(hasLanguageBar(null), true)
})

//  能选什么

test('取值范围：名片声明了就一律听名片的', () => {
  assert.deepEqual(languageChoices(DECLARED).map(c => c.value), ['auto_zh_ja_yue', 'all_zh'])
})

test('名片没声明取值范围时给 null，由调用方回落到平台那份表', () => {
  assert.equal(languageChoices(ONLY_MAPS), null)
  assert.equal(languageChoices(NO_LANDING), null)
  assert.equal(languageChoices(null), null)
})

//  初值是什么

test('音色推出来的值在取值范围里时照用它（GSV 现在的行为，一格都不许多改）', () => {
  assert.equal(initialTextLang(DECLARED, 'ja'), 'auto_zh_ja_yue')
  assert.equal(initialTextLang(DECLARED, 'zh'), 'all_zh')
})

test('⭐⭐ 音色推出来的值不在范围里 ⇒ 用名片声明的默认值，⛔ 不许把选不中的值画进下拉', () => {
  // 这一条是 language.default 唯一的用处，也是它存在的理由：一台只吃 zh / en 的引擎，
  // 挂着一个日语音色，按原来的写法会把 all_ja 发过去。
  const engine = {
    id: 'narrow',
    language: { param: 'lang', default: 'zh', choices: [{ value: 'zh' }, { value: 'en' }] },
  }
  assert.equal(initialTextLang(engine, 'ja'), 'zh')
})

test('没写默认值时取声明的第一个取值（确定性：不许跟着名片的编辑顺序漂）', () => {
  const engine = {
    id: 'narrow',
    language: { param: 'lang', default: null, choices: [{ value: 'en' }, { value: 'zh' }] },
  }
  assert.equal(initialTextLang(engine, 'ja'), 'en')
})

test('名片没声明取值范围时初值就是音色推出来的那个', () => {
  assert.equal(initialTextLang(NO_LANDING, 'zh'), 'all_zh')
  assert.equal(initialTextLang(null, 'zh'), 'all_zh')
})

//  能不能自己打（逃生口）

test('候选合并：名片声明的取值在前，用户打过的附在后面，重复的只留先出现的那个', () => {
  const base = [{ value: 'zh', label: 'Mandarin' }, { value: 'en', label: 'English' }]
  assert.deepEqual(mergeLangCandidates(base, ['ja', 'zh']).map(o => o.value), ['zh', 'en', 'ja'])
})

test('候选合并：打进去的那一项显示名就是它自己，名片声明的那一项沿用名片写的名字', () => {
  // 自定义值改名等于「界面显示的和发出去的不是一件事」，而那正是这一格要消掉的错。
  assert.deepEqual(mergeLangCandidates([{ value: 'zh', label: 'Mandarin' }], ['ZH']), [
    { value: 'zh', label: 'Mandarin' },
    { value: 'ZH', label: 'ZH' },
  ])
})

test('候选合并：两边缺了或形状不对时给空排，不抛', () => {
  assert.deepEqual(mergeLangCandidates(undefined, undefined), [])
  assert.deepEqual(mergeLangCandidates([null, {}, '   ', 'ok'], [null, '', ' ok ']),
    [{ value: 'ok', label: 'ok' }])
})

test('三态说明：名片范围内不出话、范围外报 custom、名片没声明取值范围报 undeclared', () => {
  assert.equal(languageBarNote(DECLARED, 'all_zh'), null)
  assert.equal(languageBarNote(DECLARED, 'zh'), 'custom')
  assert.equal(languageBarNote(ONLY_MAPS, 'all_zh'), 'undeclared')
  assert.equal(languageBarNote(NO_LANDING, 'all_zh'), 'undeclared')
  assert.equal(languageBarNote(null, 'all_zh'), 'undeclared')
})

test('框里还没填时不报 custom：空是「没值」，不是「一个范围外的值」', () => {
  assert.equal(languageBarNote(DECLARED, ''), null)
  assert.equal(languageBarNote(DECLARED, '   '), null)
  assert.equal(languageBarNote(DECLARED, null), null)
})

//  「不指定」这一档（NO_SET_LANG）
//
// 它和 Auto 不是一件事：Auto 发那个键、值是引擎自己用来判定语种的那一个，
// 而「不指定」说的是这个键这一次根本不发。空串也不是它：三个出口都把空当成一个值发出去。

test('⭐ 候选里有一项「不指定」，而且紧跟在 Auto 后面', () => {
  const out = withNoSetChoice(DECLARED.language.choices)
  assert.deepEqual(out.map(c => c.value), ['auto_zh_ja_yue', NO_SET_LANG, 'all_zh'])
  assert.deepEqual(out.map(c => c.label), ['Auto', 'No Set', 'Mandarin'])
  // 平台那份回落表同样要有它：名片没声明取值范围的那台走的是这条。
  const fallback = withNoSetChoice(TARGET_LANG_OPTIONS)
  assert.ok(fallback.some(c => c.value === NO_SET_LANG), '回落表里少了这一档')
  assert.equal(fallback[1].value, NO_SET_LANG, '挨着 Auto 是界面上能分开这两档的前提')
})

test('Auto 与「不指定」两项都在，而且不是同一个值：一个发引擎的词，一个不发那个键', () => {
  const out = withNoSetChoice(DECLARED.language.choices)
  const auto = out.find(c => c.value === 'auto_zh_ja_yue')
  const noSet = out.find(c => c.value === NO_SET_LANG)
  assert.ok(auto && noSet, '两档缺任何一个都等于把这句话从界面上拿掉了')
  assert.notEqual(auto.value, noSet.value)
  assert.notEqual(auto.label, noSet.label)
  // 语义差别落在界面上那条判定里：两档都不参与「目标语言与微调语言不符」的提醒，
  // Auto 因为它归不出一个语言族，「不指定」因为它没声明任何语种。
  assert.equal(normalizeLangFamily('auto_zh_ja_yue'), null)
  assert.equal(normalizeLangFamily(NO_SET_LANG), null)
  assert.equal(normalizeLangFamily('all_zh'), 'zh')
  // 而它俩发出去的东西不同：Auto 发的是一个语种写法，「不指定」不发那个键。
  // 取值本身也要钉住：后端 lib/engines/payload.js 写的是同一个词，两边各有一份，
  // 拼错的那个不报错，只是这一档静默变回「发一个值出去」。
  assert.equal(NO_SET_LANG, 'NO_SET')
})

test('「不指定」不许被当成名片取值：接上它的那一档不报 custom 也不报 undeclared', () => {
  // 名片声明了取值范围的那台：范围里没有它，但它不是打进去的值。
  assert.equal(languageBarNote(DECLARED, NO_SET_LANG), null)
  // 老名片（只有 maps）与没有落点的名片：这一档的含义不随名片变。
  assert.equal(languageBarNote(ONLY_MAPS, NO_SET_LANG), null)
  assert.equal(languageBarNote(NO_LANDING, NO_SET_LANG), null)
  assert.equal(languageBarNote(null, NO_SET_LANG), null)
})

test('候选合并丢空值但不丢「不指定」：留空是一个都不剩，这一档是一个要发的信号', () => {
  assert.deepEqual(mergeLangCandidates(withNoSetChoice(DECLARED.language.choices), ['', '  '])
    .map(o => o.value), ['auto_zh_ja_yue', NO_SET_LANG, 'all_zh'])
})

test('⭐ 初值永远不落在「不指定」上：那一档只能由用户自己选', () => {
  assert.equal(initialTextLang(DECLARED, 'ja'), 'auto_zh_ja_yue')
  assert.equal(initialTextLang(DECLARED, 'zh'), 'all_zh')
  assert.equal(initialTextLang(ONLY_MAPS, 'ja'), 'all_ja')
  assert.equal(initialTextLang(null, 'zh'), 'all_zh')
  // 名片把 default 或第一个取值写成那个词时也不能要：落点漏发是不出声，
  // 而初值挑中它等于每次进这一格都不出声。
  const poisoned = {
    id: 'poisoned',
    language: { param: 'lang', default: NO_SET_LANG, choices: [{ value: NO_SET_LANG }, { value: 'zh' }] },
  }
  assert.equal(initialTextLang(poisoned, 'ja'), 'zh')
  const poisonedFirst = {
    id: 'poisoned-first',
    language: { param: 'lang', default: null, choices: [{ value: NO_SET_LANG }, { value: 'en' }] },
  }
  assert.equal(initialTextLang(poisonedFirst, 'ja'), 'en')
  const allNoSet = {
    id: 'all-no-set',
    language: { param: 'lang', default: NO_SET_LANG, choices: [{ value: NO_SET_LANG }] },
  }
  assert.notEqual(initialTextLang(allNoSet, 'zh'), NO_SET_LANG)
})

test('「不指定」的显示名不是那个大写词本身：徽章只印取值，不印候选表', () => {
  assert.equal(langLabel(NO_SET_LANG), 'No Set')
})

test('withNoSetChoice 幂等且不改动传进来的那份表：名片那份表是共享对象', () => {
  const before = DECLARED.language.choices.map(c => c.value)
  const once = withNoSetChoice(DECLARED.language.choices)
  assert.deepEqual(withNoSetChoice(once).map(c => c.value), once.map(c => c.value))
  assert.deepEqual(DECLARED.language.choices.map(c => c.value), before, '名片那份表被就地改过')
  assert.deepEqual(withNoSetChoice(null).map(c => c.value), [NO_SET_LANG])
  // 名片的取值范围里没有 Auto 那一档时接在末尾，位置不是判据，这一档在不在才是。
  assert.deepEqual(withNoSetChoice([{ value: 'zh' }, { value: 'en' }]).map(c => c.value),
    ['zh', 'en', NO_SET_LANG])
})

//  界面真的按这四只走（源码钉子）

test('下拉的选项来自 languageChoices(engine)，⛔ 不是界面自己写死的一串', () => {
  const src = readFileSync(HERE, 'utf8')
  assert.match(src, /languageChoices\(engine\)\s*\|\|/,
    'Target language 的选项必须先问名片，回落平台那份表只能是 || 的右半边')
})

test('语言栏那段 JSX 挂在 hasLanguageBar(engine) 上', () => {
  const src = readFileSync(HERE, 'utf8')
  const gate = src.match(/hasLanguageBar\(engine\)\s*&&/)
  assert.ok(gate, '语言栏必须按名片的语种声明显隐，不能无条件渲染')
  // 门控到下拉之间不许再夹别的控件：只框住这一格，别把字数统计一起藏掉。
  const between = src.slice(gate.index, gate.index + 700)
  assert.match(between, /Target language/)
  assert.doesNotMatch(between, /Characters:/)
})

test('初值走 initialTextLang(engine, …)，每一处设语种的地方都不许再直接用平台推的那个值', () => {
  const src = readFileSync(HERE, 'utf8')
  assert.equal((src.match(/initialTextLang\(engine/g) || []).length, 3,
    '挂载初值、换音色 / 换引擎、清空后退回这三处都要问名片；少一处就有一条路径会把范围外的值发出去')
  assert.doesNotMatch(src, /setTextLang\(defaultTargetLang\(/,
    '这三处必须过一遍取值范围，defaultTargetLang 推出来的值可能是范围外的')
})

test('逃生口是一个控件：可打字的输入框加 datalist 候选，⛔ 不是下拉旁边再摆一个输入框', () => {
  const src = readFileSync(HERE, 'utf8')
  const start = src.indexOf('hasLanguageBar(engine) &&')
  const end = src.indexOf('</datalist>', start)
  assert.ok(start > 0 && end > start, '语言栏那一段没找到候选表')
  const bar = src.slice(start, end)
  assert.equal((bar.match(/<input\b/g) || []).length, 1,
    '两个控件表达同一个值时用户会两边都填，而平台只能发出去一个')
  assert.doesNotMatch(bar, /<Select/,
    '原来那个下拉要换掉：留着它，「选出来的」和「打进去的」就又变成两件事')
})

test('输入框和候选表指向同一个常量：两处各写一遍字符串时，拼错的那半不报错，只是候选不出', () => {
  const src = readFileSync(HERE, 'utf8')
  assert.match(src, /<input\b[^>]*list=\{LANG_BAR_LIST_ID\}/s)
  assert.match(src, /<datalist id=\{LANG_BAR_LIST_ID\}>/)
})

test('语言栏宽度钉成数字：打进去的长取值不许把这一排挤到换行', () => {
  const src = readFileSync(HERE, 'utf8')
  const decl = src.match(/LANG_BAR_INPUT_STYLE\s*=\s*\{[^}]*\}/)
  assert.ok(decl, '语言栏的样式没收进一个写定的常量里')
  assert.match(decl[0], /width:\s*\d+/, '宽度得是写定的数字：auto 和百分比都随内容变')
  assert.doesNotMatch(decl[0], /width:\s*(?:'|"|`)?(?:auto|[0-9.]+%)/,
    '这一排是 flexWrap 的，控件一变宽就换行，等于改了布局')
})

test('语言栏不开时那两句说明也不出：它们说的就是这一格里的值，格子不在就没资格说话', () => {
  const src = readFileSync(HERE, 'utf8')
  assert.match(src, /langBarNote\s*=\s*hasLanguageBar\(engine\)\s*\?/,
    '说明要过同一道门控。名片没有语种落点的引擎上，界面会画出一行指着看不见的控件')
})

test('「不指定」由 withNoSetChoice 接进候选表：界面不许自己写死那个词', () => {
  const src = readFileSync(HERE, 'utf8')
  assert.match(src, /withNoSetChoice\(languageChoices\(engine\)\s*\|\|/,
    '名片声明了取值范围那台也要有这一档：少了 withNoSetChoice，取值范围越窄的引擎越选不到「不指定」')
  assert.doesNotMatch(src, /value:\s*'NO_SET'/,
    '那个词只在 langOptions.js 一处定义；界面再抄一份，拼错的那半不报错，只是这一档发不出去')
})

test('⭐ 选中「不指定」时请求体里那个语种键就是哨兵本身：不许被写成空串或回落到别的值', () => {
  const src = readFileSync(HERE, 'utf8')
  assert.match(src, /text_lang: textLang,\s*prompt_lang:/,
    'text_lang 原样带上 textLang；这里是后端读到的那一份，改写成 || 就发不出「不发」这个信号')
  assert.doesNotMatch(src, /text_lang:\s*textLang\s*(?:\|\||!==)/,
    '加任何回落都等于把哨兵换成一个值，而这一档说的就是那个键不发')
})

test('留空退回初值这一条只认空串：选中「不指定」要能停在这一档上', () => {
  const src = readFileSync(HERE, 'utf8')
  assert.match(src, /if \(!v\) \{ setTextLang\(initialTextLang\(engine/,
    '回落只在真的留空时发生；把条件放宽到「非语种写法」就把「不指定」也一起退掉了')
  assert.doesNotMatch(src, /setTextLang\(NO_SET_LANG\)/,
    '「不指定」不是一个可以替用户按下的按钮；它只能从候选表里选出来或被打进框里')
})

test('两档的差别写在界面上：选中「不指定」时那一行的中英文都有', () => {
  const src = readFileSync(HERE, 'utf8')
  assert.match(src, /textLang === NO_SET_LANG &&/,
    '挨着放的两档不写一句话就会被读成两种相近的自动判定')
  assert.match(src, /t\('No Set', '不指定'\)/,
    '这一档的显示名走 i18n：中文界面上印一个大写英文词，用户读不出它和 Auto 的区别')
})
