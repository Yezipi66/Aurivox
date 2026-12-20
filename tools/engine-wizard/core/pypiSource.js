'use strict'
// PyPI-only 来源：把一条依赖声明写成 engines/<id>/requirements.txt，不克隆仓库。
// 只接受单行包声明，避免 requirements.txt 变成 pip 的选项或任意 URL 入口。

const fs = require('node:fs')
const path = require('node:path')
const { validateId } = require('./save')
const { writeRoot } = require('./wizardRoot')

const MAX_SPEC = 300
const SPEC_RE = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[A-Za-z0-9._,-]+\])?((?:===|==|>=|<=|~=|!=|>|<)[A-Za-z0-9][A-Za-z0-9._*+!-]*(?:,(?:===|==|>=|<=|~=|!=|>|<)[A-Za-z0-9][A-Za-z0-9._*+!-]*)*)?$/

function parsePypiSpec (raw) {
  if (typeof raw !== 'string') {
    return { ok: false, code: 'BAD_SPEC', error: 'A PyPI requirement line is required.' }
  }
  const spec = raw.trim()
  if (!spec || spec.length > MAX_SPEC || /[\r\n]/.test(spec)) {
    return { ok: false, code: 'BAD_SPEC',
      error: 'Enter one PyPI requirement line without line breaks.',
      errorZh: '请填写单行 PyPI 依赖声明，不能包含换行。' }
  }
  const m = SPEC_RE.exec(spec)
  if (!m) {
    return { ok: false, code: 'BAD_SPEC',
      error: 'Use a package name with an optional version constraint, for example package-name==1.2.3.',
      errorZh: '依赖声明应为包名与可选版本约束，例如 package-name==1.2.3。'
        + '不接受链接、本地路径或 pip 选项。' }
  }
  return { ok: true, spec, packageName: m[1] }
}

/**
 * 生成 PyPI-only 的第 1 步产物。execute 为 false 时只给计划。
 * 已有不同内容的 requirements.txt 时不覆盖：那是使用者或其他来源留下的依赖清单。
 */
function preparePypiSource (input, opts = {}) {
  const parsed = parsePypiSpec(input && input.spec)
  if (!parsed.ok) return { ok: false, code: parsed.code, error: parsed.error, errorZh: parsed.errorZh }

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

  const relDir = ['engines', id].join('/')
  const relFile = ['engines', id, 'requirements.txt'].join('/')
  const file = path.join(dir, 'requirements.txt')
  let existing = null
  try {
    if (fs.existsSync(file)) existing = fs.readFileSync(file, 'utf8')
  } catch (e) {
    return { ok: false, code: 'READ_FAILED',
      error: (e && e.message) || String(e), errorZh: '无法读取已有的依赖清单。' }
  }
  const wanted = parsed.spec + '\n'
  const wantedKey = wanted.replace(/\r\n/g, '\n').trim()
  const existingKey = existing == null ? null : existing.replace(/\r\n/g, '\n').trim()
  if (existingKey != null && existingKey !== wantedKey) {
    return { ok: false, code: 'REQUIREMENTS_EXISTS',
      error: `engines/${id}/requirements.txt already exists with different content.`,
      errorZh: `engines/${id}/requirements.txt 已存在且内容不同。平台不覆盖已有依赖清单，请先检查该文件。` }
  }

  const dirExists = fs.existsSync(dir)
  const steps = []
  if (!dirExists) steps.push({ kind: 'mkdir', path: relDir,
    why: 'Create the engine directory.', whyZh: '创建引擎目录。' })
  if (existingKey == null) steps.push({ kind: 'write-requirements', path: relFile,
    why: 'Write the PyPI requirement line.', whyZh: '写入 PyPI 依赖声明。' })

  const result = { ok: true, id, spec: parsed.spec, packageName: parsed.packageName,
    dir: relDir, requirementsPath: relFile,
    state: dirExists ? 'reused' : 'created', steps, executed: false }
  if (input && input.execute === true) {
    try {
      if (!dirExists) fs.mkdirSync(dir, { recursive: true })
      if (existingKey == null) fs.writeFileSync(file, wanted, 'utf8')
    } catch (e) {
      return { ok: false, code: 'WRITE_FAILED',
        error: (e && e.message) || String(e), errorZh: '无法写入依赖清单。' }
    }
    result.executed = true
  }
  return result
}

module.exports = { parsePypiSpec, preparePypiSource }
