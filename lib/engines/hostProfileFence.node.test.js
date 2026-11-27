'use strict'
// 宿主契约的拒收清单守卫：hostProfile.js 里哪些情形当场拒收，是一张冻结的清单。
//
// 判据只有一条：拒收只留给「拼不出一次尝试」或「拼出来必错」的名片，
//   即形状不认识、自相矛盾、类型写错、缺输出去处。
// 拼得出一次尝试、只是结果可能不对的情形不拒收，合成时由 platform_warnings 说出：
//   参考音频没给去处、call.seed 未声明、权重落点没交给引擎、call.args 里有未接入命令行的参数。
//
// 守的是逻辑，不是某条报错文案：
//   ① 拒收点的集合与冻结表一致，多一处少一处都红。改冻结表时要同时说清新的一处属于哪一类。
//   ② 每一处拒收都走 bad()：消息成对（中文 + 英文）、带字段名、带错误码。
//   ③ 拒收条件里不出现上面那四类情形的判据词。
//   ④ weightsProblem / deadArgsOf 只给清单，函数体里没有 throw。
// 最后一条用例把这四条判据喂给改坏的源码，确认它们真的会红。
// 抽取交给 @babel/parser，按语法树取 throw 的参数原文，不靠正则。

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { babelParse } = require('../testDeps.js')

const SRC_PATH = path.join(__dirname, 'hostProfile.js')

// 每一项是 `throw bad(id, <字段>, ...)` 第二个参数的源码原文；同一字段拒收几处就写几次。
const FROZEN = [
  // 整段缺失、形态不认识、键不认识或缺必需键
  "'call'", "'call.kind'", '`call.${k}`', '`call.${k}`', '`call.${k}`',
  // python 多方法：自相矛盾、缺默认、子项类型写错
  "'call.methods'", "'call.method'", "'call.default_method'", "'call.default_method'",
  '`call.methods.${n}`', '`call.methods.${n}.method`', '`call.methods.${n}.bind`',
  '`call.methods.${n}.bind.${bk}`', '`call.methods.${n}.${flag}`', '`call.methods.${n}.call_time`',
  // cli 命令行形状：argv 为空、不是字符串、占位符不认识；args 条目形状写错
  "'call.argv'", "'call.argv'", "'call.argv'", "'call.args'", 'at',
  '`${at}.${k}`', '`${at}.flag`', '`${at}.flag`', '`${at}.style`', '`${at}.join`', '`${at}.join`',
  '`${at}.role`', '`${at}.device_format`', '`${at}.device_format`',
  // 槽位：整段缺失、槽位不认识、值写错、同一槽位声明两次
  "'call.bind'", '`call.bind.${k}`', '`call.bind.${k}`', '`call.bind.${k}`', '`call.bind.${slot}`',
  // 输出：返回形态不认识、缺输出去处
  "'call.returns'", "'call.bind.output_path'",
  // 其余类型写错（流式采样率写了却不是正整数也在这里；不写不拒）
  "'call.generator_sample_rate'", "'call.cwd'", "'call.weights'", "'params'", "'params'", '`params.${slot}`', '`params.${slot}`',
  "'output_formats'", "'load_params'", "'load_params'",
]

// 拒收条件里出现即说明「结果可能不对」的情形被改回了拒收。
//   'generator' 与 generator_sample_rate 同时出现在一个条件里，说明「流式就必须写采样率」被加了回来。
const SOFT_MARKERS = ['requires_reference_audio', 'ref_audio_optional', 'seed', 'deadArgsOf', 'weightsProblem']
const SOFT_PAIRS = [["'generator'", 'generator_sample_rate']]
// 只给清单、从不拒收的函数。
const NON_THROWING = ['weightsProblem', 'deadArgsOf']

function walk (node, visit, ancestors = []) {
  if (!node || typeof node.type !== 'string') return
  visit(node, ancestors)
  const next = ancestors.concat([node])
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'leadingComments' || key === 'trailingComments' || key === 'innerComments') continue
    const v = node[key]
    if (Array.isArray(v)) v.forEach((c) => walk(c, visit, next))
    else if (v && typeof v === 'object' && typeof v.type === 'string') walk(v, visit, next)
  }
}

