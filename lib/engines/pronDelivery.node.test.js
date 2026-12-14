'use strict'

// 读音的出口：deliverText 把「原文 + 覆盖 + 名片声明的投递方式」生成发出去的文本。
//
// 这个文件里最硬的一条是第 1 条：overrides 那一档必须逐字不动文本。
// 它是 GPT-SoVITS 今天唯一的走法，这一刀不许改它：改了就不是重构而是换行为。

const test = require('node:test')
const assert = require('node:assert')

const { deliverText, collectSpans } = require('./pronDelivery')

const INLINE = { modes: ['inline'], inline_template: '{word}[{reading}]' }
const PHONEME = { modes: ['phonemes'] }
const BOTH = { modes: ['overrides', 'inline'], inline_template: '{word}({reading})' }

//  1. 带外那一档：文本逐字不动

test('⭐ overrides 档把文本原样交回去，一个字符都不动（今天的行为）', () => {
  const text = '乐句唱得很好'
  const overrides = { zh: { 乐句: ['yue4', 'ju4'] } }
  const r = deliverText(text, { modes: ['overrides'] }, 'overrides', overrides)
  assert.equal(r.text, text)
  assert.equal(r.changed, false)
  assert.equal(r.applied, 0)
  assert.equal(r.missed.length, 0, '带外那一档不在这里核位置：位置由引擎自己在 g2p 上解释')
})

test('mode 不传（老请求没有这一栏）等于 overrides：不许因为加了这一格而改掉今天的发送', () => {
  const r = deliverText('你好', { modes: ['overrides'] }, undefined, { zh: { 你好: ['ni3', 'hao3'] } })
  assert.equal(r.text, '你好')
  assert.equal(r.sent, 'overrides')
})

test('⭐⭐ 名片没写 pron 段的引擎，只要没点名要改写文本的投递方式，就一个字节都不许多改', () => {
  // 这一条守的是透传面：/v1/audio/speech 与流式那条支从不发 pron_mode，配方里带的读音
  // 照旧由 payload_keys 那道门决定发不发。把这里改成「报错」会让老名片装的引擎突然发不出声音，
  // 而它们今天本来就能出声。
  const bag = { zh: { 你好: ['ni3', 'hao3'] } }
  for (const mode of [undefined, null, 'overrides']) {
    const r = deliverText('你好', null, mode, bag)
    assert.equal(r.text, '你好')
    assert.equal(r.changed, false)
    assert.equal(r.sent, null, '没有 pron 段时不宣称投递方式：那份覆盖归 payload_keys 管，不归这里')
  }
})

test('名片只声明 inline（没声明 overrides）而请求没点投递方式 ⇒ 仍逐字不变，不响', () => {
  // 上一条的另一半：透传面从不发 pron_mode，所以「这台收不了带外」在请求没表态时
  // 不足以构成报错理由。它现在的后果是覆盖发不出去、声音照旧，那是要进留痕的一笔，
  // 不是在这里响的请求级错误。
  const r = deliverText('你好', { modes: ['inline'], inline_template: '{word}[{reading}]' },
    undefined, { zh: { 你好: ['ni3', 'hao3'] } })
  assert.equal(r.text, '你好')
  assert.equal(r.changed, false)
  assert.equal(r.sent, 'overrides', '没点档就仍按带外报；留痕要补的是「名片没声明这一档」那句')
})

//  2. 没有落点 / 越界

test('⭐ 名片没声明 pron、而这次点名要 inline ⇒ 响，不许静默发改写不了的原文', () => {
  assert.throws(() => deliverText('你好', null, 'inline', { zh: { 你好: ['ni3'] } }), (e) => {
    assert.equal(e.code, 'PRON_NO_LANDING')
    assert.match(e.message, /名片没声明 pron 段/)
    return true
  })
})

