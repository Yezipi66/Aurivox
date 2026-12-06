'use strict'

// call.preimport_env / call.preimport_modules：原生库对加载顺序敏感的引擎，在 import
//   call.module 之前要设哪些环境变量、按什么顺序预 import 哪些模块。这条通用出口存在
//   的理由是让接入者不必去改引擎自己的源码去配合宿主（那种改动会让引擎代码和上游
//   分叉，且分叉只为了迎合一个宿主实现细节）。
// preimport_env 用 os.environ.setdefault：平台或使用者已经设过的值不覆盖，名片只兜底。
// preimport_modules 按数组顺序逐个 import，在设完环境变量之后、在 import call.module 之前；
//   导入失败就是加载失败，走 _load_python 已有的异常处理，不在这里另设一道门。
// 读名片那半直接调 buildHostProfile；宿主那半调 host.py 的 Engine.load，
//   上游是假模块，不起进程、不要模型。没有 Python 的机器上跳过宿主那半。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const { buildHostProfile } = require('./hostProfile')

const HOST_DIR = __dirname

// ---- 读名片：形状校验 -------------------------------------------------------

function cardWith (call) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-preimport-'))
  fs.mkdirSync(path.join(dir, 'preimport-probe'))
  fs.writeFileSync(path.join(dir, 'preimport-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'preimport-probe',
    label: 'Preimport Probe',
    default_base_url: 'http://127.0.0.1:59992',
    timeout_ms: 1000,
    timeout_ms_source: 'estimated',
    max_chars: 20,
    max_chars_source: 'estimated',
    capabilities: {
      requires_reference_audio: false,
      reference_clip_seconds: null,
      streaming: false,
      output_sample_rate: null,
      supports_finetune: false,
    },
    maps: {},
    payload_keys: [],
    params: { load_time: [], call_time: [], schema: {} },
    call: Object.assign({
      kind: 'python', module: 'm', class: 'C', method: 'f',
      bind: { text: 'text' }, returns: 'bytes', seed: 'none', weights: 'self',
    }, call),
  }, null, 2))
  return () => {
    try {
      return { ok: buildHostProfile('preimport-probe', {}, { enginesDir: dir, localRoot: dir }) }
    } catch (e) {
      return { err: e }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
}

test('没写 preimport_env / preimport_modules ⇒ 名片照常读进去', () => {
  const got = cardWith({})()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.equal(got.ok.call.preimport_env, undefined)
  assert.equal(got.ok.call.preimport_modules, undefined)
})

test('写对了 ⇒ 原样交给宿主', () => {
  const got = cardWith({
    preimport_env: { KMP_DUPLICATE_LIB_OK: 'TRUE' },
    preimport_modules: ['librosa'],
  })()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.deepStrictEqual(got.ok.call.preimport_env, { KMP_DUPLICATE_LIB_OK: 'TRUE' })
  assert.deepStrictEqual(got.ok.call.preimport_modules, ['librosa'])
})

test('⛔ call.preimport_env 不是对象（数组/字符串）⇒ 当场拒', () => {
  for (const bad of [[], 'x', 1, true]) {
    const got = cardWith({ preimport_env: bad })()
    assert.ok(got.err, `写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.preimport_env')
  }
})

test('⛔ call.preimport_env 的值不是非空字符串 ⇒ 当场拒，点名具体的键', () => {
  for (const bad of [1, true, null, '', {}, []]) {
    const got = cardWith({ preimport_env: { FOO: bad } })()
    assert.ok(got.err, `值写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.preimport_env.FOO')
  }
})

test('⛔ call.preimport_modules 不是数组 ⇒ 当场拒', () => {
  for (const bad of [{}, 'x', 1, true]) {
    const got = cardWith({ preimport_modules: bad })()
    assert.ok(got.err, `写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.preimport_modules')
  }
})

test('⛔ call.preimport_modules 里有不是非空字符串的项 ⇒ 当场拒', () => {
  for (const bad of [[1], [''], [null], [{}]]) {
    const got = cardWith({ preimport_modules: bad })()
    assert.ok(got.err, `写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.preimport_modules')
  }
})

test('⛔ kind="cli" 上写这两个键 ⇒ 当场拒（cli 每次请求起新进程，不在宿主自己的进程里 import 任何引擎代码）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-preimport-cli-'))
  fs.mkdirSync(path.join(dir, 'preimport-cli-probe'))
  fs.writeFileSync(path.join(dir, 'preimport-cli-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'preimport-cli-probe',
    label: 'Preimport CLI Probe',
    max_chars: 20,
    max_chars_source: 'estimated',
    timeout_ms: 1000,
    timeout_ms_source: 'estimated',
    capabilities: { requires_reference_audio: false, reference_clip_seconds: null,
      streaming: false, output_sample_rate: null, supports_finetune: false },
    maps: {}, payload_keys: [], params: { load_time: [], call_time: [], schema: {} },
    call: {
      kind: 'cli', argv: ['{engine_python}', '-m', 'x'],
      bind: { text: '--text', output_path: '--out' },
      seed: 'none', weights: 'self', preimport_env: { FOO: 'bar' },
    },
  }, null, 2))
  try {
    assert.throws(
      () => buildHostProfile('preimport-cli-probe', {}, { enginesDir: dir, localRoot: dir }),
      /preimport_env/,
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- 宿主：真的 setdefault、真的按顺序 import、失败照样走加载失败 -------------

const PYTHON = ['python3', 'python'].find((cmd) => {
  try { return spawnSync(cmd, ['--version'], { timeout: 10000 }).status === 0 } catch { return false }
}) || null
const skip = PYTHON ? false : '本机没有 Python'

function py (body) {
  const code = [
    'import json, sys, os, types',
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
  return { out: JSON.parse(lines[lines.length - 1]), stderr: r.stderr || '' }
}

test('⭐ preimport_env 用 setdefault：真的设上了，且不覆盖已经设过的值', { skip }, () => {
  const { out } = py(`
os.environ["ALREADY_SET"] = "original"
os.environ.pop("NEWLY_SET", None)
m = types.ModuleType("preimport_probe_mod")
m.C = type("C", (object,), {"__init__": lambda self, **kw: None})
sys.modules["preimport_probe_mod"] = m
eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "preimport_probe_mod", "class": "C",
    "method": "f", "bind": {"text": "text"}, "seed": "none",
    "preimport_env": {"ALREADY_SET": "from_manifest", "NEWLY_SET": "from_manifest"},
}})
eng.load()
print(json.dumps({
    "ready": eng.ready,
    "already_set": os.environ.get("ALREADY_SET"),
    "newly_set": os.environ.get("NEWLY_SET"),
}))
`)
  assert.strictEqual(out.ready, true)
  assert.strictEqual(out.already_set, 'original', '已经设过的值被名片覆盖了')
  assert.strictEqual(out.newly_set, 'from_manifest', '名片声明的值没有真的设上')
})

test('⭐ preimport_modules 按数组顺序真的 import，且发生在 import call.module 之前', { skip }, () => {
  // 不用 find_module/load_module 这套旧式元路径协议（Python 3.12 已经移除）。
  //   直接包一层 builtins.__import__，记录每次真正被 import 的名字，
  //   比自制 loader 更贴近 host.py 实际调用的那一行代码。
  const { out } = py(`
import builtins
order = []
_real_import = builtins.__import__
def _tracking_import(name, *args, **kwargs):
    if name in ('preimport_first_mod', 'preimport_main_mod'):
        order.append(name)
    return _real_import(name, *args, **kwargs)
builtins.__import__ = _tracking_import

sys.modules.pop('preimport_first_mod', None)
sys.modules['preimport_first_mod'] = types.ModuleType('preimport_first_mod')

class C(object):
    def __init__(self, **kw):
        pass
m = types.ModuleType('preimport_main_mod')
m.C = C
sys.modules['preimport_main_mod'] = m

eng = host.Engine({'id': 'x', 'call': {
    'kind': 'python', 'module': 'preimport_main_mod', 'class': 'C',
    'method': 'f', 'bind': {'text': 'text'}, 'seed': 'none',
    'preimport_modules': ['preimport_first_mod'],
}})
eng.load()
builtins.__import__ = _real_import
print(json.dumps({'ready': eng.ready, 'order': order}))
`)
  assert.strictEqual(out.ready, true)
  assert.deepStrictEqual(out.order, ['preimport_first_mod', 'preimport_main_mod'],
    'preimport_modules 没有在 import call.module 之前跑完')
})

test('⛔ preimport_modules 里的模块不存在 ⇒ 加载失败，报告里带着原始的 ImportError', { skip }, () => {
  const { out, stderr } = py(`
eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "m", "class": "C",
    "method": "f", "bind": {"text": "text"}, "seed": "none",
    "preimport_modules": ["this_module_does_not_exist_anywhere"],
}})
eng.load()
print(json.dumps({"ready": eng.ready, "has_error": bool(eng.error)}))
`)
  assert.strictEqual(out.ready, false)
  assert.strictEqual(out.has_error, true)
  assert.match(stderr, /this_module_does_not_exist_anywhere/)
})
