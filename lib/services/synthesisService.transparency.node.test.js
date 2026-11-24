'use strict'
// 透明回带的两块拼图：
//   ① platformWarningsOf：平台自知的警告（不是校验结果，声音对不对平台不判）；
//      输入取真实形状：画像来自 resolveEngineProfile，名片来自 requireEngine 的扁平视图；
//   ② generateService 把 platform_warnings 与 engine_output 带进结果与 meta。
// 依赖全部注入（createSynthesisService(ctx)），不起服务、不连引擎、不碰真实资产目录。

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const createSynthesisService = require('./synthesisService')
const { toPcm16Wav } = require('../audio/wav')

function makeWav (nSamples = 16000) {
  const data = Buffer.alloc(nSamples * 2)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVE', 8)
  head.write('fmt ', 12)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(1, 32)
  head.writeUInt16LE(2, 34)
  head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}

// ① 纯函数：平台自知的警告。engine 用 resolveEngineProfile 画像的形状，manifest 用名片扁平视图。

const UNBOUND_REF_CALL = { kind: 'python', module: 'm', class: 'C', method: 'tts', seed: 'none', bind: { text: 'text', output_path: 'out' } }

test('名片声明需要参考音频、却没给去处 ⇒ 一条自知警告', () => {
  const w = createSynthesisService.platformWarningsOf(
    { requires_reference_audio: true, runtime: { python: 'venv' } }, {}, { call: UNBOUND_REF_CALL })
  assert.equal(w.length, 1, w.join(' | '))
  assert.match(w[0], /参考音频/)
})

test('参考音频的去处写在 bind、多方法 bind 或 argv 的 {ref_audio} 都算有', () => {
  const engine = { requires_reference_audio: true, runtime: { python: 'venv' } }
  const calls = [
    { ...UNBOUND_REF_CALL, bind: { text: 'text', ref_audio: 'ref', output_path: 'out' } },
    { ...UNBOUND_REF_CALL, methods: { a: { bind: { ref_audio: 'ref' } } } },
    { kind: 'cli', seed: 'none', argv: ['{engine_python}', 'x.py', '{ref_audio}', '{output_path}'], bind: { text: '--text' } },
  ]
  for (const call of calls) {
    assert.deepEqual(createSynthesisService.platformWarningsOf(engine, {}, { call }), [], JSON.stringify(call))
  }
})

test('call.seed 未声明 ⇒ 一条自知警告（宿主按 none 处理）', () => {
  const { seed, ...noSeed } = UNBOUND_REF_CALL
  const w = createSynthesisService.platformWarningsOf(
    { requires_reference_audio: false, runtime: { python: 'venv' } }, {}, { call: noSeed })
  assert.equal(w.length, 1, w.join(' | '))
  assert.match(w[0], /call\.seed/)
})

test('名片写了权重落点却没交给引擎 ⇒ 一条自知警告；call.weights 写错值不在这里说', () => {
  const engine = { requires_reference_audio: false, runtime: { python: 'venv' } }
  const notHanded = createSynthesisService.platformWarningsOf(engine, {},
    { runtime: { checkpoints: 'engines/x/checkpoints' }, call: { ...UNBOUND_REF_CALL, init_args: {} } })
  assert.equal(notHanded.length, 1, notHanded.join(' | '))
  assert.match(notHanded[0], /权重/)
  const badValue = createSynthesisService.platformWarningsOf(engine, {},
    { runtime: { checkpoints: 'engines/x/checkpoints' }, call: { ...UNBOUND_REF_CALL, weights: 'mine' } })
  assert.deepEqual(badValue, [], '值写错是宿主契约的拒收项，不是警告')
})

test('cli 的 call.args 里有未接入命令行的参数 ⇒ 一条自知警告并点名', () => {
  const call = {
    kind: 'cli', seed: 'none', argv: ['{engine_python}', '-m', 'x.cli'],
    bind: { text: '--text', output_path: '--output' },
    args: { speed: { flag: '--speed' }, verbose: { flag: '--verbose' } },
  }
  const w = createSynthesisService.platformWarningsOf(
    { requires_reference_audio: false, runtime: { python: 'venv' } }, {},
    { call, params: { load_time: [], call_time: ['speed'] } })
  assert.equal(w.length, 1, w.join(' | '))
  assert.match(w[0], /verbose/)
  assert.doesNotMatch(w[0], /speed/)
})

test('都声明了 ⇒ 没有警告，数组为空（不编造）', () => {
  const w = createSynthesisService.platformWarningsOf(
    { requires_reference_audio: false, runtime: { python: 'venv' } }, {}, { call: UNBOUND_REF_CALL })
  assert.deepEqual(w, [])
})

test('拿不到名片 ⇒ 只说画像能说的那部分，不抛', () => {
  assert.deepEqual(createSynthesisService.platformWarningsOf(
    { requires_reference_audio: true, runtime: { python: 'venv' } }, {}, null), [])
  const w = createSynthesisService.platformWarningsOf({ requires_reference_audio: false, runtime: {} }, {}, null)
  assert.equal(w.length, 1)
  assert.match(w[0], /runtime\.python/)
})

