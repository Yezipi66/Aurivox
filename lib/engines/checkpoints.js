'use strict'

// 底模在哪、齐不齐：把落点声明落到盘上核对。
// 立场与 runtime 那一段一致：只验不建。不下载、不创建目录、不移动文件，只回答三件事：
//   在哪 · 在不在 · 名片点名的文件缺不缺；缺的时候把名片自己写的
//   取回命令原样搬出来（计划与执行分家，谁去执行是另一件事）。
// 本文件里不许出现任何引擎名、任何下载器名：命令是名片写的，平台只填占位符。
//
// 落点的唯一解析入口是 resolveWeightsLocation（向导侧也来问它，不许另写一份）：
// 链序 = 下载记录 > 名片遗留声明 > 约定兜底，恒有确定值。

const fs = require('fs')
const path = require('path')
const { APP_DIR } = require('../paths')
const { PLACEHOLDER_TOKEN_RE } = require('./placeholder')
const { resolveEnginePython } = require('./platformPaths')

// 目录里到底有几项。只用来给人一个「是不是空目录」的直觉，不拿它做任何判断：
// 一个目录里有 16 个文件不代表是对的那 16 个。
function countEntries(abs) {
  try {
    return fs.readdirSync(abs).length
  } catch (_) {
    return null
  }
}

const RECORD_SOURCE_KINDS = ['manual', 'sniff', 'post_download', 'runtime_probe']

// 读取下载记录（engines/<id>/wizard.json 的 downloadDir，谁下载谁写）。
// 坏文件 / 非法值（空、绝对路径、带 ..）一律视为无记录，不抛错、不猜。
function readWeightsRecord (appDir, id) {
  if (!id || typeof id !== 'string') return null
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(appDir, 'engines', id, 'wizard.json'), 'utf8'))
    const s = String((raw && raw.downloadDir) || '').trim().replace(/\\/g, '/').replace(/\/+$/, '')
    if (!s || path.isAbsolute(s)) return null
    const parts = s.split('/')
    if (parts.some((p) => !p || p === '.' || p === '..')) return null
    const prefix = `engines/${id}/`
    return {
      path: s.startsWith(prefix) ? s : prefix + s,
      // 记录自己的来源（谁写的这条）：认识的才带上，不认识的不编造。
      source: RECORD_SOURCE_KINDS.includes(raw && raw.source) ? raw.source : null,
    }
  } catch (_) {
    return null
  }
}

/**
 * 落点的唯一答案，全仓只此一处（向导侧经 platform() 来问，不许另写一份）。
 * 链序：下载记录 > 名片遗留声明（runtime.checkpoints）> 约定兜底 engines/<id>/checkpoints。
 * 名片声明按「相对项目根」原样采用；绝对路径也原样采用（生产侧 profile.js 已拒绝
 * 名片写绝对路径，这里放行是为直接消费 profile 的调用方，如 baseModels 的找法）。
 *
 * @returns {{ path: string, source: 'record'|'manifest'|'default', record_source: string|null }|null}
 *          id 缺失或带路径分隔符时返回 null（不存在这样的引擎目录）。
 */
function resolveWeightsLocation (appDir, engineId, declared) {
  if (!engineId || typeof engineId !== 'string') return null
  if (engineId.includes('/') || engineId.includes('\\') || engineId === '.' || engineId === '..') return null
  const record = readWeightsRecord(appDir, engineId)
  if (record) {
    return { path: record.path, source: 'record', record_source: record.source }
  }
  const s = String(declared == null ? '' : declared).trim().replace(/\\/g, '/').replace(/\/+$/, '')
  // 首段空串是 POSIX 绝对路径本身：/tmp/x 与 C:/x 都要认成合法声明。
  if (s && !s.split('/').some((p, i) => (!p && i > 0) || p === '.' || p === '..')) {
    return { path: s, source: 'manifest', record_source: null }
  }
  return { path: `engines/${engineId}/checkpoints`, source: 'default', record_source: null }
}

// 旧形状的薄包装：checkpointStatus / hostProfile 等既有消费者不变。
function resolveCheckpointsDir (profile, env, appDir) {
  const rt = profile && profile.runtime
  const declared = rt && typeof rt.checkpoints === 'string' ? rt.checkpoints.trim() : ''
  // 名片可以点名一个环境变量来顶掉声明（models.checkpoints_env）：变量名由名片给，
  //   平台不认识任何具体的名字。它排在下载记录之前：环境变量是部署时的显式口令，
  //   设了它就是要换到那个位置，哪怕本机还留着上一次下载记下的落点。
  const envKey = (profile && profile.models && profile.models.checkpoints_env) || null
  const envVal = envKey && env && env[envKey] != null ? String(env[envKey]).trim() : ''
  if (envVal) {
    return {
      declared,
      path: envVal,
      path_source: `env:${envKey}`,
      abs_path: path.resolve(appDir, envVal),
      record_source: null,
    }
  }
  const loc = resolveWeightsLocation(appDir, profile && profile.id, declared)
  if (!loc) {
    return { declared: null, path: null, path_source: null, abs_path: null, record_source: null }
  }
  return {
    declared: loc.path,
    path: loc.path,
    path_source: loc.source,
    abs_path: path.resolve(appDir, loc.path),
    record_source: loc.record_source,
  }
}

