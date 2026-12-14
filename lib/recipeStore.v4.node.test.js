'use strict'

//  recipeStore v4 ： engine_id / engine_params，以及堵住「静默吃键」
//
//  recipeStore.js 在这一刀之前一个测试都没有，而它是配方唯一的写入口。
//  下面这组先把 v4 的新行为钉住，同时补上 v3 时代就该有的那条：
//  保存成功了、值却没了，是最恶劣的失败形式。

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createRecipeStore } = require('./recipeStore')

function store () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-recipes-'))
  return createRecipeStore(dir)
}

const base = (extra = {}) => Object.assign({
  role: 'alice', name: 'calm',
  reference_audio: 'assets/alice/ref.wav',
  reference_text: '参考文本',
}, extra)

//  新存的配方是 v4

test('v4: 新配方 schema_version = 4', () => {
  const r = store().create(base())
  assert.equal(r.ok, true, r.error)
  assert.equal(r.recipe.schema_version, 4)
})

test('v4: engine_id 存得进、读得出', () => {
  const r = store().create(base({ engine_id: 'indextts2' }))
  assert.equal(r.ok, true, r.error)
  assert.equal(r.recipe.engine_id, 'indextts2')
})

test('v4: 不填 engine_id ⇒ 空字符串（含义是「老路径引擎」，由调用层解析）', () => {
  const r = store().create(base())
  assert.equal(r.recipe.engine_id, '')
})

test('v4: engine_id 形状不合法 ⇒ 报错，不静默吞', () => {
  for (const bad of ['has space', 'a/b', '../x', 'x;y']) {
    const r = store().create(base({ engine_id: bad }))
    assert.equal(r.ok, false, `engine_id "${bad}" 被放行了`)
  }
  assert.equal(store().create(base({ engine_id: 123 })).ok, false)
})

//  engine_params：原样存、原样取

test('⭐ v4: engine_params 原样存原样取 —— 键名、值、嵌套一个都不改', () => {
  const box = {
    emo_alpha: 0.8,
    完全没听说过的键: -999,
    nested: { a: [1, 2, { b: null }] },
    'weird.key-name': 'ok',
    zero: 0, empty: '', no: false,
  }
  const r = store().create(base({ engine_id: 'indextts2', engine_params: { indextts2: box } }))
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.recipe.engine_params.indextts2, box)
})

test('v4: engine_params 形状错（值不是对象）⇒ 报错', () => {
  // 形状是唯一校验的东西：形状错了，调用层就取不到 engine_params[engine_id]，
  // 那才是真的会静默失败。 键名和值一概不看。
  for (const bad of [{ e: 5 }, { e: 'x' }, { e: [1] }, { e: null }]) {
    assert.equal(store().create(base({ engine_params: bad })).ok, false)
  }
})

test('v4: 多台引擎的格子并存，互不影响', () => {
  const r = store().create(base({
    engine_id: 'engine-b',
    engine_params: { 'engine-a': { x: 1 }, 'engine-b': { y: 2 } },
  }))
  assert.deepEqual(r.recipe.engine_params, { 'engine-a': { x: 1 }, 'engine-b': { y: 2 } })
})

//  静默吃键：v3 最恶劣的失败形式

test('⭐⭐ v4: params 里的未知键不再消失 —— 落进本引擎格子', () => {
  // v3 的行为：params 是写死的 16 键白名单，表外的键直接丢掉还照返 200。
  // 用户看到「保存成功」，值却没了。下游作者接一台新引擎时，他的每一个
  // 自定义参数都会这样蒸发 ： 这正是「无法提供工作流插件」的一个具体成因。
  const r = store().create(base({
    engine_id: 'indextts2',
    params: { speed: 1.1, emo_alpha: 0.8, 某个新引擎的参数: 'keep-me' },
  }))
  assert.equal(r.ok, true, r.error)
  assert.equal(r.recipe.engine_params.indextts2.emo_alpha, 0.8, 'emo_alpha 被静默吃掉了')
  assert.equal(r.recipe.engine_params.indextts2['某个新引擎的参数'], 'keep-me')
  // 通用键仍然留在 params 里，前端一个字都不用改
  assert.equal(r.recipe.params.speed, 1.1)
})

