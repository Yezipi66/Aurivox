'use strict'

// call.pack_kwargs_as：有些上游推理方法不是逐个参数接收，是收一个打包好的 dict
//   （GPT-SoVITS 的 TTS.run(self, inputs: dict) 就是这样）。宿主本来的默认行为是
//   method(**kwargs) 把 kwargs 逐个展开，这里要验证的是：写了这个键之后，
//   原本要展开的那一整份 kwargs（bind 填的、call_time 来的）被原样塞进一个
//   参数名下，不是另起一份、也不是漏了某一项。
// 读名片那半直接调 buildHostProfile（临时 engines/ 目录）；宿主那半在 Python 里调
//   host.py，上游是假对象，不起进程、不要模型。没有 Python 的机器上跳过宿主那半。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const { buildHostProfile } = require('./hostProfile')

const HOST_DIR = __dirname

// ---- 读名片：不写不拒，写错才拒 -------------------------------------------

function cardWith (call) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-packkwargs-'))
  fs.mkdirSync(path.join(dir, 'pack-probe'))
  fs.writeFileSync(path.join(dir, 'pack-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'pack-probe',
    label: 'Pack Probe',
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
    params: { load_time: [], call_time: [], schema: {} },
    call: Object.assign({
      kind: 'python', module: 'm', class: 'C', method: 'f',
      bind: { text: 'text' }, returns: 'bytes', seed: 'none', weights: 'self',
    }, call),
  }, null, 2))
  return () => {
    try {
      return { ok: buildHostProfile('pack-probe', {}, { enginesDir: dir, localRoot: dir }) }
    } catch (e) {
      return { err: e }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
}

test('没写 call.pack_kwargs_as ⇒ 名片照常读进去', () => {
  const got = cardWith({})()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.equal(got.ok.call.pack_kwargs_as, undefined)
})

test('写了非空字符串 ⇒ 原样交给宿主', () => {
  const got = cardWith({ pack_kwargs_as: 'inputs' })()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.equal(got.ok.call.pack_kwargs_as, 'inputs')
})

test('写了空字符串或非字符串 ⇒ 当场拒，并点名这一项', () => {
  for (const bad of ['', '   ', 0, false, null, {}, []]) {
    const got = cardWith({ pack_kwargs_as: bad })()
    assert.ok(got.err, `写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.pack_kwargs_as')
  }
})

test('kind="cli" 下写这个键 ⇒ 当场拒（cli 没有「上游对象」可打包调用）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-packkwargs-cli-'))
  fs.mkdirSync(path.join(dir, 'pack-cli-probe'))
  fs.writeFileSync(path.join(dir, 'pack-cli-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'pack-cli-probe',
    label: 'Pack CLI Probe',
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
      seed: 'none', weights: 'self', pack_kwargs_as: 'inputs',
    },
  }, null, 2))
  try {
    assert.throws(
      () => buildHostProfile('pack-cli-probe', {}, { enginesDir: dir, localRoot: dir }),
      /pack_kwargs_as/,
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- 宿主：真的把 kwargs 整包塞进那一个参数名 ------------------------------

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

test('⭐ 写了 pack_kwargs_as ⇒ 上游方法只收到一个参数，里面是打包好的整份 kwargs', { skip }, () => {
  const { out } = py(`
seen = {}
class Up(object):
    def f(self, inputs):
        seen["kwargs_keys"] = sorted(inputs.keys())
        seen["text"] = inputs.get("text")
        seen["knob"] = inputs.get("knob")
        return b"RIFF....WAVEfake"

eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "m", "class": "C", "method": "f",
    "bind": {"text": "text"}, "returns": "bytes", "seed": "none",
    "pack_kwargs_as": "inputs",
}})
eng.obj = Up()
data, meta = eng.synthesize("hello", None, {"knob": 42})
print(json.dumps({"seen": seen, "bytes": len(data)}))
`)
  assert.deepStrictEqual(out.seen.kwargs_keys.sort(), ['knob', 'text'])
  assert.strictEqual(out.seen.text, 'hello')
  assert.strictEqual(out.seen.knob, 42)
})

test('⛔ 没写 pack_kwargs_as ⇒ 还是老样子展开传，不是意外地也打包', { skip }, () => {
  const { out } = py(`
seen = {}
class Up(object):
    def f(self, **kw):
        seen["got_kwargs"] = sorted(kw.keys())
        return b"RIFF....WAVEfake"

eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "m", "class": "C", "method": "f",
    "bind": {"text": "text"}, "returns": "bytes", "seed": "none",
}})
eng.obj = Up()
data, meta = eng.synthesize("hi", None, {"knob": 1})
print(json.dumps({"got_kwargs": seen["got_kwargs"]}))
`)
  assert.deepStrictEqual(out.got_kwargs.sort(), ['knob', 'text'])
})
