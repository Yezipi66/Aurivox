'use strict'

// 读音的出口：把「这一段的原文 + 用户给的读法 + 名片声明的投递方式」生成这一次要发给引擎的文本。
//
// 为什么只有一个出口而不是三条路：前端是一套输入（选中一段 → 给一个读法 → 挑一种记法），
// 三种投递方式的差别只在「发出去的那份东西长什么样」。把它们写成三个机制，
// 就等于让界面去猜每台引擎收哪一种，那正是这一刀要换掉的旧做法。
//
//   overrides  文本原样返回。读音走带外那份键（名片的 parameters / payload_keys 那一行），
//              发送路径一行没动：GPT-SoVITS 今天就是这么走的，这一档必须逐字保持今天的形状。
//   inline     原文照发，命中的那一段按名片给的模板换掉（模板里带着 {word}，所以原文那段还在）。
//   phonemes   命中的那一段整段换成读法，那几个字不再作为原文发过去。
//
// 后两种会改变引擎读到的东西，所以发出去之前先对一遍位置：名片说 '@7:词'，
// 而这一段第 7 个字不是「词」，就是覆盖没套上。这时候必须响，不能默默发出去：
// 静默发出去的症状是「改了读音而声音没变」，跟没改一样查不出来。
// （带外那一档不核：位置由引擎自己在 g2p 那个 chokepoint 上解释，平台不替它判。）
//
// 坐标：进来的 text 是 broker 分好段的那一段，覆盖的键位已经被 lib/util/positionOverrides.js
// 换算成段内坐标（@0 起）。这一段先按原文切，再拼标记，所以模板让文本变长也不会改变切分。
// 变长之后超出引擎 max_chars 是这一档的真实代价，名片作者和使用者都得知道：
// 平台按原文算预算（切分、字数预算都在原文上），引擎收到的是生成后的那份。
//
// 纪律：这里不许出现任何具体引擎的名字或参数名。哪种引擎收哪一种投递方式，是名片 pron 段的事。

// 这三种错说的都是这一次请求，不是那台引擎：调用方据此转成 400，而不是盖一句「上游失败」
// 把人引向去看引擎日志。集合与抛出点共用下面这几个名字，不许两处各写一遍字面量。
const PRON_NO_LANDING = 'PRON_NO_LANDING'
const PRON_MODE_NOT_DECLARED = 'PRON_MODE_NOT_DECLARED'
const PRON_SPAN_NOT_FOUND = 'PRON_SPAN_NOT_FOUND'
const PRON_REQUEST_CODES = Object.freeze(new Set([PRON_NO_LANDING, PRON_MODE_NOT_DECLARED, PRON_SPAN_NOT_FOUND]))

// 读法是一排（逐字一个音）还是一个串：一排用空格连起来填进 {reading}。
// 空格是模板里唯一不用名片说的部分；真正要别的分隔法（比如音标连写）由名片的模板自己写。
function joinReading(value) {
  if (Array.isArray(value)) return value.map(v => String(v)).join(' ')
  return String(value)
}

// 一个键 -> 它属于哪一种定位。返回 null 表示这一档用不上这个键（比如纯词级带出现序号的壳）。
function parseKey(key) {
  const at = /^@(\d+):([\s\S]+)$/.exec(key)
  if (at) return { kind: 'position', start: Number(at[1]), word: at[2] }
  const occ = /^(\d+|\*)$/.exec(key)
  if (occ) return { kind: 'occurrence', index: occ[1] }
  return { kind: 'word', word: key }
}

// 每个语言桶里的项归一成 [{word, start|null, occurrence|null, reading}]。
function collectSpans(overrides) {
  const spans = []
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) return spans
  for (const bucket of Object.values(overrides)) {
    if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) continue
    for (const [key, value] of Object.entries(bucket)) {
      const loc = parseKey(key)
      if (loc.kind === 'position') {
        spans.push({ word: loc.word, start: loc.start, occurrence: null, reading: joinReading(value) })
        continue
      }
      if (loc.kind === 'occurrence') continue // 这是上一轮的壳，不单独成一条覆盖
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        // 词 + 出现序号：{ "live": { "0": [...], "*": [...] } }
        for (const [occ, reading] of Object.entries(value)) {
          const o = parseKey(occ)
          if (o.kind !== 'occurrence') continue
          spans.push({ word: loc.word, start: null, occurrence: o.index, reading: joinReading(reading) })
        }
        continue
      }
      spans.push({ word: loc.word, start: null, occurrence: null, reading: joinReading(value) })
    }
  }
  return spans
}

// 找出一个词在这一段里的第 n 次出现（n='*' 或不填 ⇒ 全部）。返回 [{start, end}]。
function findOccurrences(text, word, occurrence) {
  const hits = []
  let from = 0
  while (from <= text.length - word.length) {
    const at = text.indexOf(word, from)
    if (at < 0) break
    hits.push({ start: at, end: at + word.length })
    from = at + word.length
  }
  if (occurrence === null || occurrence === undefined || occurrence === '*') return hits
  const n = Number(occurrence)
  return hits[n] ? [hits[n]] : []
}