test('v4: 引擎未知时未知键收进 _unassigned 占位格，仍然不丢', () => {
  const r = store().create(base({ params: { 未知键: 7 } }))
  assert.equal(r.recipe.engine_params._unassigned['未知键'], 7)
})

test('v4: v3 那 16 个已知键仍然留在 params 里（前端零改动，不制造回归）', () => {
  const r = store().create(base({
    params: { top_k: 15, text_split_method: 'cut5', speed: 1.0, seed: -1 },
  }))
  assert.equal(r.recipe.params.top_k, 15)
  assert.equal(r.recipe.params.text_split_method, 'cut5')
})

//  更新既有配方

test('v4: 更新别的字段时，engine_params 不被清空', () => {
  const s = store()
  s.create(base({ engine_id: 'e1', engine_params: { e1: { x: 1 } } }))
  const r = s.create(base({ engine_id: 'e1', reference_text: '换了文本' }), { force: true })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.recipe.engine_params.e1, { x: 1 }, '更新无关字段把参数格子清空了')
})

test('v4: 显式传 engine_params ⇒ 整包替换（是替换不是合并，语义要明确）', () => {
  const s = store()
  s.create(base({ engine_id: 'e1', engine_params: { e1: { x: 1, y: 2 } } }))
  const r = s.create(base({ engine_id: 'e1', engine_params: { e1: { x: 9 } } }), { force: true })
  assert.deepEqual(r.recipe.engine_params.e1, { x: 9 })
})

test('⛔ recipeStore.js 的代码里不许出现任何具体引擎的名字（纯存储层）', () => {
  const src = fs.readFileSync(path.join(__dirname, 'recipeStore.js'), 'utf8')
  const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  for (const name of ['gpt-sovits', 'gpt_sovits', 'indextts2', 'IndexTTS']) {
    assert.equal(code.includes(name), false, `recipeStore.js 的代码里写死了引擎名 ${name}`)
  }
})

//  weights：按名片的位名分格，位数不限
//
//  位名一律用这台假引擎自己的说法（acoustic / vocoder / codec）：存储层不认识任何
//  一台引擎，也不认识任何一对位名。三个位是这一格存在的理由，两个顶层字段装不下第三位。

const threePins = {
  acoustic: 'assets/alice/models/acoustic.ckpt',
  vocoder: { base: 'asset', path: 'alice/models/vocoder.pth' },
  codec: 'assets/alice/models/codec.bin',
}

test('⭐ v4: weights 按位名存得进读得出，位数不限', () => {
  const s = store()
  const r = s.create(base({ engine_id: 'engine-a', weights: threePins }))
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.recipe.weights, threePins)
  // 读的是盘上那一份，不是内存里的返回值
  assert.deepEqual(s.get('alice', 'calm').weights, threePins)
})

test('v4: weights 的值两种写法都收：裸字符串与 { base, path } 对象，原样存不改写', () => {
  const bare = 'D:/models/绝对路径.ckpt'
  const obj = { base: 'external', path: 'D:/models/x.ckpt', portable: false }
  const r = store().create(base({ weights: { acoustic: bare, vocoder: obj } }))
  assert.equal(r.ok, true, r.error)
  assert.equal(r.recipe.weights.acoustic, bare)
  assert.deepEqual(r.recipe.weights.vocoder, obj)
})

test('⛔ v4: weights 的值形状错 ⇒ 报错且错误里带上位名', () => {
  for (const bad of [5, true, [1], { path: 'x' }, { base: 'nope', path: 'x' }]) {
    const r = store().create(base({ weights: { codec: bad } }))
    assert.equal(r.ok, false, `形状 ${JSON.stringify(bad)} 被放行了`)
    assert.match(r.error, /weights\.codec/, '错误里没有位名，调用方不知道该改哪一位')
  }
})

