'use strict'

// 把原文按用户框选的语种折成语种族（纯函数：无 IO、不碰音频、不碰请求体、不认识任何引擎）。
//
// 平台的混说不依赖那台引擎自己会不会混说：先按语种折族，每一族再交给按长度的切段
//（lib/server/text.js 的 splitJapaneseText），最后汇成一条扁平的段序列，逐段投递与
// 拼接那套管线的形状不变。于是这个函数只回答「哪些位置属于同一族」这一件事。
// 它不知道切段预算，也不给族加长度阈值：一族短到要不要并，取决于那台引擎收不收
// 那么短的段，那是名片的取值范围与按长度切段那一层的事；写在这里会让平台层替引擎
// 做一次它没有依据的判断。
//
// 坐标一律是码点下标（Array.from 的下标），与界面产出 @N 键的那处
//（web/src/lib/hanLanguage.js 的 buildLangOverrides）以及段内坐标换算
//（lib/util/positionOverrides.js 的 remapLangOverrides）用的是同一套。UTF-16 码元下标
// 在星芒平面字符上会与它们错开，框选就会落到相邻字符的半个码元上。
//
// 产物只有一条硬约束：相邻族首尾相接、拼起来逐字符等于原文。折族发生在切段之前，
// 原文里任何一处空白、标点、换行一旦在这里丢了，后面就没有地方能把它找回来。

// 顶层键的认法与 remapLangOverrides 一致：那边没把这个正则导出，所以这里写一份同义的。
// 两处必须是同一条规则，否则第一次折族与段内坐标换算会各自认一批键，用户的框选会静默失效。
const LANG_POSITION_RE = /^@(\d+)$/

// 只收「@N + 非空字符串」这一种条目，其余（越界的 N、非字符串的值、词级的旧键）一律忽略。
// 宽容是规则要求而不是省事：这份覆盖来自界面，用户改过文本之后落在空处的旧条目就该当成
// 没写过；在这里报错会把一次正常的编辑变成一次合成失败，而且调用方拿不到任何可用信息。
function collectLangLabels(langOverrides, total) {
  const labels = new Map()
  if (!langOverrides || typeof langOverrides !== 'object' || Array.isArray(langOverrides)) {
    return labels
  }
  for (const [key, value] of Object.entries(langOverrides)) {
    const matched = LANG_POSITION_RE.exec(key)
    if (!matched) continue
    if (typeof value !== 'string' || value === '') continue
    const at = Number(matched[1])
    // 正则只保证是非负整数，上界要靠文本自己判：下标落在原文之外没有对应的位置可折。
    if (!Number.isSafeInteger(at) || at >= total) continue
    labels.set(at, value)
  }
  return labels
}

// 一族整族都是「不发出去也无妨」的字符时可并进邻族：空白与标点都不带读音。
// 判据对整族的字符串判一次，成员只有 \s、\p{P} 与那四个音符记号（码点 2669 到 266C）。
// 补上那四个是因为按长度切段那一层本来就把其中一个当句末标点使（lib/server/text.js 的
// 断句正则里就有它），而它既不是 \p{P} 也不是表情符号：Extended_Pictographic 判不到它。
// 数字不许算进来（\p{N} 要念出来，并进邻族等于替它换了读法），字母、假名、汉字与
// 表情符号同理：那些都是要发出去的内容，自成族是它的语种边界，不是多余的段。
// 注意别拿 \p{Emoji} 当判据的一部分：数字与 # 都算 Emoji，一判就把要发音的内容并进去了。
const SILENT_RUN_RE = /^[\s\p{P}\u2669-\u266C]+$/u

function isSilentRange(chars, start, end) {
  return SILENT_RUN_RE.test(chars.slice(start, end).join(''))
}

function buildLangRuns(text, langOverrides) {
  const chars = Array.from(String(text === undefined || text === null ? '' : text))
  const total = chars.length

  const labels = collectLangLabels(langOverrides, total)
  // 没有任何可用框选时恰好一族，lang 为 null：不框语种就一段都不许多切，
  // 今天的「整段一次生成」与「按长度切段」两条路都还照原样走。
  if (labels.size === 0) {
    return [{ start: 0, end: total, text: chars.join(''), lang: null }]
  }

  // 折族：语种写法没换的位置留在同一族里。框了三百个同语种的字只产出一族，
  // 否则段数会照着框选条数涨，而每多一族就是多一次投递与一段拼接空隙。
  const runs = []
  for (let i = 0; i < total; i++) {
    // 没框的位置 lang 是 null：这一族没有声明语种，用请求自己带的那个语言栏取值。
    const lang = labels.has(i) ? labels.get(i) : null
    const last = runs[runs.length - 1]
    if (last && last.lang === lang) last.end = i + 1
    else runs.push({ start: i, end: i + 1, lang })
  }

  // 整族都不发出去也无妨时不单独成段：它过完切段只能产出一段静音，或者一段只含句号的
  // 投递，而那一段没有语种要指定，多出来的只有多一次请求与一段空隙。所以并进前一族
  //（标点跟着左邻，沿用前族的语种写法），前面没有族时并给后一族，全篇都是这一类字符时
  // 只剩一族。界面上的框选只落在汉字上，没框的标点就是这么自成族的。
  // 可并的族可能连着好几族，所以攒起来一次并掉，并完位置仍然首尾相接。
  const kept = []
  let pending = []
  for (const run of runs) {
    if (isSilentRange(chars, run.start, run.end)) {
      pending.push(run)
      continue
    }
    if (pending.length) {
      if (kept.length) kept[kept.length - 1].end = pending[pending.length - 1].end
      else run.start = pending[0].start
      pending = []
    }
    kept.push(run)
  }
  // 可并的那些族并掉之后，原本被它们隔开的两族会挨在一起。两边语种写法相同时必须再并一次：
  // 留着就是在「语种真的换了」之外多切出一段，那段会多一次投递与一段拼接空隙。
  const merged = []
  for (const run of kept) {
    const last = merged[merged.length - 1]
    if (last && last.lang === run.lang) last.end = run.end
    else merged.push(run)
  }
  if (pending.length) {
    if (merged.length) merged[merged.length - 1].end = pending[pending.length - 1].end
    else merged.push({ start: pending[0].start, end: pending[pending.length - 1].end, lang: pending[0].lang })
  }

  return merged.map((run) => ({
    start: run.start,
    end: run.end,
    text: chars.slice(run.start, run.end).join(''),
    lang: run.lang,
  }))
}

module.exports = { buildLangRuns }
