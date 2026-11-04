// 逐字指定汉语言种的纯函数。
//
// 要分清两件事：自动推断，与用户在汉字符选择器里显式选定的位置。
// 回落语种也可以被显式选定：选定后它可见，并能再被整段切换关回自动推断。
//
// 只有带位置的显式选择会被持久化并发给引擎。只按字名的旧值一律忽略：
// 把它套到每一次出现上，会让一次选择悄悄影响所有不相干的位置。
//
// 语种这一格里有两个方向不能混：
//   能选什么   名片声明的取值范围（见 overrideChoices），平台不另排一串
//   发出去什么 用户选中的那一个写法，原样进 lang_overrides，平台不做语种之间的换算
// 本文件里剩下的那几个族名（zh / yue / ja）只服务界面自己：上色、读音记法、自动判定。
// 它们不是取值范围，也不是「能发出去的东西」的清单。

// 名片声明的取值范围与「不指定」那一档都在 engines.js / langOptions.js 里，
// 这里只调用它们，不另抄一份：抄出来的那一份与语言栏那一份迟早不再一致，
// 而不一致的表现是同一个取值在语言栏里选得到、在框选里选不到。
import { hasLanguageBar, languageChoices, withNoSetChoice } from './engines.js'
import { NO_SET_LANG, TARGET_LANG_OPTIONS, normalizeLangFamily } from './langOptions.js'

export const HAN_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/u
// 平台自己认得的三个汉字族名。它说的不是「能选什么」（那归名片），
// 而是「折成族之后认得哪几个」：上色、读音记法与自动判定只按这三个族走。
export const HAN_LANGS = ['zh', 'yue', 'ja']
export const LANG_LABEL = { zh: 'Mandarin', yue: 'Cantonese', ja: 'Japanese' }
export const READING_UNIT = {
  ja: { label: 'kana', placeholder: 'e.g. かな' },
  zh: { label: 'pinyin', placeholder: 'e.g. hao3' },
  yue: { label: 'Jyutping', placeholder: 'e.g. hou2' },
}

export function hanPositions(text) {
  const out = []
  Array.from(String(text || '')).forEach((char, index) => {
    if (HAN_RE.test(char)) out.push({ char, index })
  })
  return out
}

// 位置是码点下标，与这里的 Array.from()、引擎侧的 Python 字符串下标、
// 以及请求体里的 @N 键一致。不能用 String.charAt / str[i]：那是 UTF-16
// 码元下标，遇到星芒平面字符就会与引擎的编号错开。
export function charAtPosition(text, index) {
  if (!Number.isInteger(index) || index < 0) return undefined
  const chars = Array.from(String(text ?? ''))
  return index < chars.length ? chars[index] : undefined
}

// 覆盖只在它指的位置仍然是一个汉字时才成立。选定之后文本仍可随意编辑，
// 而存下来的是绝对下标，同一个下标可能落到假名、拉丁字母或者行尾之外。
// 这种条目必须消失：选择器里看不见它（选择器只遍历 hanPositions），
// 却仍会被计数、预览，并发给引擎。
//
// 语种那一格只判「是一个写法」，不判它在不在某张名片的取值范围里。
//   为什么不再按平台那三个词筛：用户挑的是名片写的取值（all_yue 这一类），
//   而这个值今天原样成为发出去的语种，平台不做语种之间的换算。
//   按平台那三个词筛的那一条会把名片写法当非法条目静默丢掉，症状是框选当场失效
//   而界面上没有任何一处说为什么。哪些取值能用归名片说，发出去引擎认不认归引擎说。
export function isLiveAssignment(text, index, lang) {
  if (!isLangWriting(lang)) return false
  const char = charAtPosition(text, index)
  return char !== undefined && HAN_RE.test(char)
}

// 一个语种写法就是一个非空字符串。这里刻意不看取值范围：范围是名片的事，
// 而这条判据要挡的是「形状不对的条目」（旧的按字名存的、空的、非字符串的）。
export function isLangWriting(lang) {
  return typeof lang === 'string' && lang.trim() !== ''
}

// 丢掉所有位置已不再对应汉字的条目。用于修复持久化状态（localStorage 活得比文本久）。
export function pruneForced(forced, text) {
  return (forced || []).filter(item => (
    item && typeof item === 'object'
    && Number.isInteger(item.index)
    && isLiveAssignment(text, item.index, item.lang)
  ))
}