// 从一张名片（三节或扁平）取 runtime.checkpoints 声明；没写就是空串。
// 提取口径也只有这一份：投影规则在 contract，声明键名在这里。
function declaredCheckpointsOf (manifest) {
  const { fromV011 } = require('./contract')
  const flat = fromV011(manifest)
  const rt = flat && flat.runtime
  return rt && typeof rt.checkpoints === 'string' ? rt.checkpoints : ''
}

function fillPlaceholders(parts, values) {
  return parts.map((p) =>
    String(p).replace(PLACEHOLDER_TOKEN_RE, (whole, name) =>
      (Object.prototype.hasOwnProperty.call(values, name) ? values[name] : whole)))
}

/**
 * 一台引擎的底模现状。三态，别糊成两态：
 *   ready === true   名片说的文件一个不少
 *   ready === false  目录不在、或者名片点名的文件缺了
 *   ready === null  说不出来：名片没写路径，或写了路径但没说哪几个文件算齐
 * 糊成 false 会让一台实际完好的引擎永远挂红灯；糊成 true 等于替名片作者担保一件他没说过的事。
 *
 * @param {object} profile  resolveEngineProfile() 的产物
 * @param {object} [opts]   { env, appDir }：测试用，默认 process.env / APP_DIR
 */
function checkpointStatus(profile, opts = {}) {
  const env = opts.env || process.env
  const appDir = opts.appDir || APP_DIR
  const models = profile.models || null

  const loc = resolveCheckpointsDir(profile, env, appDir)

  const out = {
    id: profile.id,
    // 落点恒有确定值（下载记录 > 名片遗留 > 约定兜底）：约定兜底也算「已确定」，
    //   它没人为齐不齐背书，但「底模在哪」这件事是确定的，状态该红就红。
    declared: loc.path !== null,
    record_source: loc.record_source,
    path: loc.path,
    path_source: loc.path_source,
    abs_path: loc.abs_path,
    exists: false,
    is_dir: false,
    entries: null,
    required: models ? models.required.slice() : [],
    missing: [],
    // 有 .tmp 但没有正式文件：下载中途停了，继续下载即可。
    partial: [],
    // 正式文件在、同名 .tmp 也在：不影响判定，只是提示有未清理的临时文件。
    stale_tmp: [],
    // 名片把下载中间态的文件名写进了 required（旧名片的问题）。
    declared_tmp: [],
    ready: null,
    reason: null,
    hint: models ? models.hint : null,
    source: null,
    // 显式写 models.required: [] 表示这台引擎不使用本地权重，无需检查。
    no_local_weights: !!(models && models.no_local_weights === true),
  }

  if (out.no_local_weights) {
    out.ready = true
    out.reason = null
    out.reasonEn = null
    return out
  }

  if (!out.declared) {
    // 约定兜底是确定答案但没人为它背书：表显与「没说」完全同类，path 也算没说。
    out.path = null
    out.path_source = null
    out.abs_path = null
    out.reason = '没有下载记录（engines/<id>/wizard.json），名片也没写 runtime.checkpoints：'
      + '平台不知道这台引擎的底模该放在哪，因此无法检查'
    out.reasonEn = 'Neither the download record (engines/<id>/wizard.json) nor manifest.json declares '
      + 'where this engine keeps its weights, so the platform cannot check them.'
    return out
  }

  let st = null
  try {
    st = fs.statSync(loc.abs_path)
  } catch (_) {}

  out.exists = st !== null
  out.is_dir = st !== null && st.isDirectory()
  if (out.exists && out.is_dir) out.entries = countEntries(loc.abs_path)

  if (!out.exists) {
    out.ready = false
    out.reason = loc.path_source === 'default'
      ? `底模目录不存在（约定兜底落点）：${loc.abs_path}，请先完成第 3 步（下载模型）`
      : `底模目录不存在：${loc.abs_path}`
    out.reasonEn = loc.path_source === 'default'
      ? `The weights directory does not exist (convention fallback): ${loc.abs_path}. Run step 3 (download) first.`
      : `The weights directory does not exist: ${loc.abs_path}`
  } else if (!out.is_dir) {
    out.ready = false
    out.reason = `底模路径存在但不是目录：${loc.abs_path}`
    out.reasonEn = `The weights path exists but is not a directory: ${loc.abs_path}`
  } else if (out.required.length === 0) {
    // 这一支就是「说不出来」：目录在，但名片没点名任何文件。平台不猜哪些文件算齐
    // （猜错的两种表现都很糟：说齐了却起不来，或者明明齐了却一直红着）。
    out.ready = null
    out.reason = `目录在（${out.entries} 项），但 manifest.json 的 models.required 没点名任何文件，平台说不出它齐不齐`
    out.reasonEn = `The directory exists (${out.entries} entries), but models.required names no files, `
      + 'so the platform cannot tell whether it is complete.'
  } else {
    // 逐条判三态：正式文件在 / 只有 .tmp（下载中途停了）/ 两样都没有。
    //   .tmp 是平台下载器的中间态（先写 `<正式名>.tmp`，下完才改名），
    //   它在盘上说明这个文件「下过但没下完」，与「从来没下过」是两种不同的处境：
    //   前者继续下载即可，后者要从头取。混成一句「缺文件」会让人白从头下一遍。
    const partial = []
    const staleTmp = []
    out.missing = out.required.filter((rel) => {
      const abs = path.resolve(loc.abs_path, rel)
      try {
        fs.statSync(abs)
        // 正式文件在：同名 .tmp 也在时只记录，不影响判定（可能是残留，也可能是正在重下）。
        try { fs.statSync(abs + '.tmp'); staleTmp.push(rel) } catch (_) {}
        return false
      } catch (_) {
        try { fs.statSync(abs + '.tmp'); partial.push(rel); return false } catch (_) {}
        return true
      }
    })
    out.partial = partial
    out.stale_tmp = staleTmp
    // 名片把临时文件名写进 required 的情况单独标出来：那是名片的问题，不是盘的问题。
    out.declared_tmp = out.required.filter((rel) => /\.(tmp|part|partial|crdownload)$/i.test(rel))
    out.ready = out.missing.length === 0 && out.partial.length === 0
    out.reason = out.ready
      ? null
      : describeMissing(out.missing, out.partial)
    out.reasonEn = out.ready
      ? null
      : describeMissingEn(out.missing, out.partial)
  }

  // 取回办法。平台不生成命令，只把名片写的那条填好占位符搬出来。
  if (models && models.source) {
    const s = models.source
    const engineDirAbs = path.resolve(appDir, profile.dir || path.join('engines', profile.id))
    const rt = profile.runtime || null
    const enginePython = rt && typeof rt.python === 'string' && rt.python.trim()
      ? resolveEnginePython(appDir, rt.python.trim(), process.platform)
      : null
    out.source = {
      url: s.url,
      license_gate: s.license_gate,
      // 已经填好占位符、可以直接照抄的一条 argv。名片没写 command 就是 null：
      // 那表示「这个模型没有能一行拿下的办法」，请看 hint / url。
      command: s.command
        ? fillPlaceholders(s.command, {
          root: appDir,
          engine_dir: engineDirAbs,
          checkpoints: loc.abs_path,
          ...(enginePython ? { engine_python: enginePython } : {}),
        })
        : null,
      cwd: s.cwd === 'root' ? appDir : engineDirAbs,
    }
  }

  return out
}

