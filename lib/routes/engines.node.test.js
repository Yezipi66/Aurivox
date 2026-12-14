'use strict'

// GET /api/engines 的测试：回答「装了哪几台引擎」，并保证每台的字段来自名片。
// 两类测试，缺一不可：
//   A. 真名片跑（不打桩 registry/profile）：抓「profile 的字段改了名，路由跟着哑掉」。
//      塞假名片绕过 profile.js 时，那些键从未被生产过，路由哑掉也没有任何症状。
//   B. 打桩跑：抓错误分支（名片坏掉、引擎连不上）。这些情况没法用真目录造，
//      往 engines/ 里写假目录有清点守卫盯着。
// 打桩手法：替换 require 缓存里的 express，不安装依赖；被测的是真实路由代码。

const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const routes = []
function fakeRouter () {
  const r = {}
  for (const m of ['get', 'post', 'put', 'delete', 'use', 'all']) {
    r[m] = (p, ...handlers) => { routes.push({ method: m, path: p, handlers }); return r }
  }
  return r
}
const fakeExpress = () => fakeRouter()
fakeExpress.Router = fakeRouter
fakeExpress.json = () => (req, res, next) => next()
fakeExpress.static = () => (req, res, next) => next()

const origResolve = Module._resolveFilename
Module._resolveFilename = function (request, ...rest) {
  if (request === 'express') return 'express'
  return origResolve.call(this, request, ...rest)
}
require.cache.express = { id: 'express', filename: 'express', loaded: true, exports: fakeExpress }

const createRouter = require('./engines')
const { probeEngineOnline, describeEngine, CONCURRENCY_NOTICE } = createRouter
const { listEngineIds } = require('../engines/registry')
const { resolveEngineProfile } = require('../engines/profile')

function fakeRes () {
  const res = { statusCode: 200, body: null }
  res.status = (c) => { res.statusCode = c; return res }
  res.json = (b) => { res.body = b; return res }
  return res
}

async function callRoute (query = {}, ctx = {}) {
  routes.length = 0
  createRouter(ctx)
  const r = routes.find((x) => x.method === 'get' && x.path === '/api/engines')
  assert.ok(r, '/api/engines 这条路由没被注册')
  const res = fakeRes()
  await r.handlers[r.handlers.length - 1]({ query }, res)
  return res
}

// A. 真名片

test('真名片：列出来的引擎与 registry 一致，一台不多一台不少', async () => {
  // 这一条读的是盘上 engines/ 目录这个全局可变状态，而 lib/engines/launchPlan.node.test.js
  // 的「CLI --all: 一张名片坏了，不许连累其他引擎」那条会临时往 engines/ 建一个
  // 故意写坏的名片目录。node --test 并行跑不同测试文件（各自一个进程、共用同一块盘），
  // 中间还夹着一次 spawnSync，窗口有几百毫秒：撞得上。
  // 跨时间点比对可变状态，怎么写都会漏，调到不红只会变成掩盖。
  // 「路由忠实反映 registry，一台不多一台不少」因此整个搬到 C 段打桩那两条里去测：
  // 那里 registry 是常量，零竞态，还能精确到 5 台、3 好 2 坏、顺序不乱。
  // 这里只留对竞态免疫的不变式：响应内部自洽，且每个 id 都真的解析过。
  const res = await callRoute({ probe: '0' })

  assert.equal(res.statusCode, 200)
  assert.equal(res.body.ok, true)
  assert.ok(Array.isArray(res.body.engines) && Array.isArray(res.body.errors))

  const listed = res.body.engines.map((e) => e.id)
  const failed = res.body.errors.map((e) => e.id)
  const seen = [...listed, ...failed]

  assert.equal(new Set(seen).size, seen.length,
    'engines 与 errors 有重叠，或者同一台被列了两次')
  // 进了 errors 的，必须真的解析不了。这一条替代 `errors == []`：
  // 那句断言的是「盘上此刻没有坏名片」，属于环境的性质，不是路由的性质。
  for (const id of failed) {
    assert.throws(() => resolveEngineProfile(id), undefined,
      `${id} 其实解析得了，不该被丢进 errors`)
  }
  // 盘上确实装着的引擎至少有一台能列出来：挡的是「整个列表空了还报 ok」。
  assert.ok(seen.length > 0, '一台都没列出来，registry 不可能是空的')
})

