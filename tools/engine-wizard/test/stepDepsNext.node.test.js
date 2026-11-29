'use strict'
// 第 2 步缺「下一步」：装完依赖只能靠顶部流程条跳到第 3 步，第 1 步却有专门的按钮。
// 这里守三件事：
//   ① StepDeps.jsx 真的渲染了「下一步」按钮，且只在装完（done）且不在跑（!busy）时出现；
//   ② 判完成用的是磁盘上的真实产物（App 传下来的 done.env），不是本次会话的临时结果；
//   ③ App.jsx 真的接上了 onNext（跳到第 3 步）与 done。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..', '..', '..')
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

test('StepDeps.jsx 接了 onNext / done，并渲染「下一步」按钮', () => {
  const src = read('tools', 'engine-wizard', 'editor', 'StepDeps.jsx')
  assert.match(src, /function StepDeps \(\{[^}]*onNext[^}]*done[^}]*\}\)/,
    '⛔ StepDeps 的函数签名没有收 onNext / done 这两个属性')
  assert.match(src, /\{done && !busy && onNext && \(/,
    '⛔ 没有按「完成且不在跑」这个条件渲染下一步按钮')
  assert.match(src, /onClick=\{onNext\}>\s*\{t\('Next', '下一步'\)\}/,
    '⛔ 按钮没有接 onNext，或者文案不是「下一步」')
})

test('完成判据用的是真实产物（done 属性），不是本次会话的 result', () => {
  const src = read('tools', 'engine-wizard', 'editor', 'StepDeps.jsx')
  // 按钮的条件里不许出现 result.ok：那是「这次会话跑成功过」，切回这一步、
  //   刷新页面都会丢，与第 1 步按真实产物判完成的口径不一致。
  const btnBlock = src.slice(src.indexOf('{done && !busy && onNext && ('),
    src.indexOf('{done && !busy && onNext && (') + 300)
  assert.ok(!/result\.ok/.test(btnBlock),
    '⛔ 下一步按钮不该按本次会话的 result 判，要按磁盘上的真实完成状态（done）判')
})

test('App.jsx 把 done.env 与跳第 3 步的 onNext 接给了第 2 步', () => {
  const src = read('tools', 'engine-wizard', 'editor', 'App.jsx')
  assert.match(src, /done=\{!!done\.env\}/,
    '⛔ App 没把 done.env（真实产物判出来的完成状态）传给 StepDeps')
  // 这段必须紧跟在渲染 StepDeps 的那块里，不能是传给了别的组件
  const stepDepsBlock = src.slice(src.indexOf('<StepDeps '), src.indexOf('<StepDeps ') + 800)
  assert.match(stepDepsBlock, /onNext=\{\(\) => setPage\('models'\)\}/,
    '⛔ 第 2 步的 onNext 没有跳到第 3 步（models）')
  assert.match(stepDepsBlock, /done=\{!!done\.env\}/,
    '⛔ done 属性没有传进 StepDeps 那一处渲染')
})
