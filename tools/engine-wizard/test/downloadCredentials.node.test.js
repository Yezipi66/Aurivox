'use strict'
// 下载凭据：双平台令牌（HF / 魔搭）平台统一管理。
//
// 守四件事：
//   ① 分文件存储：modelscope 与 hf 互不覆盖，各自的读写清除独立。
//   ② 校验同一条：空、带空白、过长都拒；原因里不带令牌本身。
//   ③ downloadEnv：只含非空项，令牌只走子进程 env（不进 argv / 名片 / 响应体）。
//   ④ 端点只回 { ok, configured }：令牌本身永远不出进程。

const { test, before, after } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-dl-cred-')))
fs.writeFileSync(path.join(ROOT, 'server.js'), '')
process.env.WIZARD_PROJECT_ROOT = ROOT

const hfToken = require('../core/hfToken')
const wb = require('../core/wizardbridge.js')

function listen (handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler)
    server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` }))
  })
}

test('分文件存储：modelscope 与 hf 互不覆盖', () => {
  assert.strictEqual(hfToken.writeKind('modelscope', 'ms_token_for_tests').ok, true)
  assert.strictEqual(hfToken.writeKind('hf', 'hf_token_for_tests').ok, true)
  assert.strictEqual(hfToken.readKind('modelscope'), 'ms_token_for_tests')
  assert.strictEqual(hfToken.readKind('hf'), 'hf_token_for_tests')
  // 旧签名（HF 专用）仍然可用
  assert.strictEqual(hfToken.readToken(), 'hf_token_for_tests')
  hfToken.clearKind('modelscope')
  assert.strictEqual(hfToken.readKind('modelscope'), null)
  assert.strictEqual(hfToken.readKind('hf'), 'hf_token_for_tests',
    '清魔搭不许把 HF 的令牌一起清掉')
})

test('校验同一条：空 / 带空白 / 过长都拒，原因里不带令牌', () => {
  for (const bad of ['   ', 'a b c', 'x'.repeat(600)]) {
    const r = hfToken.writeKind('modelscope', bad)
    assert.strictEqual(r.ok, false, `应拒绝 ${JSON.stringify(bad.slice(0, 10))}`)
    const frag = String(bad).trim().slice(0, 6)
    if (frag) assert.ok(!JSON.stringify(r).includes(frag),
      '拒绝原因里不许回显令牌片段')
  }
})

test('downloadEnv：只含非空项；两个平台都有时三个名字齐', () => {
  hfToken.clearKind('hf'); hfToken.clearKind('modelscope')
  assert.deepStrictEqual(hfToken.downloadEnv(), {}, '都没配置 ⇒ 空 env，不许塞空串')
  hfToken.writeKind('hf', 'hf_x')
  assert.deepStrictEqual(hfToken.downloadEnv(), { HF_TOKEN: 'hf_x', HUGGING_FACE_HUB_TOKEN: 'hf_x' })
  hfToken.writeKind('modelscope', 'ms_x')
  const env = hfToken.downloadEnv()
  assert.strictEqual(env.MODELSCOPE_API_TOKEN, 'ms_x')
  assert.strictEqual(env.HF_TOKEN, 'hf_x')
  assert.strictEqual(env.HUGGING_FACE_HUB_TOKEN, 'hf_x')
})

test('端点：POST /wizard/modelscope-token 保存，GET 只说配置了没有', async () => {
  const { base, server } = await listen((req, res) => {
    if (wb.handleModelscopeToken(req, res)) return
    res.writeHead(404); res.end()
  })
  try {
    const post = await fetch(`${base}/wizard/modelscope-token`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'ms_token_for_tests' }),
    })
    const pj = await post.json()
    assert.strictEqual(pj.ok, true)
    assert.strictEqual(pj.configured, true)
    assert.ok(!JSON.stringify(pj).includes('ms_token_for_tests'), '响应里不许出现令牌本身')

    const get = await fetch(`${base}/wizard/modelscope-token`)
    const gj = await get.json()
    assert.strictEqual(gj.configured, true)
    assert.ok(!JSON.stringify(gj).includes('ms_token_for_tests'))

    const del = await fetch(`${base}/wizard/modelscope-token`, { method: 'DELETE' })
    const dj = await del.json()
    assert.strictEqual(dj.configured, false)
  } finally {
    server.close()
  }
})
