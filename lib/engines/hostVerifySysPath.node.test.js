'use strict'

// runtime.verify.sys_path 的相对路径按项目根解析，不是按宿主进程的 cwd。
// 平台拉起宿主时 cwd 是引擎目录，按 cwd 解析会把 engines/<id>/GPT_SoVITS 解析成
// 引擎下的同名子目录：环境验证能过，真正加载却找不到模块。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const HOST_DIR = __dirname
const PYTHON = ['python3', 'python'].find((cmd) => {
  try { return spawnSync(cmd, ['--version'], { timeout: 10000 }).status === 0 } catch { return false }
}) || null
const skip = PYTHON ? false : '本机没有 Python'

function py (body) {
  const code = [
    'import json, sys',
    `sys.path.insert(0, ${JSON.stringify(HOST_DIR)})`,
    'import host',
    body,
  ].join('\n')
  const r = spawnSync(PYTHON, ['-c', code], {
    encoding: 'utf8',
    timeout: 30000,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', AURIVOX_STREAM_ENGINE_OUTPUT: '0' },
  })
  assert.equal(r.status, 0, r.stderr)
  const lines = r.stdout.trim().split('\n')
  return JSON.parse(lines[lines.length - 1])
}

test('⭐ verify.sys_path 的相对路径按项目根解析，不按宿主 cwd', { skip }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-verify-path-'))
  const engineDir = path.join(root, 'engines', 'probe')
  const absolute = path.join(root, 'shared', 'lib')
  fs.mkdirSync(engineDir, { recursive: true })
  try {
    const out = py(`
print(json.dumps(host._sys_path_dirs({
    "id": "probe",
    "dir": ${JSON.stringify(engineDir)},
    "runtime": {"verify": {"sys_path": ["engines/probe/GPT_SoVITS", ${JSON.stringify(absolute)}]}},
})))
`)
    assert.deepStrictEqual(out, [
      path.join(root, 'engines', 'probe', 'GPT_SoVITS'),
      absolute,
    ])
    assert.notDeepStrictEqual(out, [
      path.join(engineDir, 'engines', 'probe', 'GPT_SoVITS'),
      absolute,
    ])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
