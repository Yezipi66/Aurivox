// 语种的选项表、显示名与取值归一。
// text_lang 解除「合成语言 == 微调语言」的绑定：任一微调音色都能合成下列语言或 auto 混排。
// prompt_lang（参考音频文本语言）仍跟随音色。
// 「不指定」这一档的取值：选中它 = 语种那个键这次根本不发，而不是发一个空值。
// 它是平台的词、不是任何一台引擎的语种写法，所以写成大写：这个域里的语种码都是小写，
// 而语言栏收用户自己打的值，大写的那个词撞不上一个真取值，落在框里也看得出它不是语种。
// 后端 lib/engines/payload.js 的 NO_SET_LANG 是同一个词，两边各写一份：
// 这一份要能在浏览器构建里读，那一份要能在没有前端的合成链路里读。
const NO_SET_LANG = 'NO_SET'

const TARGET_LANG_OPTIONS = [
  { value: 'auto_zh_ja_yue', label: 'Auto' },
  // 紧跟 Auto 放：这两项在界面上必须能一眼分开，而分开的判据是「那个键发不发」。
  { value: NO_SET_LANG, label: 'No Set' },
  { value: 'all_zh', label: 'Mandarin (\u666e\u901a\u8bdd)' },
  { value: 'all_yue', label: 'Cantonese (\u7ca4\u8bed)' },
  { value: 'all_ja', label: 'Japanese (\u65e5\u672c\u8a9e)' },
  { value: 'en', label: 'English' },
  { value: 'all_ko', label: 'Korean (\ud55c\uad6d\uc5b4)' },
]

// 各 text_lang 取值的显示名。
const LANG_LABEL_MAP = {
  auto_zh_ja_yue: 'Auto',
  auto_zh_ja: 'Auto',
  auto: 'Auto',
  // 「不指定」的显示名和候选表里那一个词是同一件事：最近生成与对比页的那些徽章
  // 只显示取值，不显示候选表，没有这一行它们就印出一个大写哨兵。
  [NO_SET_LANG]: 'No Set',
  all_zh: 'Mandarin',
  all_yue: 'Cantonese',
  all_ja: 'Japanese',
  en: 'English',
  all_ko: 'Korean',
}

function langLabel(code) {
  return LANG_LABEL_MAP[code] || String(code || '').toUpperCase()
}

// 音色级语言码（不含 all_/auto_ 前缀）的显示名。
const VOICE_LANG_LABEL = { zh: 'Mandarin', yue: 'Cantonese', ja: 'Japanese', en: 'English', ko: 'Korean' }

// 计算有效的 CJK 回落语种（zh/ja/yue/ko/en）：auto、空值与不具体的值都归到 zh。
// 取值与 synthesis.js 的 generateService/speechService 以及引擎的 _norm_base_lang 一致。
function effectiveBaseLang(voiceLanguage) {
  const raw = String(voiceLanguage || '').toLowerCase().replace(/^all_/, '').replace(/^auto.*/, '')
  return (['zh', 'ja', 'yue', 'ko', 'en'].includes(raw)) ? raw : 'zh'
}

// 音色语言到目标语言选项的映射。
const VOICE_TO_TARGET = { zh: 'all_zh', yue: 'all_yue', ja: 'all_ja', en: 'en', ko: 'all_ko' }

// 把音色语言映射到默认 text_lang 选项：默认等于微调源语言；auto 音色默认 auto_zh_ja_yue。
function defaultTargetLang(voiceLang) {
  const raw = String(voiceLang || '')
  const base = raw.replace(/^all_/, '').replace(/^auto.*/, '')
  if (!base || raw.startsWith('auto')) return 'auto_zh_ja_yue'
  return VOICE_TO_TARGET[base] || 'auto_zh_ja_yue'
}

// 归一 text_lang 到语言族：all_zh 变成 zh；auto 返回 null（不判定失配）。
// 「不指定」同样返回 null：它没声明任何语种，拿它去比「目标语言与微调语言不符」
// 会得出一句没有依据的提醒，而这一档选的正是「那个键这次不发」。
function normalizeLangFamily(textLang) {
  if (!textLang || textLang === NO_SET_LANG) return null
  if (String(textLang).startsWith('auto')) return null
  return String(textLang).replace(/^all_/, '')
}

export {
  NO_SET_LANG,
  TARGET_LANG_OPTIONS,
  LANG_LABEL_MAP,
  langLabel,
  VOICE_LANG_LABEL,
  effectiveBaseLang,
  defaultTargetLang,
  normalizeLangFamily,
}
