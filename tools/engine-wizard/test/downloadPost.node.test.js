'use strict'

// 下载条目声明式后处理的测试：声明归一、zip 与 tar.gz 真解压、目标目录非空校验、
//   缺包与不支持格式的报错、mkdir、renameIntoPlace 钩子的 basename 匹配。
//   真解压用本机工具造样本（Compress-Archive / tar），不引入新依赖。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const {
  safeRelative, normalizeDeclaredPost, findArchiveFile,
  extractArchive, runMkdir, applyPostAfterRename,
} = require('../core/downloadPost.js')

function tempRoot () {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wz-post-'))
  fs.mkdirSync(path.join(root, 'engines', 'e1'), { recursive: true })
  fs.mkdirSync(path.join(root, 'engines', 'e1', 'checkpoints'), { recursive: true })
  return root
}

function plantManifest (root, post) {
  const dir = path.join(root, 'engines', 'e1')
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    registration: { id: 'e1', runtime: { checkpoints: 'engines/e1/checkpoints' } },
    models: { post_download: post },
  }), 'utf8')
}

function zipDir (srcDir, zipPath) {
  if (process.platform === 'win32') {
    const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      `Compress-Archive -Path (Join-Path '${srcDir.replace(/'/g, "''")}' '*') -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`],
      { windowsHide: true, encoding: 'utf8' })
    assert.strictEqual(r.status, 0, `Compress-Archive failed: ${r.stderr}`)
    return
  }
  // 非 Windows 没有 powershell：用 zip 压（ubuntu runner 自带），条目同样落在包根。
  const r = spawnSync('zip', ['-r', zipPath, '.'], { cwd: srcDir, encoding: 'utf8' })
  assert.strictEqual(r.status, 0, `zip failed: ${r.stderr}`)
}

let tarIsGNU = null
function tarDir (srcDir, tarPath) {
  const args = ['-czf', tarPath, '-C', srcDir, '.']
  // 夹具同样撞 GNU tar 的盘符坑：Git 的 GNU tar 要 --force-local，系统 bsdtar 不认它也不需要。
  if (process.platform === 'win32' && tarIsGNU === null) {
    const v = spawnSync('tar', ['--version'], { encoding: 'utf8' })
    tarIsGNU = v.status === 0 && /GNU tar/.test(String(v.stdout || ''))
  }
  if (process.platform === 'win32' && tarIsGNU) args.unshift('--force-local')
  const r = spawnSync('tar', args, { encoding: 'utf8' })
  assert.strictEqual(r.status, 0, `tar failed: ${r.stderr}`)
}

test('safeRelative — 只收引擎目录内的相对路径', () => {
  assert.strictEqual(safeRelative('GPT_SoVITS/text'), 'GPT_SoVITS/text')
  assert.strictEqual(safeRelative('a\\b'), 'a/b')
  assert.strictEqual(safeRelative('..'), '')
  assert.strictEqual(safeRelative('a/../b'), '')
  assert.strictEqual(safeRelative('C:/x'), '')
  assert.strictEqual(safeRelative('/abs'), '')
  assert.strictEqual(safeRelative(''), '')
})

test('normalizeDeclaredPost — 非法条目剔除、干净条目保留', () => {
  const r = normalizeDeclaredPost({ models: { post_download: {
    extract: [
      { archive: 'G2PWModel.zip', to: 'GPT_SoVITS/text' },
      { archive: '../evil.zip', to: 'out' },
      { archive: 'a.zip' },
    ],
    mkdir: ['GPT_SoVITS/pretrained_models/fast_langdetect', 'C:/bad'],
  } } })
  assert.deepStrictEqual(r.extract, [{ archive: 'G2PWModel.zip', to: 'GPT_SoVITS/text' }])
  assert.deepStrictEqual(r.mkdir, ['GPT_SoVITS/pretrained_models/fast_langdetect'])
  assert.deepStrictEqual(normalizeDeclaredPost(null), { extract: [], mkdir: [] })
})

