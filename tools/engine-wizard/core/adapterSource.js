'use strict'
// 适配器源码收纳：把使用者提供的 .py 文件写入 engines/<id>/，随引擎目录搬运。
// 平台核心不保存具体引擎的翻译逻辑，只做文件名、内容与落点校验。

const fs = require('node:fs')
const path = require('node:path')
const { validateId } = require('./save')
const { writeRoot } = require('./wizardRoot')

const MAX_BYTES = 1024 * 1024
const FILE_RE = /^[A-Za-z_][A-Za-z0-9_]*\.py$/

/** 适配器模块名必须是可直接导入的 .py 文件名，不接受路径或多段扩展名。 */
function parseAdapterName (raw) {
  const name = String(raw || '').trim()
  if (!FILE_RE.test(name)) {
    return { ok: false, code: 'BAD_ADAPTER_NAME',
      error: 'Use a Python module file name such as engine_adapter.py.',
      errorZh: '适配器文件名应为 engine_adapter.py 这样的 Python 模块名。' }
  }
  return { ok: true, fileName: name }
}

/**
 * 收纳适配器源码。execute 为 false 时只给计划。
 * 已有同名但内容不同的源码时不覆盖：那是使用者维护的版本。
 */
function writeAdapterSource (input, opts = {}) {
  const parsed = parseAdapterName(input && input.fileName)
  if (!parsed.ok) return { ok: false, code: parsed.code, error: parsed.error, errorZh: parsed.errorZh }

  const content = input && input.content
  if (typeof content !== 'string' || !content.trim() || Buffer.byteLength(content, 'utf8') > MAX_BYTES || content.includes('\0')) {
    return { ok: false, code: 'BAD_ADAPTER_CONTENT',
      error: 'Adapter source must be non-empty UTF-8 text under 1 MiB.',
      errorZh: '适配器源码应为非空 UTF-8 文本，且不超过 1 MiB。' }
  }

  const id = String((input && input.id) || '').trim()
  const idErr = validateId(id)
  if (idErr) return { ok: false, code: 'BAD_ID', error: idErr, errorZh: '目录名不合法。' }

  const root = opts.root || writeRoot()
  const enginesDir = path.join(root, 'engines')
  const dir = path.join(enginesDir, id)
  const rel = path.relative(enginesDir, dir)
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return { ok: false, code: 'OUT_OF_SCOPE',
      error: 'Refusing to write outside engines/.', errorZh: '拒绝写到 engines/ 之外。' }
  }

  const relFile = ['engines', id, parsed.fileName].join('/')
  const file = path.join(dir, parsed.fileName)
  let existing = null
  try {
    if (fs.existsSync(file)) existing = fs.readFileSync(file, 'utf8')
  } catch (e) {
    return { ok: false, code: 'READ_FAILED',
      error: (e && e.message) || String(e), errorZh: '无法读取已有的适配器源码。' }
  }
  if (existing != null && existing !== content) {
    return { ok: false, code: 'ADAPTER_EXISTS',
      error: `engines/${id}/${parsed.fileName} already exists with different content.`,
      errorZh: `engines/${id}/${parsed.fileName} 已存在且内容不同。平台不覆盖已有源码，请改用其他文件名。` }
  }

  const dirExists = fs.existsSync(dir)
  const steps = []
  if (!dirExists) steps.push({ kind: 'mkdir', path: ['engines', id].join('/'),
    why: 'Create the engine directory.', whyZh: '创建引擎目录。' })
  if (existing == null) steps.push({ kind: 'write-adapter', path: relFile,
    why: 'Store the adapter source with the engine.', whyZh: '将适配器源码随引擎保存。' })

  const result = { ok: true, id, fileName: parsed.fileName, path: relFile,
    state: existing == null ? 'created' : 'reused', steps, executed: false }
  if (input && input.execute === true) {
    try {
      if (!dirExists) fs.mkdirSync(dir, { recursive: true })
      if (existing == null) fs.writeFileSync(file, content, 'utf8')
    } catch (e) {
      return { ok: false, code: 'WRITE_FAILED',
        error: (e && e.message) || String(e), errorZh: '无法写入适配器源码。' }
    }
    result.executed = true
  }
  return result
}

module.exports = { parseAdapterName, writeAdapterSource }