test('v4: weights 里空值的位不落盘（"" 与 null 都跳过）', () => {
  const r = store().create(base({
    weights: { acoustic: 'assets/a.ckpt', vocoder: '', codec: null },
  }))
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.recipe.weights, { acoustic: 'assets/a.ckpt' })
})

test('⭐ v4: 存了 weights ⇒ 那两个存量字段被清空（一份配方只有一个权重来源）', () => {
  const s = store()
  s.create(base({ gpt_ckpt: 'assets/old-a.ckpt', sovits_pth: 'assets/old-v.pth' }))
  const r = s.create(base({ weights: { acoustic: 'assets/a.ckpt' } }), { force: true })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.recipe.gpt_ckpt, '')
  assert.equal(r.recipe.sovits_pth, '')
  assert.deepEqual(r.recipe.weights, { acoustic: 'assets/a.ckpt' })
  assert.equal(s.get('alice', 'calm').gpt_ckpt, '')
  assert.equal(s.get('alice', 'calm').sovits_pth, '')
})

test('⛔ v4: 已经按位存的配方再收存量字段 ⇒ 报错，不悄悄丢掉第三位', () => {
  const s = store()
  s.create(base({ weights: threePins }))
  for (const patch of [{ gpt_ckpt: 'assets/x.ckpt' }, { sovits_pth: 'assets/y.pth' }]) {
    const r = s.update('alice', 'calm', patch)
    assert.equal(r.ok, false, `存量字段 ${JSON.stringify(patch)} 被放行了`)
    assert.match(r.error, /weights/)
    // 盘上那三份一个都没动
    assert.deepEqual(s.get('alice', 'calm').weights, threePins)
  }
})

test('v4: 更新别的字段时 weights 不被清空', () => {
  const s = store()
  s.create(base({ engine_id: 'engine-a', weights: threePins }))
  const r = s.update('alice', 'calm', { reference_text: '换了文本' })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.recipe.weights, threePins, '更新无关字段把按位钉的权重清空了')
})

test('v4: 显式传 weights ⇒ 整张替换，不是合并', () => {
  const s = store()
  s.create(base({ weights: threePins }))
  const r = s.update('alice', 'calm', { weights: { codec: 'assets/c2.bin' } })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.recipe.weights, { codec: 'assets/c2.bin' })
})

test('⭐ v4: 显式送空表 weights ⇒ 清空全部位，存量字段不复活', () => {
  const s = store()
  s.create(base({ gpt_ckpt: 'assets/a.ckpt', sovits_pth: 'assets/v.pth' }))
  const r = s.update('alice', 'calm', { weights: {} })
  assert.equal(r.ok, true, r.error)
  // 空表落盘会多出一个「有 weights 键但一位都没有」的状态，读取方要额外分辨，
  // 所以这个键不出现；关键是不能让被清掉的存量字段再冒出来。
  assert.equal('weights' in r.recipe, false)
  assert.equal('weights' in s.get('alice', 'calm'), false)
  assert.equal(r.recipe.gpt_ckpt, '', '⛔ 清空所有位之后，存量 gpt_ckpt 又复活了')
  assert.equal(r.recipe.sovits_pth, '', '⛔ 清空所有位之后，存量 sovits_pth 又复活了')
})

test('⭐ v4: 新建时送空表 weights ⇒ 盘上也不出现这个键，两个存量字段为空', () => {
  const r = store().create(base({ weights: {} }))
  assert.equal(r.ok, true, r.error)
  assert.equal('weights' in r.recipe, false)
  assert.equal(r.recipe.gpt_ckpt, '')
  assert.equal(r.recipe.sovits_pth, '')
})

test('⭐ v4: 按位存着的配方送空表 ⇒ 原有位全部清掉，不是保留', () => {
  const s = store()
  s.create(base({ engine_id: 'engine-a', weights: threePins }))
  const r = s.update('alice', 'calm', { weights: {} })
  assert.equal(r.ok, true, r.error)
  assert.equal('weights' in r.recipe, false, '⛔ 空表之后原来的位还留着')
  assert.equal('weights' in s.get('alice', 'calm'), false)
})

