'use strict'

// buildLangRuns：第一次切段（按语种折成语种族）的规则。
// 这里只验折族本身：族数、每族的边界与语种、以及「拼起来等于原文」这条硬约束。
// 少数几条会把折出来的族过一次按长度的切段，量的只是「折出几族 ⇒ 发出去几段」这一格；
// 切段预算的取值、请求体的形状、引擎的语种取值词表都不在本文件里（词表属于名片那一格）。
// 每条测试名后面的括号写的是「这条不钉住的话，症状是什么」。

const test = require('node:test')
const assert = require('node:assert')

const { buildLangRuns } = require('./langRuns')
const { splitJapaneseText } = require('./text')

// 产物不变量：相邻族首尾相接、不重叠、每族至少一个字符，相邻两族的语种写法必须不同，
// text 由 start/end 决定，全部拼起来等于原文。
// 折族发生在切段之前，这里丢一个字符后面没有地方能找回来；相邻两族语种相同则说明
// 在一处没换语种的地方多切了一段。
function assertCovers(runs, text) {
  const chars = Array.from(text)
  let cursor = 0
  runs.forEach((run, i) => {
    assert.equal(run.start, cursor, `族之间断开：${JSON.stringify(runs)}`)
    assert.ok(run.end > run.start, `出现零长度的一族：${JSON.stringify(run)}`)
    assert.equal(run.text, chars.slice(run.start, run.end).join(''))
    if (i > 0) {
      assert.notEqual(run.lang, runs[i - 1].lang, `相邻两族语种写法相同：${JSON.stringify(runs)}`)
    }
    cursor = run.end
  })
  assert.equal(cursor, chars.length, `最后没有收到原文末尾：${JSON.stringify(runs)}`)
  assert.equal(runs.map((r) => r.text).join(''), text, '折族改了原文')
}

test('无覆盖时恰好一族、lang 是 null、text 等于原文（少了这条：不框语种也会被折成多族，白多几次请求）', () => {
  for (const overrides of [undefined, null, {}]) {
    const runs = buildLangRuns('你好世界', overrides)
    assert.equal(runs.length, 1)
    assert.deepEqual(runs[0], { start: 0, end: 4, text: '你好世界', lang: null })
  }
})

test('无效条目一律忽略且不报错、不改变族数（少了这条：界面留下的越界旧条目会让一次正常合成直接失败）', () => {
  const text = '你好'
  const noise = {
    '@9': 'ja',            // 越界
    '@-1': 'ja',           // 负下标不是这个形状
    '@1x': 'ja',           // 非 @N 键
    'lang': 'ja',          // 顶层语种键，不是位置键
    '@0': '',              // 空值
    '@1': null,            // 非字符串
    '@1a': 1,              // 非字符串且键形也不对
  }
  assert.equal(buildLangRuns(text, noise).length, 1, '全是无效条目时应当只有一族')
  assert.deepEqual(buildLangRuns(text, noise)[0], { start: 0, end: 2, text: '你好', lang: null })

  // 有效条目照常成族，无效的那些一条都不许多切出族来。
  const mixed = buildLangRuns(text, { ...noise, '@0': 'ja' })
  assert.equal(mixed.length, 2, `无效条目多切出了族：${JSON.stringify(mixed)}`)
  assertCovers(mixed, text)
})

test('空文本返回恰好一族（长度为 0）而不是空数组（少了这条：调用方要多处理一种「一族都没有」的形状）', () => {
  const runs = buildLangRuns('', { '@0': 'ja' })
  assert.equal(runs.length, 1)
  assert.deepEqual(runs[0], { start: 0, end: 0, text: '', lang: null })
  // 长度为 0 的这一族再过按长度的切段得零段，与今天的空文本结果一致。
  assert.deepEqual(splitJapaneseText(runs[0].text, { softLimit: 10, hardLimit: 20 }), [])
})

test('连续同语种框选合成一族（少了这条：框三十个字就产三十族，段数跟着框选条数涨）', () => {
  const text = '一二三四五六'
  const overrides = {}
  for (let i = 0; i < text.length; i++) overrides[`@${i}`] = 'ja'
  const runs = buildLangRuns(text, overrides)
  assert.equal(runs.length, 1, JSON.stringify(runs))
  assert.deepEqual(runs[0], { start: 0, end: 6, text: text, lang: 'ja' })
})