function fenceOf (src) {
  const ast = babelParse()(src, { sourceType: 'script' })
  const fields = []
  const unclassified = []
  const softGated = []
  const throwingInNonThrowing = []
  walk(ast.program, (node, ancestors) => {
    if (node.type !== 'ThrowStatement') return
    const fn = ancestors.slice().reverse().find((a) => a.type === 'FunctionDeclaration')
    const fnName = fn && fn.id ? fn.id.name : null
    if (NON_THROWING.includes(fnName)) throwingInNonThrowing.push(fnName)
    const arg = node.argument
    const viaBad = arg && arg.type === 'CallExpression' && arg.callee.type === 'Identifier' &&
      arg.callee.name === 'bad' && arg.arguments.length >= 2
    if (!viaBad) {
      unclassified.push(src.slice(node.start, node.end).split('\n')[0])
      return
    }
    const f = arg.arguments[1]
    const field = src.slice(f.start, f.end)
    fields.push(field)
    const gate = ancestors.slice().reverse().find((a) => a.type === 'IfStatement')
    const gateText = gate ? src.slice(gate.test.start, gate.test.end) : ''
    if (SOFT_MARKERS.some((m) => gateText.includes(m)) ||
        SOFT_PAIRS.some((pair) => pair.every((m) => gateText.includes(m)))) {
      softGated.push(`${field} 的条件：${gateText}`)
    }
  })
  return { fields, unclassified, softGated, throwingInNonThrowing }
}

function multisetDiff (actual, expected) {
  const count = (xs) => xs.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map())
  const a = count(actual)
  const e = count(expected)
  const added = []
  const removed = []
  for (const [k, n] of a) for (let i = 0; i < n - (e.get(k) || 0); i++) added.push(k)
  for (const [k, n] of e) for (let i = 0; i < n - (a.get(k) || 0); i++) removed.push(k)
  return { added, removed }
}

const SRC = fs.readFileSync(SRC_PATH, 'utf8')

test('拒收点集合与冻结表一致', () => {
  const { fields } = fenceOf(SRC)
  assert.ok(fields.length >= 20, `只抽到 ${fields.length} 处拒收，扫描范围可能退化`)
  const { added, removed } = multisetDiff(fields, FROZEN)
  assert.deepEqual({ added, removed }, { added: [], removed: [] },
    '拒收清单变了。新增的一处要说明它为什么拼不出一次尝试；拼得出的改走 platform_warnings。' +
    `\n  新增：${added.join(' ')}\n  消失：${removed.join(' ')}`)
})

test('每一处拒收都走 bad()：消息成对、带字段、带错误码', () => {
  assert.deepEqual(fenceOf(SRC).unclassified, [])
})

test('拒收条件里不出现「结果可能不对」那几类情形的判据', () => {
  assert.deepEqual(fenceOf(SRC).softGated, [])
})

test('weightsProblem / deadArgsOf 只给清单，不拒收', () => {
  assert.deepEqual(fenceOf(SRC).throwingInNonThrowing, [])
  const hp = require('./hostProfile')
  assert.equal(typeof hp.weightsProblem, 'function')
  assert.equal(typeof hp.deadArgsOf, 'function')
})

test('守卫自证：改坏的源码喂进去，四条判据各自会红', () => {
  const anchor = 'function parseCall(manifest, id, checkpoints) {\n'
  assert.ok(SRC.includes(anchor), '找不到 parseCall 的函数头，自证用例要跟着改')
  // 把「参考音频没给去处」改回拒收
  const softBack = SRC.replace(anchor, anchor +
    "  if (manifest.capabilities && manifest.capabilities.requires_reference_audio) throw bad(id, 'call.bind.ref_audio', 'x')\n")
  const a = fenceOf(softBack)
  assert.deepEqual(multisetDiff(a.fields, FROZEN).added, ["'call.bind.ref_audio'"])
  assert.equal(a.softGated.length, 1)
  // 把「流式就必须写采样率」改回拒收
  const genBack = SRC.replace(anchor, anchor +
    "  if (manifest.call && manifest.call.returns === 'generator' && !manifest.call.generator_sample_rate) throw bad(id, 'call.generator_sample_rate', 'x')\n")
  assert.equal(fenceOf(genBack).softGated.length, 1, '「流式必须写采样率」改回拒收时守卫没红')
  // 不走 bad() 的拒收
  const rawThrow = SRC.replace(anchor, anchor + "  if (!manifest) throw new Error('x')\n")
  assert.equal(fenceOf(rawThrow).unclassified.length, 1)
  // 只给清单的函数里出现 throw
  const deadAnchor = 'function deadArgsOf (call, params) {\n'
  assert.ok(SRC.includes(deadAnchor), '找不到 deadArgsOf 的函数头，自证用例要跟着改')
  const deadThrows = SRC.replace(deadAnchor, deadAnchor + "  if (!call) throw bad('x', 'call', 'y')\n")
  assert.deepEqual(fenceOf(deadThrows).throwingInNonThrowing, ['deadArgsOf'])
  // 删掉一处拒收
  const dropped = SRC.replace("throw bad(id, 'call.cwd',", "void bad(id, 'call.cwd',")
  assert.deepEqual(multisetDiff(fenceOf(dropped).fields, FROZEN).removed, ["'call.cwd'"])
})
