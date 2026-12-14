'use strict'
// 可编辑下拉（web/src/components/common/Select.jsx）键盘与过滤回归：
//
// 菜单展开着时打字不会跟着移动高亮：高亮还停在打开那一刻的位置。旧写法里 Enter
// 不分青红皂白提交 hi，于是「打开菜单看看候选、打字、按回车」这条真实路径下，
// 回车选中的是没动过的高亮项，不是刚打的字（第 4 步「推理入口」在表单上原样复现：
// 打 kittenml 回车，选中的是列表第一项而不是打的字）。
//
// 打字按子串过滤候选：不过滤的话，候选一多，这一格就名不副实地只剩「看着能选，其实选不动」。
//
// 本文件直接测 Select.jsx 本体，不经 EntryChoice：这是组件层的键盘契约，
// 不该只在某一个调用点上证明。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const { resolveFromRoot, esbuild } = require('../../../lib/testDeps.js')

const WEB_SRC = path.join(__dirname, '..', '..', '..', 'web', 'src')
const React = require(resolveFromRoot('react'))
const ReactDOM = require(resolveFromRoot('react-dom'))
const ReactDOMClient = require(resolveFromRoot('react-dom/client'))
const JSX_RUNTIME = require(resolveFromRoot('react/jsx-runtime'))
const { JSDOM } = require(resolveFromRoot('jsdom'))
const { Simulate } = require(resolveFromRoot('react-dom/test-utils'))

function loadJsxAt (absFile, stubMap) {
  const code = esbuild().transformSync(fs.readFileSync(absFile, 'utf8'),
    { loader: 'jsx', format: 'cjs', target: 'node18', jsx: 'automatic' }).code
  const mod = { exports: {} }
  const stub = (id) => {
    for (const [k, v] of Object.entries(stubMap)) {
      if (id === k || id.endsWith(k)) return v
    }
    throw new Error(path.basename(absFile) + ' 的依赖不该被求值：' + id)
  }
  // eslint-disable-next-line no-new-func
  new Function('exports', 'require', 'module', '__filename', '__dirname', code)(
    mod.exports, stub, mod, absFile, path.dirname(absFile))
  return mod.exports
}

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost:5298/', pretendToBeVisual: true,
})
const define = (key, value) => {
  Object.defineProperty(global, key, { value, writable: true, configurable: true })
}
define('window', dom.window)
define('document', dom.window.document)
define('navigator', dom.window.navigator)
define('HTMLElement', dom.window.HTMLElement)
define('Element', dom.window.Element)
define('Node', dom.window.Node)
define('getComputedStyle', dom.window.getComputedStyle)
define('requestAnimationFrame', (cb) => setTimeout(() => cb(1), 0))
define('cancelAnimationFrame', (id) => clearTimeout(id))
dom.window.Element.prototype.scrollIntoView = function () {}

const Select = loadJsxAt(path.join(WEB_SRC, 'components/common/Select.jsx'), {
  react: React,
  'react-dom': { createPortal: ReactDOM.createPortal },
  'react/jsx-runtime': JSX_RUNTIME,
}).default

const container = dom.window.document.getElementById('root')
const root = ReactDOMClient.createRoot(container)
const settle = () => new Promise((resolve) => setTimeout(resolve, 60))

const OPTIONS = ['ci/report.py', 'kittenml/cli.py', 'kittenml/kittentts2_tiny/model.py']

let seq = 0
let lastEmitted = null
async function show (initialValue) {
  seq += 1
  let value = initialValue
  const draw = () => root.render(React.createElement(Select, {
    key: 's' + seq, editable: true, value,
    onChange: (e) => { value = e.target.value; lastEmitted = value; draw() },
  }, OPTIONS.map((o) => React.createElement('option', { key: o, value: o }, o))))
  lastEmitted = null
  draw()
  await settle()
  return { get: () => value }
}

const box = () => container.querySelector('.ui-select-editable')
const input = () => box() && box().querySelector('.ui-select-input')
const arrow = () => box() && box().querySelector('.ui-select-pick')
const menu = () => dom.window.document.body.querySelector('.ui-select-menu')

async function openMenu () {
  arrow().click()
  await settle()
}
async function type (text) {
  Simulate.change(input(), { target: { value: text } })
  await settle()
}
async function key (k) {
  Simulate.keyDown(input(), { key: k })
  await settle()
}