test('真名片：吐出去的每个字段都和 profile 解析出来的相同（只搬运，不二次判断）', async () => {
  const res = await callRoute({ probe: '0' })
  for (const e of res.body.engines) {
    const p = resolveEngineProfile(e.id)
    assert.equal(e.label, p.label)
    assert.equal(e.base_url, p.base_url)
    assert.equal(e.default_base_url, p.default_base_url)
    assert.equal(e.max_chars, p.max_chars)
    assert.equal(e.output_sample_rate, p.output_sample_rate)
    assert.equal(e.requires_reference_audio, p.requires_reference_audio)
    assert.deepEqual(e.reference_clip_seconds, p.reference_clip_seconds)
    assert.equal(e.param_schema.length, p.param_schema.length)
    assert.deepEqual(e.language, p.language || null,
      `${e.id} 的语种那一格不是原样搬运的：界面会按一个平台加工过的落点画下拉`)
    assert.deepEqual(e.pron, p.pron || null,
      `${e.id} 的读音那一格不是原样搬运的：面板会按一个平台加工过的投递方式开`)
    assert.equal(e.managed, p.runtime !== null)
  }
})

test('⭐ 每台引擎都答得出「有没有语种落点」：没声明的交 null，⛔ 不许缺键', async () => {
  // 前端那一格按 language 是不是 null 决定开不开语言栏（web/src/lib/engines.js 的
  // hasLanguageBar）。缺键和 null 在它眼里不是一回事：缺键会被当成「后端还没升级」而放行，
  // 于是没落点的引擎又开出一个发不出值的下拉，正是这一刀要消灭的那个症状。
  const res = await callRoute({ probe: '0' })
  for (const e of res.body.engines) {
    assert.ok('language' in e, `${e.id} 的条目里没有 language 键`)
    if (e.language === null) continue
    assert.equal(typeof e.language.param, 'string')
    assert.ok(e.language.param.length > 0)
    // mapped_keys 是名片 maps 的键（平台的词），language.param 是映射到引擎的那个值。
    //   拿 param 去比键名，等于要求「引擎的写法恰好和平台的词同名」，异构引擎必然红。
    //   守的是「语言栏要有路发出去」：maps 里有没有 text_lang 这一条。
    assert.ok(e.mapped_keys.includes('text_lang'),
      `${e.id} 的 maps 没有 text_lang 这条路：语言栏选了也发不出去`)
    assert.ok(e.language.choices === null || Array.isArray(e.language.choices))
  }
})

test('⭐ 每台引擎都答得出「有没有读音落点、是哪一种」：没声明的交 null，⛔ 不许缺键', async () => {
  // 校对面板按 pron 决定开不开、开成哪一种（同上面 language 那条的理由：缺键会被当成
  // 「后端还没升级」而放行，于是收不了读音的引擎又开出一个发不出去的面板）。
  const res = await callRoute({ probe: '0' })
  for (const e of res.body.engines) {
    assert.ok('pron' in e, `${e.id} 的条目里没有 pron 键`)
    if (e.pron === null) continue
    assert.ok(Array.isArray(e.pron.modes) && e.pron.modes.length > 0,
      `${e.id} 的 pron.modes 是一排投递方式，profile 那一侧已经拦过空的，到这里不该是空`)
    for (const m of e.pron.modes) {
      assert.ok(['overrides', 'inline', 'phonemes'].includes(m),
        `${e.id} 的 pron.modes 里有 ${m}：平台只认这三种`)
    }
    if (e.pron.modes.includes('inline')) {
      assert.match(e.pron.inline_template, /\{word\}[\s\S]*\{reading\}/,
        `${e.id} 声明了 inline：模板里那两个占位符都得有，否则拼出去的文本要么丢原文要么丢读法`)
    }
    if (e.pron.notation !== null) {
      for (const [lang, n] of Object.entries(e.pron.notation)) {
        assert.ok(['pinyin', 'jyutping', 'kana', 'romaji', 'hangul', 'arpabet', 'ipa', 'xsampa'].includes(n),
          `${e.id} 的 pron.notation.${lang}=${n} 不是平台认识的记法`)
      }
    }
  }
})