test('语种写法换了才加一族：族数等于换的次数加一，每族的 lang 按位置正确（少了这条：混说会被折成一族，两种读法糊在同一段里）', () => {
  const text = '你好hello世界'
  const runs = buildLangRuns(text, { '@0': 'zh', '@1': 'zh', '@7': 'ja', '@8': 'ja' })
  const changes = runs.filter((r, i) => i > 0 && r.lang !== runs[i - 1].lang).length
  assert.equal(runs.length, changes + 1, `族数不是在语种换写的地方涨出来的：${JSON.stringify(runs)}`)
  assert.equal(changes, 2)
  assert.deepEqual(runs.map((r) => [r.start, r.end, r.lang]), [
    [0, 2, 'zh'],
    [2, 7, null],   // 没框的那几个位置自成一族：这一族没有声明语种，用请求自己带的那个
    [7, 9, 'ja'],
  ])
  assertCovers(runs, text)
})

test('同一个语种框成两处、中间只隔空白：并完是一族而不是两族（少了这条：没换语种的地方也会多一次投递）', () => {
  const text = '你好 世界'
  const runs = buildLangRuns(text, { '@0': 'ja', '@1': 'ja', '@3': 'ja', '@4': 'ja' })
  assert.deepEqual(runs.map((r) => [r.text, r.lang]), [['你好 世界', 'ja']])
  assertCovers(runs, text)
})

test('所有 run 的 text 依次拼起来逐字符等于原文（少了这条：空白、标点会在折族时悄悄丢掉）', () => {
  const text = 'かな漢字😀 English 混合  尾巴\n结尾'
  const chars = Array.from(text)
  const overrides = {}
  // 每隔一个不规则距离框一族，制造多次语种换写，剩下的位置留白。
  for (let i = 1; i < chars.length; i += 3) overrides[`@${i}`] = i % 6 === 1 ? 'ja' : 'zh'
  const runs = buildLangRuns(text, overrides)
  assert.ok(runs.length > 3, `这组框选本该折出多族，只出了 ${runs.length} 族`)
  assertCovers(runs, text)
})

test('码点下标不是 UTF-16 下标：星芒平面字符之后的框选落在正确的字上（少了这条：半个码元会被当成一个位置，切出来带孤立代理项）', () => {
  const text = '甲😀乙丙'
  // 码点编号：甲=0，那个 emoji=1，乙=2，丙=3。UTF-16 码元编号里 乙 是 3，
  // 照它切就会切在代理对中间。
  const runs = buildLangRuns(text, { '@2': 'ja', '@3': 'ja' })
  assert.deepEqual(runs.map((r) => r.text), ['甲😀', '乙丙'])
  assertCovers(runs, text)
})

test('星芒平面字符自己被框住时整字成一族，不被劈开（少了这条：一个 emoji 会变成两族，音频里多出一次断口）', () => {
  const runs = buildLangRuns('a😀b', { '@1': 'en' })
  assert.deepEqual(runs.map((r) => [r.text, r.lang]), [['a', null], ['😀', 'en'], ['b', null]])
  assertCovers(runs, 'a😀b')
})

test('纯空白的一族并进前一族（少了这条：段间那个空格会单独发一次请求，音频里多一段静音）', () => {
  // 框在空格上：它自成一族，语种写法是 ja，但整族只有空白。
  const boxed = buildLangRuns('你好 世界', { '@0': 'ko', '@1': 'ko', '@2': 'ja', '@3': 'zh', '@4': 'zh' })
  assert.deepEqual(boxed.map((r) => [r.text, r.lang]), [['你好 ', 'ko'], ['世界', 'zh']])
  assertCovers(boxed, '你好 世界')

  // 空格没框：它本来就以 lang 为 null 自成一族，同样不许多成一段。
  const unboxed = buildLangRuns('你好 世界', { '@0': 'ko', '@1': 'ko', '@3': 'zh', '@4': 'zh' })
  assert.deepEqual(unboxed.map((r) => [r.text, r.lang]), [['你好 ', 'ko'], ['世界', 'zh']])
  assertCovers(unboxed, '你好 世界')

  // 尾部的空白族没有后族可去，并进前一族。
  const trailing = buildLangRuns('你好  ', { '@0': 'ko', '@1': 'ko' })
  assert.deepEqual(trailing.map((r) => [r.text, r.lang]), [['你好  ', 'ko']])
})

