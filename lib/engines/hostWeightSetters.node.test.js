'use strict'

// call.weight_setters：把某个调用期参数名（如 gpt_model）接到上游对象的一个方法上
//   （如 init_t2s_weights(weights_path=...)）。这个参数对平台是一次推理的普通参数，
//   对上游却根本不是推理方法的参数，是「先调一下这个方法，再推理」的指令。
// 要验证四件事：
//   1. 值真的被摘出 kwargs，没有悄悄也传给推理方法（上游方法不认识的词）；
//   2. 跟上次切成的一样就不重复切（省掉一次无意义的热加载）；
//   3. 值真的不一样时，setter 真的被调用，且调用参数名对得上 setter.arg。
//   4. 参数名没进 params.call_time：这种配置拼得出一次尝试（host.py 收不到就直接跳过，
//      不切、不报错），不拒收，由 orphanedWeightSetters() 给出清单，platform_warnings
//      说出，与 weightsProblem/deadArgsOf 同一个套路。
// 读名片那半直接调 buildHostProfile；宿主那半调 host.py 的 Engine.synthesize，
//   上游是假对象，不起进程、不要模型。没有 Python 的机器上跳过宿主那半。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const { buildHostProfile, orphanedWeightSetters } = require('./hostProfile')

const HOST_DIR = __dirname

// ---- 读名片：形状校验（不在这里查 params.call_time，那是 orphanedWeightSetters 的活） --