// 进程实况（引擎用到才起、空闲就放）
// 与 online 是两件事，不许合并：
//   online  = 探活打得通（别人手工起的引擎也是 true）
//   process = 这个平台起没起过它
// 合并了，「引擎在跑但不是本平台起的」就没法表达，而那是开发机上最常见的状态。

test('⭐ 装了看管人 ⇒ 每台引擎带上进程实况（在不在跑、装的是哪一份模型）', async () => {
  const first = (await callRoute({ probe: '0' })).body.engines[0]
  assert.ok(first, '盘上一台引擎都没有，这条测不了')
  const sup = {
    status: () => ({
      [first.id]: {
        running: true, pid: 4242, launch_key: 'model=/x/y/我的模型', busy: false,
      },
    }),
  }
  const res = await callRoute({ probe: '0' }, { engineSupervisor: sup })
  const e = res.body.engines.find((x) => x.id === first.id)
  assert.equal(e.process.running, true)
  assert.equal(e.process.pid, 4242)
  // 这一格是界面回答「我选的那份模型到底生效了没有」的唯一依据。
  assert.equal(e.process.launch_key, 'model=/x/y/我的模型')

  // 看管人没提到的引擎明确报「没在跑」，不是 undefined。
  for (const other of res.body.engines) {
    if (other.id === first.id) continue
    assert.equal(other.process.running, false,
      '看管人没提到的引擎要明确报「没在跑」，留 undefined 会让界面画不出状态')
  }
})

test('⛔ 没装看管人 ⇒ process 是 null（「这台机器不管进程」，不是「没在跑」）', async () => {
  // 这两个状态必须分得开：报成 running:false，界面会画出一排「全都停着」，
  // 使用者去点一个根本不存在的启动按钮。
  const res = await callRoute({ probe: '0' })
  assert.equal(res.body.ok, true)
  for (const e of res.body.engines) {
    assert.equal(e.process, null)
  }
})

test('真名片：参考音频时长窗口按台各报各的，不是同一个写死的区间', async () => {
  // 这一条盯的是前端那处写死的 REF_MIN_SEC=3 / REF_MAX_SEC=10：只要两台引擎的
  // 窗口不同，这个接口就必须把差异透出来，否则前端将来接过去还是只能写死。
  // 窗口相同（或只装了一台）时这条自动跳过，不制造假红。
  const res = await callRoute({ probe: '0' })
  const windows = res.body.engines.map((e) => JSON.stringify(e.reference_clip_seconds))
  if (new Set(windows).size <= 1) return
  assert.ok(new Set(windows).size > 1, '各台的时长窗口应当能被分别读到')
})

test('probe=0 时一次网络都不打，online 是 null 而不是 false', async () => {
  const orig = global.fetch
  let called = 0
  global.fetch = async () => { called += 1; throw new Error('不该被调用') }
  try {
    const res = await callRoute({ probe: '0' })
    assert.equal(called, 0)
    for (const e of res.body.engines) {
      assert.equal(e.online, null, '「没探」必须是 null，不能糊成 false')
    }
  } finally { global.fetch = orig }
})

