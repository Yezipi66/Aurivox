'use strict'

// 参数表只有一份：平台侧的唯一入口。「这台引擎有哪些参数 / 叫什么 / 默认多少 / 界面上怎么显示」
// 只有一个答案来源：名片。本文件里不许出现任何具体引擎的名字或参数名：平台只搬运参数，不认识也不翻译。

const { listEngines, requireEngine } = require('./registry')
const { resolveEngineProfile } = require('./profile')
const { canonicalType, repeatOf } = require('./paramTypes')

// 平台自己的词汇：不是任何一台引擎的参数，是平台在把活派给引擎之前自己要读的东西。
// 这些键在一台引擎都没装的时候依然有意义，所以它们不在名片里。
const PLATFORM_REQUEST_KEYS = Object.freeze([
  'format', 'split', 'max_chars', 'concat', 'silence_ms',
  'media_type', 'engine_batch', 'voice_label',
  // 平台侧的调用身份与来源，从来不发给引擎
  'recipe_id', 'source',
  // 参考音频：平台负责解析成本机上的绝对路径，之后才按名片的 maps 改名送出去
  'ref_audio',
  // seed 由平台 resolveSeed() 把 -1 变成具体数字并写进 meta.json（Rerun 靠它复现），所以平台必须认识它。
  'seed',
  // 旧引擎接入实现：去哪台引擎、带哪包参数
  'engine_id', 'engine_params', 'memory_risk_confirmed',
  // 这次走哪个推理入口：宿主契约里的调用期选择，不是任何一台引擎的参数。
  'method',
  // 强制重新推理：跳过合成结果复用缓存的读。绝不能进 payload：进了就等于每勾一次就把整张缓存表作废。
  'force_resynth',
  // 这两个由平台在切段时按段重映射（positionOverrides）；auto_base_lang 由合成服务归一成基底语言，不按段重映射。三个都要平台先认下来，是否发给引擎由该引擎的 payload_keys 决定。
  'pron_overrides', 'lang_overrides', 'auto_base_lang',
])

function engineParamKeys (engineId) {
  return requireEngine(engineId).param_keys.slice()
}

// 本机上所有已装引擎参数名的并集。取并集而不是交集：放行那一刻还不知道请求会跑到哪台引擎上，
// 取交集会把别人的参数静默吃掉。
function allEngineParamKeys () {
  const out = new Set()
  for (const m of listEngines()) {
    for (const k of m.param_keys || []) out.add(k)
  }
  return out
}

function acceptedRequestKeys () {
  const out = new Set(PLATFORM_REQUEST_KEYS)
  for (const k of allEngineParamKeys()) out.add(k)
  return out
}

// 这台引擎要在界面上长出来的格子（名片的 params.schema）：顺序 = 界面上的上下顺序。
function engineUiSchema (engineId, env = process.env) {
  return resolveEngineProfile(engineId, env).param_schema
}

// 这台引擎每个格子的默认值：{ 参数名: 默认值 }。默认值来自两处，语义不同：
// defaults.<键> 每次合成都发；params.schema.<键>.default 只是界面初值。
function engineUiDefaults (engineId, env = process.env) {
  const out = {}
  for (const entry of engineUiSchema(engineId, env)) out[entry.name] = entry.default
  return out
}

// 这台引擎「一次合成用得上的全部可调值」及其默认值：{ 参数名: 默认值 }。
// = 名片 defaults（已过 defaults_env 旋钮）∪ 名片 params.schema 里只当界面初值的。
function engineParamDefaults (engineId, env = process.env) {
  const profile = resolveEngineProfile(engineId, env)
  const out = { ...profile.defaults }
  for (const entry of profile.param_schema) {
    if (!(entry.name in out)) out[entry.name] = entry.default
  }
  return out
}