test('⛔ v4: 存量配方（只有那两个字段）一个字都没变', () => {
  const s = store()
  const sovits = { base: 'asset', path: 'alice/models/vocoder.pth' }
  const r = s.create(base({ gpt_ckpt: 'assets/a.ckpt', sovits_pth: sovits }))
  assert.equal(r.ok, true, r.error)
  assert.equal(r.recipe.gpt_ckpt, 'assets/a.ckpt')
  assert.deepEqual(r.recipe.sovits_pth, sovits)
  assert.equal('weights' in r.recipe, false)
  assert.equal('weights' in s.get('alice', 'calm'), false)
})

test('v4: schema_version 没有因为 weights 这一格被 bump：新建仍是 4，存量配方保留自己的版本', () => {
  const s = store()
  assert.equal(s.SCHEMA_VERSION, 4)
  const fresh = s.create(base({ name: 'fresh', weights: threePins }))
  assert.equal(fresh.ok, true, fresh.error)
  assert.equal(fresh.recipe.schema_version, 4)
  s.create(base({ name: 'old', schema_version: 2, gpt_ckpt: 'assets/a.ckpt' }))
  const up = s.update('alice', 'old', { weights: { acoustic: 'assets/a.ckpt', vocoder: 'assets/v.pth' } })
  assert.equal(up.ok, true, up.error)
  assert.equal(up.recipe.schema_version, 2, '存量配方被悄悄升级了')
  assert.deepEqual(up.recipe.weights, { acoustic: 'assets/a.ckpt', vocoder: 'assets/v.pth' })
  assert.equal(up.recipe.gpt_ckpt, '')
})

test('⭐ v4: 存量配方换成按位存，只送 weights 就够，不必同时清空那两个字段', () => {
  // update 把整条旧配方并进 payload，继承来的旧值不是调用方的意思。
  // 要求调用方自己记得清空，等于把互斥判据变成每个写入方都要背的一条规矩。
  const s = store()
  s.create(base({ gpt_ckpt: 'assets/a.ckpt', sovits_pth: 'assets/v.pth' }))
  const r = s.update('alice', 'calm', { weights: threePins })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.recipe.weights, threePins)
  assert.equal(r.recipe.gpt_ckpt, '')
  assert.equal(r.recipe.sovits_pth, '')
  assert.deepEqual(s.get('alice', 'calm').weights, threePins)
})

test('⛔ v4: 同一次更新里既送 weights 又送存量字段 ⇒ 拒收，两个来源不许并存', () => {
  const s = store()
  s.create(base({ gpt_ckpt: 'assets/a.ckpt' }))
  const r = s.update('alice', 'calm', { weights: threePins, gpt_ckpt: 'assets/a.ckpt' })
  assert.equal(r.ok, false, '显式送来的存量字段被当成继承值放行了')
  assert.match(r.error, /weights/)
  assert.equal(s.get('alice', 'calm').gpt_ckpt, 'assets/a.ckpt')
  assert.equal('weights' in s.get('alice', 'calm'), false)
})

test('⛔ v4: 强制覆盖时第二次规整失败 ⇒ 返回 invalid，不抛异常也不写盘', () => {
  // 第一次规整没有旧配方可比，第二次有：互斥判据只在第二次命中。
  // 不检查第二次的结果就会把 undefined 写进 JSON.stringify，表现为 500 而不是 400。
  const s = store()
  s.create(base({ weights: threePins }))
  let r
  assert.doesNotThrow(() => { r = s.create(base({ gpt_ckpt: 'assets/x.ckpt' }), { force: true }) })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'invalid')
  assert.match(r.error, /weights/)
  assert.deepEqual(s.get('alice', 'calm').weights, threePins, '拒收了却把盘上那三份改了')
})
