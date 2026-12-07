'use strict'
// 第 3 步「下载后处理」端点：GET 读声明与建议，POST 写回名片（过名片解析器）。
// 建议来自 postScan 的上游脚本扫描，只是预填；名片声明是唯一事实源。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { handleDeclaredPost } = require('../core/wizardbridge')

function plant (manifestExtra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-postact-'))
  const dir = path.join(root, 'engines', 'demo')
  fs.mkdirSync(dir, { recursive: true })
  const manifest = { id: 'demo', models: { required: [] }, ...manifestExtra }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest))
  return { root, dir, manifest, manifestPath: path.join(dir, 'manifest.json') }
}

function mockRes () {
  const res = { code: null, body: null,
    writeHead (c) { this.code = c },
    end (b) { this.body = JSON.parse(b) } }
  return res
}

// readBody 只认 req 的 data / end 两个事件；同步发完，handleDeclaredPost 返回时响应已写。
function post (body) {
  const chunks = [JSON.stringify(body)]
  const req = {
    method: 'POST',
    url: '/wizard/declared-post',
    on (ev, cb) {
      if (ev === 'data') { for (const c of chunks) cb(c) }
      if (ev === 'end') cb()
    },
  }
  const res = mockRes()
  const handled = handleDeclaredPost(req, res)
  return { handled, res }
}

function get (url) {
  const req = { method: 'GET', url }
  const res = mockRes()
  const handled = handleDeclaredPost(req, res)
  return { handled, res }
}

test('GET 返回当前声明与脚本建议；sh 与 ps1 的同一解压去重', () => {
  const { root, dir } = plant()
  fs.writeFileSync(path.join(dir, 'install.sh'), 'unzip -q -o a.zip -d out\n')
  fs.writeFileSync(path.join(dir, 'install.ps1'), 'Invoke-Unzip "a.zip" "out"\n')
  const { handled, res } = get(`/wizard/declared-post?id=demo&root=${encodeURIComponent(root)}`)
  assert.strictEqual(handled, true)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.ok, true)
  assert.strictEqual(res.body.declared, null)
  assert.deepStrictEqual(res.body.suggestions.extract, [{ archive: 'a.zip', to: 'out' }])
})

test('POST 合法声明写回名片；GET 再读能拿到', () => {
  const { root, manifestPath } = plant()
  const r = post({ id: 'demo', root, post: {
    extract: [{ archive: 'G2PWModel.zip', to: 'GPT_SoVITS/text' }],
    mkdir: ['GPT_SoVITS/pretrained_models/fast_langdetect'],
  } })
  assert.strictEqual(r.res.code, 200)
  const man = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  assert.deepStrictEqual(man.models.post_download, {
    extract: [{ archive: 'G2PWModel.zip', to: 'GPT_SoVITS/text' }],
    mkdir: ['GPT_SoVITS/pretrained_models/fast_langdetect'],
  })
  const { res } = get(`/wizard/declared-post?id=demo&root=${encodeURIComponent(root)}`)
  assert.deepStrictEqual(res.body.declared.mkdir, ['GPT_SoVITS/pretrained_models/fast_langdetect'])
})

test('POST 越界路径被名片解析器拒掉，名片不落盘', () => {
  const { root, manifestPath, manifest } = plant()
  const r = post({ id: 'demo', root, post: { mkdir: ['../outside'] } })
  assert.strictEqual(r.res.code, 400)
  assert.strictEqual(r.res.body.ok, false)
  const man = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  assert.deepStrictEqual(man, manifest)
})

test('POST null 清空声明；缺 id 如实报', () => {
  const { root, manifestPath } = plant({ models: { required: [], post_download: { command: ['python'] } } })
  const r = post({ id: 'demo', root, post: null })
  assert.strictEqual(r.res.code, 200)
  const man = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  assert.strictEqual(man.models.post_download, undefined)
  const noId = post({ post: null })
  assert.strictEqual(noId.res.code, 400)
})