function cardWith (call, callTime) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-wsetters-'))
  fs.mkdirSync(path.join(dir, 'wsetters-probe'))
  fs.writeFileSync(path.join(dir, 'wsetters-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'wsetters-probe',
    label: 'Weight Setters Probe',
    default_base_url: 'http://127.0.0.1:59993',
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
    params: { load_time: [], call_time: callTime || [], schema: {} },
    call: Object.assign({
      kind: 'python', module: 'm', class: 'C', method: 'f',
      bind: { text: 'text' }, returns: 'bytes', seed: 'none', weights: 'self',
    }, call),
  }, null, 2))
  return () => {
    try {
      return { ok: buildHostProfile('wsetters-probe', {}, { enginesDir: dir, localRoot: dir }) }
    } catch (e) {
      return { err: e }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
}

test('没写 call.weight_setters ⇒ 名片照常读进去', () => {
  const got = cardWith({})()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.equal(got.ok.call.weight_setters, undefined)
})

test('写对了，且参数名在 params.call_time 里 ⇒ 原样交给宿主', () => {
  const got = cardWith({
    weight_setters: { gpt_model: { method: 'init_t2s_weights', arg: 'weights_path' } },
  }, ['gpt_model'])()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.deepStrictEqual(got.ok.call.weight_setters,
    { gpt_model: { method: 'init_t2s_weights', arg: 'weights_path' } })
})

test('⛔ 参数名不在 params.call_time 里 ⇒ 不拒收：形状本身没写错，只是热切换会悄悄失效', () => {
  const got = cardWith({
    weight_setters: { gpt_model: { method: 'init_t2s_weights', arg: 'weights_path' } },
  }, [])()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.deepStrictEqual(got.ok.call.weight_setters,
    { gpt_model: { method: 'init_t2s_weights', arg: 'weights_path' } })
})

test('⛔ setter 缺 method 或 arg ⇒ 当场拒', () => {
  for (const bad of [{}, { method: 'x' }, { arg: 'y' }, { method: '', arg: 'y' }, { method: 'x', arg: '' }]) {
    const got = cardWith({ weight_setters: { gpt_model: bad } }, ['gpt_model'])()
    assert.ok(got.err, `写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.match(got.err.field, /^call\.weight_setters\.gpt_model/)
  }
})

test('⛔ call.weight_setters 不是对象（数组/字符串）⇒ 当场拒', () => {
  for (const bad of [[], 'x', 1, true]) {
    const got = cardWith({ weight_setters: bad }, [])()
    assert.ok(got.err, `写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.weight_setters')
  }
})

// ---- orphanedWeightSetters：只给清单，不拒收（与 weightsProblem/deadArgsOf 同一个套路） ---

test('⭐ 参数名不在 params.call_time 里 ⇒ orphanedWeightSetters 点名出来', () => {
  const call = { weight_setters: {
    gpt_model: { method: 'init_t2s_weights', arg: 'weights_path' },
    sovits_model: { method: 'init_vits_weights', arg: 'weights_path' },
  } }
  const got = orphanedWeightSetters(call, { call_time: ['gpt_model'] })
  assert.deepStrictEqual(got, ['sovits_model'])
})

test('都在 params.call_time 里 ⇒ 空清单', () => {
  const call = { weight_setters: { gpt_model: { method: 'x', arg: 'y' } } }
  assert.deepStrictEqual(orphanedWeightSetters(call, { call_time: ['gpt_model'] }), [])
})

test('没写 call.weight_setters ⇒ 空清单，不抛错', () => {
  assert.deepStrictEqual(orphanedWeightSetters({}, { call_time: [] }), [])
  assert.deepStrictEqual(orphanedWeightSetters(null, null), [])
})

// ---- 宿主：真的切、切过了不再切、值摘出 kwargs -----------------------------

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
        self.calls = []
        self.last_kwargs = None
    def init_t2s_weights(self, weights_path=None):
        self.calls.append(("gpt", weights_path))
    def init_vits_weights(self, weights_path=None):
        self.calls.append(("sovits", weights_path))
    def f(self, **kw):
        self.last_kwargs = dict(kw)
        return b"RIFF....WAVEfake"

def eng_with():
    eng = host.Engine({"id": "x", "call": {
        "kind": "python", "module": "m", "class": "C", "method": "f",
        "bind": {"text": "text"}, "returns": "bytes", "seed": "none",
        "weight_setters": {
            "gpt_model": {"method": "init_t2s_weights", "arg": "weights_path"},
            "sovits_model": {"method": "init_vits_weights", "arg": "weights_path"},
        },
    }})
    eng.obj = Up()
    return eng
`

test('⭐ 第一次带权重 ⇒ setter 被调用，调用参数名对得上 setter.arg', { skip }, () => {
  const { out } = py(`${SETUP}
eng = eng_with()
eng.synthesize("hi", None, {"gpt_model": "/a/gpt.ckpt", "sovits_model": "/a/sovits.pth"})
print(json.dumps({"calls": eng.obj.calls, "last_kwargs": eng.obj.last_kwargs}))
`)
  assert.deepStrictEqual(out.calls.sort(), [['gpt', '/a/gpt.ckpt'], ['sovits', '/a/sovits.pth']].sort())
  // 权重参数被摘出去了：推理方法只收到 text，不认识 gpt_model/sovits_model。
  assert.deepStrictEqual(out.last_kwargs, { text: 'hi' })
})

test('⭐ 第二次带同一份权重 ⇒ 不重复切（省掉一次无意义的热加载）', { skip }, () => {
  const { out } = py(`${SETUP}
eng = eng_with()
eng.synthesize("a", None, {"gpt_model": "/a/gpt.ckpt", "sovits_model": "/a/sovits.pth"})
eng.synthesize("b", None, {"gpt_model": "/a/gpt.ckpt", "sovits_model": "/a/sovits.pth"})
print(json.dumps({"calls": eng.obj.calls}))
`)
  assert.strictEqual(out.calls.length, 2, '两次合成，权重只该切一次')
})

test('⭐ 换了一份权重 ⇒ 真的再切一次，不是「切过就永远不切了」', { skip }, () => {
  const { out } = py(`${SETUP}
eng = eng_with()
eng.synthesize("a", None, {"gpt_model": "/a/gpt.ckpt", "sovits_model": "/a/sovits.pth"})
eng.synthesize("b", None, {"gpt_model": "/b/gpt.ckpt", "sovits_model": "/a/sovits.pth"})
print(json.dumps({"calls": eng.obj.calls}))
`)
  assert.strictEqual(out.calls.length, 3, 'gpt 换了一次、sovits 没换：应当是 2(首次) + 1(gpt再切) = 3 次')
  assert.deepStrictEqual(out.calls[2], ['gpt', '/b/gpt.ckpt'])
})

test('⛔ 没带权重参数（空串/没给）⇒ 不切、不报错，推理照常跑', { skip }, () => {
  const { out } = py(`${SETUP}
eng = eng_with()
eng.synthesize("a", None, {"gpt_model": "", "sovits_model": None})
print(json.dumps({"calls": eng.obj.calls, "bytes_ok": True}))
`)
  assert.strictEqual(out.calls.length, 0, '空值不该触发切换')
})

test('⛔ 没声明 weight_setters 的引擎 ⇒ 权重参数照旧原样进 kwargs（不是新机制的默认行为）', { skip }, () => {
  const { out } = py(`
class Up(object):
    def f(self, text=None, gpt_model=None, **kw):
        self.seen_gpt_model = gpt_model
        return b"RIFF....WAVEfake"
eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "m", "class": "C", "method": "f",
    "bind": {"text": "text"}, "returns": "bytes", "seed": "none",
}})
eng.obj = Up()
eng.synthesize("hi", None, {"gpt_model": "/a/gpt.ckpt"})
print(json.dumps({"seen_gpt_model": eng.obj.seen_gpt_model}))
`)
  // 没写 weight_setters 时 gpt_model 没有被摘出去，原样作为普通 kwarg 到了推理方法手上，
  // 这是旧名片（没用这个新机制）必须继续成立的行为。
  assert.strictEqual(out.seen_gpt_model, '/a/gpt.ckpt')
})
