// 模型下拉候选的守卫测试。
//
// 三条最要紧的：候选跨全部角色加底模（底模那一组永远在最前）、
// 一个模型位就长一个下拉（不是两个里空一个）、代码不出现任何引擎 id 或模型位名字。
// 这些是 ESM，`node --test` 直接跑得动（import 带 .js 后缀，见 engines.js 顶部注释）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

import {
  slotsOf, ownerOfPath, candidatesForSlot,
  flattenGroups, itemLabel, slotSummaryLabel, reconcileSelection, modelNotesFor,
  enginesInMeta, modelsFromMeta, countModelsInMeta, modelCountsByEngine,
  weightsToSend, weightsFromParams, anySlotSwitchable, slotsNeedingRelaunch,
  launchWeightsToSend, describeGeneration,
  paramsSummaryOf, compareModelLabel } from './modelPickers.pure.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))

// 夹具：两台形状完全不同的引擎，名字都是编出来的。
// 不用实际部署里那两台的 id：测试里写死真实 id，等于把「平台认识这台引擎」偷偷带进守卫。
const TWO_SLOT = { id: 'enj-two', weight_slots: [{ name: 'alpha', label: 'Alpha' }, { name: 'beta', label: 'Beta' }] }
const ONE_SLOT = { id: 'enj-one', weight_slots: [{ name: 'solo', label: 'Solo' }] }

const ASSETS = [
  { voiceId: '__base__', displayName: 'Base', builtin: true,
    models: {
      'enj-two': { alpha: [{ name: 'base-a', path: '/w/enj-two/alpha/base-a' }], beta: [{ name: 'base-b', path: '/w/enj-two/beta/base-b' }] },
      'enj-one': { solo: [{ name: 'base-solo', path: '/w/enj-one', is_dir: true }] },
    } },
  { voiceId: 'Alice', displayName: 'Alice',
    models: {
      'enj-two': { alpha: [{ name: 'alice-a.ckpt', path: 'assets/Alice/models/enj-two/alpha/alice-a.ckpt', steps: 8 }], beta: [] },
      'enj-one': { solo: [{ name: 'alice-solo', path: 'assets/Alice/models/enj-one/solo/alice-solo', is_dir: true }] },
    } },
  { voiceId: 'Bob', displayName: 'Bob',
    models: { 'enj-two': { alpha: [{ name: 'bob-a.ckpt', path: 'assets/Bob/models/enj-two/alpha/bob-a.ckpt' }] } } },
]

test('名片声明几个位，就是几个位', () => {
  assert.deepEqual(slotsOf(TWO_SLOT).map(s => s.name), ['alpha', 'beta'])
  assert.deepEqual(slotsOf(ONE_SLOT).map(s => s.name), ['solo'])
})

test('⛔ 名片没写 weights ⇒ 空数组，不许兜底成两个', () => {
  assert.deepEqual(slotsOf({ id: 'x' }), [])
  assert.deepEqual(slotsOf(null), [])
  assert.deepEqual(slotsOf({ id: 'x', weight_slots: 'nonsense' }), [])
})

test('位名缺失的条目被丢掉，label 缺省退回位名', () => {
  const s = slotsOf({ weight_slots: [{ name: 'k' }, { label: '没名字' }, null] })
  assert.deepEqual(s, [{ name: 'k', label: 'k', param: null, applies_at: 'launch' }])
})

// 回归守卫：slotsOf 把 param 丢掉时，weightsToSend 对每一台引擎都返回空：
// 下拉能点、请求体里一个键都没有，不报错只是换了没用。
// 单元测试全绿是因为别处都直接手写带 param 的位喂进去的。
test('⭐⭐ slotsOf 必须把 param 原样带过来（丢了 = 选了不发）', () => {
  const slots = slotsOf({ weight_slots: [
    { name: 'a', label: 'A', param: 'a_model', applies_at: 'call' },
    { name: 'b', label: 'B' },
  ] })
  assert.deepEqual(slots, [
    { name: 'a', label: 'A', param: 'a_model', applies_at: 'call' },
    { name: 'b', label: 'B', param: null, applies_at: 'launch' },
  ])
  assert.deepEqual(weightsToSend(slots, { a: '/p/a', b: '/p/b' }), { a_model: '/p/a' })
  assert.equal(anySlotSwitchable(slots), true)
})

