// 模型下拉的候选计算，纯函数。候选 = 这台引擎在这个模型位上跨全部角色的模型，加上底模；
// 底模是虚拟角色 __base__，分组永远排在最前。参考音频由音色下拉单独决定，与权重来自谁无关。
// 不写任何引擎 id 或位名，有守卫测试。

// 模型目录：assets/<角色>/models/<引擎id>/<模型位>/…
export const MODELS_SEGMENT = 'models'

// 名片未声明模型位时返回空数组，不兜底成固定个数。
// engine 是 /api/engines 返回的一项，取其中的 weight_slots。
// 返回 [{ name, label, param, applies_at }]，applies_at 只取 'call' 或 'launch'。
export function slotsOf(engine) {
  const slots = engine && engine.weight_slots
  if (!Array.isArray(slots)) return []
  return slots
    .filter(s => s && typeof s.name === 'string' && s.name)
    // applies_at 缺省按 launch：误判为 call 会静默失效，误判为 launch 只多一次重启。
    .map(s => ({
      name: s.name,
      label: s.label || s.name,
      param: s.param || null,
      applies_at: s.applies_at === 'call' ? 'call' : 'launch',
    }))
}

// 按是否在候选清单中判断归属，不按路径形状：底模目录可被环境变量覆盖。
// groups 是候选分组数组，path 是要判定的路径。
// 返回 { voiceId, displayName, builtin }，不在清单里返回 null。
export function ownerOfPath(groups, path) {
  if (!path) return null
  for (const g of (groups || [])) {
    if ((g.items || []).some(it => it && it.path === path)) {
      return { voiceId: g.voiceId, displayName: g.displayName, builtin: !!g.builtin }
    }
  }
  return null
}

// 某个位的候选分组：这台引擎在这个位上跨全部角色的模型，底模那一组排在最前。
// assets 为 /api/assets/voices-with-models 的 voices。
// 返回 [{ voiceId, displayName, builtin, items }]，该位没有任何候选时返回空数组。
export function candidatesForSlot(assets, engineId, slotName) {
  if (!engineId || !slotName) return []
  const out = []
  for (const a of (assets || [])) {
    if (!a) continue
    const items = ((a.models || {})[engineId] || {})[slotName]
    if (!Array.isArray(items) || items.length === 0) continue
    out.push({
      voiceId: a.voiceId,
      displayName: a.displayName || a.voiceId,
      builtin: !!a.builtin,
      items,
    })
  }
  out.sort((x, y) => (x.builtin === y.builtin ? x.voiceId.localeCompare(y.voiceId) : (x.builtin ? -1 : 1)))
  return out
}

// 把候选分组摊平成一份候选清单。分组为空时返回空数组。
export function flattenGroups(groups) {
  const out = []
  for (const g of (groups || [])) for (const it of (g.items || [])) if (it) out.push(it)
  return out
}

// 候选在下拉里显示的一行文字。item 为空时返回空串。
export function itemLabel(item) {
  if (!item) return ''
  const bits = []
  if (item.steps != null) bits.push(`step ${item.steps}`)
  if (item.version) bits.push(item.version)
  // complete 为 null 表示无法判断，只在 false 时标注。
  if (item.complete === false) {
    const n = Array.isArray(item.missing) ? item.missing.length : 0
    bits.push(n ? `⚠ 缺 ${n} 项` : '⚠ 不完整')
  }
  return bits.length ? `${item.name} (${bits.join(' · ')})` : String(item.name || '')
}

// 摘要行里这一位的权重来自谁：归属与当前角色不同时才写名字，相同就不重复（摘要开头已有角色名）。
// 归属按候选清单成员判，不按路径形状：底模目录可被环境变量覆盖，路径上没有可靠标记。
export function slotSummaryLabel(groups, item, voiceId) {
  if (!item) return ''
  const label = itemLabel(item)
  const owner = ownerOfPath(groups, item.path)
  return owner && owner.voiceId !== voiceId ? `${owner.displayName} · ${label}` : label
}

// 后端生成的模型说明，按引擎筛选。它解释的是这台引擎在这个角色里的模型标签与来源，
// 下拉为空或有候选时都可能出现。按 voiceId 取，底模那一行（builtin）同样适用：
// 它的下拉空了，界面同样要说出为什么。返回该角色在该引擎下的说明数组，没有则空数组。
export function modelNotesFor(assets, engineId, voiceId) {
  if (!engineId || !voiceId) return []
  for (const a of (assets || [])) {
    if (!a || a.voiceId !== voiceId) continue
    return (a.model_notes || []).filter(n => n && n.engine === engineId && n.text)
  }
  return []
}

