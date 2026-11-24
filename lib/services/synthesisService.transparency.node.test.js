'use strict'
// 透明回带的两块拼图：
//   ① platformWarningsOf：平台自知的警告（不是校验结果，声音对不对平台不判）；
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

// —— ① 纯函数：平台自知的警告 ——

test('声明了需要参考音频而没带 ⇒ 一条自知警告', () => {
  const w = createSynthesisService.platformWarningsOf(
    { capabilities: { requires_reference_audio: true }, call: { seed: 'none' }, runtime: { python: 'venv' } },
    { reference_audio: '' })
  assert.equal(w.length, 1)
  assert.match(w[0], /参考音频/)
})

test('call.seed 未声明 ⇒ 一条自知警告（宿主按 none 处理）', () => {
  const w = createSynthesisService.platformWarningsOf(
    { capabilities: {}, call: {}, runtime: { python: 'venv' } },
    { reference_audio: '/r/ref.wav' })
  assert.equal(w.length, 1)
  assert.match(w[0], /call\.seed/)
})

test('都声明了 ⇒ 没有警告，数组为空（不编造）', () => {
  const w = createSynthesisService.platformWarningsOf(
    { capabilities: { requires_reference_audio: false }, call: { seed: 'none' }, runtime: { python: 'venv' } },
    { reference_audio: '/r/ref.wav' })
  assert.deepEqual(w, [])
})

// —— ② generateService 把警告与窗口带进结果 ——

test('⭐ 合成结果与 meta 都带 platform_warnings（声明了参考音频而未携带时）', async () => {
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
    resolveReference: () => ({ reference_audio: '', reference_text: '' }),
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
    resolveEngineProfile: () => ({
      id: ENGINE_ID,
      capabilities: { requires_reference_audio: true },
      call: {},
      runtime: { python: 'venv' },
      weight_slots: [],
      transport: 'http',
      dir: path.join(root, 'engines', ENGINE_ID),
      base_url: 'http://127.0.0.1:1',
    }),
  }
  const { generateService } = createSynthesisService(ctx)
  const res = await generateService({ body: { voice: 'v1', text: '你好', engine_id: ENGINE_ID, reference_audio: '' } })

  assert.ok(Array.isArray(res.platform_warnings), '结果要带 platform_warnings')
  assert.ok(res.platform_warnings.some((w) => /参考音频/.test(w)), `警告要点名参考音频：${res.platform_warnings.join(' | ')}`)
  // meta 也带：事后审计的入口
  const meta = JSON.parse(fs.readFileSync(path.join(root, 'GENID-TR.meta.json'), 'utf8'))
  assert.ok(Array.isArray(meta.platform_warnings) && meta.platform_warnings.length > 0,
    'meta 要带上同样的警告（事后审计）')
})