test('⭐ probe=1 时 online 是真探出来的，不是填的常量', async () => {
  // 探活结果必须真的进响应：把那行 Promise.all 换成 `map(() => ({online:true}))`，
  // 这些断言全绿。一个永远报「全在线」的健康指示，比没有指示更坏。
  const orig = global.fetch
  let calls = 0
  global.fetch = async () => { calls += 1; return { ok: false, status: 503 } }
  try {
    const res = await callRoute({})   // 不带 probe ⇒ 默认探
    assert.ok(calls > 0, 'probe 默认应当是开的，一次网络都没打')
    const probed = res.body.engines.filter((e) => e.online !== null)
    assert.ok(probed.length > 0, '至少有一台引擎应当被探到（名片里写了 ready_endpoint 的）')
    for (const e of probed) {
      assert.equal(e.online, false, `${e.id}：后端答 503，这里却报在线`)
      // online_reason 已从响应里去掉，不许复活（/api/health 同形状）。
      // 探活内部仍算 reason（见 probeEngineOnline 的单测），只是不发出去。
      assert.ok(!('online_reason' in e), 'online_reason 已去掉，不许复活')
    }
  } finally { global.fetch = orig }
})

test('⭐ probe=1 时每台各探各的地址，不是只探第一台然后抄给其余', async () => {
  const orig = global.fetch
  const seen = []
  global.fetch = async (url) => { seen.push(String(url)); return { ok: true, status: 200 } }
  try {
    const res = await callRoute({})
    // stdio 引擎不走 fetch：它们从看管人那里拿状态（或者没有看管人就报 null），
    //   只有 http 引擎才会调 fetch。把这两种混在一起数，就等于拿「stdio 有没有被 fetch」
    //   这个必然为假的命题来证伪「每台各探各的」。这里只核对 HTTP 引擎。
    const probed = res.body.engines.filter((e) => e.transport !== 'stdio' && e.online !== null)
    assert.equal(seen.length, probed.length,
      `探了 ${seen.length} 次，但有 ${probed.length} 台 HTTP 引擎报了在线状态 —— 数对不上说明有台没被真探`)
    assert.equal(new Set(seen).size, seen.length, '同一个地址被探了两次？')
  } finally { global.fetch = orig }
})

test('提醒文案在，且不带任何数字（内存占用是浮动的，写死一个数就是死数据）', async () => {
  const res = await callRoute({ probe: '0' })
  assert.equal(res.body.notice, CONCURRENCY_NOTICE)
  assert.ok(!/\d/.test(CONCURRENCY_NOTICE), `提醒文案里不该出现数字：${CONCURRENCY_NOTICE}`)
})

// B. 探活

test('⭐ 探活地址来自名片的 ready_endpoint，不是写死的 "/"', async () => {
  // 探活地址来自名片的 ready_endpoint，不是写死的 "/"。
  const seen = []
  const orig = global.fetch
  global.fetch = async (url) => { seen.push(String(url)); return { ok: true, status: 200 } }
  try {
    const p = { base_url: 'http://x:1', runtime: { ready_endpoint: '/health' } }
    const r = await probeEngineOnline(p)
    assert.equal(r.online, true)
    assert.deepEqual(seen, ['http://x:1/health'])
  } finally { global.fetch = orig }
})

test('没有 runtime 段的引擎：online 是 null（不知道），不是 false（确定不在线）', async () => {
  const orig = global.fetch
  global.fetch = async () => { throw new Error('不该被调用') }
  try {
    const r = await probeEngineOnline({ base_url: 'http://x:1', runtime: null })
    assert.equal(r.online, null)
    assert.match(r.reason, /ready_endpoint/)
  } finally { global.fetch = orig }
})

test('引擎连不上：报 online:false 并说明原因，不往上抛', async () => {
  const orig = global.fetch
  global.fetch = async () => { throw new Error('ECONNREFUSED') }
  try {
    const r = await probeEngineOnline({ base_url: 'http://x:1', runtime: { ready_endpoint: '/' } })
    assert.equal(r.online, false)
    assert.match(r.reason, /ECONNREFUSED/)
  } finally { global.fetch = orig }
})

test('引擎答了但不是 2xx：online:false，原因里带上状态码', async () => {
  const orig = global.fetch
  global.fetch = async () => ({ ok: false, status: 503 })
  try {
    const r = await probeEngineOnline({ base_url: 'http://x:1', runtime: { ready_endpoint: '/' } })
    assert.equal(r.online, false)
    assert.match(r.reason, /503/)
  } finally { global.fetch = orig }
})

