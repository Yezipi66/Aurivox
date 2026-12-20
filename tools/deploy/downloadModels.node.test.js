'use strict'

// tools/deploy/download_models.py 的 G2PW 解包测试：
//   · 整包里的 g2pW.onnx 与配套字典都要落到同一目录
//   · onnx 过小时中止且不留 .part

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const PYTHON = ['python3', 'python'].find((cmd) => {
  try { return spawnSync(cmd, ['--version'], { timeout: 10000 }).status === 0 } catch { return false }
}) || null
const skip = PYTHON ? false : '本机没有 Python'

function py (body) {
  const code = [
    'import json, os, sys, tempfile, zipfile, shutil',
    `sys.path.insert(0, ${JSON.stringify(__dirname)})`,
    'import download_models as m',
    body,
  ].join('\n')
  const r = spawnSync(PYTHON, ['-c', code], {
    encoding: 'utf8', timeout: 60000,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  })
  assert.equal(r.status, 0, r.stderr + r.stdout)
  const lines = r.stdout.trim().split('\n')
  return JSON.parse(lines[lines.length - 1])
}

test('G2PWModel.zip 解出 onnx 与配套字典', { skip }, () => {
  const out = py(`
td = tempfile.mkdtemp()
zpath = os.path.join(td, "G2PWModel.zip")
with zipfile.ZipFile(zpath, "w") as zf:
    zf.writestr("G2PWModel/g2pW.onnx", b"onnx" * 100)
    zf.writestr("G2PWModel/POLYPHONIC_CHARS.txt", "行\\tXING2\\n")
    zf.writestr("G2PWModel/char_bopomofo_dict.json", "{}")
    zf.writestr("G2PWModel/config.py", "CONFIG = {}\\n")
dest = os.path.join(td, "out", "G2PWModel", "g2pW.onnx")
size = m.extract_g2pw_zip(zpath, dest, 100)
files = sorted(os.listdir(os.path.dirname(dest)))
print(json.dumps({"size": size, "files": files}))
`)
  assert.strictEqual(out.size, 400)
  assert.deepStrictEqual(out.files, [
    'POLYPHONIC_CHARS.txt', 'char_bopomofo_dict.json', 'config.py', 'g2pW.onnx',
  ])
})

test('g2pW.onnx 过小时中止且不留下 .part', { skip }, () => {
  const out = py(`
td = tempfile.mkdtemp()
zpath = os.path.join(td, "G2PWModel.zip")
with zipfile.ZipFile(zpath, "w") as zf:
    zf.writestr("G2PWModel/g2pW.onnx", b"x")
dest = os.path.join(td, "out", "G2PWModel", "g2pW.onnx")
try:
    m.extract_g2pw_zip(zpath, dest, 1000)
    ok = False
except RuntimeError as e:
    ok = "过小" in str(e)
files = os.listdir(os.path.dirname(dest)) if os.path.isdir(os.path.dirname(dest)) else []
print(json.dumps({"ok": ok, "files": files}))
`)
  assert.strictEqual(out.ok, true)
  assert.deepStrictEqual(out.files, [])
})