test('没声明 pron、也没带覆盖 ⇒ 正常合成（不能因为这一格不开就发不出声音）', () => {
  const r = deliverText('你好', null, 'overrides', undefined)
  assert.equal(r.text, '你好')
  assert.equal(r.changed, false)
})

test('⭐ 投递方式不在名片声明的范围里 ⇒ 响：这是界面上选错了，不是引擎该收的', () => {
  assert.throws(() => deliverText('你好', { modes: ['overrides'] }, 'phonemes', { zh: { 你好: ['ni3'] } }), (e) => {
    assert.equal(e.code, 'PRON_MODE_NOT_DECLARED')
    assert.match(e.message, /pron\.modes 声明的是 overrides/)
    return true
  })
})

//  3. 文本内联

test('内联：词级覆盖命中一处，按名片给的模板拼进文本', () => {
  const r = deliverText('唱乐句', INLINE, 'inline', { zh: { 乐句: ['yue4', 'ju4'] } })
  assert.equal(r.text, '唱乐句[yue4 ju4]')
  assert.equal(r.changed, true)
  assert.equal(r.applied, 1)
})

test('内联：同一个词出现两次就拼两次（与引擎侧「词级覆盖对每次出现都生效」一致）', () => {
  const r = deliverText('乐句和乐句', INLINE, 'inline', { zh: { 乐句: ['yue4'] } })
  assert.equal(r.text, '乐句[yue4]和乐句[yue4]')
  assert.equal(r.applied, 2)
})

test('内联：模板原样来自名片，平台不改它', () => {
  const r = deliverText('你好', { modes: ['inline'], inline_template: '〔{reading}〕{word}' },
    'inline', { zh: { 你: ['ni2'] } })
  assert.equal(r.text, '〔ni2〕你好')
})

test('内联：出现序号只改那一次（0 是第一次，* 是全部）', () => {
  const en = { modes: ['inline'], inline_template: '{word}[{reading}]' }
  const r = deliverText('live to live', en, 'inline', { en: { live: { 1: ['L IY V'] } } })
  assert.equal(r.text, 'live to live[L IY V]')

  const all = deliverText('live to live', en, 'inline', { en: { live: { '*': ['L IY V'] } } })
  assert.equal(all.text, 'live[L IY V] to live[L IY V]')
})

test('⭐ 内联：位置键 @N:字，N 是段内码点坐标', () => {
  const r = deliverText('行路难', INLINE, 'inline', { zh: { '@0:行': ['xing2'] } })
  assert.equal(r.text, '行[xing2]路难')
})

test('内联：位置不符时报错要指名是第几个位置，不许按词随便找一处套上', () => {
  // 这一条是这一档的存在理由：@N 套错位置不会报错，只会把标记拼在别的字后面，
  // 症状是「改了读音而声音没变」。
  assert.throws(() => deliverText('行路难', INLINE, 'inline', { zh: { '@1:行': ['xing2'] } }), (e) => {
    assert.equal(e.code, 'PRON_SPAN_NOT_FOUND')
    assert.match(e.message, /@1 起是 "路"/, e.message)
    assert.match(e.message, /位置不符/)
    return true
  })
})

test('⭐ 覆盖一处都没套上 ⇒ 抛；部分套上 ⇒ 发出去并把没套上的留在 missed 里', () => {
  const partial = deliverText('唱乐句', INLINE, 'inline', { zh: { 乐句: ['yue4'], 长江: ['chang2'] } })
  assert.equal(partial.text, '唱乐句[yue4]')
  assert.equal(partial.applied, 1)
  assert.equal(partial.missed.length, 1)
  assert.match(partial.missed[0].reason, /找不到/)

  assert.throws(() => deliverText('唱乐句', INLINE, 'inline', { zh: { 长江: ['chang2'] } }),
    (e) => e.code === 'PRON_SPAN_NOT_FOUND')
})

//  4. 音素输入

