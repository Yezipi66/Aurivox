'use strict'

// lib/engines/placeholder.js：一对花括号算不算占位符。
// 这条词法有四个展开点共用（launchPlan.js、checkpoints.js、profile/models.js、host.py）。
// 分着写就会漂开，而漂开的表现不是报错：是一个字面量原样送到引擎那边，
// 引擎回一句某个路径不存在，查的人不会往名片上看。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const { PLACEHOLDER_TOKEN_RE } = require('./placeholder')

const tokens = (s) => [...s.matchAll(PLACEHOLDER_TOKEN_RE)].map((m) => m[1])
// 两份镜像的可比形式：花括号前的转义符只是两种语言的写法，不算差别。
const unescapeBraces = (s) => s.replace(/\\([{}])/g, '$1')

test('词法认的是成对的花括号，不看名字里带了什么字符', () => {
  assert.deepStrictEqual(tokens('--ckpt={checkpoints}'), ['checkpoints'])
  // model_1 不是假想写法：名片写 weights: 2 时，平台自己生成的位名就是 model_1 / model_2
  // （lib/assets/modelLayout.js 的 normalizeWeightSlots）。词法把它挡在匹配外面，
  // 等于作者照着自己看到的位名写的一句占位符，永远不会被展开。
  for (const name of ['model_1', 's2-pro', 'Codec', 'weights.checkpoint']) {
    assert.deepStrictEqual(tokens(`{${name}}`), [name], `{${name}} 要算一个占位符`)
  }
})

test('不成对的花括号不算占位符', () => {
  assert.deepStrictEqual(tokens('{unclosed'), [])
  assert.deepStrictEqual(tokens('}'), [])
})

test('⛔ host.py 那份镜像必须和这条词法同一字符集', () => {
  // python 侧 require 不到 JS 侧，只能把这条约定钉在源码上：两份各写各的字符集时，
  // 名片在向导与解析那两道过得了，到引擎里才变成一句和名片无关的路径错。
  const src = fs.readFileSync(path.join(__dirname, 'host.py'), 'utf8')
  const m = src.match(/_PLACEHOLDER_RE\s*=\s*re\.compile\(r"([^"]+)"\)/)
  assert.ok(m, 'host.py 里 _PLACEHOLDER_RE 的写法变了，这条守卫要先跟着改')
  assert.equal(unescapeBraces(m[1]), unescapeBraces(PLACEHOLDER_TOKEN_RE.source),
    '两份占位符词法漂开了')
})