// 换一份要不要重开引擎，是每个位各自的事：一台引擎完全可以一个位一次调用就能换，
// 另一个位是开进程时吃进去的。引擎级的那个布尔位在这种引擎上没有正确答案，
// 这两条就是它退休的判据。
test('哪些位换了要重开引擎：按位算，不按引擎算', () => {
  const mixed = slotsOf({ weight_slots: [
    { name: 'a', param: 'a_model', applies_at: 'call' },
    { name: 'b', applies_at: 'launch' },
  ] })
  assert.deepEqual(slotsNeedingRelaunch(mixed), ['b'])
  assert.equal(anySlotSwitchable(mixed), true)
})

test('接口没吐 applies_at ⇒ 兜底 launch（⛔ 不兜底成"能热换"）', () => {
  const s = slotsOf({ weight_slots: [{ name: 'a' }, { name: 'b', applies_at: '瞎写的' }] })
  assert.deepEqual(s.map(x => x.applies_at), ['launch', 'launch'])
  assert.deepEqual(slotsNeedingRelaunch(s), ['a', 'b'])
})

test('⭐ 一条规则：候选是这台引擎在这个位上跨全部角色的模型', () => {
  const g = candidatesForSlot(ASSETS, 'enj-two', 'alpha')
  assert.deepEqual(g.map(x => x.voiceId), ['__base__', 'Alice', 'Bob'])
  assert.ok(g.some(x => x.voiceId === 'Bob'), 'Bob 的权重也要在清单里：权重与参考音频已解耦')
})

// 底模是一个来源无关的虚拟角色（voiceId 为 __base__），不属于任何角色：
// 每台引擎的每个下拉都该有它，而且永远排在最前。
test('⭐ 底模在每个位的下拉里都出现，且永远是第一组', () => {
  for (const [engineId, slotName] of [['enj-two', 'alpha'], ['enj-one', 'solo']]) {
    const g = candidatesForSlot(ASSETS, engineId, slotName)
    assert.equal(g[0].builtin, true)
    assert.equal(g[0].voiceId, '__base__')
  }
})

test('⭐ 一个模型位的引擎，就长一个下拉', () => {
  const slots = slotsOf(ONE_SLOT)
  assert.equal(slots.length, 1)
  const g = candidatesForSlot(ASSETS, 'enj-one', 'solo')
  const flat = flattenGroups(g)
  assert.equal(flat.length, 2)                      // 底模一份 + Alice 自己微调的一份
  // 整个目录就是一份候选：平台不筛后缀，目录也能当模型。
  assert.equal(flat.find(i => i.name === 'base-solo').is_dir, true)
})

test('空的位不出现（角色那份是空数组 ⇒ 这个角色不贡献分组，不是这个位没有候选）', () => {
  const g = candidatesForSlot(ASSETS, 'enj-two', 'beta')
  assert.deepEqual(g.map(x => x.voiceId), ['__base__'])   // Alice 的 beta 是空数组，底模还有 base-b
})

test('真的一个候选都没有 ⇒ 空数组（引擎不存在 / 位不存在 / 清单为空）', () => {
  assert.deepEqual(candidatesForSlot(ASSETS, 'enj-nope', 'solo'), [])
  assert.deepEqual(candidatesForSlot(ASSETS, 'enj-two', '不存在的位'), [])
  assert.deepEqual(candidatesForSlot(null, 'enj-two', 'alpha'), [])
  assert.deepEqual(candidatesForSlot(ASSETS, '', 'alpha'), [])
})

test('⭐ 属于谁，看它在不在清单里，不看路径长什么样', () => {
  const g = candidatesForSlot(ASSETS, 'enj-one', 'solo')
  // 底模路径没有任何「我是底模」的特征，照样认得出来
  assert.deepEqual(ownerOfPath(g, '/w/enj-one'), { voiceId: '__base__', displayName: 'Base', builtin: true })
  assert.equal(ownerOfPath(g, 'assets/Alice/models/enj-one/solo/alice-solo').voiceId, 'Alice')
  assert.equal(ownerOfPath(g, '/不在清单里/的/路径'), null)
  assert.equal(ownerOfPath(g, ''), null)
  // 跨角色的候选也在同一份清单里：Bob 的权重认得出是 Bob 的
  const full = candidatesForSlot(ASSETS, 'enj-two', 'alpha')
  assert.equal(ownerOfPath(full, 'assets/Bob/models/enj-two/alpha/bob-a.ckpt').voiceId, 'Bob')
})