test('输入是真实解析结果：resolveEngineProfile 与 requireEngine 读同一张名片，警告照样出', () => {
  // 守的是「警告读的键在真实画像里存在」：测试自己捏的画像可以带任何键，
  //   真实画像没有 capabilities / call 段，读错键的警告在生产路径上永远不出现。
  const { resolveEngineProfile } = require('../engines/profile')
  const { requireEngine } = require('../engines/registry')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-warn-'))
  const id = 'wobble-real'
  try {
    fs.mkdirSync(path.join(dir, id))
    fs.writeFileSync(path.join(dir, id, 'manifest.json'), JSON.stringify({
      contract_version: 2,
      id,
      label: 'Wobble Real',
      default_base_url: 'http://127.0.0.1:59997',
      timeout_ms: 1000,
      timeout_ms_source: 'estimated',
      max_chars: 20,
      max_chars_source: 'estimated',
      capabilities: {
        requires_reference_audio: true,
        reference_clip_seconds: null,
        streaming: false,
        output_sample_rate: 16000,
        supports_finetune: false,
      },
      maps: {},
      payload_keys: [],
      params: { load_time: [], call_time: [], schema: {} },
      call: {
        kind: 'cli',
        argv: ['{engine_python}', '-m', 'wobble.cli', 'synth'],
        bind: { text: '--text', output_path: '--output' },
        returns: 'file',
      },
    }, null, 2))
    const engine = resolveEngineProfile(id, {}, { enginesDir: dir, localRoot: dir })
    const manifest = requireEngine(id, { enginesDir: dir })
    const w = createSynthesisService.platformWarningsOf(engine, {}, manifest)
    assert.ok(w.some((x) => /参考音频/.test(x)), `缺参考音频去处的警告：${w.join(' | ')}`)
    assert.ok(w.some((x) => /call\.seed/.test(x)), `缺 call.seed 的警告：${w.join(' | ')}`)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ② generateService 把警告与窗口带进结果

test('⭐ 合成结果与 meta 都带 platform_warnings（名片声明需要参考音频而没给去处时）', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-transp-'))
  const refPath = path.join(root, 'ref.wav')
  fs.writeFileSync(refPath, makeWav())

  const ENGINE_ID = 'wobble-transparency'
  const ctx = {
    fs, path,
    switchModels: async () => {},
    generateOneSegment: async () => makeWav(8000),
    toPcm16Wav,
    computeSegmentBounds: () => ({ bounds: [] }),
    wavDurationSec: () => 5,
    concatWavFiles: async (files, out) => { fs.writeFileSync(out, Buffer.concat(files.map((f) => fs.readFileSync(f)))); return { method: 'node' } },
    splitJapaneseText: (text, opts) => [text],
    loadVoices: () => ({ v1: { language: 'zh' } }),
    isBaseVoice: () => false,
    baseVoiceReg: () => ({ language: 'zh' }),
    resolveReference: () => ({ reference_audio: refPath, reference_text: '' }),
    buildTtsPayload: () => ({}),
    newGenId: () => 'GENID-TR',
    normSource: (s) => (s ? String(s) : 'generate'),
    genAssetDir: (genId) => path.join(root, genId),
    genBaseName: (p) => (p && typeof p === 'string' ? p.replace(/\\/g, '/').split('/').pop() : ''),
    writeGenMeta: (genId, meta) => { fs.writeFileSync(path.join(root, genId + '.meta.json'), JSON.stringify(meta)) },
    resolveSeed: () => 123456,
    clientError: (err, fallback) => String((err && err.message) || fallback),
    withGenerationLock: (fn) => fn(),
    engineSupervisor: null,
    // 画像用 resolveEngineProfile 的真实形状：要不要参考音频在顶层，没有 capabilities 段。
    resolveEngineProfile: () => ({
      id: ENGINE_ID,
      label: 'Wobble',
      requires_reference_audio: true,
      reference_clip_seconds: null,
      runtime: { python: 'venv' },
      weight_slots: [],
      transport: 'http',
      dir: path.join(root, 'engines', ENGINE_ID),
      base_url: 'http://127.0.0.1:1',
    }),
    requireEngine: () => ({ id: ENGINE_ID, call: UNBOUND_REF_CALL }),
  }
  const { generateService } = createSynthesisService(ctx)
  const res = await generateService({ body: { voice: 'v1', text: '你好', engine_id: ENGINE_ID, ref_audio: refPath } })

  assert.ok(Array.isArray(res.platform_warnings), '结果要带 platform_warnings')
  assert.ok(res.platform_warnings.some((w) => /参考音频/.test(w)), `警告要点名参考音频：${res.platform_warnings.join(' | ')}`)
  // meta 也带：事后审计的入口
  const meta = JSON.parse(fs.readFileSync(path.join(root, 'GENID-TR.meta.json'), 'utf8'))
  assert.ok(Array.isArray(meta.platform_warnings) && meta.platform_warnings.length > 0,
    'meta 要带上同样的警告（事后审计）')
})
