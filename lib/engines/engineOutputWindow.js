'use strict'

// 引擎输出的「请求窗口」读取：一次合成前后，引擎日志文件追加了什么。
//
// 为什么按文件而不是按进程：spawnEngine 把每台引擎的 stdout/stderr 全量写到
//   logs/<id>.log 与 logs/<id>.err.log（logPaths），不管哪种传输形态都在；
//   窗口 = 请求前记下的文件位点 → 响应后读增量。只是读取，不新增捕获。
//
// 为什么要它：平台对「声音对不对」没有校验能力，判定标准是真实合成出声；
//   能做的只有透明：引擎在这段时间说了什么（警告、报错、进度），如实带回。
//
// 封顶：窗口再大也只回末尾 maxBytes（默认 8KB）。合成日志可能很长，
//   与其截中间不如保最后：报错与警告几乎总在最后。

const fs = require('node:fs')
const path = require('node:path')

/** 引擎的两份日志路径（spawnEngine 的 logPaths 同源）。 */
function logPathsOf (root, id) {
  const logs = path.join(root, 'logs')
  return {
    out: path.join(logs, `${id}.log`),
    err: path.join(logs, `${id}.err.log`),
  }
}

/** 记下两份日志的当前大小（请求前调）。文件不存在按 0。 */
function snapshot (logPaths) {
  const size = (p) => {
    try { return fs.statSync(p).size } catch (_) { return 0 }
  }
  return { out: size(logPaths.out), err: size(logPaths.err) }
}

/**
 * 读窗口增量：err 在前（警告与报错通常写在 stderr），out 在后。
 * @returns {{ text: string, truncated: boolean }}
 */
function readWindow (logPaths, snap, opts = {}) {
  const maxBytes = opts.maxBytes || 8192
  const parts = []
  let truncated = false
  const readTail = (p, from) => {
    let st = null
    try { st = fs.statSync(p) } catch (_) { return }
    const end = st.size
    if (end <= from) return
    let start = Math.max(from, end - maxBytes)
    if (start > from) truncated = true
    const buf = fs.readFileSync(p)
    parts.push(buf.slice(start, end).toString('utf8'))
  }
  readTail(logPaths.err, snap.err || 0)
  readTail(logPaths.out, snap.out || 0)
  return { text: parts.join('').trim(), truncated }
}

module.exports = { logPathsOf, snapshot, readWindow }