// 把 cfg 里的引擎旋钮补进已拼好的请求体。拼请求体那一段会把空串 / null 过滤掉，而布尔 false
// 必须显式送达：不发和发 false 在引擎那边是两件事。
function applyEngineKnobs (payload, profile, cfg) {
  const { acceptsKey } = require('./payload')
  for (const entry of (profile.param_schema || [])) {
    const key = entry.name
    if (cfg[key] === undefined) continue
    if (!acceptsKey(profile, key)) continue
    payload[key] = cfg[key]
  }
  return payload
}

// 一个文件/路径值的形状判定，两种都收：裸字符串，或 { base:'asset'|'external', path } 这种平台
// 托管路径的可移植写法。只认形状，不认字段名。
function coerceFileValue (raw) {
  if (typeof raw === 'string') return raw === '' ? undefined : raw
  if (raw && typeof raw === 'object' && typeof raw.path === 'string' && raw.path !== '') {
    return raw
  }
  return undefined
}

// 六种预设样式各自的收取规则。只判形状。
function coerceScalar (entry, raw) {
  if (raw === undefined || raw === null || raw === '') return undefined
  // 标量格子不吃数组：Number([5]) 是 5、Number([]) 是 0，顺着这条走下去等于把没填的东西换成一个猜出来的值。
  if (Array.isArray(raw)) return undefined

  // 这里对别名兜底：本函数也被手写的 entry 调用，收取侧比声明侧宽一点。
  const type = canonicalType(entry.type) || entry.type

  if (type === 'number') {
    // 「是不是整数」是数字的一味，不是一种样式：int 那一味要 parseInt，不然 7.5 会悄悄发给只吃整数的引擎。
    if (entry.int === true || entry.type === 'integer') {
      const n = parseInt(raw, 10)
      return Number.isInteger(n) ? n : undefined
    }
    const n = Number(raw)
    return Number.isFinite(n) ? n : undefined
  }
  if (type === 'boolean') {
    if (raw === 'false' || raw === '0') return false
    if (raw === 'true' || raw === '1') return true
    return typeof raw === 'boolean' ? raw : undefined
  }
  if (type === 'select') {
    // 名片写死了选项 ⇒ 只收在册的。选项来自平台托管库（source）时一律放行：那份名单要运行时
    // 扫盘才准，拿静态名单去卡，症状是选中的项不生效，而且不报错。
    if (entry.source) return coerceFileValue(raw) !== undefined ? raw : undefined
    const ok = (entry.choices || []).some((c) => c.value === raw)
    if (ok) return raw
    // 名片开了 allow_custom：库里没有的也让填。
    if (entry.allow_custom === true) return coerceFileValue(raw)
    return undefined
  }
  if (type === 'file') {
    return coerceFileValue(raw)
  }
  if (type === 'text' || type === 'vector') {
    // 文本原样送到引擎：不 trim、不截断、不换行归一。
    // vector 的每一格也是 text：情绪向量既能填 0.8 也能填标识符，平台不替它规定数制。
    return typeof raw === 'string' ? raw : String(raw)
  }
  return undefined
}

// 按名片声明的类型把一个外来的（HTTP body 里的）值转成该参数的形状。转不成就返回 undefined
// = 当作没填，绝不猜。repeat / multi 的值是数组，逐格按上面的标量规则收。
// repeat 的格子数由名片定死 ⇒ 长度不匹配就整条不要，不补零也不截断：少一维发过去，引擎通常
// 会接受，然后声音不对而没人知道。multi 的勾选数由用户定 ⇒ 长度不限。
function coerceIncoming (entry, raw) {
  if (!entry) return undefined
  const repeat = repeatOf(entry)
  const wantsArray = repeat > 1 || entry.multi === true

  if (!wantsArray) return coerceScalar(entry, raw)

  if (!Array.isArray(raw)) return undefined
  const out = raw.map((x) => coerceScalar(entry, x))
  if (out.some((x) => x === undefined)) return undefined
  if (repeat > 1 && out.length !== repeat) return undefined
  if (out.length === 0) return undefined
  return out
}

