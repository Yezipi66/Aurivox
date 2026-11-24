'use strict'
// 权重目录的一致性：第 3 步改的「存放位置」（下载记录）、第 4 步名片的
//   runtime.checkpoints（遗留）、约定兜底，必须是同一个答案的三个来源，按链序取值。
//
// 守的是「状态 → 行为」，不是实现：
//   ① 无记录、无声明 → 约定兜底 engines/<id>/checkpoints
//   ② 有记录（第 3 步改过）→ 记录值
//   ③ 记录盖过名片声明：改了下载位置不必改名片（名片不再承载落点）
//   ④ 名片声明（无记录）→ 名片值（存量名片的遗留兼容）
//   ⑤ 坏记录 → 拒绝并按链序回退，不崩、绝不把权重写到引擎目录之外
//   ⑥ 两种记法（手动记全局 / 自动记引擎内相对）读取还原一致
//
// 为什么守这些：这一处算错，症状是「第 3 步说下好了、第 5 步说目录不存在」，
//   或者权重被写到 engines/<id>/ 之外（资产事故）。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { weightsLocationFor } = require('../core/checkpointsPath.js')

function mkdtempRoot () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-wdir-'))
  fs.mkdirSync(path.join(dir, 'engines'), { recursive: true })
  return dir
}

function writeRecord (root, id, value) {
  const dir = path.join(root, 'engines', id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'wizard.json'), JSON.stringify({ downloadDir: value }))
}

const loc = (...args) => weightsLocationFor(...args).path

// ① 无记录、无声明 → 约定兜底
test('没有名片也没有下载记录时，权重目录是约定兜底 checkpoints', () => {
  const root = mkdtempRoot()
  assert.equal(loc(root, 'demo', null), 'engines/demo/checkpoints')
})

// ② 有记录 → 记录值（第 3 步改过存放位置）
test('第 3 步改过存放位置后，权重目录跟随下载记录', () => {
  const root = mkdtempRoot()
  writeRecord(root, 'demo', 'weights/s2')
  assert.equal(loc(root, 'demo', null), 'engines/demo/weights/s2')
})

// ③ 记录盖过名片声明：改了下载位置不必改名片
test('下载记录与名片声明同时存在时，以记录为准', () => {
  const root = mkdtempRoot()
  writeRecord(root, 'demo', 'weights/s2')
  const manifest = { id: 'demo', runtime: { checkpoints: 'cp/from-card' } }
  assert.equal(loc(root, 'demo', manifest), 'engines/demo/weights/s2')
})

// ④ 名片声明（无记录）→ 名片值：存量名片的遗留兼容（gpt-sovits 这类永不搬迁的落点）
test('没有下载记录时，名片声明的 runtime.checkpoints 仍然生效', () => {
  const root = mkdtempRoot()
  const manifest = { id: 'demo', runtime: { checkpoints: 'cp/from-card' } }
  assert.equal(loc(root, 'demo', manifest), 'cp/from-card')
})

// ⑤a 坏记录：不崩，回退链序下一环
test('记录文件是坏 JSON 时回退约定兜底，不抛错', () => {
  const root = mkdtempRoot()
  const dir = path.join(root, 'engines', 'demo')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'wizard.json'), '{ not json')
  assert.equal(loc(root, 'demo', null), 'engines/demo/checkpoints')
})

// ⑤b 非法记录：绝对路径 / 向外 / 当前目录 → 拒绝，按链序回退
test('记录的 downloadDir 向外或绝对时拒绝，回退链序下一环', () => {
  const root = mkdtempRoot()
  const manifest = { id: 'demo', runtime: { checkpoints: 'cp/from-card' } }
  for (const bad of ['../escape', '/abs/path', '.', '..']) {
    writeRecord(root, 'demo', bad)
    assert.equal(loc(root, 'demo', null), 'engines/demo/checkpoints', `应拒绝 ${bad}`)
    // 名片声明在：坏记录跳过之后落到名片，而不是兜底目录。
    assert.equal(loc(root, 'demo', manifest), 'cp/from-card', `坏记录 ${bad} 应跳到名片`)
  }
})

// ⑤c 空值记录 → 视为没有，按链序回退
test('记录 downloadDir 为空时视为未设置', () => {
  const root = mkdtempRoot()
  writeRecord(root, 'demo', '')
  assert.equal(loc(root, 'demo', null), 'engines/demo/checkpoints')
})

// ⑥ 两种记法：手动改记全局（项目根相对），自动写盘记相对（引擎内），读取都要还原
test('手动记全局、自动记相对，读取结果一致', () => {
  const root = mkdtempRoot()
  writeRecord(root, 'demo', 'engines/demo/weights/s2')
  assert.equal(loc(root, 'demo', null), 'engines/demo/weights/s2')
  writeRecord(root, 'demo', 'weights/s2')
  assert.equal(loc(root, 'demo', null), 'engines/demo/weights/s2')
})
