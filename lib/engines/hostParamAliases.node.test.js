'use strict'

// call.param_aliases：调用期参数名的改名表，旧名字（规范名/配方名）-> 上游
//   真正认的参数名。与 call.maps（界面词汇 -> 调用期参数名，在 Node 侧完成）
//   是另一层：到 host.py 里时 kwargs 已经是调用期参数，这一步只解决「同一个
//   调用期参数在上游代码里换了名字」这种情况（比如规范名是 if_sr，上游真正
//   的方法参数叫 super_sampling）。折错方向的后果是静默的：上游方法悄悄
//   忽略一个它不认识的多余键，用户打开开关、点生成，声音一点不变，不报错。
// 读名片那半直接调 buildHostProfile；宿主那半调 host.py 的
//   Engine._synthesize_python，上游是假对象，不起进程、不要模型。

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-paramalias-'))
  fs.mkdirSync(path.join(dir, 'paramalias-probe'))
  fs.writeFileSync(path.join(dir, 'paramalias-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'paramalias-probe',
    label: 'Param Aliases Probe',
    default_base_url: 'http://127.0.0.1:59995',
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
    params: { load_time: [], call_time: ['if_sr'], schema: {} },
    call: Object.assign({
      kind: 'python', module: 'm', class: 'C', method: 'f',
      bind: { text: 'text' }, returns: 'bytes', seed: 'none', weights: 'self',
    }, call),
  }, null, 2))
  return () => {
    try {
      return { ok: buildHostProfile('paramalias-probe', {}, { enginesDir: dir, localRoot: dir }) }
    } catch (e) {
      return { err: e }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
}

test('没写 call.param_aliases ⇒ 名片照常读进去', () => {
  const got = cardWith({})()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.equal(got.ok.call.param_aliases, undefined)
})

test('写对了 ⇒ 原样交给宿主', () => {
  const got = cardWith({ param_aliases: { if_sr: 'super_sampling' } })()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.deepStrictEqual(got.ok.call.param_aliases, { if_sr: 'super_sampling' })
})

test('⛔ call.param_aliases 不是对象（数组/字符串/数字/布尔）⇒ 当场拒', () => {
  for (const bad of [[], 'x', 1, true]) {
    const got = cardWith({ param_aliases: bad })()
    assert.ok(got.err, `写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.param_aliases')
  }
})

test('⛔ call.param_aliases 的值不是非空字符串 ⇒ 当场拒，点名具体的旧键', () => {
  for (const bad of [1, true, null, '', {}, []]) {
    const got = cardWith({ param_aliases: { if_sr: bad } })()
    assert.ok(got.err, `值写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.param_aliases.if_sr')
  }
})

test('⛔ kind="cli" 上写了这个键 ⇒ 当场拒（cli 没有「调用期 kwargs 要折给上游方法」这件事）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-paramalias-cli-'))
  fs.mkdirSync(path.join(dir, 'paramalias-cli-probe'))
  fs.writeFileSync(path.join(dir, 'paramalias-cli-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'paramalias-cli-probe',
    label: 'Param Aliases CLI Probe',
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
      seed: 'none', weights: 'self', param_aliases: { a: 'b' },
    },
  }, null, 2))
  try {
    assert.throws(
      () => buildHostProfile('paramalias-cli-probe', {}, { enginesDir: dir, localRoot: dir }),
      /param_aliases/,
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- 宿主：真的折了名字、折错方向不会悄悄生效、没出现的键不受影响 --------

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

const SETUP = `
class Up(object):
    def __init__(self):
        self.last_kwargs = None
    def f(self, **kw):
        self.last_kwargs = dict(kw)
        return b"RIFF....WAVEfake"

def eng_with(aliases):
    eng = host.Engine({"id": "x", "call": {
        "kind": "python", "module": "m", "class": "C", "method": "f",
        "bind": {"text": "text"}, "returns": "bytes", "seed": "none",
        "param_aliases": aliases,
    }})
    eng.obj = Up()
    return eng
`

test('⭐ 真的折了名字：if_sr 没进上游，super_sampling 进了', { skip }, () => {
  const { out } = py(`${SETUP}
eng = eng_with({"if_sr": "super_sampling"})
eng.synthesize("hi", None, {"if_sr": True})
print(json.dumps({"last_kwargs": eng.obj.last_kwargs}))
`)
  assert.deepStrictEqual(out.last_kwargs, { text: 'hi', super_sampling: true })
})

test('⭐ 没出现在 call_params 里的旧名字不受影响', { skip }, () => {
  const { out } = py(`${SETUP}
eng = eng_with({"if_sr": "super_sampling"})
eng.synthesize("hi", None, {"top_k": 15})
print(json.dumps({"last_kwargs": eng.obj.last_kwargs}))
`)
  assert.deepStrictEqual(out.last_kwargs, { text: 'hi', top_k: 15 })
})

test('⭐ 多条改名互不干扰', { skip }, () => {
  const { out } = py(`${SETUP}
eng = eng_with({"if_sr": "super_sampling", "spk": "speaker_id"})
eng.synthesize("hi", None, {"if_sr": False, "spk": "a", "top_k": 1})
print(json.dumps({"last_kwargs": eng.obj.last_kwargs}))
`)
  assert.deepStrictEqual(out.last_kwargs, { text: 'hi', super_sampling: false, speaker_id: 'a', top_k: 1 })
})

test('⛔ 没写 call.param_aliases ⇒ kwargs 原样不折', { skip }, () => {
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
eng.synthesize("hi", None, {"if_sr": True})
print(json.dumps({"last_kwargs": eng.obj.last_kwargs}))
`)
  assert.deepStrictEqual(out.last_kwargs, { text: 'hi', if_sr: true })
})
