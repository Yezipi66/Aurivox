'use strict'

// call.text_prefix：声明式文本前缀，三处口径要一致。
//   profile 解析（写什么才算数）→ payload 组装（平台拼请求体时拼到文本开头）
//   → hostProfile 白名单（/wizard/save 收得下这个键，宿主 profile_json 才带得上它）。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const FAKE_ENGINES = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-prefix-'))
process.env.ENGINES_DIR = FAKE_ENGINES

const { resolveEngineProfile } = require('./profile')
const { assembleEnginePayload } = require('./payload')

let seq = 0
function plant (call) {
  const id = `pfx${++seq}`
  const manifest = {
    id,
    label: id,
    contract_version: 2,
    default_base_url: 'http://127.0.0.1:9999',
    timeout_ms: 300000,
    timeout_ms_source: 'measured',
    max_chars: 30,
    max_chars_source: 'measured',
    capabilities: {
      requires_reference_audio: false,
      reference_clip_seconds: null,
      streaming: false,
      output_sample_rate: 22050,
      supports_finetune: false,
    },
    runtime: { python: 'engines/x/.venv', entry: '../../lib/engines/host.py' },
  }
  if (call !== undefined) manifest.call = call
  fs.mkdirSync(path.join(FAKE_ENGINES, id), { recursive: true })
  fs.writeFileSync(path.join(FAKE_ENGINES, id, 'manifest.json'), JSON.stringify(manifest, null, 2))
  return id
}

test('名片声明 call.text_prefix ⇒ profile 带出 text_prefix', () => {
  const p = resolveEngineProfile(plant({ text_prefix: '<|endofprompt|>' }), {})
  assert.equal(p.text_prefix, '<|endofprompt|>')
})

test('没声明或留空 ⇒ text_prefix 是 null，不是 undefined', () => {
  const p1 = resolveEngineProfile(plant(), {})
  assert.equal(p1.text_prefix, null)
  const p2 = resolveEngineProfile(plant({ text_prefix: '   ' }), {})
  assert.equal(p2.text_prefix, null, '纯空白等于没写')
  const p3 = resolveEngineProfile(plant({ text_prefix: null }), {})
  assert.equal(p3.text_prefix, null)
})

test('call.text_prefix 写了非字符串 ⇒ 当场抛，类型写错不许静默', () => {
  assert.throws(() => resolveEngineProfile(plant({ text_prefix: 123 }), {}), (e) => {
    assert.equal(e.code, 'ENGINE_MANIFEST_INVALID_VALUE')
    assert.match(e.message, /call\.text_prefix/)
    return true
  })
})

function bareProfile (textPrefix) {
  return { maps: { text: 'tts_text' }, text_prefix: textPrefix }
}

test('拼请求：声明了前缀 ⇒ 拼到文本开头', () => {
  const payload = assembleEnginePayload({
    profile: bareProfile('<|endofprompt|>'),
    canonical: { text: '你好' },
  })
  assert.equal(payload.tts_text, '<|endofprompt|>你好')
})

test('拼请求：已带前缀的文本不重复拼；没声明则原样', () => {
  const p = assembleEnginePayload({
    profile: bareProfile('<|endofprompt|>'),
    canonical: { text: '<|endofprompt|>你好' },
  })
  assert.equal(p.tts_text, '<|endofprompt|>你好')
  const q = assembleEnginePayload({
    profile: bareProfile(null),
    canonical: { text: '你好' },
  })
  assert.equal(q.tts_text, '你好')
})

test('hostProfile 白名单：python 与 cli 两种 kind 都收 call.text_prefix', () => {
  const hp = require('./hostProfile')
  const keys = hp.CALL_KEYS_BY_KIND || null
  if (keys) {
    for (const kind of ['python', 'cli']) {
      assert.ok(keys[kind].includes('text_prefix'), `${kind} 的白名单要有 text_prefix`)
    }
    return
  }
  // 没导出就看源码：两种 kind 的清单里都必须出现这个键。
  const src = fs.readFileSync(path.join(__dirname, 'hostProfile.js'), 'utf8')
  assert.ok(/'text_prefix'/.test(src), 'hostProfile.js 的 CALL_KEYS_BY_KIND 要有 text_prefix')
})
