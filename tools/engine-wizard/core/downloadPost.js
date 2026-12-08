'use strict'

// 下载条目的声明式后处理：名片 models.post_download 里的 extract 与 mkdir。
//   extract 声明「哪个压缩包解压到哪个相对目录」（zip / tar.gz / tar），
//   mkdir 声明「预建哪个空目录」。全部路径一律相对引擎目录，禁盘符、禁 ..。
//   解压工具的选择：zip 在 Windows 优先 7-Zip（机上有就走它），否则系统
//   PowerShell 的 Expand-Archive；tar.gz 与 tar 用系统 tar。失败要带着目标
//   路径与原因报出来，不许静默；名片没声明时一切维持原样。

const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

// 解压声明的支持格式：zip 与 tar 系；其他扩展名在声明校验层就拒。
const EXTRACT_EXTS = ['.zip', '.tar.gz', '.tgz', '.tar']

// 相对路径安全检查：带盘符、绝对路径、.. 段的一律不收。
// @returns {string} 合法时返回归一后的斜杠路径，非法返回空串
function safeRelative (value) {
  const raw = String(value == null ? '' : value).trim().replace(/\\/g, '/')
  if (!raw) return ''
  if (/^[A-Za-z]:/.test(raw) || raw.startsWith('/') || raw.startsWith('//')) return ''
  const parts = raw.split('/').filter((s) => s && s !== '.')
  if (!parts.length) return ''
  if (parts.some((s) => s === '..')) return ''
  return parts.join('/')
}

// 归一名片里声明的后处理条目：extract 数组、mkdir 数组；没有声明返回空集。
function normalizeDeclaredPost (raw) {
  const post = raw && raw.models && raw.models.post_download
  const extract = []
  const mkdir = []
  if (!post) return { extract, mkdir }
  for (const item of Array.isArray(post.extract) ? post.extract : []) {
    const archive = safeRelative(item && item.archive)
    const to = safeRelative(item && item.to)
    if (!archive || !to) continue
    extract.push({ archive, to })
  }
  for (const d of Array.isArray(post.mkdir) ? post.mkdir : []) {
    const dir = safeRelative(d)
    if (dir) mkdir.push(dir)
  }
  return { extract, mkdir }
}

// 读名片声明的后处理条目：名片读不出时按未声明处理（不抛，第 3 步本来就可能没名片）。
function declaredPost (root, id) {
  let manifest = null
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(root, 'engines', String(id), 'manifest.json'), 'utf8'))
  } catch (e) { manifest = null }
  return normalizeDeclaredPost(manifest)
}

// 压缩包落点：先在权重目录找，再在引擎目录找；两处都没有返回 null。
function findArchiveFile (root, id, archive) {
  let weightsDir = null
  let man = null
  try {
    man = JSON.parse(fs.readFileSync(path.join(root, 'engines', String(id), 'manifest.json'), 'utf8'))
  } catch (e) { man = null }
  try {
    const { weightsLocationFor } = require('./checkpointsPath')
    const loc = weightsLocationFor(root, id, man)
    weightsDir = loc ? path.join(root, loc.path) : null
  } catch (e) { weightsDir = null }
  const engineDir = path.join(root, 'engines', String(id))
  for (const base of [weightsDir, engineDir]) {
    if (!base) continue
    const p = path.join(base, ...archive.split('/'))
    try {
      if (fs.statSync(p).isFile()) return p
    } catch (e) { /* 这一处没有，看下一处 */ }
  }
  return null
}

// 机上有没有 7-Zip：先问 PATH，再问两个常见安装位置。
function findSevenZip () {
  if (process.platform === 'win32') {
    const r = spawnSync('where', ['7z'], { windowsHide: true, encoding: 'utf8' })
    const line = String((r.stdout || '')).split(/\r?\n/)[0]
    if (r.status === 0 && line.trim()) return line.trim()
    for (const p of ['C:\\Program Files\\7-Zip\\7z.exe', 'C:\\Program Files (x86)\\7-Zip\\7z.exe']) {
      try { if (fs.existsSync(p)) return p } catch (e) { /* 继续找 */ }
    }
    return null
  }
  const r = spawnSync('which', ['7z'], { encoding: 'utf8' })
  return r.status === 0 ? String(r.stdout || '').trim() : null
}

// PowerShell 的 Expand-Archive 用 -EncodedCommand 走，避免路径引号问题。
function encodedPowerShell (command) {
  return Buffer.from(command, 'utf16le').toString('base64')
}

// Windows 的 GNU tar（Git 自带）把盘符冒号当远程主机，需要 --force-local；
//   系统自带的 bsdtar 不认这个选项也不需要它，按 tar 版本探测一次。
let tarIsGNU = null
function tarWantsForceLocal () {
  if (process.platform !== 'win32') return false
  if (tarIsGNU === null) {
    const v = spawnSync('tar', ['--version'], { windowsHide: true, encoding: 'utf8', timeout: 10000 })
    tarIsGNU = v.status === 0 && /GNU tar/.test(String(v.stdout || ''))
  }
  return tarIsGNU
}

