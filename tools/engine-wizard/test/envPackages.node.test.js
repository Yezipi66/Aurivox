'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { listEnvironmentPackages } = require('../core/envPackages')

test('envPackages: 没有引擎环境时返回 NO_ENV，不去启动解释器', async () => {
  const r = await listEnvironmentPackages('D:/__aurivox_no_such_root__', 'missing-engine')
  assert.equal(r.ok, false)
  assert.equal(r.code, 'NO_ENV')
})