// 有 param 的位按 param 发给引擎；其余位（启动时载入）由 launchWeightsToSend 交给平台。
// 引擎不读的键不发，否则用户会以为已经切换。
// selection 是按位名索引的选择，返回按参数名索引的对象。
export function weightsToSend(slots, selection) {
  const out = {}
  for (const s of (slots || [])) {
    if (!s || !s.param) continue
    const v = selection && selection[s.name]
    if (!v) continue
    out[s.param] = v
  }
  return out
}

// 启动时载入的位交给平台：键是位名，因为收件人是平台而不是引擎。
// 与 weightsToSend 分工明确，两者合起来把每个位分完，不重不漏。
export function launchWeightsToSend(slots, selection) {
  const out = {}
  for (const s of (slots || [])) {
    // 名片解析出的位两个条件等价，同时检查以兼容手写位表。
    if (!s || s.param || s.applies_at === 'call') continue
    const v = selection && selection[s.name]
    if (!v) continue
    out[s.name] = v
  }
  return out
}

// 从请求体或配方读回选择（Rerun、载入配方）。必须同时读 launch_weights，否则会回到底模。
// 返回按位名索引的对象，读到的值一律转成字符串，值为 null 时读成空串。
export function weightsFromParams(slots, params) {
  const out = {}
  const launched = (params && params.launch_weights) || {}
  for (const s of (slots || [])) {
    if (!s) continue
    if (s.param) {
      const v = params ? params[s.param] : undefined
      if (v !== undefined) out[s.name] = v == null ? '' : String(v)
      continue
    }
    const lv = launched[s.name]
    if (lv !== undefined) out[s.name] = lv == null ? '' : String(lv)
  }
  return out
}

// 是否有任何一位可以换模型：一个位都没有时返回 false。
export function anySlotSwitchable(slots) {
  return (slots || []).some(s => s && (!!s.param || s.applies_at !== 'call'))
}

// 换一份就要重开引擎的位名清单。启动时载入的位在列表里，一次调用就能换的不在。
export function slotsNeedingRelaunch(slots) {
  return (slots || []).filter(s => s && s.applies_at !== 'call').map(s => s.name)
}

// 历史记录的「引擎 · 位名 模型」文字。不假设位数，未选的位写「位名 -」。
// 旧条目没有 weights 时返回 ''。
export function describeGeneration(item) {
  const parts = []
  const engine = item && (item.engine_label || item.engine_id)
  if (engine) parts.push(String(engine))
  const weights = (item && Array.isArray(item.weights)) ? item.weights : []
  const slots = weights
    .filter(w => w && w.name)
    .map(w => `${w.label || w.name} ${w.value || '-'}`)
  if (slots.length) parts.push(slots.join(' / '))
  return parts.join(' · ')
}

// 读取角色 meta.json：meta.assets.models = { <引擎id>: { <模型位>: [模型…] } }。
// 须与后端 lib/assets/modelLayout.js 保持一致。
// 返回这个角色有模型的引擎 id 清单，目录在但里面为空的不算。
export function enginesInMeta(meta) {
  const models = (meta && meta.assets && meta.assets.models) || {}
  return Object.keys(models)
    .filter(e => Object.values(models[e] || {}).some(l => Array.isArray(l) && l.length > 0))
    .sort()
}

// 取某个引擎某个位的候选清单。取不到时返回空数组，不是 undefined。
export function modelsFromMeta(meta, engineId, slotName) {
  const byEngine = (meta && meta.assets && meta.assets.models) || {}
  const slots = byEngine[engineId] || {}
  const list = slots[slotName]
  return Array.isArray(list) ? list : []
}

// 这个角色一共装了多少个模型，各引擎各位的清单长度之和。
export function countModelsInMeta(meta) {
  const models = (meta && meta.assets && meta.assets.models) || {}
  let n = 0
  for (const slots of Object.values(models)) {
    for (const list of Object.values(slots || {})) if (Array.isArray(list)) n += list.length
  }
  return n
}

// 按引擎分组的模型数量，返回 [{ engineId, count }]，只列数量大于 0 的引擎。
export function modelCountsByEngine(meta) {
  const models = (meta && meta.assets && meta.assets.models) || {}
  return Object.keys(models).sort().map(engineId => ({
    engineId,
    count: Object.values(models[engineId] || {})
      .reduce((n, l) => n + (Array.isArray(l) ? l.length : 0), 0),
  })).filter(x => x.count > 0)
}