test('标签：有 steps / version 才贴，没有就只有名字', () => {
  assert.equal(itemLabel({ name: 'a.ckpt' }), 'a.ckpt')
  assert.equal(itemLabel({ name: 'a.ckpt', steps: 8 }), 'a.ckpt (step 8)')
  assert.equal(itemLabel({ name: 'b.pth', version: 'v2Pro' }), 'b.pth (v2Pro)')
  assert.equal(itemLabel({ name: 'b.pth', steps: 0, version: 'v2' }), 'b.pth (step 0 · v2)')
  assert.equal(itemLabel(null), '')
})

// 「这一份装不起来」要写在下拉那一行上。后端按名片的 required 核对过，三态：true / false / null。
// null 是「说不出来」（单文件的候选、名片没写 required），不许画成有问题。
test('标签：候选不完整就在那一行上说，⛔ "说不出来"不许说成有问题', () => {
  assert.equal(itemLabel({ name: 'm', complete: false, missing: ['a', 'b'] }), 'm (⚠ 缺 2 项)')
  assert.equal(itemLabel({ name: 'm', complete: false }), 'm (⚠ 不完整)')
  assert.equal(itemLabel({ name: 'm', complete: true }), 'm')
  assert.equal(itemLabel({ name: 'm', complete: null }), 'm')
  assert.equal(itemLabel({ name: 'm' }), 'm')
  // 跟既有的两段并存，不互相顶掉
  assert.equal(itemLabel({ name: 'm', steps: 8, complete: false, missing: ['a'] }),
    'm (step 8 · ⚠ 缺 1 项)')
})

// 摘要行要说出每个位的权重来自谁：下拉的分组标题看得见，合上的下拉和摘要行看不见。
test('⭐ 摘要：权重来自别的角色 ⇒ 写上那个角色的名字', () => {
  const g = candidatesForSlot(ASSETS, 'enj-two', 'alpha')
  const bob = flattenGroups(g).find(i => i.path === 'assets/Bob/models/enj-two/alpha/bob-a.ckpt')
  assert.equal(slotSummaryLabel(g, bob, 'Alice'), 'Bob · bob-a.ckpt')
})

test('摘要：权重就是当前角色的 ⇒ 只写候选名，不重复角色名', () => {
  const g = candidatesForSlot(ASSETS, 'enj-two', 'alpha')
  const alice = flattenGroups(g).find(i => i.path === 'assets/Alice/models/enj-two/alpha/alice-a.ckpt')
  assert.equal(slotSummaryLabel(g, alice, 'Alice'), itemLabel(alice))
})

test('摘要：选中角色却用着底模 ⇒ 底模的名字也要写出来', () => {
  const g = candidatesForSlot(ASSETS, 'enj-one', 'solo')
  const base = flattenGroups(g).find(i => i.path === '/w/enj-one')
  assert.equal(slotSummaryLabel(g, base, 'Alice'), `Base · ${itemLabel(base)}`)
})

test('摘要：item 为空 ⇒ 空串；路径不在清单里 ⇒ 不编一个归属出来', () => {
  const g = candidatesForSlot(ASSETS, 'enj-two', 'alpha')
  assert.equal(slotSummaryLabel(g, null, 'Alice'), '')
  assert.equal(slotSummaryLabel(g, undefined, 'Alice'), '')
  const orphan = { name: 'x.ckpt', path: '/不在清单里/x.ckpt' }
  assert.equal(slotSummaryLabel(g, orphan, 'Alice'), itemLabel(orphan))
})

