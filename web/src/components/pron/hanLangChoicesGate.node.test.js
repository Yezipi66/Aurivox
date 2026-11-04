// 框选那一栏的语种候选：来自名片声明的取值范围，不是界面写死的三个平台词。
//
// 后端已经把 lang_overrides 里那一个值原样当成发给引擎的语种写法（第 2 刀），
// 而界面这一栏当时还在写死 ['zh','yue','ja']。两处一分为二之后的表现是：
// 名片写着 all_yue 的那台，用户从候选里挑了它，下游那条按平台词筛的过滤器
// 把这一条当非法条目静默丢掉，框选当场失效而没有任何一处说出为什么。
//
// 这一格里钉三件事，各自的事实来源不同：
//   能选什么  = 名片声明的取值范围，加上平台接在后面的「不指定」（与语言栏同一个来源）
//   开不开    = 名片有没有语种落点；没落点时不画一栏点了没用的东西
//   会不会丢  = 产出、回读、分组、上色都认名片的写法，只有形状不对的条目才丢
// 语言栏那一格（下拉、初值、逃生口）的守卫在 ../generate/targetLangGate.node.test.js。

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import {
  applyHanRange,
  assignmentList,
  buildLangOverrides,
  defaultOverrideChoice,
  groupAssignmentsByLang,
  hanLangFamily,
  hanOverrideDirection,
  isLiveAssignment,
  normalizeAssignments,
  overrideChoices,
  parseLangOverrides,
  pruneForced,
} from '../../lib/hanLanguage.js'
import { languageChoices } from '../../lib/engines.js'
import { NO_SET_LANG } from '../../lib/langOptions.js'

const READ = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const PICKER = READ('./HanReview.jsx')
const HANLIB = READ('../../lib/hanLanguage.js')
// 四个渲染点：合成页、对比页的共享文本与逐行、参考文本校对页。
const CALL_SITES = [
  READ('../generate/GenerateTab.jsx'),
  READ('../compare/CompareRow.jsx'),
  READ('../compare/ReferenceCompareTab.jsx'),
  READ('../assets/ReferenceTranscriptProofing.jsx'),
]

// 三种真实形状，与 targetLangGate 那一格同名同形。
const DECLARED = {
  id: 'declared',
  mapped_keys: ['text', 'text_lang'],
  language: {
    param: 'text_lang', default: 'auto_zh_ja_yue',
    choices: [
      { value: 'auto_zh_ja_yue', label: 'Auto' },
      { value: 'all_zh', label: 'Mandarin' },
      { value: 'all_yue', label: 'Cantonese' },
    ],
  },
}
const ONLY_MAPS = {
  id: 'legacy',
  mapped_keys: ['text', 'text_lang'],
  language: { param: 'text_lang', choices: null, default: null, via: 'maps' },
}
const NO_LANDING = { id: 'cli-engine', mapped_keys: ['text'], language: null }

const declaredDir = hanOverrideDirection('auto_zh_ja_yue', 'zh', DECLARED)

//  能选什么

test('⭐ 框选那一栏的候选就是名片声明的取值范围，一个不多一个不少（少了这条：换一台写法不同的引擎，下拉照旧画、值发到一个引擎不读的地方，换了语种而声音没变也不报错）', () => {
  assert.deepEqual(declaredDir.choices.map(c => c.value), ['auto_zh_ja_yue', NO_SET_LANG, 'all_zh', 'all_yue'])
})

test('候选表里带着「不指定」：那一档说的是这一段不发语种那个键，不是一个语种（少了这条：混说里那一段没法单独退出语种，只能整段设一次）', () => {
  assert.ok(declaredDir.choices.some(c => c.value === NO_SET_LANG))
  // 「不指定」在框选里是一个合法的落点，一路走到请求体：产出与回读都不许把它当非法条目。
  const map = normalizeAssignments([{ index: 0, lang: NO_SET_LANG }], declaredDir, '你')
  assert.deepEqual(map, { 0: NO_SET_LANG })
  assert.deepEqual(buildLangOverrides(declaredDir, [{ index: 0, lang: NO_SET_LANG }], '你'), { '@0': NO_SET_LANG })
})

test('语言栏停在「不指定」时框选照旧可用（少了这条：那一带的汉字没有整段语种可依，而唯一能说话的一栏被关掉了）', () => {
  const dir = hanOverrideDirection(NO_SET_LANG, 'ja', DECLARED)
  assert.ok(dir, '「不指定」是一个语种写法都没发，不是「这一栏没意义」')
  assert.equal(dir.base, 'ja')
  assert.equal(dir.autoMode, false)
})

