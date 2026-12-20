'use strict'
// PyPI-only 来源：依赖声明的边界与第 1 步写盘产物。
// 这条路径不克隆仓库，只把一条可安装的声明写进引擎目录。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { parsePypiSpec, preparePypiSource } = require('../core/pypiSource')

function tempRoot () {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-pypi-source-'))
}

test('接受包名与版本约束，包名作为目录名默认值', () => {
  assert.deepStrictEqual(parsePypiSpec('edge-tts==6.1.19'),
    { ok: true, spec: 'edge-tts==6.1.19', packageName: 'edge-tts' })
  assert.equal(parsePypiSpec('edge-tts[extra]>=6,<7').packageName, 'edge-tts')
  assert.equal(parsePypiSpec('  edge-tts~=6.1  ').spec, 'edge-tts~=6.1')
})

test('拒绝链接、本地路径、pip 选项与多行声明', () => {
  for (const s of [
    'https://github.com/rany2/edge-tts',
    'git+https://github.com/rany2/edge-tts.git',
    './edge-tts',
    '-r requirements.txt',
    'edge-tts @ https://example.com/pkg.whl',
    'edge-tts==6.1.19\nrequests==2.0',
    '',
  ]) {
    assert.equal(parsePypiSpec(s).ok, false, `不该接受：${s}`)
  }
})

test('预演只给计划，不建目录', () => {
  const root = tempRoot()
  try {
    const r = preparePypiSource({ id: 'edge-tts', spec: 'edge-tts==6.1.19' }, { root })
    assert.equal(r.ok, true)
    assert.equal(r.executed, false)
    assert.deepStrictEqual(r.steps.map((s) => s.kind), ['mkdir', 'write-requirements'])
    assert.equal(fs.existsSync(path.join(root, 'engines', 'edge-tts')), false)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('执行后写入 requirements.txt，重复执行同一声明不覆盖', () => {
  const root = tempRoot()
  try {
    const first = preparePypiSource({ id: 'edge-tts', spec: 'edge-tts==6.1.19',
      execute: true }, { root })
    assert.equal(first.ok, true)
    assert.equal(first.state, 'created')
    const file = path.join(root, 'engines', 'edge-tts', 'requirements.txt')
    assert.equal(fs.readFileSync(file, 'utf8'), 'edge-tts==6.1.19\n')

    const again = preparePypiSource({ id: 'edge-tts', spec: 'edge-tts==6.1.19',
      execute: true }, { root })
    assert.equal(again.ok, true)
    assert.equal(again.state, 'reused')
    assert.deepStrictEqual(again.steps, [])
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('已有不同依赖清单时不覆盖', () => {
  const root = tempRoot()
  try {
    const dir = path.join(root, 'engines', 'edge-tts')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'requirements.txt'), 'requests==2.0\n', 'utf8')
    const r = preparePypiSource({ id: 'edge-tts', spec: 'edge-tts==6.1.19',
      execute: true }, { root })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'REQUIREMENTS_EXISTS')
    assert.equal(fs.readFileSync(path.join(dir, 'requirements.txt'), 'utf8'), 'requests==2.0\n')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('目录名非法或越界时拒绝写盘', () => {
  const root = tempRoot()
  try {
    for (const id of ['', '../escape', 'a/b', 'C:\\tmp\\x', '.hidden', '_TEMPLATE']) {
      const r = preparePypiSource({ id, spec: 'edge-tts==6.1.19', execute: true }, { root })
      assert.equal(r.ok, false, `不该接受目录名：${id}`)
    }
    assert.equal(fs.existsSync(path.join(root, 'engines', 'escape')), false)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
