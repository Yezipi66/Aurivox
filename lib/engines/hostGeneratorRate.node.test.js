'use strict'

// 流式产出（call.returns = "generator"）的采样率：读名片时不要求写，宿主运行时依次取
//   每块自带的 > 名片 call.generator_sample_rate > 引擎对象自述的 > capabilities.output_sample_rate，
//   都没有时按兜底值写出 WAV，并把来源标成 fallback。来源随 meta 与响应头带出。
// 读名片那半直接调 buildHostProfile（临时 engines/ 目录）；宿主那半在 Python 里调 host.py，
//   上游是假对象，不起进程、不要模型。没有 Python 的机器上跳过宿主那半。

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-genrate-'))
  fs.mkdirSync(path.join(dir, 'gen-probe'))
  fs.writeFileSync(path.join(dir, 'gen-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'gen-probe',
    label: 'Gen Probe',
    default_base_url: 'http://127.0.0.1:59996',
    timeout_ms: 1000,
    timeout_ms_source: 'estimated',
    max_chars: 20,
    max_chars_source: 'estimated',
    capabilities: {
      requires_reference_audio: false,
      reference_clip_seconds: null,
      streaming: true,
      output_sample_rate: null,
      supports_finetune: false,
    },
    maps: {},
    payload_keys: [],
    params: { load_time: [], call_time: [], schema: {} },
    call: Object.assign({
      kind: 'python', module: 'm', class: 'C', method: 'f',
      bind: { text: 'text' }, returns: 'generator', seed: 'none', weights: 'self',
    }, call),
  }, null, 2))
  return () => {
    try {
      return { ok: buildHostProfile('gen-probe', {}, { enginesDir: dir, localRoot: dir }) }
    } catch (e) {
      return { err: e }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
}

test('流式产出没写 call.generator_sample_rate ⇒ 名片照常读进去', () => {
  const got = cardWith({})()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.equal(got.ok.call.generator_sample_rate, undefined)
})

test('写了正整数赫兹 ⇒ 原样交给宿主', () => {
  const got = cardWith({ generator_sample_rate: 24000 })()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.equal(got.ok.call.generator_sample_rate, 24000)
})

test('写了却不是正整数赫兹 ⇒ 当场拒，并点名这一项', () => {
  for (const bad of [0, -1, 22050.5, '24000', true, null]) {
    const got = cardWith({ generator_sample_rate: bad })()
    assert.ok(got.err, `写成 ${JSON.stringify(bad)} 却被收下了`)
    assert.strictEqual(got.err.field, 'call.generator_sample_rate')
    assert.ok(got.err.messageEn && !/[\u4e00-\u9fff]/.test(got.err.messageEn), '英文位里不许出现中文')
  }
})

// ---- 宿主：采样率取值链与兜底 ----------------------------------------------

const PYTHON = ['python3', 'python'].find((cmd) => {
  try { return spawnSync(cmd, ['--version'], { timeout: 10000 }).status === 0 } catch { return false }
}) || null
const skip = PYTHON ? false : '本机没有 Python'

function py (body) {
  const code = [
    'import json, os, sys, io, wave',
    `sys.path.insert(0, ${JSON.stringify(HOST_DIR)})`,
    'import host',
    'def rate_of(data):',
    '    with wave.open(io.BytesIO(data), "rb") as w:',
    '        return w.getframerate()',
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

const CASES = `
def chunks(rate=None, n=2):
    out = []
    for _ in range(n):
        item = {"tts_speech": [0.0, 0.1, -0.1, 0.0]}
        if rate is not None:
            item["sample_rate"] = rate
        out.append(item)
    return out

class Obj(object):
    pass

def eng_with(call_extra=None, obj=None, caps_rate=None):
    call = {"kind": "python", "module": "m", "class": "C", "method": "f",
            "bind": {"text": "text"}, "returns": "generator", "seed": "none"}
    call.update(call_extra or {})
    eng = host.Engine({"id": "x", "call": call, "output_sample_rate": caps_rate})
    eng.obj = obj
    return eng

def collect(eng, items):
    data, rate, source = host._collect_generator(iter(items), "C.f", eng._generator_rate_fallbacks())
    return {"rate": rate, "source": source, "wav_rate": rate_of(data)}
`

test('取值顺序：每块自带的 > 名片 > 引擎对象 > 能力段 > 兜底，来源如实标', { skip }, () => {
  const { out } = py(`${CASES}
o = Obj(); o.sample_rate = 22050
m = Obj(); m.model = Obj(); m.model.sampling_rate = 16000
print(json.dumps({
  "item": collect(eng_with({"generator_sample_rate": 24000}, o, 48000), chunks(44100)),
  "manifest": collect(eng_with({"generator_sample_rate": 24000}, None, 48000), chunks()),
  "object": collect(eng_with(None, o, 48000), chunks()),
  "object_model": collect(eng_with(None, m), chunks()),
  "caps": collect(eng_with(None, None, 48000), chunks()),
  "fallback": collect(eng_with(), chunks()),
}))
`)
  assert.deepStrictEqual(out.item, { rate: 44100, source: 'item', wav_rate: 44100 })
  assert.deepStrictEqual(out.manifest, { rate: 24000, source: 'manifest:call.generator_sample_rate', wav_rate: 24000 })
  assert.deepStrictEqual(out.object, { rate: 22050, source: 'engine.sample_rate', wav_rate: 22050 })
  assert.deepStrictEqual(out.object_model, { rate: 16000, source: 'engine.model.sampling_rate', wav_rate: 16000 })
  assert.deepStrictEqual(out.caps, { rate: 48000, source: 'manifest:capabilities.output_sample_rate', wav_rate: 48000 })
  assert.strictEqual(out.fallback.source, 'fallback')
  assert.strictEqual(out.fallback.rate, out.fallback.wav_rate)
})

test('⭐ 哪里都没有采样率 ⇒ 不拒收：照样出 WAV，meta 标 fallback，状态行说明是推定值', { skip }, () => {
  const { out, stderr } = py(`${CASES}
class Up(object):
    def f(self, **kw):
        return iter(chunks())
eng = eng_with(obj=Up())
data, meta = eng.synthesize("hi", None, {})
print(json.dumps({"bytes": len(data), "source": meta.get("sample_rate_source"), "rate": meta.get("sample_rate")}))
`)
  assert.ok(out.bytes > 44, '没有写出音频')
  assert.strictEqual(out.source, 'fallback')
  assert.match(stderr, /WARNING/, '兜底写出时状态行要说明采样率是推定的')
})

test('名片与引擎对象不一致 ⇒ 照名片写，并在状态行说出分歧', { skip }, () => {
  const { out, stderr } = py(`${CASES}
o = Obj(); o.sample_rate = 22050
print(json.dumps(collect(eng_with({"generator_sample_rate": 24000}, o), chunks())))
`)
  assert.strictEqual(out.rate, 24000)
  assert.strictEqual(out.source, 'manifest:call.generator_sample_rate')
  assert.match(stderr, /不一致/)
})

test('引擎对象上的属性不是正整数赫兹 ⇒ 当没有', { skip }, () => {
  const { out } = py(`${CASES}
res = {}
for label, val in [("bool", True), ("zero", 0), ("frac", 22050.5), ("text", "abc"), ("neg", -1)]:
    o = Obj(); o.sample_rate = val
    res[label] = collect(eng_with(None, o), chunks())["source"]
print(json.dumps(res))
`)
  for (const [label, source] of Object.entries(out)) {
    assert.strictEqual(source, 'fallback', `${label} 被当成了采样率`)
  }
})

test('各块自带的采样率前后不一致 ⇒ 报错（拼起来必然变调）', { skip }, () => {
  const { out } = py(`${CASES}
items = chunks(24000, 1) + chunks(16000, 1)
try:
    collect(eng_with(), items)
    print(json.dumps({"raised": False}))
except RuntimeError as e:
    print(json.dumps({"raised": True, "msg": str(e)}))
`)
  assert.strictEqual(out.raised, true)
  assert.match(out.msg, /换了采样率/)
})
