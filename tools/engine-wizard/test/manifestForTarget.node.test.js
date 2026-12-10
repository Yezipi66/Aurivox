'use strict'
// 第 4 步默认带上前三步那台引擎：名片还没有 id 时用全局目标（wz.id）补身份。
//   名片已有 id 不动：那是人在第 4 步选过的，或从盘上读进来的。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const editor = path.join(__dirname, '..', 'editor')
const load = () => import(pathToFileURL(path.join(editor, 'manifestAutoFill.js')).href)

test('名片没有 id ⇒ 用目标引擎补身份', async () => {
  const { manifestForTarget } = await load()
  for (const blank of [null, undefined, {}, { contract_version: 4 }]) {
    const m = manifestForTarget(blank, 'KittenTTS')
    assert.strictEqual(m.id, 'KittenTTS', `${JSON.stringify(blank)} 没补上 id`)
    assert.strictEqual(m.label, 'KittenTTS')
  }
})

test('名片已有 id ⇒ 原样返回，不替人换引擎', async () => {
  const { manifestForTarget } = await load()
  const cur = { id: 'piper', label: 'Piper', runtime: { python: 'engines/piper/.venv' } }
  assert.strictEqual(manifestForTarget(cur, 'KittenTTS'), cur)
})

test('没有目标引擎 ⇒ 原样返回', async () => {
  const { manifestForTarget } = await load()
  assert.strictEqual(manifestForTarget(null, ''), null)
  const cur = {}
  assert.strictEqual(manifestForTarget(cur, null), cur)
})

test('App 真的接上了：目标引擎一变就补名片身份', () => {
  const src = fs.readFileSync(path.join(editor, 'App.jsx'), 'utf8')
  assert.ok(/setManifest\(\(cur\) => manifestForTarget\(cur, wz\.id, spec\?\.contractVersion\)\)/.test(src),
    'App.jsx 没有用 manifestForTarget 给第 4 步带上目标引擎与平台契约版本')
})

test('契约版本用平台下发的那份，不写死；已有版本不覆盖', async () => {
  const { CONTRACT_VERSION } = require(path.join(__dirname, '..', '..', '..', 'lib/engines/contract'))
  const { manifestForTarget, manifestForEngineSwitch } = await load()
  assert.strictEqual(manifestForEngineSwitch({}, 'x', 'x', CONTRACT_VERSION).contract_version,
    CONTRACT_VERSION)
  assert.strictEqual(manifestForTarget({}, 'x', CONTRACT_VERSION).contract_version,
    CONTRACT_VERSION)

  // spec 异步到达，名片此时已经有 id：只补空缺。
  const withId = { id: 'piper', label: 'Piper' }
  const stamped = manifestForTarget(withId, 'x', CONTRACT_VERSION)
  assert.notStrictEqual(stamped, withId)
  assert.strictEqual(stamped.contract_version, CONTRACT_VERSION)

  const written = { id: 'piper', contract_version: 2 }
  assert.strictEqual(manifestForTarget(written, 'x', CONTRACT_VERSION), written,
    '人写的或盘上读来的契约版本不该被平台默认值盖掉')
})