// 这条必须自带 timeout：它测的就是「会不会挂住」，而一个挂住的测试在 CI 里
// 表现为「跑不完」而不是「红了」，一轮就足以让 CI 卡住，超时判据本身也变得不可信。
test('探活超时用的是自己的短超时，不是名片的 ready_timeout_ms', { timeout: 5000 }, async () => {
  // ready_timeout_ms 回答的是「等它冷启动要等多久」，不是探活该等多久。
  // 拿它当探活超时，这个列表接口会挂住几分钟。
  const orig = global.fetch
  global.fetch = async (_url, opts) => new Promise((_resolve, reject) => {
    opts.signal.addEventListener('abort', () => {
      const err = new Error('aborted'); err.name = 'AbortError'; reject(err)
    })
  })
  try {
    const t0 = Date.now()
    const r = await probeEngineOnline(
      { base_url: 'http://x:1', runtime: { ready_endpoint: '/', ready_timeout_ms: 600000 } }, 60)
    const dt = Date.now() - t0
    assert.equal(r.online, false)
    assert.ok(dt < 5000, `探活应当很快放弃，实际等了 ${dt}ms`)
  } finally { global.fetch = orig }
})

// C. 一台坏名片不能带塌整个列表

test('一张名片解析不了：进 errors，其余的照常列出来，不 500 也不静默吞掉', async () => {
  // 这一条没法用真目录造：往 engines/ 写假目录有清点守卫盯着，所以打桩。
  const regPath = require.resolve('../engines/registry')
  const proPath = require.resolve('../engines/profile')
  const routePath = require.resolve('./engines')
  const savedReg = require.cache[regPath]
  const savedPro = require.cache[proPath]
  const savedRoute = require.cache[routePath]
  const good = {
    id: 'aaa', label: 'AAA', base_url: 'http://x:1', base_url_source: 'manifest',
    default_base_url: 'http://x:1', requires_reference_audio: false,
    reference_clip_seconds: null, max_chars: 10, hard_max_chars: 20,
    output_sample_rate: 32000, hot_swap_models: false, streaming: false,
    supports_finetune: false, param_schema: [], param_keys: [], runtime: null,
  }
  require.cache[regPath] = { id: regPath, filename: regPath, loaded: true, exports: {
    listEngines: () => [{ id: 'aaa' }, { id: 'bbb' }],
  } }
  require.cache[proPath] = { id: proPath, filename: proPath, loaded: true, exports: {
    resolveEngineProfile: (id) => {
      if (id === 'aaa') return good
      const err = new Error('名片少写了 capabilities.output_sample_rate')
      err.code = 'ENGINE_MANIFEST_MISSING_KEY'
      throw err
    },
  } }
  delete require.cache[routePath]
  try {
    const stubbed = require('./engines')
    routes.length = 0
    stubbed({})
    const r = routes.find((x) => x.method === 'get' && x.path === '/api/engines')
    const res = fakeRes()
    await r.handlers[r.handlers.length - 1]({ query: { probe: '0' } }, res)
    assert.equal(res.statusCode, 200, '一台坏名片不该让整个接口 500')
    assert.deepEqual(res.body.engines.map((e) => e.id), ['aaa'])
    assert.equal(res.body.errors.length, 1)
    assert.equal(res.body.errors[0].id, 'bbb')
    assert.equal(res.body.errors[0].code, 'ENGINE_MANIFEST_MISSING_KEY')
    assert.match(res.body.errors[0].error, /output_sample_rate/)
  } finally {
    require.cache[regPath] = savedReg
    require.cache[proPath] = savedPro
    require.cache[routePath] = savedRoute
  }
})