test('菜单展开后打字、不碰方向键，回车确认打的字，不提交没动过的高亮项', async () => {
  const holder = await show('')
  await openMenu()
  assert.ok(menu(), '菜单该是展开的')
  await type('kittenml')
  assert.strictEqual(input().value, 'kittenml', '打字要原样显示')
  await key('Enter')
  assert.strictEqual(holder.get(), 'kittenml',
    '⛔ 回车把高亮项（列表第一项）提交掉了，不是刚打的字')
  assert.strictEqual(menu(), null, '确认后菜单要收起')
})

test('真用方向键挪过高亮，回车才提交候选项（这条路径不能跟着改坏）', async () => {
  const holder = await show('')
  await openMenu()
  await key('ArrowDown') // 挪到第 2 项：kittenml/cli.py
  await key('Enter')
  assert.strictEqual(holder.get(), OPTIONS[1],
    '方向键选中后回车应当提交那一项，这是候选存在的意义')
})

test('打字之后挪了方向键，再回车：提交的是挪到的那一项，不是打的字', async () => {
  // 顺序颠倒过来也要对：方向键发生在打字之后，意图就是选那一项。
  // 打字先把候选过滤到只剩含 'kit' 的两条（OPTIONS[1]、OPTIONS[2]，原顺序），
  //   高亮落到过滤后的第一条（OPTIONS[1]）；再按一次向下，挪到过滤后的第二条
  //   （OPTIONS[2]）。这正是过滤生效的证据：不过滤的话向下会落到未过滤列表的
  //   OPTIONS[1]（第 2 项），而这里应当是 OPTIONS[2]。
  const holder = await show('')
  await openMenu()
  await type('kit')
  await key('ArrowDown')
  await key('Enter')
  assert.strictEqual(holder.get(), OPTIONS[2],
    '过滤后的清单只剩两条，向下一次应落在过滤后的第二条，不是未过滤列表的第二条')
})

test('方向键选过一项之后又接着打字：回车不该再提交那个已经过期的高亮', async () => {
  const holder = await show('')
  await openMenu()
  await key('ArrowDown')
  await type('something-else')
  await key('Enter')
  assert.strictEqual(holder.get(), 'something-else',
    '⛔ 打字之后应当作废之前方向键留下的高亮，否则输入又会被打字之前的选择吞掉')
})

test('菜单没展开时打字，回车不触碰任何候选（原有行为不许跟着改坏）', async () => {
  const holder = await show('')
  await type('plain-text')
  assert.strictEqual(menu(), null, '没点箭头就不该自己展开')
  await key('Enter')
  assert.strictEqual(holder.get(), 'plain-text')
})

// ---- 打字过滤候选 ----

const menuTexts = () => [...menu().querySelectorAll('.ui-select-option')].map((o) => o.textContent)

test('打字按子串过滤候选：候选一多，打几个字就该只剩匹配的那几条', async () => {
  await show('')
  await openMenu()
  assert.deepStrictEqual(menuTexts(), OPTIONS, '没打字时该是全量清单')
  await type('kit')
  assert.deepStrictEqual(menuTexts(), [OPTIONS[1], OPTIONS[2]],
    '⛔ 候选没有按打的字过滤：清单还是全量')
})

test('清空输入框：候选回到全量清单', async () => {
  await show('')
  await openMenu()
  await type('kit')
  assert.strictEqual(menuTexts().length, 2)
  await type('')
  assert.deepStrictEqual(menuTexts(), OPTIONS, '清空之后该看到全部候选，不是停在上一次过滤的结果')
})

test('打的字一条都不匹配：清单空，不报错、不崩溃', async () => {
  await show('')
  await openMenu()
  await type('no-such-thing')
  assert.deepStrictEqual(menuTexts(), ['—'], '没有匹配时清单该是占位行，不是空白一片或报错')
})

test('过滤只认子串，不要求从头匹配：打中间那一段也该命中', async () => {
  await show('')
  await openMenu()
  await type('tiny')
  assert.deepStrictEqual(menuTexts(), [OPTIONS[2]],
    '"tiny" 出现在 kittenml/kittentts2_tiny/model.py 中间，应当命中')
})

