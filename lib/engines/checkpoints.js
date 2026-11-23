'use strict'

// 底模在哪、齐不齐：把落点声明落到盘上核对。
// 立场与 runtime 那一段一致：只验不建。不下载、不创建目录、不移动文件，只回答三件事：
//   在哪（第 3 步快照优先，其次名片声明）· 在不在 · 名片点名的文件缺不缺；缺的时候把名片自己写的
//   取回命令原样搬出来（计划与执行分家，谁去执行是另一件事）。
// 本文件里不许出现任何引擎名、任何下载器名：命令是名片写的，平台只填占位符。

const fs = require('fs')
const path = require('path')
const { APP_DIR } = require('../paths')

// 目录里到底有几项。只用来给人一个「是不是空目录」的直觉，不拿它做任何判断：
// 一个目录里有 16 个文件不代表是对的那 16 个。
function countEntries(abs) {
  try {
    return fs.readdirSync(abs).length
  } catch (_) {
    return null
  }
}

// 底模目录的来源有两个，按优先级取：
//   ① 第 3 步的下载快照（engines/<id>/wizard.json 的 downloadDir）：「这次接到哪」的操作记录，
//      优先于名片，改了下载位置不必改名片；
//   ② 名片的 runtime.checkpoints：新名片不写这一项，存量名片还写着，快照缺失时它是唯一
//      可用的来源。两者都没有才算「不知道」（path:null），不猜、不拦。
function readWeightsSnapshot (appDir, id) {
  if (!id || typeof id !== 'string') return null
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(appDir, 'engines', id, 'wizard.json'), 'utf8'))
    const s = String((raw && raw.downloadDir) || '').trim().replace(/\\/g, '/').replace(/\/+$/, '')
    if (!s || path.isAbsolute(s)) return null
    const parts = s.split('/')
    if (parts.some((p) => !p || p === '.' || p === '..')) return null
    const prefix = `engines/${id}/`
    return s.startsWith(prefix) ? s : `engines/${id}/${s}`
  } catch (_) {
    return null
  }
}

function resolveCheckpointsDir (profile, env, appDir) {
  const snap = readWeightsSnapshot(appDir, profile && profile.id)
  if (snap) {
    return {
      declared: snap,
      path: snap,
      path_source: 'snapshot',
      abs_path: path.resolve(appDir, snap),
    }
  }
  const rt = profile && profile.runtime
  const declared = rt && typeof rt.checkpoints === 'string' ? rt.checkpoints.trim() : ''
  if (!declared) {
    return { declared: null, path: null, path_source: null, abs_path: null }
  }
  return {
    declared,
    path: declared,
    path_source: 'manifest',
    abs_path: path.resolve(appDir, declared),
  }
}

function fillPlaceholders(parts, values) {
  return parts.map((p) =>
    String(p).replace(/\{([a-z_]+)\}/g, (whole, name) =>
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
    // 名片有没有说底模在哪。没说 ≠ 这台引擎不需要底模。
    declared: loc.path !== null,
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
  }

  if (!out.declared) {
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
    out.reason = `底模目录不存在：${loc.abs_path}`
    out.reasonEn = `The weights directory does not exist: ${loc.abs_path}`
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
        })
        : null,
      cwd: s.cwd === 'root' ? appDir : engineDirAbs,
    }
  }

  return out
}

// 把三态折成一句人话。活代码读 checkpointStatus 的 reason 自己排版，这个包装只给要整句描述的场合。
function describeCheckpointStatus(st) {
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

module.exports = { checkpointStatus, describeCheckpointStatus, resolveCheckpointsDir }