// 空下拉必须解释自己为什么空
test('后端的诊断按 引擎 × 角色 取出来，⛔ 前端不拼话', () => {
  const assets = [
    { voiceId: 'base', builtin: true, models: {}, model_notes: [{ engine: 'e1', code: 'no_scan_file', text: '底模这一栏的空法' }] },
    { voiceId: 'Alice', models: {}, model_notes: [
      { engine: 'e1', code: 'whole_dir_as_candidate', text: '第一句' },
      { engine: 'e2', code: 'loose_files', text: '别台引擎的' },
      { engine: 'e1', code: 'loose_files' },              // 没有 text ⇒ 没话可说，剔掉
    ] },
    { voiceId: 'Bob', models: {} },
  ]
  assert.deepEqual(modelNotesFor(assets, 'e1', 'Alice').map(n => n.text), ['第一句'])
  assert.deepEqual(modelNotesFor(assets, 'e2', 'Alice').map(n => n.text), ['别台引擎的'])
  // 一条都没有 / 角色不在清单里 / 参数缺 ⇒ 空数组，不是 undefined
  assert.deepEqual(modelNotesFor(assets, 'e1', 'Bob'), [])
  assert.deepEqual(modelNotesFor(assets, 'e1', 'Nobody'), [])
  assert.deepEqual(modelNotesFor(assets, '', 'Alice'), [])
  assert.deepEqual(modelNotesFor(null, 'e1', 'Alice'), [])
  // 底模那一行也要能拿到它自己的话：它的下拉空了，界面同样得说为什么
  assert.deepEqual(modelNotesFor(assets, 'e1', 'base').map(n => n.text), ['底模这一栏的空法'])
  assert.deepEqual(modelNotesFor(assets, 'e2', 'base'), [], '按引擎筛，别台引擎的话不许挂过来')
  // 反过来也成立：底模那一条不是当前角色的资产，它的话不许串到角色那一栏
  assert.deepEqual(modelNotesFor(assets, 'e1', 'Alice').map(n => n.text), ['第一句'])
})

test('还有效的旧选择要留住（异步刷新不许把用户刚挑的弹回第一条）', () => {
  const slots = slotsOf(TWO_SLOT)
  const groups = { alpha: candidatesForSlot(ASSETS, 'enj-two', 'alpha'), beta: candidatesForSlot(ASSETS, 'enj-two', 'beta') }
  const keep = reconcileSelection(slots, groups, { alpha: 'assets/Alice/models/enj-two/alpha/alice-a.ckpt' }, 'Alice')
  assert.equal(keep.alpha, 'assets/Alice/models/enj-two/alpha/alice-a.ckpt')
})

test('⛔ 失效的旧选择必须换掉（换引擎后不许把别人的权重发出去）', () => {
  const slots = slotsOf(ONE_SLOT)
  const groups = { solo: candidatesForSlot(ASSETS, 'enj-one', 'solo') }
  const out = reconcileSelection(slots, groups, { solo: 'assets/Alice/models/enj-two/alpha/alice-a.ckpt' }, 'Alice')
  assert.notEqual(out.solo, 'assets/Alice/models/enj-two/alpha/alice-a.ckpt')
  // 底模也在清单里，但当前角色有自己的候选时先取自己那一份，不退回底模
  assert.equal(out.solo, 'assets/Alice/models/enj-one/solo/alice-solo')
})

test('候选是空的时候选择就是空字符串，不是 undefined', () => {
  const out = reconcileSelection(slotsOf(ONE_SLOT), { solo: [] }, null, 'Alice')
  assert.equal(out.solo, '')
})

test('default 标记优先于第一条', () => {
  const groups = { solo: [{ voiceId: 'A', displayName: 'A', items: [{ name: 'x', path: 'p1' }, { name: 'y', path: 'p2', default: true }] }] }
  assert.equal(reconcileSelection(slotsOf(ONE_SLOT), groups, null, 'A').solo, 'p2')
})

// 底模带着 default 标记（后端就是这么发的），当前角色自己那份没有。
// 展示顺序底模在最前，默认选择却要先取当前角色自己的：两种顺序混成一个，
// 选 Alice 也会先落到底模上，声音是预训练的，而且不报错。
const DEFAULT_GROUPS = {
  solo: [
    { voiceId: '__base__', displayName: 'Base', builtin: true, items: [{ name: 'base-solo', path: '/w/base-solo', default: true }] },
    { voiceId: 'Alice', displayName: 'Alice', items: [{ name: 'alice-solo', path: 'assets/Alice/models/enj-one/solo/alice-solo' }] },
  ],
}

test('⭐ 默认选择先取当前角色自己那一组，⛔ 不是排在最前的底模', () => {
  assert.equal(reconcileSelection(slotsOf(ONE_SLOT), DEFAULT_GROUPS, null, 'Alice').solo,
    'assets/Alice/models/enj-one/solo/alice-solo')
})

test('不传 voiceId 时按整份清单取 default（底模在最前且带标记 ⇒ 底模）', () => {
  assert.equal(reconcileSelection(slotsOf(ONE_SLOT), DEFAULT_GROUPS, null).solo, '/w/base-solo')
})

