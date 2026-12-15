'use strict'

// 宿主流式输出：python 形状、returns="generator" 的引擎在流式请求下按 WAV 头 + PCM 分块
// 写 Transfer-Encoding: chunked 响应；非流式请求仍是整段 Content-Length。
// 端到端那条用真宿主 + 假生成器：生成器在交出第二块前等测试放行，证明首块在生成器结束前就到达。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const HOST_DIR = __dirname
const PYTHON = ['python3', 'python'].find((cmd) => {
  try { return spawnSync(cmd, ['--version'], { timeout: 10000 }).status === 0 } catch { return false }
}) || null
const skipPy = PYTHON ? false : '本机没有 Python'

function py (body) {
  const code = [
    'import json, sys, io, struct, array',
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
  return JSON.parse(lines[lines.length - 1])
}

test('生成器流式：逐块交出 PCM，采样率按首块定下来，空生成器报错', { skip: skipPy }, () => {
  const out = py(`
def items():
    yield (24000, array.array('h', [1, 2, 3]))
    yield (24000, array.array('h', [-4, 5]))
seen = []
total, rate, source = host._stream_generator(iter(items()), 'C.f', [], 'tuple_sr_audio',
    lambda pcm, r: seen.append((len(pcm), r, list(array.array('h', pcm)))))
bad = None
try:
    host._stream_generator(iter([]), 'C.f', [], 'tuple_sr_audio', lambda pcm, r: None)
except RuntimeError as exc:
    bad = str(exc)
print(json.dumps({"seen": seen, "total": total, "rate": rate, "source": source, "bad": bad}))
`)
  assert.deepStrictEqual(out.seen, [[6, 24000, [1, 2, 3]], [4, 24000, [-4, 5]]])
  assert.strictEqual(out.total, 10)
  assert.strictEqual(out.rate, 24000)
  assert.strictEqual(out.source, 'item')
  assert.match(out.bad, /一个字节都没吐/)
})

test('流式 WAV 头：长度写 0xFFFFFFFF，格式字段是 24 kHz 单声道 16 位', { skip: skipPy }, () => {
  const out = py(`
h = host._wav_stream_header(24000)
fmt = struct.unpack('<IHHIIHH', h[16:36])
print(json.dumps({"len": len(h), "riff": h[:4].decode(), "wave": h[8:12].decode(),
    "riffSize": struct.unpack('<I', h[4:8])[0], "data": h[36:40].decode(),
    "dataSize": struct.unpack('<I', h[40:44])[0], "fmt": list(fmt)}))
`)
  assert.strictEqual(out.len, 44)
  assert.strictEqual(out.riff, 'RIFF')
  assert.strictEqual(out.wave, 'WAVE')
  assert.strictEqual(out.riffSize, 0xFFFFFFFF)
  assert.strictEqual(out.data, 'data')
  assert.strictEqual(out.dataSize, 0xFFFFFFFF)
  assert.deepStrictEqual(out.fmt, [16, 1, 1, 24000, 48000, 2, 16])
})

test('流式请求判定：按名片把 streaming 映射到哪个键，且要名片声明 streaming 能力', { skip: skipPy }, () => {
  const out = py(`
on = {"streaming": True, "maps": {"streaming": "stream"}}
off = {"streaming": False, "maps": {"streaming": "stream"}}
print(json.dumps({
  "hit": host._stream_requested({"stream": 2}, on),
  "falseVal": host._stream_requested({"stream": False}, on),
  "absent": host._stream_requested({}, on),
  "noCap": host._stream_requested({"stream": 2}, off),
  "noMap": host._stream_requested({"stream": 2}, {"streaming": True, "maps": {}}),
}))
`)
  assert.deepStrictEqual(out, { hit: true, falseVal: false, absent: false, noCap: false, noMap: false })
})

test('⭐ 真宿主 stdio 流式：首块在生成器结束前到达，终止块后下一请求对齐', { skip: skipPy && '本机没有 Python' }, async () => {
  const { resolveEngineProfile } = require('./profile')
  const { buildLaunchPlan } = require('./launchPlan')
  const { spawnFromPlan, probeStdio } = require('./spawnEngine')

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'host-stream-'))
  const enginesDir = path.join(tmp, 'engines')
  const id = 'stream-fake'
  const dir = path.join(enginesDir, id)
  fs.mkdirSync(dir, { recursive: true })
  const release = path.join(tmp, 'release.flag')
  fs.writeFileSync(path.join(dir, 'fake_stream.py'), [
    'import os, time',
    'import array',
    'RELEASE = ' + JSON.stringify(release),
    'class Engine:',
    '    def synth(self, text):',
    "        yield 24000, array.array('h', [100] * 1600)",
    '        deadline = time.time() + 10',
    '        while not os.path.exists(RELEASE) and time.time() < deadline:',
    '            time.sleep(0.02)',
    "        yield 24000, array.array('h', [200] * 1600)",
  ].join('\n'))
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id,
    label: 'Stream Fake',
    runtime: {
      python: `engines/${id}/.venv`,
      entry: '../../lib/engines/host.py',
      verify: { sys_path: [`engines/${id}`], imports: [{ module: 'fake_stream', class: 'Engine' }] },
    },
    call: {
      kind: 'python', module: 'fake_stream', class: 'Engine', method: 'synth',
      returns: 'generator', generator_item: 'tuple_sr_audio', seed: 'none',
      bind: { text: 'text' },
    },
    params: { load_time: [], call_time: [] },
    capabilities: { requires_reference_audio: false, streaming: true, output_sample_rate: 24000 },
    maps: { streaming: 'streaming' },
  }, null, 2))

  const profile = resolveEngineProfile(id, {}, { enginesDir, localRoot: tmp })
  const plan = buildLaunchPlan(profile, { rootDir: HOST_DIR,
    profileJsonPath: path.join(tmp, 'cache', `${id}.profile.json`) })
  plan.python = PYTHON
  plan.entry = path.join(HOST_DIR, 'host.py')
  plan.cwd = tmp
  const child = spawnFromPlan(plan, { rootDir: tmp, logDir: path.join(tmp, 'logs'), enginesDir, localRoot: tmp })
  try {
    let ready = false
    for (let i = 0; i < 100 && !ready; i++) {
      const r = await probeStdio(child.stdioTransport, plan.ready_endpoint, 2000)
      if (r instanceof Error) throw r
      ready = r === true
      if (!ready) await new Promise((res) => setTimeout(res, 100))
    }
    assert.ok(ready, '宿主没有在 10 秒内就绪')

    const p = child.stdioTransport.requestStream({ method: 'POST', path: '/tts',
      payload: { text: '你好', streaming: 2 }, timeoutMs: 20000 })
    const up = await p
    assert.strictEqual(up.statusCode, 200)
    assert.match(up.headers, /Transfer-Encoding:\s*chunked/i)

    const chunks = []
    let firstBeforeRelease = false
    await new Promise((resolve, reject) => {
      up.stream.on('data', (c) => {
        chunks.push(c)
        const got = Buffer.concat(chunks)
        if (!firstBeforeRelease && got.length >= 44 + 3200) {
          firstBeforeRelease = true
          // 第一块 PCM 已经到达，而生成器还在等这个文件：证明宿主没有攒完再发。
          assert.equal(fs.existsSync(release), false)
          fs.writeFileSync(release, 'go')
        }
      })
      up.stream.on('end', resolve)
      up.stream.on('error', reject)
    })
    const body = Buffer.concat(chunks)
    assert.ok(firstBeforeRelease, '首块音频没有在生成器结束前到达')
    assert.strictEqual(body.length, 44 + 3200 + 3200)
    assert.strictEqual(body.slice(0, 4).toString(), 'RIFF')
    assert.strictEqual(body.readInt16LE(44), 100)
    assert.strictEqual(body.readInt16LE(44 + 3200), 200)

    // 同一条管道上接着发非流式请求：终止块之后才轮到它，响应仍是整段 WAV。
    const r2 = await child.stdioTransport.request({ method: 'POST', path: '/tts',
      payload: { text: '下一次' }, timeoutMs: 20000 })
    assert.strictEqual(r2.statusCode, 200, r2.body.toString())
    assert.strictEqual(r2.body.slice(0, 4).toString(), 'RIFF')
    assert.ok(r2.body.length > 44)
  } finally {
    child.kill()
    await new Promise((res) => setTimeout(res, 200))
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})
