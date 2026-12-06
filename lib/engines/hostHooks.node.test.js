'use strict'

// call.hooks：调用前后各执行一次的副作用通道（设置/清理全局状态这类，根本
//   不是上游推理方法的参数，字段描述不了「这是数据」，只能描述「这是一个
//   动作」）。before / after 各自可选，形如
//   { module, function, bind: {钩子参数名: 调用期参数名}, consumes: [...] }
//   consumes 只对 before 有意义：钩子读完这些调用期参数后把它们从 kwargs
//   摘掉，不让它们混进最终发给上游的参数里。
// before 失败不阻断合成，只是这一次的旁路功能不生效；after 只在 before 真正
//   生效（没有抛异常）时才配对执行，且清理失败也不影响已经生成的音频。
// 读名片那半直接调 buildHostProfile；宿主那半调 host.py 的
//   Engine._synthesize_python，钩子模块是临时造的假模块，不起进程、不要模型。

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-hooks-'))
  fs.mkdirSync(path.join(dir, 'hooks-probe'))
  fs.writeFileSync(path.join(dir, 'hooks-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'hooks-probe',
    label: 'Hooks Probe',
    default_base_url: 'http://127.0.0.1:59996',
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
    params: { load_time: [], call_time: ['pron_overrides'], schema: {} },
    call: Object.assign({
      kind: 'python', module: 'm', class: 'C', method: 'f',
      bind: { text: 'text' }, returns: 'bytes', seed: 'none', weights: 'self',
    }, call),
  }, null, 2))
  return () => {
    try {
      return { ok: buildHostProfile('hooks-probe', {}, { enginesDir: dir, localRoot: dir }) }
    } catch (e) {
      return { err: e }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
}

const VALID_HOOKS = {
  before: {
    module: 'gsv_code.text.pron_correction', function: 'set_context',
    bind: { overrides: 'pron_overrides' }, consumes: ['pron_overrides'],
  },
  after: { module: 'gsv_code.text.pron_correction', function: 'clear_context' },
}

test('没写 call.hooks ⇒ 名片照常读进去', () => {
  const got = cardWith({})()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.equal(got.ok.call.hooks, undefined)
})

test('写对了（before + after）⇒ 原样交给宿主', () => {
  const got = cardWith({ hooks: VALID_HOOKS })()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.deepStrictEqual(got.ok.call.hooks, VALID_HOOKS)
})

test('只写 before，不写 after ⇒ 允许', () => {
  const got = cardWith({ hooks: { before: VALID_HOOKS.before } })()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.deepStrictEqual(got.ok.call.hooks, { before: VALID_HOOKS.before })
})

test('⛔ call.hooks 不是对象（数组/字符串）⇒ 当场拒', () => {
  for (const bad of [[], 'x', 1, true]) {
    const got = cardWith({ hooks: bad })()
    assert.ok(got.err, `写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.hooks')
  }
})

test('⛔ call.hooks 里出现不认识的 phase ⇒ 当场拒', () => {
  const got = cardWith({ hooks: { before: VALID_HOOKS.before, during: {} } })()
  assert.ok(got.err)
  assert.strictEqual(got.err.field, 'call.hooks.during')
})

test('⛔ hook 缺 module 或 function ⇒ 当场拒', () => {
  for (const bad of [
    { function: 'f' }, { module: 'm' },
    { module: '', function: 'f' }, { module: 'm', function: '' },
  ]) {
    const got = cardWith({ hooks: { before: bad } })()
    assert.ok(got.err, `写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.match(got.err.field, /^call\.hooks\.before/)
  }
})

test('⛔ hook.bind 不是对象 ⇒ 当场拒', () => {
  for (const bad of [[], 'x', 1]) {
    const got = cardWith({ hooks: { before: { module: 'm', function: 'f', bind: bad } } })()
    assert.ok(got.err, `bind 写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.hooks.before.bind')
  }
})

test('⛔ hook.bind 的值不是非空字符串 ⇒ 当场拒', () => {
  const got = cardWith({ hooks: { before: { module: 'm', function: 'f', bind: { a: 1 } } } })()
  assert.ok(got.err)
  assert.strictEqual(got.err.field, 'call.hooks.before.bind.a')
})

test('⛔ after.consumes ⇒ 当场拒（consumes 只在 before 下有意义）', () => {
  const got = cardWith({ hooks: { after: { module: 'm', function: 'f', consumes: ['x'] } } })()
  assert.ok(got.err)
  assert.strictEqual(got.err.field, 'call.hooks.after.consumes')
})

test('⛔ before.consumes 不是数组 / 里面有非字符串 ⇒ 当场拒', () => {
  for (const bad of ['x', 1, {}]) {
    const got = cardWith({ hooks: { before: { module: 'm', function: 'f', consumes: bad } } })()
    assert.ok(got.err, `consumes 写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.hooks.before.consumes')
  }
  const got2 = cardWith({ hooks: { before: { module: 'm', function: 'f', consumes: [1] } } })()
  assert.ok(got2.err)
  assert.strictEqual(got2.err.field, 'call.hooks.before.consumes')
})

test('⛔ kind="cli" 上写了这个键 ⇒ 当场拒（cli 没有「宿主自己持有的上游对象」这件事）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-hooks-cli-'))
  fs.mkdirSync(path.join(dir, 'hooks-cli-probe'))
  fs.writeFileSync(path.join(dir, 'hooks-cli-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'hooks-cli-probe',
    label: 'Hooks CLI Probe',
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
      seed: 'none', weights: 'self', hooks: { before: { module: 'm', function: 'f' } },
    },
  }, null, 2))
  try {
    assert.throws(
      () => buildHostProfile('hooks-cli-probe', {}, { enginesDir: dir, localRoot: dir }),
      /hooks/,
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- 宿主：真的调了钩子、consumes 真摘除、失败不阻断、after 配对执行 ------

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
  assert.equal(r.status, 0, r.stderr)
  const lines = r.stdout.trim().split('\n')
  return { out: JSON.parse(lines[lines.length - 1]), stderr: r.stderr || '' }
}

const HOOK_MODULE_SETUP = `
hook_log = []
hook_mod = types.ModuleType("hooks_probe_mod")
def set_context(overrides=None):
    hook_log.append(("before", overrides))
def clear_context():
    hook_log.append(("after", None))
sys.modules["hooks_probe_mod"] = hook_mod
hook_mod.set_context = set_context
hook_mod.clear_context = clear_context

class Up(object):
    def __init__(self):
        self.last_kwargs = None
    def f(self, **kw):
        self.last_kwargs = dict(kw)
        return b"RIFF....WAVEfake"

def eng_with(hooks):
    eng = host.Engine({"id": "x", "call": {
        "kind": "python", "module": "m", "class": "C", "method": "f",
        "bind": {"text": "text"}, "returns": "bytes", "seed": "none",
        "hooks": hooks,
    }})
    eng.obj = Up()
    return eng
`

test('⭐ before/after 真的各执行一次，顺序对', { skip }, () => {
  const { out } = py(`${HOOK_MODULE_SETUP}
eng = eng_with({
    "before": {"module": "hooks_probe_mod", "function": "set_context",
               "bind": {"overrides": "pron_overrides"}, "consumes": ["pron_overrides"]},
    "after": {"module": "hooks_probe_mod", "function": "clear_context"},
})
eng.synthesize("hi", None, {"pron_overrides": {"foo": "bar"}})
print(json.dumps({"hook_log": hook_log, "last_kwargs": eng.obj.last_kwargs}))
`)
  assert.deepStrictEqual(out.hook_log, [['before', { foo: 'bar' }], ['after', null]])
  assert.deepStrictEqual(out.last_kwargs, { text: 'hi' }, 'consumes 没把 pron_overrides 摘出去')
})

test('⭐ consumes 没列的键不受影响，照常进上游参数', { skip }, () => {
  const { out } = py(`${HOOK_MODULE_SETUP}
eng = eng_with({
    "before": {"module": "hooks_probe_mod", "function": "set_context",
               "bind": {"overrides": "pron_overrides"}, "consumes": ["pron_overrides"]},
})
eng.synthesize("hi", None, {"pron_overrides": {"foo": "bar"}, "top_k": 5})
print(json.dumps({"last_kwargs": eng.obj.last_kwargs}))
`)
  assert.deepStrictEqual(out.last_kwargs, { text: 'hi', top_k: 5 })
})

test('⭐ 没给 pron_overrides（_is_absent）⇒ 钩子参数不传，钩子自己的默认值生效', { skip }, () => {
  const { out } = py(`${HOOK_MODULE_SETUP}
eng = eng_with({
    "before": {"module": "hooks_probe_mod", "function": "set_context",
               "bind": {"overrides": "pron_overrides"}},
    "after": {"module": "hooks_probe_mod", "function": "clear_context"},
})
eng.synthesize("hi", None, {"pron_overrides": None})
print(json.dumps({"hook_log": hook_log}))
`)
  assert.deepStrictEqual(out.hook_log, [['before', null], ['after', null]],
    '没给值时钩子应该用自己的默认参数 None，不是被硬塞一个空值')
})

test('⭐ before 执行失败不阻断合成，after 也不会被配对执行', { skip }, () => {
  const { out } = py(`
hook_log = []
hook_mod = types.ModuleType("hooks_fail_mod")
def set_context(**kw):
    raise RuntimeError("boom")
def clear_context():
    hook_log.append("after_ran")
sys.modules["hooks_fail_mod"] = hook_mod
hook_mod.set_context = set_context
hook_mod.clear_context = clear_context

class Up(object):
    def __init__(self):
        self.last_kwargs = None
    def f(self, **kw):
        self.last_kwargs = dict(kw)
        return b"RIFF....WAVEfake"

eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "m", "class": "C", "method": "f",
    "bind": {"text": "text"}, "returns": "bytes", "seed": "none",
    "hooks": {
        "before": {"module": "hooks_fail_mod", "function": "set_context"},
        "after": {"module": "hooks_fail_mod", "function": "clear_context"},
    },
}})
eng.obj = Up()
data, meta = eng.synthesize("hi", None, {})
print(json.dumps({"after_ran": hook_log, "got_audio": bool(data)}))
`)
  assert.deepStrictEqual(out.after_ran, [], 'before 失败时 after 不该被配对执行')
  assert.strictEqual(out.got_audio, true, 'before 失败应该不阻断合成')
})

test('⭐ after 清理失败不影响已经生成的音频', { skip }, () => {
  const { out } = py(`
hook_mod = types.ModuleType("hooks_afterfail_mod")
def set_context(**kw):
    pass
def clear_context():
    raise RuntimeError("cleanup boom")
sys.modules["hooks_afterfail_mod"] = hook_mod
hook_mod.set_context = set_context
hook_mod.clear_context = clear_context

class Up(object):
    def __init__(self):
        pass
    def f(self, **kw):
        return b"RIFF....WAVEfake"

eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "m", "class": "C", "method": "f",
    "bind": {"text": "text"}, "returns": "bytes", "seed": "none",
    "hooks": {
        "before": {"module": "hooks_afterfail_mod", "function": "set_context"},
        "after": {"module": "hooks_afterfail_mod", "function": "clear_context"},
    },
}})
eng.obj = Up()
data, meta = eng.synthesize("hi", None, {})
print(json.dumps({"got_audio": bool(data)}))
`)
  assert.strictEqual(out.got_audio, true)
})

test('⛔ 没写 call.hooks ⇒ 不执行任何钩子，合成照常', { skip }, () => {
  const { out } = py(`
class Up(object):
    def __init__(self):
        self.last_kwargs = None
    def f(self, **kw):
        self.last_kwargs = dict(kw)
        return b"RIFF....WAVEfake"
eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "m", "class": "C", "method": "f",
    "bind": {"text": "text"}, "returns": "bytes", "seed": "none",
}})
eng.obj = Up()
eng.synthesize("hi", None, {})
print(json.dumps({"last_kwargs": eng.obj.last_kwargs}))
`)
  assert.deepStrictEqual(out.last_kwargs, { text: 'hi' })
})
