'use strict'

// 上游在构造时调 sys.exit()（缺依赖、自己下载失败就退出）：宿主要接住，记成加载失败，
//   进程不能跟着退出。不接的话平台只看到连接断了，诊断会说成「请求没有到达宿主」。
// 上游是塞进 sys.modules 的假模块，不起进程、不要模型。没有 Python 的机器上跳过。

const test = require('node:test')
const assert = require('node:assert')
const { spawnSync } = require('node:child_process')

const HOST_DIR = __dirname

const PYTHON = ['python3', 'python'].find((cmd) => {
  try { return spawnSync(cmd, ['--version'], { timeout: 10000 }).status === 0 } catch { return false }
}) || null
const skip = PYTHON ? false : '本机没有 Python'

function py (body) {
  const code = [
    'import json, sys, types',
    `sys.path.insert(0, ${JSON.stringify(HOST_DIR)})`,
    'import host',
    body,
  ].join('\n')
  const r = spawnSync(PYTHON, ['-c', code], {
    encoding: 'utf8',
    timeout: 30000,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', AURIVOX_STREAM_ENGINE_OUTPUT: '0' },
  })
  return r
}

test('上游构造时 sys.exit() ⇒ 宿主记成加载失败，进程不退出', { skip }, () => {
  const r = py(`
m = types.ModuleType("exit_probe")
class C(object):
    def __init__(self, **kw):
        sys.exit("No package installer found")
m.C = C
sys.modules["exit_probe"] = m
eng = host.Engine({"id": "x", "call": {"kind": "python", "module": "exit_probe", "class": "C",
                   "method": "f", "bind": {"text": "text"}, "seed": "none"}})
eng.load()
print(json.dumps({"ready": eng.ready, "error": eng.error}))
`)
  assert.strictEqual(r.status, 0, '宿主进程跟着上游退出了：' + r.stderr)
  const lines = String(r.stdout || '').trim().split('\n')
  const out = JSON.parse(lines[lines.length - 1])
  assert.strictEqual(out.ready, false)
  assert.match(out.error, /SystemExit/, '加载失败的记录里要有上游的退出')
  assert.match(out.error, /No package installer found/, '上游说的原话要带出来')
})