// 默认选择：旧选择仍在清单中则保留（跨角色挑的权重也靠这一条留住），否则取默认项。
// 默认优先当前角色自己那一组。展示顺序（底模在最前）与默认顺序（当前角色优先）故意不同：
// 底模带着 default 标记，两种顺序混成一个，每个角色的第一选择都会落到底模上，选谁都是预训练的声音。
// 失效的必须替换（否则发出别的引擎的模型）。voiceId 不传时按整份清单取 default 或第一项。
// slots 是模型位，groupsBySlot 按位名索引候选分组，prev 是上一次的按位名索引的选择。
// 返回按位名索引的选择，该位没有候选时是空串。
export function reconcileSelection(slots, groupsBySlot, prev, voiceId) {
  const out = {}
  for (const s of (slots || [])) {
    const groups = (groupsBySlot || {})[s.name] || []
    const flat = flattenGroups(groups)
    const keep = prev && prev[s.name]
    if (keep && flat.some(i => i.path === keep)) { out[s.name] = keep; continue }
    const mine = voiceId ? flattenGroups(groups.filter(g => g && g.voiceId === voiceId)) : []
    const pool = mine.length ? mine : flat
    out[s.name] = ((pool.find(i => i.default) || pool[0] || {}).path || '')
  }
  return out
}

// 平台自有字段，不进参数摘要。
const PLATFORM_PARAM_KEYS = new Set([
  'seed', 'aux_ref_audio_paths', 'pron_overrides', 'lang_overrides', 'han_readings',
  'media_type', 'mediaType', 'format', 'batch_id', 'batch_seq', 'batch_total', 'batch_label',
])

// 配方参数摘要：先按 param_schema 顺序，再追加 schema 外的键（引擎可能未安装）。
// 返回 { short, full, count, unknown }，unknown 为 schema 外的键数。
export function paramsSummaryOf(params, engine, limit = 3) {
  const p = (params && typeof params === 'object') ? params : {}
  const schema = (engine && Array.isArray(engine.param_schema)) ? engine.param_schema : []
  const known = new Map()
  for (const f of schema) {
    if (f && f.name !== undefined && !PLATFORM_PARAM_KEYS.has(f.name)) known.set(f.name, f)
  }

  const ordered = []
  const seen = new Set()
  for (const f of schema) {
    const n = f && f.name
    if (n === undefined || seen.has(n)) continue
    if (!Object.prototype.hasOwnProperty.call(p, n)) continue
    if (PLATFORM_PARAM_KEYS.has(n)) continue
    ordered.push(n); seen.add(n)
  }
  for (const k of Object.keys(p)) {
    if (seen.has(k) || PLATFORM_PARAM_KEYS.has(k)) continue
    if (p[k] === undefined) continue
    ordered.push(k); seen.add(k)
  }

  const fmt = (k, v) => {
    const val = Array.isArray(v) ? `[${v.length}]` : (v && typeof v === 'object' ? '{…}' : String(v))
    return `${k} ${val}`
  }
  const all = ordered.map(k => fmt(k, p[k]))
  const count = all.length
  let unknown = 0
  for (const k of ordered) if (!known.has(k)) unknown += 1

  const n = Math.max(0, limit)
  return {
    short: all.slice(0, n).join(' · '),
    full: all.join(' · '),
    count,
    unknown,
  }
}

// 对比页表头的模型摘要：按名片的位长逐个说，而不是只说前两个位。
//   availableModels 的每一项是 { voiceId, voiceName, weights, slotMeta, label }（由
//   availableModels 那一路按位收集而来）。同一角色内全是预置组合时直接报它的 label；
//   跨角色混搭时逐位拼「角色 / 这一位的权重名」，任何位数都对。
//   没有候选的位不出现：空着就空着，不编一个名字出来。
export function compareModelLabel(slots, weights, models, voiceId) {
  const names = Array.isArray(slots) ? slots.filter(Boolean) : []
  const chosen = (m) => names.length > 0 && names.every((s) => (m.weights || {})[s] === (weights || {})[s])
  const exact = (models || []).find((m) => m && m.voiceId === voiceId && chosen(m))
  if (exact && exact.label) return exact.label
  const parts = []
  for (const s of names) {
    const path = (weights || {})[s]
    // 空路径不是「找 undefined 的候选」：那会把没声明这一位的资产误认成候选，
    //   报出一个 undefined 的名字。这一位没选就是没选，摘要里不出现。
    if (!path) continue
    // 这一位的候选只按这一位的路径找：跨角色混搭时没有哪一条资产同时装着三位。
    const m = (models || []).find((x) => x && (x.weights || {})[s] === path)
    if (!m) continue
    const meta = (m.slotMeta || {})[s] || {}
    const detail = meta.steps ? ` (${meta.steps})` : (meta.version ? ` [${meta.version}]` : '')
    parts.push(`${m.voiceName || m.voiceId} / ${meta.name || path}${detail}`)
  }
  return parts.length ? parts.join('  ×  ') : null
}
