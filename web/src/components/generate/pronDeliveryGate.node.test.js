//  读音那一格：投递方式、记法与「没有落点就不开」都跟着名片的 pron 声明走
//
// 起因和语言栏那一格是同一个症状的另一半：界面假设每台引擎都收 GPT-SoVITS 那种带外覆盖，
// 换一台只认文本里内联标记的引擎，面板照样能填、值照样发，引擎读到的是没被改过的原文。
// 用户改了读音、声音没变、也不报错。
//
// 三种投递方式是同一次输入的三种出口，不是三套界面：
//   开不开    = 名片有没有声明 pron 段（空排 = 这台没有读音落点，界面明说）
//   能选什么  = 名片 pron.modes 声明的那一排，顺序原样保留（第一个就是它的默认）
//   那一格填什么记法 = 名片 pron.notation 按语言给的那个词
// 后端那一半（读名片、按方式生成发出去的文本）在 lib/engines/pronField.node.test.js
// 和 lib/engines/pronDelivery.node.test.js 里。

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

import {
  PRON_MODES, PRON_MODE_LABEL, NOTATION_LABEL,
  pronModes, hasPronBar, initialPronMode, pronNotation,
} from '../../lib/engines.js'

const require = createRequire(import.meta.url)
// 后端那一侧的明表：三个词、一个不多一个不少，前端不许自己加第四种。
const { DELIVERY_MODES, NOTATIONS } = require('../../../../lib/engines/profile/pron.js')

const GEN = fileURLToPath(new URL('./GenerateTab.jsx', import.meta.url))
const PANEL = fileURLToPath(new URL('../pron/PronPanel.jsx', import.meta.url))
const MODAL = fileURLToPath(new URL('../pron/TextPrepModal.jsx', import.meta.url))

// 三种真实形状：只收带外的 GSV / 三种都收的假想引擎 / 后端明说没有落点的引擎。
const OVERRIDES_ONLY = {
  id: 'gpt-sovits',
  pron: { modes: ['overrides'], notation: { zh: 'pinyin', yue: 'jyutping', ja: 'kana', en: 'arpabet', ko: 'hangul' }, inline_template: null },
}
const ALL_THREE = {
  id: 'markup-engine',
  pron: { modes: ['inline', 'overrides', 'phonemes'], notation: { zh: 'pinyin' }, inline_template: '{word}[{reading}]' },
}
const NO_LANDING = { id: 'indextts2.5', pron: null }

//  开不开

test('⭐ 三个投递方式的词表与后端 pron.js 的明表逐字一致，⛔ 不许前端自己多出第四种', () => {
  assert.deepEqual(PRON_MODES, [...DELIVERY_MODES])
  assert.deepEqual(Object.keys(PRON_MODE_LABEL), PRON_MODES,
    '标签表必须逐个盖住这三个词：漏一个，下拉里就会出现一个只显示英文键名的选项')
})

test('⭐ 名片声明了 pron 才开这一格；空排是后端明说「没有落点」，就不开', () => {
  assert.deepEqual(pronModes(OVERRIDES_ONLY), ['overrides'])
  assert.equal(hasPronBar(OVERRIDES_ONLY), true)
  assert.deepEqual(pronModes(NO_LANDING), [])
  assert.equal(hasPronBar(NO_LANDING), false, '没落点还开一格，填进去的读音会发到一个引擎读不到的地方')
})

test('后端还没给 pron 这个键时按今天的带外老路开：版本错位不许把读音校对整个吃掉', () => {
  assert.deepEqual(pronModes({ id: 'old-backend', mapped_keys: ['text'] }), ['overrides'])
  assert.equal(hasPronBar({ id: 'old-backend' }), true)
  // 引擎列表还没读出来时照常开：漏一个控件比多一个控件难发现。
  assert.equal(hasPronBar(null), true)
})

test('名片里混进平台不认识的投递方式时丢掉它，⛔ 不许画一个发不出去的选择', () => {
  const engine = { id: 'typo', pron: { modes: ['inline', 'ssml', 'phonemes'] } }
  assert.deepEqual(pronModes(engine), ['inline', 'phonemes'])
})

//  能选什么 / 初值是什么

test('能选的就是名片声明的那一排，顺序原样保留（第一个是那台引擎的默认）', () => {
  assert.deepEqual(pronModes(ALL_THREE), ['inline', 'overrides', 'phonemes'])
  assert.equal(initialPronMode(ALL_THREE, undefined), 'inline')
})