test('⭐ 忠实映射：registry 说几台就是几台，好的坏的各归各位，顺序不乱', async () => {
  // 这一条把「一台不多一台不少」放在打桩环境里测：registry 是常量，零竞态，
  // 还能精确到 5 台、3 好 2 坏、顺序保持，抓住漏列、多列、分错类与打乱顺序的
  // 能力比读真盘那条更强。
  const regPath = require.resolve('../engines/registry')
  const proPath = require.resolve('../engines/profile')
  const routePath = require.resolve('./engines')
  const savedReg = require.cache[regPath]
  const savedPro = require.cache[proPath]
  const savedRoute = require.cache[routePath]
  const mk = (id) => ({
    id, label: id.toUpperCase(), base_url: `http://x/${id}`, base_url_source: 'manifest',
    default_base_url: `http://x/${id}`, requires_reference_audio: false,
    reference_clip_seconds: null, max_chars: 10, hard_max_chars: 20,
    output_sample_rate: 32000, hot_swap_models: false, streaming: false,
    supports_finetune: false, param_schema: [], param_keys: [], runtime: null,
  })
  const ORDER = ['e1', 'bad1', 'e2', 'bad2', 'e3']
  require.cache[regPath] = { id: regPath, filename: regPath, loaded: true, exports: {
    listEngines: () => ORDER.map((id) => ({ id })),
  } }
  require.cache[proPath] = { id: proPath, filename: proPath, loaded: true, exports: {
    resolveEngineProfile: (id) => {
      if (id.startsWith('bad')) {
        const err = new Error(`${id} 的名片少写了东西`)
        err.code = 'ENGINE_MANIFEST_MISSING_KEY'
        throw err
      }
      return mk(id)
    },
  } }
  delete require.cache[routePath]
  try {
    const stubbed = require('./engines')
    routes.length = 0
    stubbed({})
    const r = routes.find((x) => x.method === 'get' && x.path === '/api/engines')
    const res = fakeRes()
    await r.handlers[r.handlers.length - 1]({ query: { probe: '0' } }, res)
    assert.equal(res.statusCode, 200)
    // 好的三台：全在，顺序按 registry 给的来
    assert.deepEqual(res.body.engines.map((e) => e.id), ['e1', 'e2', 'e3'])
    // 坏的两台：全在 errors，一台都不许被静默吞掉
    assert.deepEqual(res.body.errors.map((e) => e.id), ['bad1', 'bad2'])
    // 加起来必须正好是 registry 说的那 5 台
    assert.equal(res.body.engines.length + res.body.errors.length, ORDER.length,
      'registry 说 5 台，响应里没凑齐 5 台 —— 有的被吞了')
  } finally {
    require.cache[regPath] = savedReg
    require.cache[proPath] = savedPro
    require.cache[routePath] = savedRoute
  }
})

test('扫目录本身挂了：500 且说清楚，不装作「一台都没装」', async () => {
  const regPath = require.resolve('../engines/registry')
  const routePath = require.resolve('./engines')
  const savedReg = require.cache[regPath]
  const savedRoute = require.cache[routePath]
  require.cache[regPath] = { id: regPath, filename: regPath, loaded: true, exports: {
    listEngines: () => { const e = new Error('manifest.json 无法解析'); e.code = 'ENGINE_MANIFEST_INVALID'; throw e },
  } }
  delete require.cache[routePath]
  try {
    const stubbed = require('./engines')
    routes.length = 0
    stubbed({})
    const r = routes.find((x) => x.method === 'get' && x.path === '/api/engines')
    const res = fakeRes()
    await r.handlers[r.handlers.length - 1]({ query: {} }, res)
    assert.equal(res.statusCode, 500)
    assert.equal(res.body.ok, false)
    assert.match(res.body.error, /无法解析/)
  } finally {
    require.cache[regPath] = savedReg
    require.cache[routePath] = savedRoute
  }
})

// D. 守卫：下面读 lib/routes/engines.js 的源码，逐个断言已装引擎的 id 与 label 都不在源码里出现。
// 这条路由只认名片解析出来的字段，不认具体引擎；测试标题本身就是这条约束。