// 这个格子是不是被「留空」了：请求体里出现了这个键，值是空串、null 或空数组。
// 与「压根没带这个键」是两件事：没带 = 调用方不关心这个参数，照旧由名片 defaults 决定发不发；
// 留空 = 用户明确清空了这一格。判据与后果见 issue #26 §14。
function isBlankValue (raw) {
  return raw === '' || raw === null || (Array.isArray(raw) && raw.length === 0)
}

// 按引擎分格的调用参数：只收名片声明的调用格与原生键，load 阶段的格不在这里发送。
// maps 的目标键与平台请求键由 canonical 路径按名片改名发送，重复放进引擎原生袋会发两遍。
function splitEngineParamBox (profile, body, loadParams = {}) {
  const boxes = body && body.engine_params
  const box = boxes && typeof boxes === 'object' && !Array.isArray(boxes) ? boxes[profile.id] : null
  const call = {}
  const load = {}
  if (!box || typeof box !== 'object' || Array.isArray(box)) return { call, load }

  const allowedLoad = new Set((profile.param_schema || []).filter((f) => f.phase === 'load').map((f) => f.name))
  const owned = new Set([...Object.values(profile.maps || {}), ...PLATFORM_REQUEST_KEYS])
  const gridKeys = new Set((profile.param_schema || []).filter((f) => f.phase !== 'load').map((f) => f.name))
  for (const key of (profile.payload_keys || [])) if (!owned.has(key)) gridKeys.add(key)
  const schemaByName = new Map((profile.param_schema || []).map((entry) => [entry.name, entry]))

  for (const [name, value] of Object.entries(box)) {
    if (allowedLoad.has(name)) {
      if (!Object.prototype.hasOwnProperty.call(loadParams, name)) load[name] = value
      continue
    }
    if (!gridKeys.has(name)) continue
    const entry = schemaByName.get(name)
    if (!entry || isBlankValue(value)) { call[name] = value; continue }
    const coerced = coerceIncoming(entry, value)
    if (coerced !== undefined) call[name] = coerced
  }
  return { call, load }
}

// 收这台引擎参数表上的格子，返回 { values, carriedOver }。
// values 直接写进 cfg；carriedOver 是「替用户把上次的值接过来」的那几格，形状是 { 键名: 接过来的值 }：
// 光说「接了哪几格」而不说接成了多少，用户仍然看不出这次发出去的到底是什么。
// savedRecipe 传 null = 这一路没有「上一次」可接（机器入口：一台机器背后可能挂着多个调用方，
// 把别家那一次填的值接进这次请求，收到的就不是调用方自己给的值）：留空就原样送出去，由引擎自己说话。
function resolveIncomingKnobs (profile, body, savedRecipe) {
  const values = {}
  const carriedOver = {}
  const src = body || {}
  for (const entry of (profile && profile.param_schema) || []) {
    const name = entry.name
    if (!Object.prototype.hasOwnProperty.call(src, name)) continue
    const raw = src[name]
    if (!isBlankValue(raw)) {
      const v = coerceIncoming(entry, raw)
      if (v !== undefined) values[name] = v
      continue
    }
    const saved = savedRecipe ? savedRecipe[name] : undefined
    const carried = saved === undefined || isBlankValue(saved) ? undefined : coerceIncoming(entry, saved)
    if (carried !== undefined) {
      values[name] = carried
      carriedOver[name] = carried
      continue
    }
    // 没有上一次 ⇒ 不做任何补全：不填名片 defaults、不猜值，用户给的那个空值原样送出去，由引擎自己说话。
    values[name] = raw
  }
  return { values, carriedOver }
}

module.exports = {
  PLATFORM_REQUEST_KEYS,
  engineParamDefaults,
  applyEngineKnobs,
  coerceIncoming,
  isBlankValue,
  splitEngineParamBox,
  resolveIncomingKnobs,
  engineParamKeys,
  allEngineParamKeys,
  acceptedRequestKeys,
  engineUiSchema,
  engineUiDefaults,
}