test('⭐ 记住的方式不在新引擎的声明里时不许沿用：回落到它声明的第一个', () => {
  // 按引擎存就是为了这一条：全局记一个 inline，落到只收带外的引擎上
  // 成了一次选不出也发不出的选择，而它看上去像是用户自己选的。
  assert.equal(initialPronMode(OVERRIDES_ONLY, 'inline'), 'overrides')
  assert.equal(initialPronMode(OVERRIDES_ONLY, 'overrides'), 'overrides')
})

test('没有落点的引擎没有初值可用：给 undefined，请求里就不带 pron_mode', () => {
  assert.equal(initialPronMode(NO_LANDING, 'overrides'), undefined)
})

//  那一格填什么记法

test('记法来自名片 pron.notation：声明了哪个语言就用哪个词', () => {
  assert.equal(pronNotation(OVERRIDES_ONLY, 'ja'), NOTATION_LABEL.kana)
  assert.equal(pronNotation(OVERRIDES_ONLY, 'en'), NOTATION_LABEL.arpabet)
})

test('名片没声明记法时给 null，由面板保留自己的回落；⛔ 界面不许按语言自己编', () => {
  assert.equal(pronNotation(NO_LANDING, 'zh'), null)
  assert.equal(pronNotation({ id: 'x', pron: { modes: ['overrides'], notation: null } }, 'zh'), null)
  assert.equal(pronNotation(OVERRIDES_ONLY, 'fr'), null, '名片没说过这个语言，就不能替它说')
})

test('NOTATION_LABEL 盖住后端认识的每个记法词', () => {
  for (const word of NOTATIONS) {
    assert.ok(NOTATION_LABEL[word], `${word} 是名片能写的记法词，面板里却没有它的说法`)
  }
})

//  界面真的按这几只走（源码钉子）

test('下拉的选项来自 pronModes(engine)，⛔ 不是界面自己写死的三种', () => {
  const src = readFileSync(GEN, 'utf8')
  const gate = src.match(/hasPronBar\(engine\)\s*&&/)
  assert.ok(gate, '投递方式这一格必须按名片的 pron 声明显隐')
  const between = src.slice(gate.index, gate.index + 900)
  assert.match(between, /deliveryModes\.map/, '选项只能来自名片声明的那一排')
  assert.doesNotMatch(between, /PRON_MODES\.map/, 'PRON_MODES 是词表，不是这台引擎能收的方式')
})

test('投递方式按引擎存（generate.pronMode.byEngine），⛔ 不按全局存一份', () => {
  const src = readFileSync(GEN, 'utf8')
  assert.match(
    src,
    /usePersistentState\('generate\.pronMode\.byEngine'/,
    '与「默认切分」同一类偏好：换引擎回到那台自己的声明，全局记一个值会跨台串味',
  )
  assert.match(src, /\[engine\.id\]:\s*e\.target\.value/, '写回时要按引擎 id 分格')
})

test('请求体带 pron_mode，值来自名片那一排的筛选', () => {
  const src = readFileSync(GEN, 'utf8')
  assert.match(src, /pron_mode:\s*pronMode,/,
    '少了这一句，面板选的是什么后端都不知道：它只会按带外那条老路发')
  assert.match(src, /const pronMode = initialPronMode\(engine,/, '初值必须过一遍名片的声明')
})

test('弹窗把名片声明的方式与记法一路传到读音面板（4 个渲染点里只有合成页传，其余按下发不传处理）', () => {
  const src = readFileSync(MODAL, 'utf8')
  assert.match(src, /deliveryModes=\{deliveryModes\}/)
  assert.match(src, /notationByLang=\{notationByLang\}/)
})

test('⭐ 面板在没有落点时不开，并把补法说在界面上（指到名片的 pron.modes）', () => {
  const src = readFileSync(PANEL, 'utf8')
  assert.match(src, /if \(noLanding\) \{/, '没有落点必须提前返回，不许照旧画一堆输入框')
  const idx = src.indexOf('if (noLanding)')
  const block = src.slice(idx, idx + 900)
  assert.match(block, /pron\.modes/, '理由要说清去哪儿补，不能只说「暂不支持」')
})

test('那一格填什么记法先问名片：readingUnit 里 notationByLang 在回落之前', () => {
  const src = readFileSync(PANEL, 'utf8')
  const fn = src.match(/const readingUnit = \(segLang\) => \{[\s\S]*?\n  \}/)
  assert.ok(fn, 'readingUnit 得是可检查的函数体')
  assert.ok(fn[0].indexOf('notationByLang') < fn[0].indexOf("=== 'ja'"),
    '名片声明的记法必须先判；按语言写死的那份回落只能在它后面')
})