// 只读带位置的形式。旧的 {char, lang} / 字符串条目不许变成全局的字级覆盖：
// 同一个汉字的多次出现可能本来就该读成不同语种。
//
// text 是下标所指的那段正文。实践上必传：没有它就无法分辨一条覆盖是活的，
// 还是被编辑落在空处的，而这张表的每个消费者（预览着色、计数器、引擎请求体）
// 都会对后者照做。tools/guard_han_text_arg.cjs 守着每个调用点都传了它。
export function normalizeAssignments(forced, direction, text) {
  const out = {}
  const checkText = text !== undefined && text !== null
  for (const item of (forced || [])) {
    if (!item || typeof item !== 'object') continue
    // 形状对就收下：下标是整数、语种是一个写法。名片的写法（all_zh 这一类）
    // 与平台的族名（zh 这一类）在这里同等有效，被丢掉的那一条才是不可恢复的错。
    if (!Number.isInteger(item.index) || !isLangWriting(item.lang)) continue
    if (checkText && !isLiveAssignment(text, item.index, item.lang)) continue
    // 回落语种也可以被显式选定：它作为一次手动选择可见，之后能被整段切换关掉。
    // 只有对整段同语种再做一次手势才会清掉它。
    out[item.index] = item.lang
  }
  return out
}

export function assignmentAt(map, pos) {
  return map && Number.isInteger(pos?.index) ? map[pos.index] : undefined
}

export function assignmentList(map, text) {
  return hanPositions(text)
    .filter(pos => assignmentAt(map, pos))
    .map(pos => ({ index: pos.index, char: pos.char, lang: assignmentAt(map, pos) }))
}

// 整段手势的语义：混合或未选中的整段按目标语种整体赋值；
// 整段已经是目标语种时整体清除。这样重叠选择是叠加的，
// 而对同一段做一次完全相同的选择又能把它取消。
export function applyHanRange(map, positions, target) {
  const current = map || {}
  const touched = positions || []
  const allSameTarget = touched.length > 0 && touched.every(pos => current[pos.index] === target)
  const next = { ...current }
  for (const pos of touched) {
    if (allSameTarget) delete next[pos.index]
    else next[pos.index] = target
  }
  return { map: next, cleared: allSameTarget }
}

export function readingKey(itemOrIndex, char) {
  if (itemOrIndex && typeof itemOrIndex === 'object') {
    return `@${itemOrIndex.index}:${itemOrIndex.char}`
  }
  return `@${itemOrIndex}:${char || ''}`
}

export function readingAt(readings, item) {
  const source = readings && typeof readings === 'object' ? readings : {}
  const key = readingKey(item)
  // 裸字符串下标是早期按位置界面的兼容形式。绝不回落到只按字名取：
  // 那会把一条读音套到该字的每一次出现上。
  return source[key] ?? source[String(item.index)] ?? ''
}

// 框选那一栏的候选：名片声明的取值范围，再加上平台接在后面的「不指定」。
//   为什么和语言栏同一个来源：这一栏挑出来的语种写法今天原样成为发出去的那一个，
//   两处不同源时语言栏里能选的写法在框选里选不到，用户只能整段设一次；
//   而界面写死的那三个平台词只在其中一台引擎上读得通，换一台就是把一个引擎不读的键发出去。
//   为什么这里还要有「不指定」：框选说的是「这一段带哪一个语种写法」，
//   带上「这一段根本不带那个键」才是完整的一排，否则混说里那一段没法单独退出语种。
// 名片没声明取值范围时回落平台那份表，与语言栏同一条回落：那台引擎有语种落点，
// 平台照旧在语言栏发一个值出去，框选不许在这一格里比语言栏先关门。
// 名片连语种落点都没有时返回 null：框选这一栏表达的就是「语种」，没有落点就是没有地方可投，
// 画出来只能是一栏点了没用的东西。这不是平台加的门控，是名片自己声明的那件没有的事。
export function overrideChoices(engine) {
  if (!hasLanguageBar(engine)) return null
  return withNoSetChoice(languageChoices(engine) || TARGET_LANG_OPTIONS)
}

export function hanOverrideDirection(textLang, voiceLang, engine) {
  const choices = overrideChoices(engine)
  if (!choices) return null
  // 「不指定」是大写的哨兵，而下面按小写比。先在大小写分流之前把它认出来，
  // 免得那一条小写比较把「不发那个键」读成一个不认识的语种写法（返回 null，框选整栏就没了）。
  const isNoSet = String(textLang || '').trim() === NO_SET_LANG
  const target = String(textLang || '').toLowerCase()
  const rawVoice = String(voiceLang || '').toLowerCase()
  const voiceBase = rawVoice.replace(/^all_/, '').replace(/^auto.*/, '')
  let base
  if (target === 'zh' || target === 'all_zh') base = 'zh'
  else if (target === 'yue' || target === 'all_yue') base = 'yue'
  else if (target === 'ja' || target === 'all_ja') base = 'ja'
  else if (['auto_zh_ja_yue', 'auto_zh_ja', 'auto'].includes(target)) {
    base = HAN_LANGS.includes(voiceBase) ? voiceBase : 'zh'
  } else if (isNoSet) {
    // 语言栏停在「不指定」时框选照旧可用，而且更重要：那一带的汉字没有整段语种可依，
    // 唯一的说法就是一个位置一个位置地框。回落族取音色那一个，只用于上色与读音记法。
    base = HAN_LANGS.includes(voiceBase) ? voiceBase : 'zh'
  } else if (target === 'all_ko') {
    // 引擎的 all_ko 路径仍把共用汉字留在中文管线里。
    base = 'zh'
  } else {
    return null
  }
  if (!HAN_LANGS.includes(base)) base = 'zh'
  const assetIsAuto = !voiceBase || rawVoice.startsWith('auto') || ['ko', 'en'].includes(voiceBase)
  return {
    base,
    choices,
    assetIsAuto,
    autoMode: ['auto_zh_ja_yue', 'auto_zh_ja'].includes(target),
  }
}