test('开头的空白族没有前族可并，并给后一族（少了这条：首段会是静音，段间空隙跟着变长）', () => {
  const runs = buildLangRuns(' 你好', { '@1': 'ja', '@2': 'ja' })
  assert.equal(runs.length, 1, JSON.stringify(runs))
  assert.deepEqual(runs[0], { start: 0, end: 3, text: ' 你好', lang: 'ja' })
  assertCovers(runs, ' 你好')
})

test('整篇都是空白时只剩一族，覆盖全文且不丢字符（少了这条：折族会交出零族或几段静音）', () => {
  const text = '\t \n'
  const runs = buildLangRuns(text, { '@0': 'ja', '@2': 'zh' })
  assert.equal(runs.length, 1, JSON.stringify(runs))
  assert.equal(runs[0].text, text)
  assert.equal(runs[0].start, 0)
  assert.equal(runs[0].end, Array.from(text).length)
  // 语种取最先那一族：这段空白过按长度的切段得零段，它的语种没有下游语义，
  // 但必须是确定的一个，否则同样输入两次会折出不同形状。
  assert.equal(runs[0].lang, 'ja')
})

test('一个字符的族照旧成族：平台不因为族短就把它并掉（少了这条：用户只框一个字时框选会整条失效）', () => {
  const runs = buildLangRuns('你好世界', { '@1': 'yue' })
  assert.deepEqual(runs.map((r) => [r.text, r.lang]), [['你', null], ['好', 'yue'], ['世界', null]])
  assertCovers(runs, '你好世界')
})

test('语种写法在本文件里不透明：任何非空字符串都照常成族，不比对取值词表（少了这条：平台会替引擎判一个它还没定的词表，框选会被静默吞掉）', () => {
  const text = '你好世界'
  for (const lang of ['zh-CN', 'ja', '全部中文', 'all_yue', 'ZZ']) {
    const runs = buildLangRuns(text, { '@0': lang, '@1': lang })
    assert.equal(runs.length, 2, JSON.stringify(runs))
    assert.equal(runs[0].lang, lang)
    assertCovers(runs, text)
  }
})

test('没框的标点族并进左邻那一族（少了这条：混说时那个句号会自成一族，发出去一段只含句号的投递）', () => {
  const text = '你好。世界'
  const runs = buildLangRuns(text, { '@0': 'zh', '@1': 'zh', '@3': 'ja', '@4': 'ja' })
  assert.deepEqual(runs.map((r) => [r.text, r.lang]), [['你好。', 'zh'], ['世界', 'ja']])
  assertCovers(runs, text)

  // 两族过一次按长度的切段：发出去的是两段，没有那一段只带一个句号。
  const deliveries = []
  for (const run of runs) deliveries.push(...splitJapaneseText(run.text, { softLimit: 10, hardLimit: 20 }))
  assert.deepEqual(deliveries, ['你好。', '世界'])
})

test('开头的标点族没有左邻，整族并给右邻（少了这条：一篇以顿号开头的混说会先投一段只含顿号的投递）', () => {
  const text = '、你好'
  const runs = buildLangRuns(text, { '@1': 'ja', '@2': 'ja' })
  assert.deepEqual(runs.map((r) => [r.text, r.lang]), [['、你好', 'ja']])
  assertCovers(runs, text)
})

test('标点与空白混在同一族时整族并进左邻，尾部的并给前族（少了这条：句号带换行那种尾巴会自成一族）', () => {
  const text = '你好。\n世界'
  const runs = buildLangRuns(text, { '@0': 'zh', '@1': 'zh', '@4': 'ja', '@5': 'ja' })
  assert.deepEqual(runs.map((r) => [r.text, r.lang]), [['你好。\n', 'zh'], ['世界', 'ja']])
  assertCovers(runs, text)

  // 结尾的标点后面没有族可去，并进前一族。
  const trailing = buildLangRuns('你好！', { '@0': 'ko', '@1': 'ko' })
  assert.deepEqual(trailing.map((r) => [r.text, r.lang]), [['你好！', 'ko']])
  assertCovers(trailing, '你好！')
})

