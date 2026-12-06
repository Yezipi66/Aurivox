'use strict'

// call.append_sys_path：import 引擎自己的模块之前，把这些目录追加到 sys.path
//   末尾（append，不是 insert(0, ...)）。与 runtime.verify.sys_path 刻意相反：
//   那条路给「优先于别的同名顶层模块」，这里给「能解析得到裸 import，但不
//   遮蔽已经在 sys.path 前面的同名顶层模块」。
// 读名片那半直接调 buildHostProfile；宿主那半调 host.py 的
//   Engine._load_python（经由 Engine.load），上游是假模块，不起进程、不要模型。
//   没有 Python 的机器上跳过宿主那半。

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-appendpath-'))
  fs.mkdirSync(path.join(dir, 'appendpath-probe'))
  fs.writeFileSync(path.join(dir, 'appendpath-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'appendpath-probe',
    label: 'Append Sys Path Probe',
    default_base_url: 'http://127.0.0.1:59994',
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
      return { ok: buildHostProfile('appendpath-probe', {}, { enginesDir: dir, localRoot: dir }) }
    } catch (e) {
      return { err: e }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
}

test('没写 call.append_sys_path ⇒ 名片照常读进去', () => {
  const got = cardWith({})()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.equal(got.ok.call.append_sys_path, undefined)
})

test('写对了 ⇒ 原样交给宿主', () => {
  const got = cardWith({ append_sys_path: ['{engine_dir}/gsv_code', '/abs/other'] })()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.deepStrictEqual(got.ok.call.append_sys_path, ['{engine_dir}/gsv_code', '/abs/other'])
})

test('⛔ call.append_sys_path 不是数组（对象/字符串/数字/布尔）⇒ 当场拒', () => {
  for (const bad of [{}, 'x', 1, true]) {
    const got = cardWith({ append_sys_path: bad })()
    assert.ok(got.err, `写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.append_sys_path')
  }
})

test('⛔ call.append_sys_path 里有不是非空字符串的项 ⇒ 当场拒', () => {
  for (const bad of [[1], [''], [null], [{}]]) {
    const got = cardWith({ append_sys_path: bad })()
    assert.ok(got.err, `写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.append_sys_path')
  }
})

test('⛔ kind="cli" 上写了这个键 ⇒ 当场拒（cli 没有「宿主自己持有的上游对象」这件事）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-appendpath-cli-'))
  fs.mkdirSync(path.join(dir, 'appendpath-cli-probe'))
  fs.writeFileSync(path.join(dir, 'appendpath-cli-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'appendpath-cli-probe',
    label: 'Append Sys Path CLI Probe',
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
      seed: 'none', weights: 'self', append_sys_path: ['/x'],
    },
  }, null, 2))
  try {
    assert.throws(
      () => buildHostProfile('appendpath-cli-probe', {}, { enginesDir: dir, localRoot: dir }),
      /append_sys_path/,
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- 宿主：真的追加到末尾、真的能裸 import、真的不遮蔽前面的同名模块 ------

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

test('⭐ 真的追加到 sys.path 末尾，不是插到最前面', { skip }, () => {
  const extraDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-appendpath-extra-'))
  try {
    const { out } = py(`
m = types.ModuleType("appendpath_probe_mod")
m.C = type("C", (object,), {"__init__": lambda self, **kw: None})
sys.modules["appendpath_probe_mod"] = m
before = list(sys.path)
eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "appendpath_probe_mod", "class": "C",
    "method": "f", "bind": {"text": "text"}, "seed": "none",
    "append_sys_path": [${JSON.stringify(extraDir)}],
}})
eng.load()
print(json.dumps({
    "ready": eng.ready,
    "last_is_extra": sys.path[-1] == ${JSON.stringify(extraDir)},
    "not_first": sys.path[0] != ${JSON.stringify(extraDir)},
    "len_grew_by_one": len(sys.path) == len(before) + 1,
}))
`)
    assert.strictEqual(out.ready, true)
    assert.strictEqual(out.last_is_extra, true, '没有追加到末尾')
    assert.strictEqual(out.not_first, true, '被插到最前面了，不该这样')
    assert.strictEqual(out.len_grew_by_one, true)
  } finally {
    fs.rmSync(extraDir, { recursive: true, force: true })
  }
})

test('⭐ 已经在 sys.path 里的目录不会被重复追加', { skip }, () => {
  const extraDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-appendpath-dup-'))
  try {
    const { out } = py(`
sys.path.append(${JSON.stringify(extraDir)})
before_len = len(sys.path)
m = types.ModuleType("appendpath_dup_mod")
m.C = type("C", (object,), {"__init__": lambda self, **kw: None})
sys.modules["appendpath_dup_mod"] = m
eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "appendpath_dup_mod", "class": "C",
    "method": "f", "bind": {"text": "text"}, "seed": "none",
    "append_sys_path": [${JSON.stringify(extraDir)}],
}})
eng.load()
print(json.dumps({"ready": eng.ready, "len_unchanged": len(sys.path) == before_len}))
`)
    assert.strictEqual(out.ready, true)
    assert.strictEqual(out.len_unchanged, true, '重复目录又被加了一遍')
  } finally {
    fs.rmSync(extraDir, { recursive: true, force: true })
  }
})

test('⭐ 占位符能展开：{engine_dir} 换成真实路径', { skip }, () => {
  const engineDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-appendpath-enginedir-'))
  try {
    const { out } = py(`
m = types.ModuleType("appendpath_placeholder_mod")
m.C = type("C", (object,), {"__init__": lambda self, **kw: None})
sys.modules["appendpath_placeholder_mod"] = m
eng = host.Engine({"id": "x", "dir": ${JSON.stringify(engineDir)}, "call": {
    "kind": "python", "module": "appendpath_placeholder_mod", "class": "C",
    "method": "f", "bind": {"text": "text"}, "seed": "none",
    "append_sys_path": ["{engine_dir}/sub"],
}})
eng.load()
print(json.dumps({"ready": eng.ready, "last": sys.path[-1]}))
`)
    assert.strictEqual(out.ready, true)
    // _expand_word 做的是字面字符串替换，不做路径分隔符归一化：manifest 里写的
    //   "{engine_dir}/sub" 换完占位符后，后面那段 "/sub" 原样留着，在 Windows 上
    //   不会变成反斜杠。这不影响实际可用性（Windows 对正斜杠路径一样能正常
    //   打开、一样能被 import 机制解析），断言要对齐这个真实行为，不能用
    //   path.join（那会在 Windows 上拼出反斜杠，跟字面替换的结果不一致）。
    assert.strictEqual(out.last, engineDir + '/sub')
  } finally {
    fs.rmSync(engineDir, { recursive: true, force: true })
  }
})

test('⛔ 占位符填不出来 ⇒ 加载失败，不是原样传给上游', { skip }, () => {
  const { out, stderr } = py(`
eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "m", "class": "C",
    "method": "f", "bind": {"text": "text"}, "seed": "none",
    "append_sys_path": ["{nonexistent_placeholder}"],
}})
eng.load()
print(json.dumps({"ready": eng.ready, "has_error": bool(eng.error)}))
`)
  assert.strictEqual(out.ready, false)
  assert.strictEqual(out.has_error, true)
  assert.match(stderr, /nonexistent_placeholder/)
})