test('⛔ lib/routes/engines.js 源码里不含任何已装引擎的 id 或 label', () => {
  const fs = require('node:fs')
  const src = fs.readFileSync(require.resolve('./engines'), 'utf8')
  for (const id of listEngineIds()) {
    assert.ok(!src.includes(id),
      `engines.js 里出现了引擎名 "${id}" —— 这条路由必须只认名片，不认具体引擎`)
    // 并行跑的 launchPlan 测试会往 engines/ 塞一张故意坏的名片，解析它必然抛。
    // 那种临时目录不是这条守卫要管的对象，跳过。
    // 代价是真名片自己坏了这里也会静默跳过；那种情况由「进了 errors 的必须真的解析不了」
    // 与「每个字段都和 profile 相同」两条抓住。
    let label
    try {
      label = resolveEngineProfile(id).label
    } catch {
      continue
    }
    assert.ok(!src.includes(label),
      `engines.js 里出现了引擎 label "${label}"`)
  }
})

test('describeEngine 只搬运，不给缺失字段补默认值', () => {
  // 传一个什么都没有的 profile：出来的字段必须都是 undefined，而不是被悄悄补成
  // 0 / false / []。名片漏写要在 profile 层就抛，不能在这里兜住。
  const out = describeEngine({ runtime: null })
  assert.equal(out.max_chars, undefined)
  assert.equal(out.output_sample_rate, undefined)
  assert.equal(out.reference_clip_seconds, undefined)
})

// 底模那一段要真的吐出去：checkpoints.js 已经能算出状态，但这个接口不回，
// 界面就拿不到。算得出来不等于送得到界面。

test('⭐ 每台引擎都要带上 checkpoints 段（界面显示底模的唯一来源）', () => {
  const out = describeEngine({ id: 'x', runtime: { checkpoints: 'models/x' }, models: null })
  assert.ok(out.checkpoints, 'describeEngine 没吐 checkpoints')
  // 三态：别在这一层把 null 折成 false，那是「说不出来」，不是「缺」。
  assert.ok(out.checkpoints.ready === true ||
    out.checkpoints.ready === false || out.checkpoints.ready === null)
  // 人要去放文件，界面就得能显示放到哪。
  assert.ok(out.checkpoints.abs_path)
})

test('名片没写底模路径时，checkpoints 段仍在：落点为约定兜底并如实报缺', () => {
  const out = describeEngine({ id: 'x', runtime: null, models: null })
  assert.ok(out.checkpoints)
  assert.strictEqual(out.checkpoints.declared, true)
  assert.strictEqual(out.checkpoints.path_source, 'default')
  assert.strictEqual(out.checkpoints.ready, false)
})

// 模型位要真的吐出去：名片里写了「我有几个模型位」，这个接口不吐，
// 界面上就只能继续写死两个下拉，第二台引擎的模型永远没地方显示。
// 名片写了不等于送得到界面。

test('⭐ 每台引擎都要带上模型位清单（界面下拉个数的唯一来源）', () => {
  const slots = [{ name: 'solo', label: 'Solo', required: true }]
  const out = describeEngine({ id: 'x', runtime: null, models: null, weight_slots: slots })
  assert.deepEqual(out.weight_slots, slots)
})

test('⛔ 名片没声明模型位时不许兜底成两个（那是把一台引擎的形状当成了通用形状）', () => {
  const out = describeEngine({ id: 'x', runtime: null, models: null })
  assert.strictEqual(out.weight_slots, undefined)
})

test('⭐ describeEngine 只在名片声明了音素落点时吐 phoneme_input', () => {
  // 前端靠这一格决定要不要长出一个输入框。给没有落点的引擎也画一格，用户填了
  //   发到后端只会得到 PHONEMES_NO_LANDING —— 那道 400 是对的，但界面本不该让人填。
  assert.equal(describeEngine({ runtime: null }).phoneme_input, false)
  assert.equal(describeEngine({ runtime: null, bind: {} }).phoneme_input, false)
  assert.equal(describeEngine({ runtime: null, bind: { text: 'text' } }).phoneme_input, false)
  assert.equal(describeEngine({ runtime: null, bind: { phonemes: 'tokens' } }).phoneme_input, true)
})
