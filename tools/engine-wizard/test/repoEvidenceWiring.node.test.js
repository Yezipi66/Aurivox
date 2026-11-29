'use strict'
// 第 3 步「这台仓库是哪来的」证据：平台判断不了哪个仓库必需，只能把证据摆出来，
//   由人自己判断。守三件事：
//   ① 证据强弱决定排序：命令 > 源码扫出来的（有文件+行号） > 文档正文提到的链接
//      （最弱，因为平台认不出它是不是权重），不能颠倒；
//   ② 链接候选要带上行号与上下文，不是只有一个裸 URL；
//   ③ 表格里真的把证据画出来，不是读了却没用上。
// 这里只做源码文本层面的接线核对：组件渲染测试见 engineSwitch.node.test.js 那一类，
//   这条守卫图的是快，接线漏了能当场抓到。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const SRC = fs.readFileSync(path.join(__dirname, '..', 'editor', 'StepsExtra.jsx'), 'utf8')

test('upstreamCmds 顺序：命令 → 源码扫出的仓库 → 文档正文链接（证据从强到弱）', () => {
  const start = SRC.indexOf('const upstreamCmds = [')
  const end = SRC.indexOf('\n  ]', start)
  assert.ok(start > 0 && end > start, '没找到 upstreamCmds 的定义')
  const body = SRC.slice(start, end)
  const atRuntime = body.indexOf('runtimeRepos.map')
  const atLink = body.indexOf('repoLinks, ...pastedRepos')
  const atCmd = body.indexOf('probe.downloader_cmds')
  assert.ok(atCmd >= 0 && atRuntime > atCmd, '命令必须排在源码扫出的仓库前面')
  assert.ok(atRuntime >= 0 && atLink > atRuntime, '源码扫出的仓库（有文件+行号）必须排在文档正文链接前面')
})

test('文档正文的仓库链接：linkCmd 要带行号与上下文，不是只有裸 URL', () => {
  const m = SRC.match(/const linkCmd = \(l\) => \(\{[^}]*\}\)/s)
  assert.ok(m, '没找到 linkCmd')
  assert.match(m[0], /\bline:\s*l\.line/, 'linkCmd 没有带上行号')
  assert.match(m[0], /\bcontext:\s*l\.context/, 'linkCmd 没有带上上下文')
})

test('runtimeRepos 进 upstreamCmds 时文件与行号不能被丢掉', () => {
  const m = SRC.match(/runtimeRepos\.map\(\(r\) => \(\{[^}]*\}\)\)/s)
  assert.ok(m, '没找到 runtimeRepos 的映射')
  assert.match(m[0], /\bfile:\s*r\.file/, '映射时把源码扫出的 file 丢了')
  assert.match(m[0], /\bline:\s*r\.line/, '映射时把源码扫出的 line 丢了')
})

test('表格里真的画出了证据，不是读了字段却没用上', () => {
  assert.match(SRC, /\{c\.file\}\{c\.line \? `:\$\{c\.line\}` : ''\}/,
    '表格没有展示 file:line 这条证据')
  assert.match(SRC, /c\.from === 'link' && c\.context/,
    '表格没有把文档正文链接的上下文显示出来')
  // 平台判断不了哪个必需：不许在这一段文案里出现「必需」这种判定语气。
  const evidenceBlock = SRC.slice(SRC.indexOf('这条仓库从哪里来的证据'), SRC.indexOf('</td>', SRC.indexOf('这条仓库从哪里来的证据')))
  assert.ok(!/必需|不可或缺|一定要/.test(evidenceBlock), '证据这一段不许替用户下判定')
})
