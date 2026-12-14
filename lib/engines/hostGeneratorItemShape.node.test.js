'use strict'

// call.generator_item：流式产出（call.returns = "generator"）每一块的形状不是只有一种。
//   宿主原生认 "dict"（CosyVoice 这一类的 {"tts_speech": ..., "sample_rate": ...}）；
//   GPT-SoVITS 的 TTS.run() 吐的是 (采样率, 音频) 二元组，没有名字，这是第二种形状
//   "tuple_sr_audio"。两种形状共用同一套「有几块拼几块、采样率取值链、落盘」逻辑，
//   只是从一块产出里把 (音频, 采样率) 拆出来的方式不同。
// 读名片那半直接调 buildHostProfile；宿主那半调 host.py 的 _collect_generator，
//   上游是假生成器，不起进程、不要模型。没有 Python 的机器上跳过宿主那半。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const { buildHostProfile, GENERATOR_ITEM_SHAPES } = require('./hostProfile')

const HOST_DIR = __dirname

// ---- 读名片：枚举值校验 -----------------------------------------------------

function cardWith (call) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-genitem-'))
  fs.mkdirSync(path.join(dir, 'genitem-probe'))
  fs.writeFileSync(path.join(dir, 'genitem-probe', 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'genitem-probe',
    label: 'Gen Item Probe',
    default_base_url: 'http://127.0.0.1:59994',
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
      return { ok: buildHostProfile('genitem-probe', {}, { enginesDir: dir, localRoot: dir }) }
    } catch (e) {
      return { err: e }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
}

test('GENERATOR_ITEM_SHAPES 两张表（JS / Python）名字对得上', () => {
  // 两边各自维护一张同名的表（host.py 的 GENERATOR_ITEM_SHAPES），这里只验 JS 这边
  // 至少有这两个值，Python 那边的一致性由下面的宿主测试覆盖。
  assert.deepStrictEqual([...GENERATOR_ITEM_SHAPES].sort(), ['attrs', 'dict', 'tuple_sr_audio'])
})

test('没写 call.generator_item ⇒ 名片照常读进去', () => {
  const got = cardWith({})()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.equal(got.ok.call.generator_item, undefined)
})

// 只有「没有参数」的形状能写成字符串；attrs 要带 audio 路径，字符串写法另有专门用例。
for (const shape of ['dict', 'tuple_sr_audio']) {
  test(`写了认得的形状 "${shape}" ⇒ 原样交给宿主`, () => {
    const got = cardWith({ generator_item: shape })()
    assert.equal(got.err, undefined, got.err && got.err.message)
    assert.equal(got.ok.call.generator_item, shape)
  })
}

test('写了不认得的形状 ⇒ 当场拒，并点名这一项', () => {
  const got = cardWith({ generator_item: 'tuple_sr_audi0' })()
  assert.ok(got.err)
  assert.strictEqual(got.err.field, 'call.generator_item')
  assert.ok(got.err.messageEn && !/[\u4e00-\u9fff]/.test(got.err.messageEn))
})

// ---- 宿主：两种形状都能收，形状不对要报清楚 ---------------------------------

const PYTHON = ['python3', 'python'].find((cmd) => {
  try { return spawnSync(cmd, ['--version'], { timeout: 10000 }).status === 0 } catch { return false }
}) || null
const skip = PYTHON ? false : '本机没有 Python'

function py (body) {
  const code = [
    'import json, sys, io, wave',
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

test('⭐ tuple_sr_audio：(采样率, int16音频) 二元组，直接夹限不缩放，落出正确的 WAV', { skip }, () => {
  // tuple_sr_audio 的音频已经是 int16 整数，不许再乘 32767。
  //   喂给它 1000（int16 PCM 值），期望它原样写出来，而不是变成 32,767,000 → 夹限后爆音。
  const { out } = py(`
import array as arr
# int16 PCM 值：1000 是一个合法的中等音量采样点
pcm = arr.array('h', [0, 1000, -1000, 32767, -32768, 0])
items = [(24000, pcm)]
data, rate, source = host._collect_generator(iter(items), "C.f", item_shape="tuple_sr_audio")
# 解开 WAV 验证采样值原样保存，不是乘了 32767 再爆音
import wave, io
with wave.open(io.BytesIO(data), 'rb') as w:
    frames = arr.array('h', w.readframes(w.getnframes()))
    first_nonzero = next((v for v in frames if v != 0), None)
# 写入与读出在同一台机器上，字节序天然一致，不需要额外处理。
print(json.dumps({"rate": rate, "source": source, "wav_rate": rate_of(data), "bytes": len(data), "first_nonzero": first_nonzero}))
`)
  assert.strictEqual(out.rate, 24000)
  assert.strictEqual(out.source, 'item')
  assert.strictEqual(out.wav_rate, 24000)
  assert.ok(out.bytes > 44)
  // 1000 写进去要原样读出来，不是 32767（会触发夹限后的错误缩放）。
  assert.strictEqual(out.first_nonzero, 1000, 'int16 值被再次缩放了（爆音 bug）')
})

test('tuple_sr_audio：各块采样率不一致 ⇒ 报错（拼起来会变调），和 dict 形状同一条判据', { skip }, () => {
  const { out } = py(`
items = [(24000, [0.0]), (16000, [0.0])]
try:
    host._collect_generator(iter(items), "C.f", item_shape="tuple_sr_audio")
    print(json.dumps({"raised": False}))
except RuntimeError as e:
    print(json.dumps({"raised": True, "msg": str(e)}))
`)
  assert.strictEqual(out.raised, true)
  assert.match(out.msg, /换了采样率/)
})

test('tuple_sr_audio：块不是二元组 ⇒ 报错点名这一段是按 tuple_sr_audio 写的', { skip }, () => {
  const { out } = py(`
items = [{"tts_speech": [0.0]}]
try:
    host._collect_generator(iter(items), "C.f", item_shape="tuple_sr_audio")
    print(json.dumps({"raised": False}))
except RuntimeError as e:
    print(json.dumps({"raised": True, "msg": str(e)}))
`)
  assert.strictEqual(out.raised, true)
  assert.match(out.msg, /tuple_sr_audio/)
})

test('⛔ 没写 item_shape 时默认值仍是 dict：旧引擎一字不改继续认 {"tts_speech": ...}', { skip }, () => {
  const { out } = py(`
items = [{"tts_speech": [0.0, 0.1]}]
data, rate, source = host._collect_generator(iter(items), "C.f")
print(json.dumps({"bytes": len(data)}))
`)
  assert.ok(out.bytes > 44)
})

test('item_shape 本身写错了（既不是 dict 也不是 tuple_sr_audio）⇒ 宿主当场报清楚，不是悄悄当成 dict', { skip }, () => {
  const { out } = py(`
items = [{"tts_speech": [0.0]}]
try:
    host._collect_generator(iter(items), "C.f", item_shape="tuple_sr_audi0")
    print(json.dumps({"raised": False}))
except RuntimeError as e:
    print(json.dumps({"raised": True, "msg": str(e)}))
`)
  assert.strictEqual(out.raised, true)
  assert.match(out.msg, /generator_item/)
})

// 回归：多块拼接时第一块被整段丢掉。_collect_generator 拼接那一步若从 waves[1:]
//   开始拼而不是从头拼，第一块不报错、不告警地消失了。流式产出（多块恰恰是常态）
//   听到的音频少了开头那一截。用三块互不相同的采样值，确认三块全部原样出现在
//   最终字节流里，顺序也不乱。
test('⭐ 多块拼接：三块都要留下，顺序不乱，一块都不许丢', { skip }, () => {
  const { out } = py(`
import array as arr
chunk1 = arr.array('h', [111, 111])
chunk2 = arr.array('h', [222, 222])
chunk3 = arr.array('h', [333, 333])
items = [(24000, chunk1), (24000, chunk2), (24000, chunk3)]
data, rate, source = host._collect_generator(iter(items), "C.f", item_shape="tuple_sr_audio")
import wave, io
with wave.open(io.BytesIO(data), 'rb') as w:
    frames = list(arr.array('h', w.readframes(w.getnframes())))
print(json.dumps({"frames": frames}))
`)
  assert.deepStrictEqual(out.frames, [111, 111, 222, 222, 333, 333])
})

test('attrs 写成对象 ⇒ 原样交给宿主（不改成字符串，也不丢参数）', () => {
  const spec = { shape: 'attrs', audio: 'output.audio', sample_rate: 24000 }
  const got = cardWith({ generator_item: spec })()
  assert.equal(got.err, undefined, got.err && got.err.message)
  assert.deepStrictEqual(got.ok.call.generator_item, spec)
})

test('⭐ attrs：宿主要能从对象上按路径取出音频，采样率可写常量', { skip }, () => {
  // 上游 yield 的是对象不是 dict 时，平台不该要求它改成 dict：路径由名片声明。
  const { out } = py(`
import types
item = types.SimpleNamespace(output=types.SimpleNamespace(audio=[0.5, -0.5]))
speech, rate, already_int16 = host._unpack_generator_item(
    item, 'probe', {"shape": "attrs", "audio": "output.audio", "sample_rate": 24000})
print(json.dumps({"speech": list(speech), "rate": rate, "int16": already_int16}))
`)
  assert.deepStrictEqual(out.speech, [0.5, -0.5])
  assert.equal(out.rate, 24000)
  assert.equal(out.int16, false, 'attrs 与 dict 同一编码约定：归一化浮点，交给调用方缩放')
})