test('当前角色在这个位没有候选 ⇒ 退回整份清单的 default，再退回第一条', () => {
  assert.equal(reconcileSelection(slotsOf(ONE_SLOT), DEFAULT_GROUPS, null, 'Bob').solo, '/w/base-solo')
  const noDefault = { solo: [
    { voiceId: '__base__', displayName: 'Base', builtin: true, items: [{ name: 'b', path: '/w/b' }] },
    { voiceId: 'Alice', displayName: 'Alice', items: [{ name: 'a', path: '/w/a' }] },
  ] }
  assert.equal(reconcileSelection(slotsOf(ONE_SLOT), noDefault, null, 'Bob').solo, '/w/b')
})

test('⭐ 跨角色挑的旧选择仍然有效 ⇒ 留住（刷新不许把用户挑的弹回去）', () => {
  const groups = { solo: [
    { voiceId: '__base__', displayName: 'Base', builtin: true, items: [{ name: 'base-solo', path: '/w/base-solo', default: true }] },
    { voiceId: 'Alice', displayName: 'Alice', items: [{ name: 'alice-solo', path: '/w/alice-solo' }] },
    { voiceId: 'Bob', displayName: 'Bob', items: [{ name: 'bob-solo', path: '/w/bob-solo' }] },
  ] }
  assert.equal(reconcileSelection(slotsOf(ONE_SLOT), groups, { solo: '/w/bob-solo' }, 'Alice').solo, '/w/bob-solo')
})

test('⛔ 失效的旧选择照样换掉（跨角色留得住的前提是它还在清单里）', () => {
  assert.equal(reconcileSelection(slotsOf(ONE_SLOT), DEFAULT_GROUPS, { solo: '/w/gone' }, 'Alice').solo,
    'assets/Alice/models/enj-one/solo/alice-solo')
})

const SEND_SLOTS = [
  { name: 'alpha', label: 'A', param: 'alpha_model' },
  { name: 'beta', label: 'B', param: 'beta_model' },
  { name: 'frozen', label: 'F', param: null },   // 这台引擎换不了的位
]

test('⭐ 用哪个参数名发，是名片说的（平台不认识任何一个具体键名）', () => {
  assert.deepEqual(
    weightsToSend(SEND_SLOTS, { alpha: '/p/a', beta: '/p/b', frozen: '/p/f' }),
    { alpha_model: '/p/a', beta_model: '/p/b' })
})

test('⛔⛔ 名片没写 param 的位一个字节都不发（发一个引擎不读的键＝撒谎）', () => {
  const body = weightsToSend(SEND_SLOTS, { frozen: '/p/f' })
  assert.deepEqual(body, {})
  assert.ok(!('frozen' in body) && !('frozen_model' in body))
})

test('没选的位不发（空字符串是"还没选"，不是"选了空"）', () => {
  assert.deepEqual(weightsToSend(SEND_SLOTS, { alpha: '', beta: '/p/b' }), { beta_model: '/p/b' })
  assert.deepEqual(weightsToSend(SEND_SLOTS, null), {})
  assert.deepEqual(weightsToSend(null, { alpha: '/p/a' }), {})
})

test('Rerun：从请求体把各个位的选择读回来', () => {
  assert.deepEqual(
    weightsFromParams(SEND_SLOTS, { alpha_model: '/p/a', frozen_model: '/p/f', 别的键: 1 }),
    { alpha: '/p/a' })
  // 明确写了 null 的键 ⇒ 读成空字符串（「这次没带权重」），不是丢掉不管
  assert.deepEqual(weightsFromParams(SEND_SLOTS, { beta_model: null }), { beta: '' })
})

test('一个位都没有 ⇒ 界面要说明"这台引擎不用选模型"', () => {
  assert.equal(anySlotSwitchable(SEND_SLOTS), true)
  assert.equal(anySlotSwitchable([]), false)
  assert.equal(anySlotSwitchable(null), false)
})

test('⭐⭐ 开进程那一步吃进去的位，现在**也算能换**（平台会带着新的重开一次）', () => {
// 引擎级的「能不能换一份」布尔位已经退休：现在开进程那一步吃进去的位也算能换，
// 平台会把它关掉、带着选中的那一份重开。
  assert.equal(anySlotSwitchable([{ name: 'frozen', param: null, applies_at: 'launch' }]), true)
})

// 开进程那一步吃进去的那些位，选择怎么送出去
const MIXED_SLOTS = [
  { name: 'alpha', label: 'A', param: 'alpha_model', applies_at: 'call' },
  { name: 'frozen', label: 'F', param: null, applies_at: 'launch' },
]