// 把三态折成一句人话。活代码读 checkpointStatus 的 reason 自己排版，这个包装只给要整句描述的场合。
function describeCheckpointStatus(st) {
  if (st.no_local_weights) return '该引擎不使用本地权重，无需检查'
  if (st.ready === true) return `底模就绪（${st.abs_path}）`
  if (st.ready === null) return st.reason || '底模状态未知'
  return st.reason || '底模缺失'
}

/**
 * 把「缺」说清楚：没下完 / 从没下过，是两件事。
 *
 * @param {string[]} missing 两样都没有的
 * @param {string[]} partial 只有 .tmp 的
 * @returns {string}
 */
function describeMissing(missing, partial) {
  const parts = []
  if (partial.length) {
    parts.push(`${partial.length} 个文件没下完（盘上只有 .tmp 续传标记），继续下载即可：${partial.join(' / ')}`)
  }
  if (missing.length) {
    parts.push(`${missing.length} 个文件缺失，需要下载：${missing.join(' / ')}`)
  }
  return `底模目录在，但 ${parts.join('；')}`
}

/** describeMissing 的英文版。 */
function describeMissingEn(missing, partial) {
  const parts = []
  if (partial.length) {
    parts.push(`${partial.length} file(s) are still downloading (only a .tmp resume marker is on disk); `
      + `resume the download: ${partial.join(' / ')}`)
  }
  if (missing.length) {
    parts.push(`${missing.length} file(s) are missing and must be downloaded: ${missing.join(' / ')}`)
  }
  return `The weights directory exists, but ${parts.join('; ')}`
}

module.exports = { checkpointStatus, describeCheckpointStatus, resolveCheckpointsDir, resolveWeightsLocation, declaredCheckpointsOf }
