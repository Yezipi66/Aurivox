'use strict'
// 适配器源码收纳：文件名、内容与落点边界；已有源码不静默覆盖。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { parseAdapterName, writeAdapterSource } = require('../core/adapterSource')

function tempRoot () {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-adapter-source-'))
}

test('只接受可直接导入的 .py 模块名', () => {
  assert.deepStrictEqual(parseAdapterName('engine_adapter.py'),
    { ok: true, fileName: 'engine_adapter.py' })
  for (const name of ['../adapter.py', 'a/b.py', 'adapter.py.txt', '1adapter.py', 'a-b.py', '']) {
    assert.equal(parseAdapterName(name).ok, false, `不该接受：${name}`)
  }
})

test('预演只给计划，不建目录', () => {
  const root = tempRoot()
  try {
    const r = writeAdapterSource({ id: 'local-tts', fileName: 'engine_adapter.py',
      content: 'class Adapter:\n    pass\n' }, { root })
    assert.equal(r.ok, true)
    assert.equal(r.executed, false)
    assert.deepStrictEqual(r.steps.map((s) => s.kind), ['mkdir', 'write-adapter'])
    assert.equal(fs.existsSync(path.join(root, 'engines', 'local-tts')), false)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('执行后写入源码，重复写入同一内容不覆盖', () => {
  const root = tempRoot()
  try {
    const input = { id: 'local-tts', fileName: 'engine_adapter.py',
      content: 'class Adapter:\n    pass\n', execute: true }
    const first = writeAdapterSource(input, { root })
    assert.equal(first.ok, true)
    const file = path.join(root, 'engines', 'local-tts', 'engine_adapter.py')
    assert.equal(fs.readFileSync(file, 'utf8'), input.content)

    const again = writeAdapterSource(input, { root })
    assert.equal(again.ok, true)
    assert.equal(again.state, 'reused')
    assert.deepStrictEqual(again.steps, [])
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('已有不同源码时不覆盖', () => {
  const root = tempRoot()
  try {
    const dir = path.join(root, 'engines', 'local-tts')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'engine_adapter.py'), 'old = True\n', 'utf8')
    const r = writeAdapterSource({ id: 'local-tts', fileName: 'engine_adapter.py',
      content: 'new = True\n', execute: true }, { root })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'ADAPTER_EXISTS')
    assert.equal(fs.readFileSync(path.join(dir, 'engine_adapter.py'), 'utf8'), 'old = True\n')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('空源码、二进制内容与非法目录名被拒绝', () => {
  const root = tempRoot()
  try {
    const base = { fileName: 'engine_adapter.py', execute: true }
    assert.equal(writeAdapterSource({ ...base, id: 'local-tts', content: '   ' }, { root }).ok, false)
    assert.equal(writeAdapterSource({ ...base, id: 'local-tts', content: 'x\0y' }, { root }).ok, false)
    for (const id of ['', '../escape', 'a/b', '.hidden', '_TEMPLATE']) {
      assert.equal(writeAdapterSource({ ...base, id, content: 'x = 1\n' }, { root }).ok, false)
    }
    assert.equal(fs.existsSync(path.join(root, 'engines', 'escape')), false)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
