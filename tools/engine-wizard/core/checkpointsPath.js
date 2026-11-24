'use strict'

// 向导侧的权重落盘路径入口：落点的链序与坏值防御不在这里。
//
// 为什么单独一个文件：落盘路径同时出现在三个地方（下载时写盘（第 3 步）、
// 判断权重在不在（installState）、向导各处拼落点）。
// 三处各写一遍字符串，改一处漏两处就会出现「第 3 步说下好了、第 5 步说目录不存在」。
// 所以路径只在这里取，其余各处来问。
//
// 链序与坏值防御的唯一实现在 lib/engines/checkpoints.js 的 resolveWeightsLocation
//   （下载记录 > 名片遗留声明 > 约定兜底）。本文件只做转调；G1 守卫
//   （test/weightsLocationGuard.node.test.js）盯着这里不许再长出第二份实现。

const path = require('node:path')

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..')

/**
 * 落点的唯一解析入口（向导侧门面）：转调 lib 侧实现。
 * @returns {{ path: string, source: 'record'|'manifest'|'default', record_source: string|null }|null}
 *          path 为项目根相对；id 非法时为 null。
 */
function weightsLocationFor (root, engineId, manifest) {
  const lib = require(path.join(REPO_ROOT, 'lib', 'engines', 'checkpoints.js'))
  let declared = lib.declaredCheckpointsOf(manifest)
  // 向导侧的外部输入严格校验：绝对路径与 .. 一律视同未声明（旧 weightsDirFor 同口径），
  //   草稿里写坏的落点不许把权重引到引擎目录之外。
  if (declared && (path.isAbsolute(declared) || declared.split('/').includes('..'))) declared = ''
  return lib.resolveWeightsLocation(root, engineId, declared)
}

/** 权重目录的相对路径（相对项目根），如 engines/index-tts/checkpoints。 */
function checkpointsRelPath (engineId) {
  const id = String(engineId == null ? '' : engineId).trim()
  if (!id) return null
  // 引擎 id 是目录名，不许带路径分隔符：拼出来的路径必须仍落在 engines/<id>/ 里。
  if (id.includes('/') || id.includes('\\')) return null
  if (id === '.' || id === '..') return null
  return `engines/${id}/checkpoints`
}

/** 权重目录的绝对路径：由传入的项目根与引擎 id 拼出。 */
function checkpointsAbsPath (root, engineId) {
  const rel = checkpointsRelPath(engineId)
  if (!rel) return null
  return path.join(root, rel)
}

/** 归一成平台分隔符的引擎内相对路径；非法（空/绝对/含 . 或 ..）返回 null。 */
function safeEngineRel (value) {
  const s = String(value == null ? '' : value).trim().replace(/\\/g, '/')
  if (!s || path.isAbsolute(s)) return null
  const parts = s.split('/')
  if (parts.some((p) => !p || p === '.' || p === '..')) return null
  return parts.join('/')
}

/** 把项目根相对的名片路径转成引擎内相对；不在 engines/<id>/ 下就原样返回。 */
function toEngineRel (value, engineId) {
  const s = String(value == null ? '' : value).trim().replace(/\\/g, '/').replace(/\/+$/, '')
  const prefix = `engines/${engineId}/`
  return s.startsWith(prefix) ? s.slice(prefix.length) : s
}

module.exports = { checkpointsRelPath, checkpointsAbsPath, weightsLocationFor, safeEngineRel, toEngineRel }
