'use strict'
// 第 3 步「下载后处理」端点：GET 读声明与建议，POST 把声明暂存到向导记录
// （engines/<id>/wizard.json），不直接写名片；落盘经第 4 步重扫并入草稿后由 /wizard/save 负责。
// 建议来自 postScan 的上游脚本扫描，只是预填；名片声明仍是唯一事实源。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { handleDeclaredPost, handleDownloadDir } = require('../core/wizardbridge')

function plant (manifestExtra = {}, withManifest = true) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-postact-'))
  const dir = path.join(root, 'engines', 'demo')
  fs.mkdirSync(dir, { recursive: true })
  let manifest = null
  if (withManifest) {
    manifest = { id: 'demo', models: { required: [] }, ...manifestExtra }
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest))
  }
  return { root, dir, manifest, manifestPath: path.join(dir, 'manifest.json') }
}

function mockRes () {
  const res = { code: null, body: null,
    writeHead (c) { this.code = c },
    end (b) { this.body = JSON.parse(b) } }
  return res
}

// readBody 只认 req 的 data / end 两个事件；同步发完，handler 返回时响应已写好。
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

test('POST 有名片：声明进向导记录，manifest 一字不动；GET 读回记录值', () => {
  const { root, manifestPath } = plant()
  const before = fs.readFileSync(manifestPath, 'utf8')
  const declared = {
    extract: [{ archive: 'G2PWModel.zip', to: 'GPT_SoVITS/text' }],
    mkdir: ['GPT_SoVITS/pretrained_models/fast_langdetect'],
  }
  const r = post({ id: 'demo', root, post: declared })
  assert.strictEqual(r.res.code, 200)
  assert.strictEqual(r.res.body.ok, true)
  assert.strictEqual(r.res.body.manifestPresent, true)
  assert.strictEqual(fs.readFileSync(manifestPath, 'utf8'), before)
  const rec = JSON.parse(fs.readFileSync(path.join(root, 'engines', 'demo', 'wizard.json'), 'utf8'))
  assert.deepStrictEqual(rec.post_download, declared)
  const { res } = get(`/wizard/declared-post?id=demo&root=${encodeURIComponent(root)}`)
  assert.deepStrictEqual(res.body.declared, declared)
})

test('POST 无名片：什么也不写，响应标明 manifestPresent=false', () => {
  const { root, dir, manifestPath } = plant({}, false)
  const r = post({ id: 'demo', root, post: { mkdir: ['out'] } })
  assert.strictEqual(r.res.code, 200)
  assert.strictEqual(r.res.body.ok, true)
  assert.strictEqual(r.res.body.manifestPresent, false)
  assert.strictEqual(fs.existsSync(manifestPath), false)
  assert.strictEqual(fs.existsSync(path.join(dir, 'wizard.json')), false)
})

test('POST 越界路径被名片解析器拒掉，名片与向导记录都不落盘', () => {
  const { root, manifestPath, manifest, dir } = plant()
  const r = post({ id: 'demo', root, post: { mkdir: ['../outside'] } })
  assert.strictEqual(r.res.code, 400)
  assert.strictEqual(r.res.body.ok, false)
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(manifestPath, 'utf8')), manifest)
  assert.strictEqual(fs.existsSync(path.join(dir, 'wizard.json')), false)
})

test('POST null 清向导记录里的声明，manifest 不动；GET 兜底回名片值', () => {
  const { root, manifestPath, manifest } = plant({ models: { required: [], post_download: { command: ['python'] } } })
  const r = post({ id: 'demo', root, post: null })
  assert.strictEqual(r.res.code, 200)
  const rec = JSON.parse(fs.readFileSync(path.join(root, 'engines', 'demo', 'wizard.json'), 'utf8'))
  assert.strictEqual(rec.post_download, undefined)
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(manifestPath, 'utf8')), manifest)
  const { res } = get(`/wizard/declared-post?id=demo&root=${encodeURIComponent(root)}`)
  assert.deepStrictEqual(res.body.declared, { command: ['python'] })
})

test('向导记录里 downloadDir 与 post_download 并存：两边写入口互不抹掉', () => {
  const { root, dir } = plant()
  post({ id: 'demo', root, post: { mkdir: ['out'] } })
  const req = {
    method: 'POST',
    url: '/wizard/download-dir',
    on (ev, cb) {
      if (ev === 'data') cb(JSON.stringify({ id: 'demo', dir: 'checkpoints', root }))
      if (ev === 'end') cb()
    },
  }
  const res = mockRes()
  assert.strictEqual(handleDownloadDir(req, res), true)
  assert.strictEqual(res.code, 200)
  const rec = JSON.parse(fs.readFileSync(path.join(dir, 'wizard.json'), 'utf8'))
  assert.strictEqual(rec.downloadDir, 'engines/demo/checkpoints')
  assert.deepStrictEqual(rec.post_download, { mkdir: ['out'] })
  post({ id: 'demo', root, post: { mkdir: ['out2'] } })
  const rec2 = JSON.parse(fs.readFileSync(path.join(dir, 'wizard.json'), 'utf8'))
  assert.strictEqual(rec2.downloadDir, 'engines/demo/checkpoints')
  assert.deepStrictEqual(rec2.post_download, { mkdir: ['out2'] })
})