test('⭐⭐⭐ 没有参数名的位，选择走平台级的那一份（⛔ 不进引擎请求体）', () => {
  const sel = { alpha: '/p/a', frozen: '/p/f' }
  // 进请求体的那份：只有引擎认识的参数名
  assert.deepEqual(weightsToSend(MIXED_SLOTS, sel), { alpha_model: '/p/a' })
  // 给平台的那份：键是位名，因为收件人是平台不是引擎
  assert.deepEqual(launchWeightsToSend(MIXED_SLOTS, sel), { frozen: '/p/f' })
})

test('⛔ 两份必须把位分完，不重不漏（同一个选择不许说两遍）', () => {
  const sel = { alpha: '/p/a', frozen: '/p/f' }
  const a = Object.keys(weightsToSend(MIXED_SLOTS, sel))
  const b = Object.keys(launchWeightsToSend(MIXED_SLOTS, sel))
  assert.equal(a.length + b.length, 2)
  assert.deepEqual(b, ['frozen'])
})

test('没选的位不发（空字符串是"还没选"，不是"选了空"）', () => {
  assert.deepEqual(launchWeightsToSend(MIXED_SLOTS, { frozen: '' }), {})
  assert.deepEqual(launchWeightsToSend(MIXED_SLOTS, null), {})
  assert.deepEqual(launchWeightsToSend(null, { frozen: '/x' }), {})
})

test('⭐⭐ Rerun：开进程那一步吃进去的那份也要读得回来', () => {
  // 只读参数名那一份的话，Rerun 会悄悄换回底模：
  // 参数一字不差、声音不是那个人，而且不报错。
  assert.deepEqual(
    weightsFromParams(MIXED_SLOTS, { alpha_model: '/p/a', launch_weights: { frozen: '/p/f' } }),
    { alpha: '/p/a', frozen: '/p/f' })
  // 一份都没存过的老记录 ⇒ 读回来就是没有，不抛
  assert.deepEqual(weightsFromParams(MIXED_SLOTS, { alpha_model: '/p/a' }), { alpha: '/p/a' })
})

// 直接读 meta.json
const META = { assets: { models: {
  'enj-two': { alpha: [{ name: 'a' }, { name: 'b' }], beta: [{ name: 'c' }] },
  'enj-one': { solo: [] },                       // 目录在、里面空 ⇒ 不算这台引擎有模型
} } }

test('meta：按引擎汇总，空的引擎不出现', () => {
  assert.deepEqual(enginesInMeta(META), ['enj-two'])
  assert.deepEqual(modelCountsByEngine(META), [{ engineId: 'enj-two', count: 3 }])
  assert.equal(countModelsInMeta(META), 3)
})

test('meta：取某位的清单，取不到就是空数组（⛔ 不是 undefined）', () => {
  assert.equal(modelsFromMeta(META, 'enj-two', 'alpha').length, 2)
  assert.deepEqual(modelsFromMeta(META, 'enj-two', '不存在'), [])
  assert.deepEqual(modelsFromMeta(META, '没这台', 'alpha'), [])
  assert.deepEqual(modelsFromMeta(null, 'enj-two', 'alpha'), [])
})

test('⛔ 老的 checkpoints 键一个字都不读（读到了说明还在吃老形状）', () => {
  const legacy = { assets: { checkpoints: { gpt: [{ name: 'x' }], sovits: [{ name: 'y' }] } } }
  assert.deepEqual(enginesInMeta(legacy), [])
  assert.equal(countModelsInMeta(legacy), 0)
  assert.deepEqual(modelCountsByEngine(legacy), [])
})

// 一种形状：一条 IndexTTS2 的记录印着
//     Base model · Auto · GPT - / SoVITS - · ref 交谈2_2.wav · seed 3788417817
// 那台引擎既没有 GPT 位也没有 SoVITS 位。位名与位数写死成两个，界面上就没法按位显示。

test('一个位的引擎写一格，⛔ 不是两格空一格', () => {
  assert.equal(
    describeGeneration({ engine_label: 'Enj One', weights: [{ name: 'solo', label: 'Solo', value: 'checkpoints' }] }),
    'Enj One · Solo checkpoints')
})