// 定位一条覆盖：优先用键上的位置（逐字核对），否则按词找出现。
function locate(text, span) {
  if (span.start !== null && span.start !== undefined) {
    const chars = Array.from(text)
    const window = chars.slice(span.start, span.start + Array.from(span.word).length).join('')
    if (window !== span.word) {
      return { error: `位置不符：这一段的 @${span.start} 起是 ${JSON.stringify(window)}，而覆盖写的是 ${JSON.stringify(span.word)}` }
    }
    // 段内码点坐标 -> JS 的 UTF-16 偏移：模板替换在 UTF-16 上做，坐标在这里换算一次。
    const before = chars.slice(0, span.start).join('').length
    return { hits: [{ start: before, end: before + span.word.length }] }
  }
  const hits = findOccurrences(text, span.word, span.occurrence)
  if (!hits.length) return { error: `这一段里找不到 ${JSON.stringify(span.word)}${span.occurrence === null ? '' : ` 的第 ${span.occurrence} 次出现`}：文本被切过，覆盖落在别段或已被改过` }
  return { hits }
}

// 生成发出去的文本。同一条覆盖命中多处时，从后往前替换，前面的偏移才不会被打乱。
function render(text, spans, mode, inlineTemplate) {
  const edits = []
  const missed = []
  for (const span of spans) {
    if (!span.reading) {
      missed.push({ word: span.word, reason: '读法是空的' })
      continue
    }
    const where = locate(text, span)
    if (where.error) { missed.push({ word: span.word, reason: where.error }); continue }
    for (const h of where.hits) {
      edits.push({
        start: h.start,
        end: h.end,
        out: mode === 'inline'
          ? inlineTemplate.replace(/\{word\}/g, text.slice(h.start, h.end)).replace(/\{reading\}/g, span.reading)
          : span.reading,
      })
    }
  }

  // 从后往前替换，前面的偏移不会被打乱；同一处被两条覆盖命中时只套一层（不叠两遍标记）。
  // 哪一条留下取决于它在覆盖里的先后：稳定排序 ⇒ 先出现的那条赢。这里不宣称任何一台
  // 引擎的优先级语义（带外那一档的「单次覆盖 > 词典 > g2p」是引擎自己的事），
  // 平台只需要同一份请求两次拼出同一个字符串。
  edits.sort((a, b) => b.start - a.start || b.end - a.end)
  let out = text
  let lastStart = Infinity
  let applied = 0
  for (const e of edits) {
    if (e.end > lastStart) {
      missed.push({ word: text.slice(e.start, e.end), reason: '这一处已经被前一条覆盖改过了' })
      continue
    }
    out = out.slice(0, e.start) + e.out + out.slice(e.end)
    lastStart = e.start
    applied++
  }
  return { text: out, applied, missed }
}

/**
 * 生成这一次要发给引擎的文本。
 *
 * @param {string} text         这一段要合成的文本（原文，未经改写）
 * @param {object|null} pron    名片解析出来的 pron 段（null = 这台引擎没有读音落点）
 * @param {string} mode         本次选的投递方式，必须是 pron.modes 里的一个
 * @param {object} [overrides]  cfg.pron_overrides（按语言分桶的读音覆盖，键位已是段内坐标）
 * @returns {{text:string, sent:string, changed:boolean, applied:number, missed:Array}}
 *          text 是发出去的那份，sent 是给留痕用的说明；原文由调用方自己留着算预算和指纹。
 */
function deliverText(text, pron, mode, overrides) {
  const declared = pron && Array.isArray(pron.modes) ? pron.modes : []
  // 名片没写 pron 段的引擎：带外这一档不归这里管。那份覆盖走 payload_keys 那道门，
  // 今天怎么发还怎么发，一个字节都不许多改（老名片、以及只把请求透传给上游的走法都靠这一句不变）。
  // 但这一次明确要按改写文本的方式投递，而它连落点都没有：响。
  // 默默返回原文就是「改了读音而声音没变」那个症状的本体。
  if (!pron) {
    if (!mode || mode === 'overrides') return { text, sent: null, changed: false, applied: 0, missed: [] }
    const count = collectSpans(overrides).length
    throw Object.assign(new Error(
      `这次要按 ${JSON.stringify(mode)} 投递读音，但名片没声明 pron 段：这台引擎没有读音落点，改写后的文本发不出去` +
      `${count ? `（这次带了 ${count} 处覆盖）` : ''}。要在界面上开这一栏，先在名片里写 pron.modes。`),
      { code: PRON_NO_LANDING })
  }
  if (!mode || mode === 'overrides') {
    // 今天的那条带外路：文本一个字都不动。
    return { text, sent: 'overrides', changed: false, applied: 0, missed: [] }
  }
  if (!declared.includes(mode)) {
    throw Object.assign(new Error(
      `这台引擎的 pron.modes 声明的是 ${declared.join(' / ')}，而这次要按 ${JSON.stringify(mode)} 投递。` +
      '换一种投递方式要改的是界面上那一栏，不是把覆盖发给一台收不了它的引擎。'),
      { code: PRON_MODE_NOT_DECLARED })
  }
  const spans = collectSpans(overrides)
  if (!spans.length) return { text, sent: mode, changed: false, applied: 0, missed: [] }

  const rendered = render(text, spans, mode, pron.inline_template)
  // 一处都没套上而覆盖确实有：响。静默返回原文就是那个查不出来的症状。
  if (rendered.applied === 0 && rendered.missed.length) {
    throw Object.assign(new Error(
      `按 ${mode} 投递读音时，${spans.length} 处覆盖一处都没套上：` +
      rendered.missed.map(m => `${JSON.stringify(m.word)}（${m.reason}）`).join('；')),
      { code: PRON_SPAN_NOT_FOUND })
  }
  return {
    text: rendered.text,
    sent: mode,
    changed: rendered.text !== text,
    applied: rendered.applied,
    missed: rendered.missed,
  }
}

module.exports = { deliverText, collectSpans, joinReading, PRON_REQUEST_CODES }