test('标点族夹在两个不同语种之间时跟左邻，不跟右邻（少了这条：那个标点会被读进右邻那一段，语种边界跟着挪一个字）', () => {
  const text = '你好，世界'
  const runs = buildLangRuns(text, { '@0': 'zh', '@1': 'zh', '@3': 'ja', '@4': 'ja' })
  // 两族而不是三族：逗号落在左邻那一族里，过一次切段发出去的是两段而不是三段。
  assert.equal(runs.length, 2, `折出了三族：${JSON.stringify(runs)}`)
  assert.deepEqual(runs.map((r) => [r.text, r.lang]), [['你好，', 'zh'], ['世界', 'ja']])
  const deliveries = []
  for (const run of runs) deliveries.push(...splitJapaneseText(run.text, { softLimit: 10, hardLimit: 20 }))
  assert.deepEqual(deliveries, ['你好，', '世界'], `投递不是两段：${JSON.stringify(deliveries)}`)
  assertCovers(runs, text)
})

test('同一个语种框成两处、中间只隔标点：并完是一族而不是两族（少了这条：没换语种的地方也会多一次投递）', () => {
  const text = '你好，世界'
  const runs = buildLangRuns(text, { '@0': 'ja', '@1': 'ja', '@3': 'ja', '@4': 'ja' })
  assert.deepEqual(runs.map((r) => [r.text, r.lang]), [['你好，世界', 'ja']])
  assertCovers(runs, text)
})

test('整篇都是标点时只剩一族，覆盖全文且不丢字符（少了这条：折族会交出几段只含标点的投递）', () => {
  const text = '、。！'
  const runs = buildLangRuns(text, { '@0': 'ja', '@2': 'zh' })
  assert.equal(runs.length, 1, JSON.stringify(runs))
  assert.deepEqual(runs[0], { start: 0, end: Array.from(text).length, text, lang: 'ja' })
  // 语种取最先那一族，与整篇都是空白时同一条规则：同样两次输入必须折出同样形状。
  assertCovers(runs, text)
})

test('数字与字母不算可并的字符：整族是数字或字母时照旧自成一族（少了这条：要发音的内容会被并进邻族，等于替它换了一个读法）', () => {
  const digitText = '你好2024世界'
  const digits = buildLangRuns(digitText, { '@0': 'zh', '@1': 'zh', '@6': 'ja', '@7': 'ja' })
  assert.deepEqual(digits.map((r) => [r.text, r.lang]), [['你好', 'zh'], ['2024', null], ['世界', 'ja']])
  assertCovers(digits, digitText)

  const letterText = '你好ab世界'
  const letters = buildLangRuns(letterText, { '@0': 'zh', '@1': 'zh', '@4': 'ja', '@5': 'ja' })
  assert.deepEqual(letters.map((r) => [r.text, r.lang]), [['你好', 'zh'], ['ab', null], ['世界', 'ja']])
  assertCovers(letters, letterText)
})

test('省略号与音符记号算进可并的那一类，表情符号不算（少了这条：只含省略号或只含那个记号的一段照样是一次投递）', () => {
  for (const mark of ['…', '♪']) {
    const text = `你好${mark}世界`
    const runs = buildLangRuns(text, { '@0': 'zh', '@1': 'zh', '@3': 'ja', '@4': 'ja' })
    assert.deepEqual(runs.map((r) => [r.text, r.lang]), [[`你好${mark}`, 'zh'], ['世界', 'ja']], JSON.stringify(runs))
    assertCovers(runs, text)
  }

  // 那个星芒平面的笑脸是要发出去的内容：没框就自己留成一族，与空白标点两不沾。
  const emojiText = '你好😀世界'
  const emoji = buildLangRuns(emojiText, { '@0': 'zh', '@1': 'zh', '@3': 'ja', '@4': 'ja' })
  assert.deepEqual(emoji.map((r) => [r.text, r.lang]), [['你好', 'zh'], ['😀', null], ['世界', 'ja']])
  assertCovers(emoji, emojiText)
})