// 解压一个压缩包到目标目录；解压后校验目标目录存在且非空。
// @param {{root:string, id:string, archive:string, to:string, timeoutMs?:number}} input
// @returns {{ok:true, tool:string, target:string} | {ok:false, code:string, error:string, errorZh:string}}
function extractArchive (input = {}) {
  const { root, id, archive, to } = input
  const src = findArchiveFile(root, id, archive)
  if (!src) {
    return {
      ok: false, code: 'EXTRACT_NO_SOURCE',
      error: `Declared archive ${archive} was not found under the weights directory or the engine directory.`,
      errorZh: `声明的压缩包 ${archive} 在权重目录与引擎目录里都找不到。`,
    }
  }
  const ext = EXTRACT_EXTS.find((e) => src.toLowerCase().endsWith(e))
  if (!ext) {
    return {
      ok: false, code: 'EXTRACT_UNSUPPORTED',
      error: `Declared archive ${archive} is not a supported format (zip / tar.gz / tgz / tar).`,
      errorZh: `声明的压缩包 ${archive} 不是支持的格式（zip / tar.gz / tgz / tar）。`,
    }
  }
  const target = path.join(root, 'engines', String(id), ...to.split('/'))
  try { fs.mkdirSync(target, { recursive: true }) } catch (e) {
    return {
      ok: false, code: 'EXTRACT_MKDIR_FAILED',
      error: `Cannot create extraction target ${target}: ${e.message}`,
      errorZh: `解压目标目录建不出来（${target}）：${e.message}`,
    }
  }
  const timeoutMs = input.timeoutMs || 30 * 60 * 1000
  let tool = null
  let r = null
  if (ext === '.zip' && process.platform === 'win32') {
    const sevenZip = findSevenZip()
    if (sevenZip) {
      tool = '7z'
      r = spawnSync(sevenZip, ['x', src, '-o' + target, '-y'],
        { windowsHide: true, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 })
    } else {
      tool = 'Expand-Archive'
      const cmd = `Expand-Archive -LiteralPath '${src.replace(/'/g, "''")}' -DestinationPath '${target.replace(/'/g, "''")}' -Force`
      r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodedPowerShell(cmd)],
        { windowsHide: true, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 })
    }
  } else if (ext === '.zip') {
    tool = 'unzip'
    r = spawnSync('unzip', ['-o', src, '-d', target],
      { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 })
  } else {
    tool = 'tar'
    const tarArgs = ['-xf', src, '-C', target]
    if (tarWantsForceLocal()) tarArgs.unshift('--force-local')
    r = spawnSync('tar', tarArgs,
      { windowsHide: true, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 })
  }
  if (!r || r.status !== 0) {
    const detail = r ? String(r.stderr || r.stdout || '').trim().split(/\r?\n/).slice(-3).join(' | ') : 'no output'
    return {
      ok: false, code: 'EXTRACT_FAILED',
      error: `Extracting ${archive} with ${tool} failed (target ${target}): ${detail}`,
      errorZh: `${archive} 用 ${tool} 解压失败（目标 ${target}）：${detail}`,
    }
  }
  let entries = []
  try { entries = fs.readdirSync(target) } catch (e) { entries = [] }
  if (!entries.length) {
    return {
      ok: false, code: 'EXTRACT_VERIFY_FAILED',
      error: `Extraction of ${archive} reported success but the target ${target} is empty.`,
      errorZh: `${archive} 解压命令执行完，但目标目录 ${target} 是空的，不能当作解压成功。`,
    }
  }
  return { ok: true, tool, target }
}

// 预建声明出来的空目录：幂等，已存在直接算成功。
// @returns {Array<{dir:string, ok:true} | {dir:string, ok:false, code:string, error:string, errorZh:string}>}
function runMkdir (root, id, dirs) {
  const results = []
  for (const rel of Array.isArray(dirs) ? dirs : []) {
    const abs = path.join(root, 'engines', String(id), ...rel.split('/'))
    try {
      fs.mkdirSync(abs, { recursive: true })
      results.push({ dir: rel, ok: true })
    } catch (e) {
      results.push({
        dir: rel, ok: false, code: 'MKDIR_FAILED',
        error: `Cannot create declared directory ${abs}: ${e.message}`,
        errorZh: `声明的目录建不出来（${abs}）：${e.message}`,
      })
    }
  }
  return results
}

// renameIntoPlace 之后的钩子：按声明处理刚落盘的文件。
//   文件名与声明里的 archive 按 basename 对上（Windows 不分大小写）就执行解压，
//   同时把 mkdir 声明一并建好（幂等）。失败返回 ok:false，调用方据此判下载失败。
// @returns {{ok:true, extract?:object, mkdir?:Array} | {ok:false, code:string, ...}}
function applyPostAfterRename (root, id, fileName) {
  const declared = declaredPost(root, id)
  const base = String(fileName || '').split(/[\\/]/).pop().toLowerCase()
  let extractResult = null
  for (const item of declared.extract) {
    const declaredBase = item.archive.split('/').pop().toLowerCase()
    if (base && base === declaredBase) {
      extractResult = extractArchive({ root, id, archive: item.archive, to: item.to })
      if (!extractResult.ok) return extractResult
    }
  }
  let mkdirResults = null
  if (declared.mkdir.length) {
    mkdirResults = runMkdir(root, id, declared.mkdir)
    const failed = mkdirResults.find((r) => !r.ok)
    if (failed) return { ok: false, code: failed.code, error: failed.error, errorZh: failed.errorZh }
  }
  const out = { ok: true }
  if (extractResult) out.extract = extractResult
  if (mkdirResults) out.mkdir = mkdirResults
  return out
}

module.exports = {
  EXTRACT_EXTS,
  safeRelative,
  normalizeDeclaredPost,
  declaredPost,
  findArchiveFile,
  findSevenZip,
  encodedPowerShell,
  extractArchive,
  runMkdir,
  applyPostAfterRename,
}
