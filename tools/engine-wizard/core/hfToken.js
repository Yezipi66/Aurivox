'use strict'
// 第 3 步下载凭据：HF 与魔搭的访问令牌，平台统一管理。
//
// 只存本机：state/<平台>-token，整个 state/ 被 .gitignore 排除；
//   令牌是使用者个人的凭据，不进名片、不进日志、不出现在任何 HTTP 响应里。
//   界面只需要知道「配置了没有」，所以对外只暴露 hasToken / hasKind。
// 文件权限 600：同一台电脑上的其他账号读不到。Windows 上 chmod 只能控制只读位，
//   那里靠的是用户目录本身的访问控制。
// 根用写根（wizardRoot.writeRoot）：与本机测得的超时同一处，worktree 里试运行时
//   不会写到主仓库去。根不从请求里取：请求带来的 root 可以是任意路径。
//
// 令牌到达引擎的方式只有一条：下载子进程的环境变量（downloadEnv）。
//   不进 argv、不进名片、不进任何响应体：构造性保证，不靠每处记得脱敏。

const fs = require('node:fs')
const path = require('node:path')
const { writeRoot } = require('./wizardRoot')

// 平台 → 本机记录文件名。分文件互不覆盖；校验同一条（不按前缀判，见 validateToken）。
const KIND_FILE = {
  hf: 'hf-token',
  modelscope: 'modelscope-token',
}

const MAX_LEN = 512

function kindPath (kind, rootDir) {
  if (!Object.prototype.hasOwnProperty.call(KIND_FILE, kind)) return null
  const root = rootDir || writeRoot()
  return root ? path.join(root, 'state', KIND_FILE[kind]) : null
}

/** 兼容旧调用：HF 令牌的路径。 */
function tokenPath (rootDir) {
  return kindPath('hf', rootDir)
}

/**
 * 校验一个待保存的令牌。返回 null 表示可以保存，否则返回中英文原因。
 * 原因里不带令牌本身：错误信息会显示在界面上，也可能被转写进日志。
 */
function validateToken (token) {
  if (typeof token !== 'string' || !token.trim()) {
    return { code: 'EMPTY_TOKEN', error: 'The token is empty.', errorZh: '令牌为空。' }
  }
  const t = token.trim()
  if (t.length > MAX_LEN || /\s/.test(t)) {
    return { code: 'BAD_TOKEN', error: 'This does not look like an access token.',
      errorZh: '这不像一个访问令牌，请检查是否复制完整。' }
  }
  return null
}

/** 读某个平台的令牌；没有、读不出、内容为空都返回 null。 */
function readKind (kind, rootDir) {
  const p = kindPath(kind, rootDir)
  if (!p) return null
  let t
  try { t = fs.readFileSync(p, 'utf8').trim() } catch { return null }
  return t || null
}

function hasKind (kind, rootDir) {
  return readKind(kind, rootDir) !== null
}

/**
 * 保存令牌。先写临时文件再改名，临时文件建出来时就是 600，
 *   不会有一瞬间以默认权限躺在盘上。
 * @returns {{ok:boolean, code?:string, error?:string, errorZh?:string}}
 */
function writeKind (kind, token, rootDir) {
  const bad = validateToken(token)
  if (bad) return { ok: false, ...bad }
  const p = kindPath(kind, rootDir)
  if (!p) return { ok: false, code: 'NO_ROOT', error: 'Cannot locate the local state folder.',
    errorZh: '找不到本机记录目录。' }
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true })
    const tmp = `${p}.tmp.${process.pid}`
    fs.writeFileSync(tmp, token.trim() + '\n', { encoding: 'utf8', mode: 0o600 })
    try { fs.chmodSync(tmp, 0o600) } catch { /* Windows 上只认只读位 */ }
    fs.renameSync(tmp, p)
    try { fs.chmodSync(p, 0o600) } catch { /* 同上 */ }
  } catch (e) {
    // e.message 只含路径与系统错误，不含令牌
    return { ok: false, code: 'WRITE_FAILED', error: `Could not save the token: ${e.message}`,
      errorZh: `令牌保存失败：${e.message}` }
  }
  return { ok: true }
}

/** 删掉某个平台的令牌；本来就没有也算成功。 */
function clearKind (kind, rootDir) {
  const p = kindPath(kind, rootDir)
  if (!p) return { ok: true }
  try { fs.rmSync(p, { force: true }) } catch (e) {
    return { ok: false, code: 'DELETE_FAILED', error: `Could not remove the token: ${e.message}`,
      errorZh: `令牌删除失败：${e.message}` }
  }
  return { ok: true }
}

// HF 专用包装：既有调用方（download.js / wizardbridge / 旧测试）的签名不变。

function readToken (rootDir) {
  return readKind('hf', rootDir)
}

function hasToken (rootDir) {
  return hasKind('hf', rootDir)
}

function writeToken (token, rootDir) {
  return writeKind('hf', token, rootDir)
}

function clearToken (rootDir) {
  return clearKind('hf', rootDir)
}

/**
 * 下载子进程的凭据环境变量。只含非空项：
 *   HF 的令牌带两个名字（huggingface_hub 两个都认），魔搭一个。
 * 端点镜像（HF_ENDPOINT）等非凭据配置不在这里：还没有使用它的需求，别顺手做。
 */
function downloadEnv (rootDir) {
  const env = {}
  const hf = readKind('hf', rootDir)
  if (hf) {
    env.HF_TOKEN = hf
    env.HUGGING_FACE_HUB_TOKEN = hf
  }
  const ms = readKind('modelscope', rootDir)
  if (ms) env.MODELSCOPE_API_TOKEN = ms
  return env
}

module.exports = {
  KIND_FILE, tokenPath, kindPath, validateToken,
  readToken, hasToken, writeToken, clearToken,
  readKind, hasKind, writeKind, clearKind,
  downloadEnv,
}
