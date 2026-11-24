'use strict'
// 引擎输出窗口：请求前记位点，响应后读增量。
//
// 守四件事：
//   ① 位点快照：文件不存在按 0，不抛。
//   ② 增量只含窗口内的字节：窗口外（合成之前的旧日志）一个字都不带。
//   ③ 两份日志都读，err 在前：警告与报错通常写在 stderr。
//   ④ 封顶保末尾：窗口超长时截前面的，报错与警告几乎总在最后；截了要如实标 truncated。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { logPathsOf, snapshot, readWindow } = require('./engineOutputWindow')

function tmpLogs () {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-win-'))
  const paths = logPathsOf(root, 'demo')
  fs.mkdirSync(path.dirname(paths.out), { recursive: true })
  return { root, paths }
}

test('位点快照：文件不存在按 0，不抛', () => {
  const { paths } = tmpLogs()
  const snap = snapshot(paths)
  assert.equal(snap.out, 0)
  assert.equal(snap.err, 0)
})

test('窗口只含增量：合成前的旧日志不进来', () => {
  const { paths } = tmpLogs()
  fs.writeFileSync(paths.out, '旧的启动日志第一行\n旧的第二行\n')
  const snap = snapshot(paths)
  fs.appendFileSync(paths.out, '本次合成的警告：没有参考音频\n')
  const win = readWindow(paths, snap)
  assert.equal(win.text, '本次合成的警告：没有参考音频')
  assert.equal(win.truncated, false)
})

test('err 在前：警告与报错通常写在 stderr', () => {
  const { paths } = tmpLogs()
  const snap = snapshot(paths)
  fs.appendFileSync(paths.err, '[stderr] 模型加载慢\n')
  fs.appendFileSync(paths.out, '[stdout] tts done\n')
  const win = readWindow(paths, snap)
  assert.ok(win.text.indexOf('[stderr]') < win.text.indexOf('[stdout]'),
    `stderr 应排在 stdout 前：${JSON.stringify(win.text)}`)
})

test('封顶保末尾：超长窗口截前面的，truncated 如实标', () => {
  const { paths } = tmpLogs()
  const snap = snapshot(paths)
  fs.appendFileSync(paths.err, 'A'.repeat(100) + '\n最后的报错行\n')
  const win = readWindow(paths, snap, { maxBytes: 32 })
  assert.equal(win.truncated, true)
  assert.ok(win.text.includes('最后的报错行'), `末尾必须保住：${JSON.stringify(win.text)}`)
  assert.ok(!win.text.includes('A'.repeat(100)), '开头必须被截掉')
})

test('日志没追加 ⇒ 空窗口', () => {
  const { paths } = tmpLogs()
  fs.writeFileSync(paths.err, '旧内容\n')
  const snap = snapshot(paths)
  const win = readWindow(paths, snap)
  assert.equal(win.text, '')
})