test('三个位的引擎写三格，位数不是常数 2', () => {
  assert.equal(
    describeGeneration({ engine_label: 'Enj Three', weights: [
      { name: 'a', label: 'A', value: 'x.ckpt' },
      { name: 'b', label: 'B', value: 'y.pth' },
      { name: 'c', label: 'C', value: 'z' }] }),
    'Enj Three · A x.ckpt / B y.pth / C z')
})

test('⛔ 没选的位写横杠，位不许从行里消失（消失 = 用户以为没这个位）', () => {
  assert.equal(
    describeGeneration({ engine_label: 'Enj Two', weights: [
      { name: 'alpha', label: 'Alpha', value: '' },
      { name: 'beta', label: 'Beta', value: 'b.pth' }] }),
    'Enj Two · Alpha - / Beta b.pth')
})

test('一个位都没有的引擎：只写引擎名，⛔ 不留一个空的分隔符', () => {
  assert.equal(describeGeneration({ engine_label: 'Enj Zero', weights: [] }), 'Enj Zero')
})

test('没有 label 就退到引擎 id；位没有 label 就退到位名', () => {
  assert.equal(
    describeGeneration({ engine_id: 'enj-one', weights: [{ name: 'solo', value: 'v' }] }),
    'enj-one · solo v')
})

test('⚠ 老条目（这一版之前的 meta.json）没有 weights ⇒ 整段不写，⛔ 不去猜位名', () => {
  assert.equal(describeGeneration({ voice: 'v1' }), '')
  assert.equal(describeGeneration({}), '')
  assert.equal(describeGeneration(null), '')
  // 老条目里可能还留着旧版本写下的那两个键（gpt / sovits）：也不许用。
  assert.equal(describeGeneration({ gpt: 'a.ckpt', sovits: 'b.pth' }), '')
})

test('坏形状不许把整张历史列表带崩', () => {
  assert.equal(describeGeneration({ engine_label: 'E', weights: 'nope' }), 'E')
  assert.equal(describeGeneration({ engine_label: 'E', weights: [null, {}, { name: 'ok', label: 'OK' }] }), 'E · OK -')
})

// 守卫：不许认识任何具体引擎
test('⛔ 这个文件里不许出现任何真实引擎 id 或模型位名字', () => {
  const src = readFileSync(path.join(HERE, 'modelPickers.pure.js'), 'utf8')
  // 只看代码，注释里点名是允许的。
  const code = src
    .split('\n')
    .filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join('\n')
  for (const banned of ['gpt', 'sovits', 'indextts', 'gpt-sovits']) {
    assert.ok(!code.toLowerCase().includes(banned),
      `代码里出现了 "${banned}"，平台不许认识任何一台具体引擎`)
  }
})

// paramsSummaryOf：配方的参数摘要。
//
// 摘要按配方自己带的键渲染，不再写死 top_k / temperature / speed 这几个键名：
// 换一台引擎时那几个键不存在，摘要会显示一串 undefined，而配方里真带的参数一个字都不显示。

test('⭐ 摘要显示配方里真有的键，不显示配方里没有的键', () => {
  const r = paramsSummaryOf({ prompt_text: '你好', spk_id: '中文女' }, null)
  assert.equal(r.count, 2)
  assert.match(r.short, /prompt_text 你好/)
  assert.match(r.short, /spk_id 中文女/)
  // 绝不能出现 undefined：那正是换引擎之后用户看到的东西。
  assert.ok(!r.full.includes('undefined'), '摘要里出现了 undefined')
})

test('⭐ 平台自己的字段不进摘要（它们在别处各自显示了）', () => {
  // 判据：这些字段换任何引擎含义都不变（平台的长相），混进来只会撑成一堵墙。
  const r = paramsSummaryOf({
    seed: -1, pron_overrides: { a: 1 }, han_readings: { b: 2 },
    aux_ref_audio_paths: ['x.wav'], lang_overrides: {},
    temperature: 1.0,
  }, null)
  assert.equal(r.count, 1)
  assert.match(r.short, /temperature 1/)
  for (const k of ['seed', 'pron_overrides', 'han_readings', 'aux_ref_audio_paths', 'lang_overrides']) {
    assert.ok(!r.full.includes(k), `${k} 不该出现在引擎超参摘要里`)
  }
})

