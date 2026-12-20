// 引擎接入向导的持久化：两段存储，两种生命周期。
// 持久段（localStorage）放用户的输入与选择：仓库地址、目录名、当前展开哪一步。
// 会话段（sessionStorage）放各步的探测结果与瞬态状态。
// 会话键只用引擎目录名：一台引擎一份会话，切引擎即读它的那一份。
//   会话键不含仓库地址摘要：「操作引擎」切换只换目录名，地址留在当前向导那一份，
//   若含地址，切回来时按 id+新地址 找不到这台引擎自己的会话，进度会像丢失一样。
//   仓库地址参数仍在函数签名里（调用点大多还需要它做别的用），但不参与键。
// 存储不可用时静默失败：向导不能因为浏览器不给 storage 就崩掉。

const NS = 'tf.v1.wizard.'
// 早期版本写下的键，代码里已无人读取，每次启动仍要清掉。
const ORPHAN_KEYS = [NS + 'repo']

export { NS }

/** 浏览器与 Node 测试两侧都能拿到的 storage；没有就返回 null（不抛）。 */
function pick (store) {
  if (typeof window !== 'undefined' && window[store]) return window[store]
  if (typeof global !== 'undefined' && global[store]) return global[store]
  return null
}

const local = () => pick('localStorage')
const session = () => pick('sessionStorage')

/** 会话键：只用引擎目录名。url 保留在签名里但不参与键，见文件头说明。 */
function sessionKey (id, url) { // eslint-disable-line no-unused-vars
  return NS + 'sess:' + String(id || '')
}

function read (store, key) {
  try {
    const s = pick(store)
    if (!s) return null
    const raw = s.getItem(key)
    if (!raw) return null
    return JSON.parse(raw)
  } catch (e) { return null }
}

function write (store, key, val) {
  try {
    const s = pick(store)
    if (!s) return
    s.setItem(key, JSON.stringify(val))
  } catch (e) { /* 配额满 / 不可用 ⇒ 静默失败，不许让向导崩 */ }
}

function drop (store, key) {
  try {
    const s = pick(store)
    if (!s) return
    s.removeItem(key)
  } catch (e) { /* 同上 */ }
}

export function purgeOrphanKeys () {
  const s = local()
  if (!s) return
  for (const k of ORPHAN_KEYS) {
    try { if (s.getItem(k) !== null) s.removeItem(k) } catch (e) { /* 无法读取就算了 */ }
  }
}

const PERSIST_KEY = NS + 'wz'

export const PERSIST_SHAPE = {
  url: '', id: '', cloneUrl: '', repoUrl: '', sourceKind: '', pypiSpec: '', adapterFile: '',
}

export function loadPersist () {
  const v = read('localStorage', PERSIST_KEY)
  if (!v || typeof v !== 'object') return { ...PERSIST_SHAPE }
  const sourceKind = ['repo', 'local', 'pypi'].includes(v.sourceKind) ? v.sourceKind : ''
  return { ...PERSIST_SHAPE, url: v.url || '', id: v.id || '',
    cloneUrl: v.cloneUrl || '', repoUrl: v.repoUrl || '',
    sourceKind, pypiSpec: typeof v.pypiSpec === 'string' ? v.pypiSpec : '',
    adapterFile: typeof v.adapterFile === 'string' ? v.adapterFile : '' }
}

/** 写持久段。patch 只写给出的键，其余沿用已存的值。 */
export function savePersist (patch) {
  if (!patch || typeof patch !== 'object') return
  write('localStorage', PERSIST_KEY, { ...loadPersist(), ...patch })
}

/** 当前展开哪一步，也放在持久段里；读不到时返回 'prepare'（第一步）。 */
export function loadPage () {
  const v = read('localStorage', NS + 'step')
  return typeof v === 'string' ? v : 'prepare'
}

export function savePage (page) {
  write('localStorage', NS + 'step', page || 'prepare')
}

/**
 * 读会话段。id 是引擎目录名，url 是仓库地址。
 * 返回各步的探测结果与瞬态状态；键不对（读到的会话段属于别的引擎）时为 null。
 */
export function loadSession (id, url) {
  if (!id) return null
  const v = read('sessionStorage', sessionKey(id, url))
  if (!v || typeof v !== 'object') return null
  return {
    res: v.res || null,
    probe: v.probe || null,
    plan: v.plan || null,
    cloneRes: v.cloneRes || null,
    // ---- 第 2 步 ----
    depsPlan: v.depsPlan || null,
    depsPreview: v.depsPreview || null,
    showNormal: v.showNormal === true,
    backend: v.backend || null,
    unlocked: v.unlocked === true,
    depsResult: v.depsResult || null,
    depsProgress: v.depsProgress || null,
    // ---- 第 3 步 ----
    manifest: v.manifest || null,
    dedup: v.dedup !== false,
    probeError: v.probeError || null,
    // 手填的来源与清单整理结果也要跟着会话走。只存 manifest 会让刷新后
    // 文件行仍在、来源与移除记录却消失。
    pastedRepos: v.pastedRepos || [],
    pastedFiles: v.pastedFiles || [],
    removedCmds: v.removedCmds || [],
    removedLinks: v.removedLinks || [],
    sourceChoices: v.sourceChoices || {},
    collapsedRepos: v.collapsedRepos || [],
    // ---- 第 5 步 ----
    // 只存使用者填的与视图开合：这几项切页重挂会丢，预填的默认会把手填盖回去。
    // 校验结果、进度、资产列表是派生数据，不存，靠重取。
    synthText: v.synthText || '',
    refAudio: v.refAudio || '',
    refText: v.refText || '',
    device: v.device || null,
    // 第 5 步的合成参数：按名片默认值初始化后，会话段里的手改值覆盖在上面。
    paramValues: (v.paramValues && typeof v.paramValues === 'object') ? v.paramValues : {},
    checksOpen: v.checksOpen === true,
    overviewOpen: v.overviewOpen !== false,
    rightOpen: v.rightOpen !== false,
    rightFull: v.rightFull === true,
    // ---- 第 4 步 ----
    // 参数池扫描结果：走一次 /wizard/discover 要往返，切页回来不该再等。
    //   guessed 是 Set，存成数组，读回来再包成 Set。
    scan: v.scan || null,
    group: v.group || '',
    poolAll: v.poolAll === true,
    scanErr: v.scanErr || null,
    selected: v.selected || null,
    autofill: v.autofill || null,
    guessed: Array.isArray(v.guessed) ? v.guessed : [],
  }
}

/**
 * 写会话段。局部 patch，不整份覆盖：各组件各自写自己那几个键。
 * patch 只写给出的键；值为 undefined 的键不动。
 */
export function saveSession (id, url, patch) {
  if (!id || !patch || typeof patch !== 'object') return
  const key = sessionKey(id, url)
  const cur = read('sessionStorage', key) || {}
  const next = { ...cur }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue
    next[k] = v
  }
  write('sessionStorage', key, next)
}

export function clearSession (id, url) {
  if (!id) return
  drop('sessionStorage', sessionKey(id, url))
}