test('初值不落在 Auto 与「不指定」上：用户还没动手，不能先替他给整段框一个自动判定（少了这条：拖第一个字就把整段设成了引擎自己判）', () => {
  assert.equal(defaultOverrideChoice(declaredDir), 'all_zh')
  const narrow = hanOverrideDirection('auto_zh_ja_yue', 'zh', {
    id: 'narrow', language: { param: 'lang', choices: [{ value: 'auto' }, { value: 'en' }] },
  })
  assert.equal(defaultOverrideChoice(narrow), 'en')
  assert.equal(defaultOverrideChoice(null), 'zh', '引擎还没读出来时这一栏不开，初值也不能抛')
})

//  开不开

test('名片没有语种落点时这一栏不开：候选表是 null（少了这条：画出一栏点了没用的东西，而选了之后什么都不会发生）', () => {
  assert.equal(overrideChoices(NO_LANDING), null)
  assert.equal(hanOverrideDirection('auto_zh_ja_yue', 'zh', NO_LANDING), null)
})

test('⭐ 名片有语种落点但没声明取值范围时回落平台那份表，和语言栏同一个落点（少了这条：框选一栏比语言栏先关门，而语言栏照旧在发一个值）', () => {
  const choices = overrideChoices(ONLY_MAPS)
  assert.ok(Array.isArray(choices) && choices.length)
  assert.ok(choices.some(c => c.value === NO_SET_LANG), '回落的那一份也要有「不指定」')
  // 引擎还没读出来（null）时照常显示：漏一栏比多一栏难发现，与语言栏同一判据。
  assert.ok(overrideChoices(null).length > 0)
})

//  会不会丢

test('⭐⭐ 按名片写法框的那一条不被静默丢掉：产出、回读、剪枝三步都认它（少了这条：用户从候选里挑了 all_yue，框选当场失效而界面没有任何一处说为什么）', () => {
  const forced = [
    { index: 0, char: '你', lang: 'all_yue' },
    { index: 1, char: '好', lang: 'all_zh' },
    { index: 2, char: '吗', lang: NO_SET_LANG },
  ]
  const text = '你好吗'
  const map = normalizeAssignments(forced, declaredDir, text)
  assert.deepEqual(map, { 0: 'all_yue', 1: 'all_zh', 2: NO_SET_LANG })
  assert.deepEqual(assignmentList(map, text), forced)
  assert.deepEqual(buildLangOverrides(declaredDir, forced, text), { '@0': 'all_yue', '@1': 'all_zh', '@2': NO_SET_LANG })
  assert.deepEqual(pruneForced(forced, text), forced)
  // 回读回来的条目只带下标与写法：字名是当初存进去时的说明，不参与匹配。
  assert.deepEqual(parseLangOverrides(buildLangOverrides(declaredDir, forced, text)),
    forced.map(({ index, lang }) => ({ index, lang })))
  assert.ok(isLiveAssignment(text, 0, 'all_yue'), '一条名片写法的覆盖在它指的位置上就是活的')
})

test('形状不对的条目照旧丢：只按字名的旧形式、空写法、非整数下标（少了这条：一次按字名的旧选择会悄悄套到每一次出现上）', () => {
  const bad = [
    { index: 0, lang: '' },
    { index: 1, lang: '   ' },
    { index: '2', lang: 'all_yue' },
    { char: '你', lang: 'all_yue' },
    { index: 3, lang: 42 },
    { index: 4, lang: null },
  ]
  assert.deepEqual(normalizeAssignments(bad, declaredDir, '你好吗谢谢'), {})
  assert.deepEqual(parseLangOverrides(bad), [])
  assert.equal(buildLangOverrides(declaredDir, bad, '你好吗谢谢'), undefined)
})

test('整段手势对名片写法一样能叠加与取消（少了这条：换一台用 all_ 前缀写法的引擎，同一档重复框两次清不掉）', () => {
  const positions = [{ index: 0 }, { index: 1 }]
  const once = applyHanRange({}, positions, 'all_yue')
  assert.deepEqual(once.map, { 0: 'all_yue', 1: 'all_yue' })
  assert.equal(once.cleared, false)
  const twice = applyHanRange(once.map, positions, 'all_yue')
  assert.deepEqual(twice.map, {})
  assert.equal(twice.cleared, true)
})

test('校对区按候选表的顺序分组，族名之外的写法也有一组（少了这条：按平台那三个词排组时，all_yue 那一组整个消失，用户看得见高亮的字却看不见它的读音格）', () => {
  const items = [
    { index: 0, lang: 'all_yue' },
    { index: 1, lang: 'all_zh' },
    { index: 2, lang: 'yue' },
    { index: 3, lang: 'custom_writing' },
  ]
  assert.deepEqual(groupAssignmentsByLang(items, declaredDir.choices).map(g => g.lang),
    ['all_zh', 'all_yue', 'yue', 'custom_writing'])
  assert.deepEqual(groupAssignmentsByLang(items, null).map(g => g.lang),
    ['all_yue', 'all_zh', 'yue', 'custom_writing'], '候选表缺席时按第一次出现的顺序，一条都不许丢')
  assert.deepEqual(groupAssignmentsByLang([], declaredDir.choices), [])
})