test('findArchiveFile — 先找权重目录，再找引擎目录', () => {
  const root = tempRoot()
  try {
    fs.writeFileSync(path.join(root, 'engines', 'e1', 'checkpoints', 'a.zip'), 'z', 'utf8')
    assert.strictEqual(findArchiveFile(root, 'e1', 'a.zip'), path.join(root, 'engines', 'e1', 'checkpoints', 'a.zip'))
    fs.writeFileSync(path.join(root, 'engines', 'e1', 'b.zip'), 'z', 'utf8')
    assert.strictEqual(findArchiveFile(root, 'e1', 'b.zip'), path.join(root, 'engines', 'e1', 'b.zip'))
    assert.strictEqual(findArchiveFile(root, 'e1', 'missing.zip'), null)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('extractArchive — zip 解压到声明目录，产物目录存在且非空', () => {
  const root = tempRoot()
  try {
    const srcDir = path.join(root, 'src')
    const inner = path.join(srcDir, 'G2PWModel')
    fs.mkdirSync(inner, { recursive: true })
    fs.writeFileSync(path.join(inner, 'config.json'), '{}', 'utf8')
    const zipPath = path.join(root, 'engines', 'e1', 'checkpoints', 'G2PWModel.zip')
    zipDir(srcDir, zipPath)
    plantManifest(root, { extract: [{ archive: 'G2PWModel.zip', to: 'GPT_SoVITS/text' }] })
    const r = extractArchive({ root, id: 'e1', archive: 'G2PWModel.zip', to: 'GPT_SoVITS/text' })
    assert.strictEqual(r.ok, true, JSON.stringify(r))
    assert.ok(fs.existsSync(path.join(root, 'engines', 'e1', 'GPT_SoVITS', 'text', 'G2PWModel', 'config.json')))
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('extractArchive — tar.gz 用系统 tar 解压', () => {
  const root = tempRoot()
  try {
    const srcDir = path.join(root, 'src')
    const inner = path.join(srcDir, 'bundle')
    fs.mkdirSync(inner, { recursive: true })
    fs.writeFileSync(path.join(inner, 'weights.bin'), 'abc', 'utf8')
    const tarPath = path.join(root, 'engines', 'e1', 'checkpoints', 'bundle.tar.gz')
    tarDir(srcDir, tarPath)
    plantManifest(root, { extract: [{ archive: 'bundle.tar.gz', to: 'models' }] })
    const r = extractArchive({ root, id: 'e1', archive: 'bundle.tar.gz', to: 'models' })
    assert.strictEqual(r.ok, true, JSON.stringify(r))
    assert.ok(fs.existsSync(path.join(root, 'engines', 'e1', 'models', 'bundle', 'weights.bin')))
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('extractArchive — 压缩包不存在时报 EXTRACT_NO_SOURCE 且带目标信息', () => {
  const root = tempRoot()
  try {
    plantManifest(root, { extract: [{ archive: 'nope.zip', to: 'out' }] })
    const r = extractArchive({ root, id: 'e1', archive: 'nope.zip', to: 'out' })
    assert.strictEqual(r.ok, false)
    assert.strictEqual(r.code, 'EXTRACT_NO_SOURCE')
    assert.match(r.errorZh, /nope\.zip/)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('extractArchive — 不支持的格式报 EXTRACT_UNSUPPORTED', () => {
  const root = tempRoot()
  try {
    fs.writeFileSync(path.join(root, 'engines', 'e1', 'checkpoints', 'raw.rar'), 'x', 'utf8')
    const r = extractArchive({ root, id: 'e1', archive: 'raw.rar', to: 'out' })
    assert.strictEqual(r.ok, false)
    assert.strictEqual(r.code, 'EXTRACT_UNSUPPORTED')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('extractArchive — 空压缩包解压完目标目录仍为空，判 EXTRACT_VERIFY_FAILED', () => {
  const root = tempRoot()
  try {
    const srcDir = path.join(root, 'empty-src')
    fs.mkdirSync(srcDir, { recursive: true })
    const tarPath = path.join(root, 'engines', 'e1', 'checkpoints', 'empty.tar.gz')
    tarDir(srcDir, tarPath)
    plantManifest(root, { extract: [{ archive: 'empty.tar.gz', to: 'out' }] })
    const r = extractArchive({ root, id: 'e1', archive: 'empty.tar.gz', to: 'out' })
    assert.strictEqual(r.ok, false)
    assert.strictEqual(r.code, 'EXTRACT_VERIFY_FAILED')
    assert.match(r.errorZh, /out|空/)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('runMkdir — 建声明目录，已存在算成功', () => {
  const root = tempRoot()
  try {
    const rs = runMkdir(root, 'e1', ['GPT_SoVITS/pretrained_models/fast_langdetect'])
    assert.deepStrictEqual(rs, [{ dir: 'GPT_SoVITS/pretrained_models/fast_langdetect', ok: true }])
    assert.ok(fs.statSync(path.join(root, 'engines', 'e1', 'GPT_SoVITS', 'pretrained_models', 'fast_langdetect')).isDirectory())
    const again = runMkdir(root, 'e1', ['GPT_SoVITS/pretrained_models/fast_langdetect'])
    assert.strictEqual(again[0].ok, true)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('applyPostAfterRename — 按 basename 对上声明执行解压并建目录，失败不许静默', () => {
  const root = tempRoot()
  try {
    const srcDir = path.join(root, 'src')
    const inner = path.join(srcDir, 'G2PWModel')
    fs.mkdirSync(inner, { recursive: true })
    fs.writeFileSync(path.join(inner, 'character.dict'), 'd', 'utf8')
    const zipPath = path.join(root, 'engines', 'e1', 'checkpoints', 'G2PWModel.zip')
    zipDir(srcDir, zipPath)
    plantManifest(root, {
      extract: [{ archive: 'G2PWModel.zip', to: 'GPT_SoVITS/text' }],
      mkdir: ['GPT_SoVITS/pretrained_models/fast_langdetect'],
    })
    const ok = applyPostAfterRename(root, 'e1', 'G2PWModel.zip')
    assert.strictEqual(ok.ok, true, JSON.stringify(ok))
    assert.ok(fs.existsSync(path.join(root, 'engines', 'e1', 'GPT_SoVITS', 'text', 'G2PWModel', 'character.dict')))
    assert.ok(fs.existsSync(path.join(root, 'engines', 'e1', 'GPT_SoVITS', 'pretrained_models', 'fast_langdetect')))
    // 名字对不上就不动作：别的文件下载完不该触发解压。
    const untouched = path.join(root, 'engines', 'e1', 'GPT_SoVITS', 'text')
    fs.rmSync(untouched, { recursive: true, force: true })
    const skip = applyPostAfterRename(root, 'e1', 'other-file.zip')
    assert.strictEqual(skip.ok, true)
    assert.strictEqual(fs.existsSync(untouched), false)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('applyPostAfterRename — 声明的解压失败要原样带出错误码', () => {
  const root = tempRoot()
  try {
    plantManifest(root, { extract: [{ archive: 'missing.zip', to: 'out' }] })
    const r = applyPostAfterRename(root, 'e1', 'missing.zip')
    assert.strictEqual(r.ok, false)
    assert.strictEqual(r.code, 'EXTRACT_NO_SOURCE')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