test('⭐ 键的顺序按当前引擎的 param_schema 走', () => {
  // 名片顺序 = 作者想让人看的顺序；没有名片就按配方自己的顺序。
  const engine = { param_schema: [{ name: 'b' }, { name: 'a' }, { name: 'zz' }] }
  const r = paramsSummaryOf({ a: 1, b: 2, zz: 3 }, engine)
  assert.equal(r.short, 'b 2 · a 1 · zz 3')     // 按 schema，不按对象字面量顺序
  const r2 = paramsSummaryOf({ zz: 3, a: 1, b: 2 }, engine)
  assert.equal(r2.short, 'b 2 · a 1 · zz 3')    // 输入换顺序，输出不变
})

test('⭐ 名片上没有的键不被丢弃（那台引擎可能还没装进这个项目）', () => {
  // 静默吞掉比显示错更糟：用户会以为这个配方没有那个参数。
  const engine = { param_schema: [{ name: 'known' }] }
  const r = paramsSummaryOf({ known: 1, mystery: 'x' }, engine)
  assert.equal(r.count, 2)
  assert.match(r.short, /mystery x/)
  assert.equal(r.unknown, 1)                     // 「有几个键这台引擎不认识」
})

test('空配方 / 没有 params ⇒ 一条都不编', () => {
  for (const input of [undefined, null, {}, 'not-an-object']) {
    const r = paramsSummaryOf(input, null)
    assert.equal(r.count, 0, `输入 ${JSON.stringify(input)} 不该产生任何条目`)
    assert.equal(r.short, '')
  }
})

test('摘要只显示 limit 个，其余进 full（title 属性里看全部）', () => {
  const r = paramsSummaryOf({ a: 1, b: 2, c: 3, d: 4 }, null, 2)
  assert.equal(r.count, 4)
  assert.equal(r.short, 'a 1 · b 2')
  assert.equal(r.full, 'a 1 · b 2 · c 3 · d 4')
})

test('数组 / 对象值缩成长度和省略号，不整个序列化进界面', () => {
  const r = paramsSummaryOf({ voices: ['a', 'b', 'c'], cfg: { x: 1, y: 2 } }, null)
  assert.match(r.short, /voices \[3\]/)
  assert.match(r.short, /cfg \{…\}/)
  assert.ok(!r.short.includes('x: 1'), '对象值不该整个摊开在摘要里')
})

test('值为 undefined 的键不算一条', () => {
  const r = paramsSummaryOf({ a: 1, b: undefined }, null)
  assert.equal(r.count, 1)
  assert.equal(r.short, 'a 1')
})

// 表头摘要按名片的位长说，不写死两个位。三台引擎的第三位必须出现在这里。
test('⭐ 摘要按位逐个拼：三位的引擎第三位也在，预置组合仍用它的 label', () => {
  const models = [
    { voiceId: 'V1', voiceName: 'Alice', label: 'Preset A', weights: { a: 'a.ckpt', b: 'b.ckpt', c: 'c.ckpt' }, slotMeta: {} },
    { voiceId: 'V2', voiceName: 'Bob', weights: { a: 'a2.ckpt' }, slotMeta: { a: { name: 'A2' } } },
    { voiceId: 'V3', voiceName: 'Carol', weights: { b: 'b3.ckpt' }, slotMeta: { b: { name: 'B3', version: 'v2' } } },
    { voiceId: 'V4', voiceName: 'Dave', weights: { c: 'c4.ckpt' }, slotMeta: { c: { name: 'C4', steps: 8 } } },
  ]
  const slots = ['a', 'b', 'c']
  // 同一角色的三种位都齐 ⇒ 报预置组合的名字。
  assert.equal(compareModelLabel(slots, { a: 'a.ckpt', b: 'b.ckpt', c: 'c.ckpt' }, models, 'V1'), 'Preset A')
  // 跨角色混搭：三位都在摘要里，各自带上自己的注记。
  const label = compareModelLabel(slots, { a: 'a2.ckpt', b: 'b3.ckpt', c: 'c4.ckpt' }, models, 'V2')
  assert.ok(label.includes('Bob / A2'), label)
  assert.ok(label.includes('Carol / B3 [v2]'), label)
  assert.ok(label.includes('Dave / C4 (8)'), label)
  // 某一位没有候选 ⇒ 那一位不出现，不编名字。
  const two = compareModelLabel(['a', 'b'], { a: 'a2.ckpt', b: '(none)' }, models, 'V2')
  assert.equal(two, 'Bob / A2')
  assert.equal(compareModelLabel(slots, {}, models, 'V2'), null)
})