test('上色按族折一次：zh 与 all_zh 是同一种颜色（少了这条：同一件事两种写法画成两色，用户会以为框选了两种不同的东西）', () => {
  assert.equal(hanLangFamily('all_yue'), 'yue')
  assert.equal(hanLangFamily('zh'), 'zh')
  assert.equal(hanLangFamily('all_ko'), 'ko')
  assert.equal(hanLangFamily(NO_SET_LANG), NO_SET_LANG, '「不指定」不是一个族，不许被折成某个语种')
  assert.equal(hanLangFamily('auto_zh_ja_yue'), 'auto_zh_ja_yue', 'Auto 那一档归不出族，原样交给中性色')
})

//  界面真的按这几条走（源码钉子，形状与 targetLangGate 那一条一致）

test('候选先问名片：overrideChoices 里 languageChoices(engine) 是主，平台那份表只能是回落的右半边（少了这条：这一栏改回自己写死一串，守卫就查不出来了）', () => {
  assert.match(HANLIB, /withNoSetChoice\(languageChoices\(engine\)\s*\|\|/,
    '框选与语言栏必须同一个来源：两处不同源时语言栏里有的写法在这一栏选不到')
  assert.doesNotMatch(HANLIB, /choices:\s*HAN_LANGS/,
    'direction.choices 不许再交平台那三个词：那是其中一台引擎的私有写法')
})

test('框选那一栏不再引用写死的那三个平台词（少了这条：候选表换了来源而渲染处还按老词排，名片的写法就画不出选项）', () => {
  assert.doesNotMatch(PICKER, /HAN_LANGS/, '这一栏里出现一次就是还有一处在按平台词筛')
  assert.match(PICKER, /direction\.choices\.map\(/, '选项必须来自那张按名片长出来的候选表')
  assert.match(PICKER, /groupAssignmentsByLang\(/, '校对区的分组必须跟着候选表，不是跟着平台那三个词')
})

test('方块角上那个短标记问的是 segmentName，不是族名（少了这条：选了「不指定」再拖，每个字角上印出 NO_SET 那串代码里的名字，界面上别处都写「不指定」）', () => {
  assert.match(PICKER, /\{explicit && <span[^\n]*\{segmentName\(t, explicit\)\}/,
    '标记那一格要走界面那两句词')
  assert.doesNotMatch(PICKER, /hanLangFamily\(explicit\)/,
    '族名那条路对「不指定」不成立：hanLangFamily 认不出它，会把哨兵原样印出来')
  // 只有这一格会拿到 NO_SET_LANG 去显示：上表与图例两处早已走 optionName / segmentName。
  assert.match(PICKER, /function segmentName\(t, lang\) \{\n\s*return lang === NO_SET_LANG \? t\('No Set', '不指定'\)/)
})

test('每个 hanOverrideDirection 的调用点都把引擎交进去（少了这条：那一点的候选还是平台那份表，换了名片写法的那台在这一页上仍然静默失效）', () => {
  for (const src of CALL_SITES) {
    const calls = src.match(/hanOverrideDirection\([^)]*\)/g) || []
    assert.ok(calls.length, '调用点不见了：候选来源这一条就没人接')
    for (const call of calls) {
      assert.match(call, /,\s*engine\)?$/, `${call} 没把引擎交进去`)
    }
  }
})

test('框选发到读音接口的仍然是族名（少了这条：名片的写法被当成记法档位递过去，换一台引擎就问不到任何候选读音，界面只是空着、不报错）', () => {
  assert.match(PICKER, /const family = hanLangFamily\(item\.lang\)/)
  assert.match(PICKER, /body: \{ text: item\.char, lang: family, engine_id: engineId \}/,
    '/api/pron/preview 的 lang 是平台内部的记法档位，不是发给引擎的那个语种写法')
  assert.match(PICKER, /item\.lang === NO_SET_LANG/, '停在「不指定」的位置没有语种可问，不许替它猜一个')
})

test('投递用的写法与界面用的族名是分开的两件事（少了这条：为了上色或分组把写法改写一遍，发出去的和用户选的就不是同一个值）', () => {
  const forced = [{ index: 0, char: '你', lang: 'all_yue' }]
  // 发出去的那一份：原样。
  assert.deepEqual(buildLangOverrides(declaredDir, forced, '你'), { '@0': 'all_yue' })
  // 界面那一侧：折成族。
  assert.equal(hanLangFamily('all_yue'), 'yue')
  assert.deepEqual(languageChoices(DECLARED).map(c => c.value), ['auto_zh_ja_yue', 'all_zh', 'all_yue'])
})
