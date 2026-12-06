'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { requireEngine } = require('./registry')

// 名片在盘上是三节结构，按读盘投影后的扁平视图取键：直接读 manifest.json 的顶层 runtime
//   只在旧扁平格式下成立。
test('runtime: GPT-SoVITS is not preloaded on Aurivox startup', () => {
  const manifest = requireEngine('gpt-sovits')
  assert.equal(manifest.runtime.preload, false)
})
