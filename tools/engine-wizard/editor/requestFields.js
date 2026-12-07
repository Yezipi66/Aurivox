// 第 5 步合成请求面板的字段构建：两层字段来源、语言兜底与初始值推导，纯函数无 React。
// 面板组件与 StepVerify 的初始值都要用，单独成文件以守住组件模块不导出普通函数的规矩。
import { TARGET_LANG_OPTIONS } from '../../../web/src/lib/langOptions'

// 语言是平台的固定概念，不依赖名片是否写了 schema：只要名片收 text_lang，就该有这一格。
// allow_custom：9886 的选项表是平台词（all_zh 等），引擎方言可能是 zh；
//   允许直接输入，避免「下拉里没有合法值」时无从填写。
const LANG_FIELD = {
  name: 'text_lang',
  type: 'select',
  allow_custom: true,
  tier: 'common',
  label: { en: 'Target language', zh: '目标语言' },
  choices: TARGET_LANG_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
}

// 兜底字段里这两格属于常用档：语言几乎是每次验收都要确认的项，
// 其余默认值多数保持不动，收进高级档。
const COMMON_DEFAULT_NAMES = new Set(['text_lang', 'prompt_lang'])

// 兜底字段的显示名：这两格是语言，界面用平台的说法，其余用参数原名。
const DEFAULT_LABELS = {
  text_lang: { en: 'Target language', zh: '目标语言' },
  prompt_lang: { en: 'Reference language', zh: '参考音频语言' },
}

function inferType (v) {
  if (typeof v === 'boolean') return 'boolean'
  if (typeof v === 'number') return 'number'
  return 'text'
}

// 合并两层字段。schema 里的顺序就是 9886 的渲染顺序，原样保留；
// 兜底字段排在后面，按 defaults 的键序。
function buildFields (profile) {
  const p = profile || {}
  const schema = Array.isArray(p.param_schema) ? p.param_schema : []
  const defaults = (p.defaults && typeof p.defaults === 'object') ? p.defaults : {}
  const fields = schema.map((f) => ({
    ...f,
    default: f.default !== undefined ? f.default : defaults[f.name],
  }))
  const known = new Set(fields.map((f) => f.name))
  const acceptsLang = Object.prototype.hasOwnProperty.call(defaults, 'text_lang') ||
    !!(p.maps && p.maps.text_lang)
  if (acceptsLang && !known.has('text_lang')) {
    fields.unshift({ ...LANG_FIELD, default: defaults.text_lang })
    known.add('text_lang')
  }
  const extra = []
  for (const [name, v] of Object.entries(defaults)) {
    if (known.has(name)) continue
    // 语言两格用同一套候选项：参考语言与目标语言在 9886 里是同一个概念的两个槽位。
    if (name === 'prompt_lang') {
      extra.push({ ...LANG_FIELD, name, label: DEFAULT_LABELS[name], default: v })
      continue
    }
    extra.push({
      name,
      type: inferType(v),
      tier: COMMON_DEFAULT_NAMES.has(name) ? 'common' : 'advanced',
      default: v,
      label: DEFAULT_LABELS[name] || { en: name, zh: name },
    })
  }
  return {
    fields: [...fields, ...extra],
    schemaMissing: schema.length === 0 && extra.length > 0,
    acceptsLang,
  }
}

export function initialRequestValues (profile) {
  const out = {}
  for (const f of buildFields(profile).fields) {
    if (f.default !== undefined) out[f.name] = f.default
  }
  return out
}

export { buildFields }