test('音素输入：命中的那一段换成读法，那几个字不再作为原文发过去', () => {
  const r = deliverText('唱乐句', PHONEME, 'phonemes', { zh: { 乐句: ['yue4', 'ju4'] } })
  assert.equal(r.text, '唱yue4 ju4')
  assert.equal(r.changed, true)
})

test('⭐ 音素输入不留原文：这一段被整段覆盖时发出去的就只有读音', () => {
  // 这就是 owner 说的「我不输入文本只输入音素」那一端：同一套输入，出口不同。
  const r = deliverText('你好', PHONEME, 'phonemes', { zh: { 你好: ['ni3', 'hao3'] } })
  assert.equal(r.text, 'ni3 hao3')
})

test('音素输入读法是空串 ⇒ 不拼空洞，并且响（一处都没套上就是这一批覆盖全都落空）', () => {
  assert.throws(() => deliverText('你好', PHONEME, 'phonemes', { zh: { 你好: [] } }), (e) => {
    assert.equal(e.code, 'PRON_SPAN_NOT_FOUND')
    assert.match(e.message, /读法是空的/, '报错要说清是空读法，不是找不到那个词')
    return true
  })
  // 旁边有一条真能套上时不抛：空洞不拼，其余照发，落空那条留在 missed 里。
  const partly = deliverText('你好世界', PHONEME, 'phonemes', { zh: { 你好: ['ni3', 'hao3'], 世界: [] } })
  assert.equal(partly.text, 'ni3 hao3世界')
  assert.equal(partly.applied, 1)
  assert.equal(partly.missed.length, 1)
})

//  5. 坐标与形状

test('⭐ 码点坐标：前面有增补平面字符（代理对）时位置仍然对', () => {
  // 界面记的是 Unicode 码点位置，JS 的 indexOf/slice 走 UTF-16 码元。
  // 不换算的后果不是报错，是把标记拼到错的那个字后面。
  const text = '😀行路难'
  const r = deliverText(text, INLINE, 'inline', { zh: { '@1:行': ['xing2'] } })
  assert.equal(r.text, '😀行[xing2]路难')
})

test('多条覆盖命中同一处时只套一层，留下的那条按覆盖里的先后定（不叠两遍标记）', () => {
  const r = deliverText('乐句', INLINE, 'inline', { zh: { 乐句: ['yue4', 'ju4'] }, yue: { 乐句: ['ngok6'] } })
  assert.equal(r.applied, 1, '套上去的只有一处')
  assert.equal(r.text, '乐句[yue4 ju4]', '先出现的那条赢：这里不宣称任何一台引擎的优先级语义，只保证同一份请求两次拼出同一个串')
  assert.equal(r.missed.length, 1)
  assert.match(r.missed[0].reason, /已经被前一条覆盖改过/)
})

test('形状不对的覆盖（数组、字符串、null）不炸，按没有覆盖处理', () => {
  for (const bad of [undefined, null, 'x', [], 42]) {
    const r = deliverText('你好', INLINE, 'inline', bad)
    assert.equal(r.applied, 0)
    assert.equal(r.changed, false)
  }
  assert.deepEqual(collectSpans({ zh: '不是桶' }), [])
})

test('桶里混着嵌套语言的壳（词 -> {出现序号}）时按出现序号展开', () => {
  const spans = collectSpans({ en: { live: { 0: ['L', 'IY1', 'V'], '*': ['L', 'AH1', 'V'] } } })
  assert.equal(spans.length, 2)
  assert.deepEqual(spans.map(s => s.occurrence), ['0', '*'])
  assert.equal(spans[0].reading, 'L IY1 V', '一排读法用空格连成一个串填进模板')
})

test('Both：名片同时声明带外与内联时，本次用哪一种是请求说了算', () => {
  const o = deliverText('乐句', BOTH, 'overrides', { zh: { 乐句: ['yue4'] } })
  assert.equal(o.text, '乐句')
  const i = deliverText('乐句', BOTH, 'inline', { zh: { 乐句: ['yue4'] } })
  assert.equal(i.text, '乐句(yue4)')
})
