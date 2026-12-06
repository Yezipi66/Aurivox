'use strict'

// call.init_chain：在最终 klass(**init_args) 之前，先按顺序构造几个中间对象。
//   每一步 { as, module, class, init_args, set_attrs }：构造出对象后，按
//   set_attrs 挨个赋值属性，再用 as 给这一步的产物起个别名。最终
//   call.init_args 里写 "$别名"（整串精确匹配，不是占位符展开）引用它，换出来
//   的是对象本身，不是字符串。
//   这解决的是「先配置、再构造」这种模式（如 GPT-SoVITS 的 TTS_Config 要先
//   建出来、改两个属性，再喂给 TTS 类），通用宿主原来的一次性
//   klass(**init_args) 表达不了这个。
// 读名片那半直接调 buildHostProfile；宿主那半调 host.py 的
//   Engine._load_python，上游类全是临时造的假类，不起进程、不要模型。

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-initchain-'))
  fs.mkdirSync(path.join(dir, 'initchain-probe'))
  fs.writeFileSync(path.join(dir, 'initchain-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'initchain-probe',
    label: 'Init Chain Probe',
    default_base_url: 'http://127.0.0.1:59997',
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
      return { ok: buildHostProfile('initchain-probe', {}, { enginesDir: dir, localRoot: dir }) }
    } catch (e) {
      return { err: e }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
}

const VALID_CHAIN = [{
  as: 'config',
  module: 'TTS_Config', class: 'TTS_Config',
  init_args: { config_path: '{checkpoints}/x.yaml' },
  set_attrs: { bert_base_path: '{checkpoints}/chinese-roberta-wwm-ext-large' },
}]

test('没写 call.init_chain ⇒ 名片照常读进去', () => {
  const got = cardWith({})()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.equal(got.ok.call.init_chain, undefined)
})

test('写对了 ⇒ 原样交给宿主', () => {
  const got = cardWith({ init_chain: VALID_CHAIN, init_args: { config: '$config' } })()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.deepStrictEqual(got.ok.call.init_chain, VALID_CHAIN)
})

test('⛔ call.init_chain 不是数组 ⇒ 当场拒', () => {
  for (const bad of [{}, 'x', 1, true]) {
    const got = cardWith({ init_chain: bad })()
    assert.ok(got.err, `写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.init_chain')
  }
})

test('⛔ 某一步不是对象 ⇒ 当场拒，点名下标', () => {
  const got = cardWith({ init_chain: ['x'] })()
  assert.ok(got.err)
  assert.strictEqual(got.err.field, 'call.init_chain[0]')
})

test('⛔ 某一步缺 as / module / class ⇒ 当场拒', () => {
  for (const bad of [
    { module: 'm', class: 'C' }, { as: 'a', class: 'C' }, { as: 'a', module: 'm' },
    { as: '', module: 'm', class: 'C' },
  ]) {
    const got = cardWith({ init_chain: [bad] })()
    assert.ok(got.err, `写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.match(got.err.field, /^call\.init_chain\[0\]/)
  }
})

test('⛔ 两步用了同一个别名 ⇒ 当场拒', () => {
  const got = cardWith({ init_chain: [
    { as: 'cfg', module: 'm', class: 'A' },
    { as: 'cfg', module: 'm', class: 'B' },
  ] })()
  assert.ok(got.err)
  assert.strictEqual(got.err.field, 'call.init_chain[1].as')
})

test('⛔ init_args / set_attrs 不是对象 ⇒ 当场拒', () => {
  for (const key of ['init_args', 'set_attrs']) {
    const got = cardWith({ init_chain: [{ as: 'a', module: 'm', class: 'C', [key]: 'x' }] })()
    assert.ok(got.err, `${key} 写成字符串却被收下了`)
    assert.strictEqual(got.err.field, `call.init_chain[0].${key}`)
  }
})

test('⛔ kind="cli" 上写了这个键 ⇒ 当场拒（cli 没有「宿主自己构造上游对象」这件事）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-initchain-cli-'))
  fs.mkdirSync(path.join(dir, 'initchain-cli-probe'))
  fs.writeFileSync(path.join(dir, 'initchain-cli-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'initchain-cli-probe',
    label: 'Init Chain CLI Probe',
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
      seed: 'none', weights: 'self', init_chain: VALID_CHAIN,
    },
  }, null, 2))
  try {
    assert.throws(
      () => buildHostProfile('initchain-cli-probe', {}, { enginesDir: dir, localRoot: dir }),
      /init_chain/,
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- 宿主：真的先建中间对象、真的改了属性、最终类真的收到那个对象本身 ----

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

test('⭐ 中间对象真的被构造、set_attrs 真的改了属性，最终类收到的是对象本身', { skip }, () => {
  const { out } = py(`
mod = types.ModuleType("initchain_probe_mod")

class Config(object):
    def __init__(self, name):
        self.name = name
        self.bert_base_path = "DEFAULT"

class TTS(object):
    def __init__(self, config):
        self.config = config

mod.Config = Config
mod.TTS = TTS
sys.modules["initchain_probe_mod"] = mod

eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "initchain_probe_mod", "class": "TTS",
    "method": "f", "bind": {"text": "text"}, "seed": "none",
    "init_chain": [{
        "as": "cfg", "module": "initchain_probe_mod", "class": "Config",
        "init_args": {"name": "hello"},
        "set_attrs": {"bert_base_path": "/weights/roberta"},
    }],
    "init_args": {"config": "$cfg"},
}})
eng.load()
print(json.dumps({
    "ready": eng.ready,
    "is_config_instance": isinstance(eng.obj.config, Config),
    "name": eng.obj.config.name,
    "bert_base_path": eng.obj.config.bert_base_path,
}))
`)
  assert.strictEqual(out.ready, true, out.stderr)
  assert.strictEqual(out.is_config_instance, true, '最终类收到的不是中间对象本身')
  assert.strictEqual(out.name, 'hello')
  assert.strictEqual(out.bert_base_path, '/weights/roberta', 'set_attrs 没有真的改上属性')
})

test('⭐ 占位符在 init_chain 的 init_args 与 set_attrs 里都能展开', { skip }, () => {
  const checkpointsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-initchain-ckpt-'))
  try {
    const { out } = py(`
mod = types.ModuleType("initchain_placeholder_mod")

class Config(object):
    def __init__(self, config_path):
        self.config_path = config_path
        self.bert_base_path = "DEFAULT"

class TTS(object):
    def __init__(self, config):
        self.config = config

mod.Config = Config
mod.TTS = TTS
sys.modules["initchain_placeholder_mod"] = mod

eng = host.Engine({"id": "x", "runtime": {"checkpoints": ${JSON.stringify(checkpointsDir)}}, "call": {
    "kind": "python", "module": "initchain_placeholder_mod", "class": "TTS",
    "method": "f", "bind": {"text": "text"}, "seed": "none",
    "init_chain": [{
        "as": "cfg", "module": "initchain_placeholder_mod", "class": "Config",
        "init_args": {"config_path": "{checkpoints}/x.yaml"},
        "set_attrs": {"bert_base_path": "{checkpoints}/roberta"},
    }],
    "init_args": {"config": "$cfg"},
}})
eng.load()
print(json.dumps({
    "ready": eng.ready,
    "config_path": eng.obj.config.config_path,
    "bert_base_path": eng.obj.config.bert_base_path,
}))
`)
    assert.strictEqual(out.ready, true, out.stderr)
    // 同 hostAppendSysPath.node.test.js 的理由：_expand_word 是字面字符串替换，
    //   不做路径分隔符归一化，manifest 里写的正斜杠原样留着，不用 path.join 比。
    assert.strictEqual(out.config_path, checkpointsDir + '/x.yaml')
    assert.strictEqual(out.bert_base_path, checkpointsDir + '/roberta')
  } finally {
    fs.rmSync(checkpointsDir, { recursive: true, force: true })
  }
})

test('⭐ 多步链：第二步可以引用第一步之外的独立产物（各自独立，不要求互相引用）', { skip }, () => {
  const { out } = py(`
mod = types.ModuleType("initchain_multistep_mod")

class A(object):
    def __init__(self):
        self.tag = "a"

class B(object):
    def __init__(self):
        self.tag = "b"

class TTS(object):
    def __init__(self, first, second):
        self.first = first
        self.second = second

mod.A = A
mod.B = B
mod.TTS = TTS
sys.modules["initchain_multistep_mod"] = mod

eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "initchain_multistep_mod", "class": "TTS",
    "method": "f", "bind": {"text": "text"}, "seed": "none",
    "init_chain": [
        {"as": "a_obj", "module": "initchain_multistep_mod", "class": "A"},
        {"as": "b_obj", "module": "initchain_multistep_mod", "class": "B"},
    ],
    "init_args": {"first": "$a_obj", "second": "$b_obj"},
}})
eng.load()
print(json.dumps({
    "ready": eng.ready,
    "first_tag": eng.obj.first.tag,
    "second_tag": eng.obj.second.tag,
}))
`)
  assert.strictEqual(out.ready, true, out.stderr)
  assert.strictEqual(out.first_tag, 'a')
  assert.strictEqual(out.second_tag, 'b')
})

test('⛔ 没写 call.init_chain ⇒ 一次性构造照常工作，不受影响', { skip }, () => {
  const { out } = py(`
mod = types.ModuleType("initchain_absent_mod")
class TTS(object):
    def __init__(self, path):
        self.path = path
mod.TTS = TTS
sys.modules["initchain_absent_mod"] = mod

eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "initchain_absent_mod", "class": "TTS",
    "method": "f", "bind": {"text": "text"}, "seed": "none",
    "init_args": {"path": "/direct"},
}})
eng.load()
print(json.dumps({"ready": eng.ready, "path": eng.obj.path}))
`)
  assert.strictEqual(out.ready, true, out.stderr)
  assert.strictEqual(out.path, '/direct')
})

test('⛔ "$别名" 没在 init_chain 里出现 ⇒ 当成普通字符串，不报错也不替换成对象', { skip }, () => {
  const { out } = py(`
mod = types.ModuleType("initchain_nomatch_mod")
class TTS(object):
    def __init__(self, path):
        self.path = path
mod.TTS = TTS
sys.modules["initchain_nomatch_mod"] = mod

eng = host.Engine({"id": "x", "call": {
    "kind": "python", "module": "initchain_nomatch_mod", "class": "TTS",
    "method": "f", "bind": {"text": "text"}, "seed": "none",
    "init_args": {"path": "$not_a_real_alias"},
}})
eng.load()
print(json.dumps({"ready": eng.ready, "path": eng.obj.path}))
`)
  assert.strictEqual(out.ready, true, out.stderr)
  assert.strictEqual(out.path, '$not_a_real_alias',
    '没有匹配的别名时应当原样当字符串传下去，不是报错')
})