test('过滤大小写不敏感', async () => {
  await show('')
  await openMenu()
  await type('KITTENML')
  assert.deepStrictEqual(menuTexts(), [OPTIONS[1], OPTIONS[2]])
})

test('不可编辑的下拉（普通按钮形态）不做过滤：那种形态没有输入框可打字', async () => {
  // 回归点：visibleOptions 的过滤条件是 `editable && curNorm`，不可编辑时
  //   curNorm 来自当前选中值而不是打字，这里要确认过滤条件不会被这个值误触发。
  let value = OPTIONS[1]
  root.render(React.createElement(Select, {
    key: 'non-editable-1', value,
    onChange: () => {},
  }, OPTIONS.map((o) => React.createElement('option', { key: o, value: o }, o))))
  await settle()
  const btn = container.querySelector('.ui-select:not(.ui-select-editable)')
  assert.ok(btn, '按钮形态的触发器没找到')
  btn.click()
  await settle()
  assert.deepStrictEqual(menuTexts(), OPTIONS,
    '⛔ 不可编辑的下拉也被过滤掉了：它的当前值被当成了搜索字符串')
})

// ---- 打开即全量，当前值不当搜索串 ----

test('打开下拉时显示全部候选，输入框里已有的值不当成搜索串', async () => {
  // 回归点：editable 的当前值是「要改的对象」不是「搜索串」。旧写法拿 curNorm
  //   直接过滤，名片里已有入口（如 melo/infer.py）打开下拉就把正确候选
  //   melo/api.TTS.tts_to_file 过滤没了，人看不到也选不到。
  await show(OPTIONS[1]) // 打开前输入框已有值 kittenml/cli.py
  await openMenu()
  const shown = menuTexts()
  assert.strictEqual(shown.length, OPTIONS.length,
    '⛔ 当前值被当成搜索串，展开后只剩它自己，其它候选全不见了')
  assert.deepStrictEqual([...shown].sort(), [...OPTIONS].sort(),
    '⛔ 三个候选都该在，一个都不能少')
})

test('当前值命中的候选排在最前（最匹配置顶），其余候选保留', async () => {
  // 打开即全量，但要让人一眼看到当前选中的那一项：置顶而不是埋在中间。
  const order = ['ci/report.py', 'kittenml/cli.py', 'kittenml/kittentts2_tiny/model.py']
  let value = order[2] // 当前值是第 3 项
  const draw = () => root.render(React.createElement(Select, {
    key: 'reorder-' + value, editable: true, value, onChange: () => {},
  }, order.map((o) => React.createElement('option', { key: o, value: o }, o))))
  draw()
  await settle()
  const btn = container.querySelector('.ui-select-pick')
  btn.click()
  await settle()
  assert.deepStrictEqual(menuTexts(), [order[2], order[0], order[1]],
    '⛔ 当前命中的候选没置顶，最匹配项应当排第一')
})

test('打开后打的字才过滤：已有的当前值不叠加到过滤串上', async () => {
  await show(OPTIONS[1]) // 当前值 kittenml/cli.py
  await openMenu()
  await type('report') // 打字不该被当前值拼成 "kittenml/cli.pyreport"
  assert.deepStrictEqual(menuTexts(), [OPTIONS[0]],
    '⛔ 过滤串混进了打开前的当前值，打 report 应当只命中 ci/report.py')
})

test('收起再展开：过滤串重置，重新显示全量并置顶当前项', async () => {
  let value = OPTIONS[0]
  const draw = () => root.render(React.createElement(Select, {
    key: 'reopen-stable', editable: true, value,
    onChange: (e) => { value = e.target.value; draw() },
  }, OPTIONS.map((o) => React.createElement('option', { key: o, value: o }, o))))
  draw()
  await settle()
  container.querySelector('.ui-select-pick').click()
  await settle()
  await type('tiny') // 过滤到一条
  assert.strictEqual(menuTexts().length, 1)
  await key('Escape') // 收起
  await settle()
  assert.strictEqual(menu(), null, 'Escape 应当收起菜单')
  container.querySelector('.ui-select-pick').click() // 再展开
  await settle()
  const again = menuTexts()
  assert.ok(again, '再展开菜单该在')
  assert.strictEqual(again.length, OPTIONS.length,
    '⛔ 再展开还停在上一轮的过滤结果，应当回到全量')
})