// 名片的语种写法 -> 平台认得的那个族名。上色、读音记法与分组按族走，
// 而投递用的写法原样不动：前者是界面的事，后者是引擎的事。
// 把两件事合成一件，症状就是为了上色而改写发出去的值。
// 认不出族的（auto 那一档、名片自造的写法）原样返回：调用方按查不到颜色处理。
export function hanLangFamily(lang) {
  const family = normalizeLangFamily(lang)
  return family || String(lang || '')
}

// 框选目标的初值。候选表的第一个常常是 Auto 那一档，而把它当初始目标意味着
// 用户还没动手就先给整段框了一个自动判定，而那一档说的是「引擎自己判」，不是一个选择。
// 所以顺序是：与这一段回落族同名的写法、第一个能落到汉字族上的写法、
// 第一个既不是「不指定」也不是 Auto 的写法、第一个不是「不指定」的写法、第一个。
export function defaultOverrideChoice(direction) {
  const list = (direction && direction.choices) || []
  const isAuto = (value) => String(value || '').toLowerCase().startsWith('auto')
  const sameFamily = list.find(item => item && hanLangFamily(item.value) === direction?.base)
  if (sameFamily) return sameFamily.value
  const han = list.find(item => item && HAN_LANGS.includes(hanLangFamily(item.value)))
  if (han) return han.value
  const explicit = list.find(item => item && item.value !== NO_SET_LANG && !isAuto(item.value))
  if (explicit) return explicit.value
  const sendable = list.find(item => item && item.value !== NO_SET_LANG)
  return sendable ? sendable.value : (list[0] && list[0].value) || 'zh'
}

// 按语种写法给已选位置分组：顺序跟着候选表（名片写的顺序），
// 候选表里没有的写法（老数据、用户打进去的）排在后面，按第一次出现的顺序。
// 分组不许按平台那三个族名排：名片的写法落在族名之外时，那一组会从校对区整个消失，
// 高亮的字还在，它那一组的读音格没了。
export function groupAssignmentsByLang(items, choices) {
  const order = new Map()
  for (const [i, item] of (choices || []).entries()) {
    if (item && item.value !== undefined && !order.has(item.value)) order.set(item.value, i)
  }
  const buckets = new Map()
  for (const item of (items || [])) {
    if (!item || !isLangWriting(item.lang)) continue
    if (!buckets.has(item.lang)) buckets.set(item.lang, [])
    buckets.get(item.lang).push(item)
  }
  const rank = (lang, seen) => {
    if (order.has(lang)) return order.get(lang)
    return order.size + seen
  }
  return [...buckets.entries()]
    .map(([lang, group], seen) => ({ lang, items: group, rank: rank(lang, seen) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ lang, items: group }) => ({ lang, items: group }))
}


export function buildLangOverrides(direction, forced, text) {
  if (!direction) return undefined
  const map = normalizeAssignments(forced, direction, text)
  const out = {}
  for (const [index, lang] of Object.entries(map)) out[`@${index}`] = lang
  return Object.keys(out).length ? out : undefined
}

export function parseLangOverrides(value) {
  let raw = value
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return []
    try { raw = JSON.parse(trimmed) } catch { return [] }
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    if (Array.isArray(raw.lang_overrides)) raw = raw.lang_overrides
    else if (Array.isArray(raw.han_forced)) raw = raw.han_forced
    else {
      raw = Object.entries(raw)
        .filter(([key]) => /^@\d+$/.test(key))
        .map(([key, lang]) => ({ index: Number(key.slice(1)), lang }))
    }
  }
  if (!Array.isArray(raw)) return []
  // 回读按形状收条目，不按平台那三个词收：存进来的就是当初发出去的那一串
  //（名片的写法）。这里加一道只有族名的筛子，配方与历史记录回放时框选会整批消失，
  // 而界面只显示「一个覆盖都没有」，不显示它们被筛掉了。
  return raw.filter(item => (
    item && typeof item === 'object'
    && Number.isInteger(item.index)
    && isLangWriting(item.lang)
  ))
}

export { HAN_RE as HAN_CHARACTER_RE }
