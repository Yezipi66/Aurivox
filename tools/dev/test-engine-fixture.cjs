'use strict'

// 测试用的引擎夹具：在盘上没有真实引擎时，把最小的名片与扫描约定放进 engines/gpt-sovits。
// 真实引擎目录存在时什么都不做，不覆盖本机安装数据。

const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..', '..')
const FIXTURE_DIR = path.join(ROOT, 'test', 'fixtures', 'engines', 'gpt-sovits')
const DEST_DIR = path.join(ROOT, 'engines', 'gpt-sovits')
const FILES = ['manifest.json', 'scan.json']

function ensure () {
  if (fs.existsSync(path.join(DEST_DIR, 'manifest.json'))) {
    return { installed: false, dir: DEST_DIR }
  }
  fs.mkdirSync(DEST_DIR, { recursive: true })
  for (const name of FILES) {
    fs.copyFileSync(path.join(FIXTURE_DIR, name), path.join(DEST_DIR, name))
  }
  return { installed: true, dir: DEST_DIR }
}

function cleanup (state) {
  if (!state || !state.installed) return
  for (const name of FILES) {
    try { fs.unlinkSync(path.join(DEST_DIR, name)) } catch (_) { /* 已被清走 */ }
  }
  try { fs.rmdirSync(DEST_DIR) } catch (_) { /* 目录非空或已不存在 */ }
}

if (require.main === module) {
  const state = ensure()
  console.log(state.installed ? `[fixture] 已准备 ${state.dir}` : `[fixture] 沿用已有引擎 ${state.dir}`)
}

module.exports = { ensure, cleanup, FIXTURE_DIR, DEST_DIR }
