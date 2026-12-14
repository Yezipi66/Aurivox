'use strict'

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const { EngineSupervisor } = require('./supervisor')

//  假的世界：假进程、假网络、假时钟
// 这一层最值钱的用例全是「实际使用时很难复现」的那几种：引擎起来就崩、
// 靠真引擎去测，这三种一个都测不到。
//   探活一直不通且日志毫无动静、腾地方腾掉了正在合成的那一台。

function makeWorld(over = {}) {
  const w = {
    t: 1000,
    spawned: [],
    killed: [],
    logs: [],
    // 第 n 次探活的结果。默认第一次就上线。
    probeResults: over.probeResults || [true],
    probeCalls: [],
    slept: 0,
  }
  w.deps = {
    now: () => w.t,
    sleep: async (ms) => { w.slept += ms; w.t += ms },
    log: (l) => w.logs.push(l),
    env: over.env || {},
    loadProfile: (id) => w.profiles[id],
    buildPlan: over.buildPlan || ((profile, opts) => ({
      id: profile.id,
      launchable: !!profile.runtime,
      base_url: profile.base_url || 'http://127.0.0.1:9999',
      ready_url: 'http://127.0.0.1:9999/health',
      ready_timeout_ms: (profile.runtime && profile.runtime.ready_timeout_ms) || 5000,
      checkpoints: opts.checkpointsOverride || null,
      _opts: opts,
    })),
    spawn: over.spawn || (async (plan) => {
      const proc = { pid: 100 + w.spawned.length, exitCode: null, kill() { w.killed.push(plan.id) } }
      w.spawned.push({ plan, proc })
      return proc
    }),
    probe: async (url, ms) => {
      w.probeCalls.push(url)
      const r = w.probeResults[Math.min(w.probeCalls.length - 1, w.probeResults.length - 1)]
      return !!r
    },
    onStopped: over.onStopped,
  }
  w.sup = new EngineSupervisor(w.deps)
  return w
}

function prof(id, slots, over = {}) {
  return Object.assign({
    id,
    label: id,
    base_url: `http://127.0.0.1:${9000 + id.length}`,
    weight_slots: slots,
    runtime: { ready_endpoint: '/health', ready_timeout_ms: 5000, preload: true },
  }, over)
}

const LAUNCH = [{ name: 'model', applies_at: 'launch' }]
const CALL = [{ name: 'a', applies_at: 'call', param: 'pa' }]

//  起 / 复用 / 重开

test('第一次用到 ⇒ 起一次，等它上线', async () => {
  const w = makeWorld()
  const r = await w.sup.ensure(prof('e1', LAUNCH), { model: '/a' })
  assert.equal(r.action, 'start')
  assert.equal(w.spawned.length, 1)
  assert.equal(w.probeCalls.length, 1)
})

test('⭐ 第二次用同一份 ⇒ 直接用，不再起（这是常态路径，起一次要一分钟）', async () => {
  const w = makeWorld()
  const p = prof('e1', LAUNCH)
  await w.sup.ensure(p, { model: '/a' })
  const r = await w.sup.ensure(p, { model: '/a' })
  assert.equal(r.action, 'reuse')
  assert.equal(w.spawned.length, 1, '起了第二次 = 用户白等一分钟')
  assert.equal(r.waited_ms, 0)
})

test('⭐⭐⭐ 换一份模型 ⇒ 关掉再带着新的起一次', async () => {
  // 这就是「界面上选了模型不生效、还不报错」的修法。
  const w = makeWorld({ probeResults: [true, true] })
  const p = prof('e1', LAUNCH)
  await w.sup.ensure(p, { model: 'assets/x/models/e1/model/one' })
  const r = await w.sup.ensure(p, { model: 'assets/x/models/e1/model/two' })
  assert.equal(r.action, 'relaunch')
  assert.equal(w.killed.length, 1, '不关掉就再起一个 = 两份内存同时吃着')
  assert.equal(w.spawned.length, 2)
  assert.equal(w.spawned[1].plan._opts.checkpointsOverride,
    'assets/x/models/e1/model/two',
    '⛔ 重开了却没把新选的那一份送进去 = 白重开一次，声音还是旧的')
})

// 正在合成的时候，不许被另一份模型的请求腰斩
//
// 这是上面那条 relaunch 的背面，而且是实际使用时最难查的一种坏：
//   A 正在合成 → B 选了同一台引擎的另一份底模 → 进程被重开
//   ⇒ A 拿到半截 WAV / 一句引擎原话报错，B 那边一切正常。
// 坏的是 A、动手的是 B、报错的地方跟原因隔着两个人。

test('⛔⛔⛔ 正在给别人合成时，另一份模型的请求被当场拒绝 —— ⛔ 不许关掉进程', async () => {
  const w = makeWorld({ probeResults: [true, true] })
  const p = prof('e1', LAUNCH)
  await w.sup.ensure(p, { model: '/one' })
  w.sup.markBusy('e1', true)                 // A 开始合成

  await assert.rejects(
    () => w.sup.ensure(p, { model: '/two' }), // B 来了，要另一份
    (err) => {
      assert.equal(err.code, 'ENGINE_BUSY_OTHER_WEIGHT')
      assert.ok(/正在执行另一次合成/.test(err.message),
        '错误里必须说清「为什么现在不行」，只给一个错误码 = 用户以为坏了')
      return true
    })

  assert.equal(w.killed.length, 0, '⛔ 关掉了 = A 那一次合成当场腰斩，这正是本条要挡的事')
  assert.equal(w.spawned.length, 1, '⛔ 又起了一个 = 两份约 6G 同时吃着')
})

test('⭐ 忙完之后（markBusy false），同一个请求照常 relaunch —— 拒绝是暂时的，不是永久的', async () => {
  const w = makeWorld({ probeResults: [true, true] })
  const p = prof('e1', LAUNCH)
  await w.sup.ensure(p, { model: '/one' })
  w.sup.markBusy('e1', true)
  await assert.rejects(() => w.sup.ensure(p, { model: '/two' }))
  w.sup.markBusy('e1', false)                // A 跑完了

  const r = await w.sup.ensure(p, { model: '/two' })
  assert.equal(r.action, 'relaunch')
  assert.equal(w.spawned[1].plan._opts.checkpointsOverride, '/two')
})

test('⭐ 正在合成时，要的**就是同一份**模型 ⇒ 照常 reuse（并发是引擎自己的事）', async () => {
  const w = makeWorld()
  const p = prof('e1', LAUNCH)
  await w.sup.ensure(p, { model: '/one' })
  w.sup.markBusy('e1', true)
  const r = await w.sup.ensure(p, { model: '/one' })
  assert.equal(r.action, 'reuse')
  assert.equal(w.killed.length, 0)
})

test('⭐ 只有 call 位的引擎正在合成时，换模型不受影响 —— 它根本不重开进程', async () => {
  const w = makeWorld()
  const p = prof('e1', CALL)
  await w.sup.ensure(p, { a: '/one' })
  w.sup.markBusy('e1', true)
  const r = await w.sup.ensure(p, { a: '/two' })
  assert.equal(r.action, 'reuse',
    'call 位的模型是进程活着时喂进去的 ⇒ 没有腰斩的风险，不该被这条拒绝挡住')
})

test('⭐ 只有调用时换的位 ⇒ 换来换去都不重开', async () => {
  const w = makeWorld({ probeResults: [true, true] })
  const p = prof('e2', CALL)
  await w.sup.ensure(p, { a: '/one' })
  const r = await w.sup.ensure(p, { a: '/two' })
  assert.equal(r.action, 'reuse')
  assert.equal(w.spawned.length, 1)
})

test('⭐ 起进程时送进去的是**这一次选中**的那一份', async () => {
  const w = makeWorld()
  await w.sup.ensure(prof('e1', LAUNCH), { model: 'assets/a/models/e1/model/mine' })
  assert.equal(w.spawned[0].plan._opts.checkpointsOverride, 'assets/a/models/e1/model/mine')
})

test('没选 ⇒ 不顶替，用名片声明的底模', async () => {
  const w = makeWorld()
  await w.sup.ensure(prof('e1', LAUNCH), {})
  assert.ok(!w.spawned[0].plan._opts.checkpointsOverride)
})

test('⛔ 端口用**启动脚本已经定下来**的那个（那 90 行端口逻辑不搬过来）', async () => {
  const w = makeWorld()
  const p = prof('e1', LAUNCH)
  p.base_url = 'http://127.0.0.1:9903'   // 脚本挪过端口，写进了环境变量
  await w.sup.ensure(p, {})
  assert.equal(w.spawned[0].plan._opts.port, 9903)
})

//  常驻上限

test('⭐ 超过常驻上限 ⇒ 关掉最久没用的那一台', async () => {
  const w = makeWorld({ probeResults: [true, true, true] })
  await w.sup.ensure(prof('a', CALL), {}); w.t += 100
  await w.sup.ensure(prof('bb', CALL), {}); w.t += 100
  assert.equal(w.killed.length, 0)
  await w.sup.ensure(prof('ccc', CALL), {})
  assert.deepEqual(w.killed, ['a'])
})

test('上限可以从环境变量调（⛔ 不进名片：契约把排队/上限归给平台）', async () => {
  const w = makeWorld({ env: { AURIVOX_ENGINE_CAP: '1' }, probeResults: [true, true] })
  assert.equal(w.sup.cap, 1)
  await w.sup.ensure(prof('a', CALL), {}); w.t += 100
  await w.sup.ensure(prof('bb', CALL), {})
  assert.deepEqual(w.killed, ['a'])
})

test('环境变量写了垃圾 ⇒ 退回默认值，不崩', () => {
  const w = makeWorld({ env: { AURIVOX_ENGINE_CAP: 'abc', AURIVOX_ENGINE_IDLE_MS: '-5' } })
  assert.equal(w.sup.cap, 2)
  assert.equal(w.sup.idleMs, 600000)
})

test('⛔ 正在合成的那一台不会被腾掉', async () => {
  const w = makeWorld({ env: { AURIVOX_ENGINE_CAP: '1' }, probeResults: [true, true] })
  await w.sup.ensure(prof('a', CALL), {})
  w.sup.markBusy('a', true)
  w.t += 100
  await w.sup.ensure(prof('bb', CALL), {})
  assert.deepEqual(w.killed, [], '把正在出声的那一台关掉 = 用户这一次请求当场失败')
})

//  空闲释放

test('⭐⭐ 空闲够久的按需引擎会被放掉（内存该吐就吐）', async () => {
  const w = makeWorld({ env: { AURIVOX_ENGINE_IDLE_MS: '1000' } })
  await w.sup.ensure(prof('e1', LAUNCH), {})
  w.t += 1000
  assert.deepEqual(w.sup.sweep(), ['e1'])
  assert.deepEqual(w.killed, ['e1'])
  assert.deepEqual(w.sup.sweep(), [], '放过一次就不该再放第二次')
})

test('进程只是个壳的那一档，空闲再久也不放（关掉省不下，重开还白等）', async () => {
  const w = makeWorld({ env: { AURIVOX_ENGINE_IDLE_MS: '1000' } })
  await w.sup.ensure(prof('e2', CALL), {})
  w.t += 999999
  assert.deepEqual(w.sup.sweep(), [])
})

test('⛔ 正在合成时不放，哪怕已经"空闲"很久（长文本一跑就是几分钟）', async () => {
  const w = makeWorld({ env: { AURIVOX_ENGINE_IDLE_MS: '1000' } })
  await w.sup.ensure(prof('e1', LAUNCH), {})
  w.sup.markBusy('e1', true)
  w.t += 999999
  assert.deepEqual(w.sup.sweep(), [])
})

test('合成结束后重新计时', async () => {
  const w = makeWorld({ env: { AURIVOX_ENGINE_IDLE_MS: '1000' } })
  await w.sup.ensure(prof('e1', LAUNCH), {})
  w.t += 999999
  w.sup.markBusy('e1', false)     // 刚用完
  assert.deepEqual(w.sup.sweep(), [])
  w.t += 1000
  assert.deepEqual(w.sup.sweep(), ['e1'])
})

//  起不来 / 上不了线

test('⭐⭐ 起来就崩 ⇒ 当场说「刚起来就退出了」，⛔ 不要枯等满预算再报超时', async () => {
  // 报超时会把人指向"机器太慢"，而真相是引擎启动时抛异常退出了，日志里写着。
  const w = makeWorld({ probeResults: [false] })
  w.deps.spawn = async (plan) => {
    const proc = { pid: 7, exitCode: 1, kill() { w.killed.push(plan.id) } }
    w.spawned.push({ plan, proc })
    return proc
  }
  const sup = new EngineSupervisor(w.deps)
  await assert.rejects(() => sup.ensure(prof('e1', LAUNCH), {}), (e) => {
    assert.equal(e.code, 'ENGINE_EXITED_EARLY')
    assert.match(e.message, /退出/)
    assert.match(e.message, /log/, '必须指到日志文件，否则用户下一步不知道看哪儿')
    return true
  })
  assert.equal(w.slept, 0, '崩了还睡了一轮 = 白等')
  assert.equal(sup.status().e1, undefined, '起失败的进程不许留在册子里')
})

test('⭐⭐⭐ 早退时把日志末尾带进错误里，⛔ 不是只说「去看日志文件」', async () => {
  // 引擎起不来时真正的原因在 logs/<id>.err.log 的末尾：缺模块、权重路径、
  //   torch 版本。只给一个路径等于把翻文件的事推给用户。
  const os = require('node:os')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-sup-log-'))
  const errLog = path.join(dir, 'e1.err.log')
  fs.writeFileSync(errLog,
    'loading config\nTraceback (most recent call last):\n'
    + "ModuleNotFoundError: No module named 'pynini'\n", 'utf8')
  try {
    const w = makeWorld({ probeResults: [false] })
    w.deps.spawn = async (plan) => ({
      pid: 7, exitCode: 2, kill() {},
      logPaths: { out: path.join(dir, 'e1.log'), err: errLog },
    })
    const sup = new EngineSupervisor(w.deps)
    await assert.rejects(() => sup.ensure(prof('e1', LAUNCH), {}), (e) => {
      assert.equal(e.code, 'ENGINE_EXITED_EARLY')
      assert.match(e.message, /No module named 'pynini'/,
        '日志里的最后一行要出现在错误里，用户才知道缺哪个包')
      assert.match(e.log_tail, /ModuleNotFoundError/, '完整日志另行保存一份')
      return true
    })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('⭐⭐ 探活一直探不通且日志毫无动静 ⇒ 判真卡死，报错并收掉进程', async () => {
  const w = makeWorld({ probeResults: [false] })
  w.deps.stallMs = 100
  const sup = new EngineSupervisor(w.deps)
  const p = prof('e1', LAUNCH)
  // 名片里的 ready_timeout_ms 不再是失败判据：这里写多大都不影响结果。
  p.runtime.ready_timeout_ms = 3000
  await assert.rejects(() => sup.ensure(p, {}), (e) => {
    assert.equal(e.code, 'ENGINE_READY_TIMEOUT')
    assert.match(e.message, /没有任何新日志/, '卡死判据说的是日志，不是预算')
    return true
  })
  assert.deepEqual(w.killed, ['e1'], '判卡死就该把它收掉，不能留一个僵尸占着端口')
})

test('⭐ 加载慢但日志一直在动 ⇒ 不按墙钟掐，一直等到上线', async () => {
  // 日志指纹用真文件：每轮探活之间往日志里追加一行，模拟加载还在吐进度。
  const osx = require('node:os')
  const dir = fs.mkdtempSync(path.join(osx.tmpdir(), 'sup-log-'))
  const logFile = path.join(dir, 'e1.log')
  fs.writeFileSync(logFile, 'boot\n')
  try {
    const w = makeWorld({ probeResults: [false, false, false, true] })
    w.deps.stallMs = 500
    w.deps.spawn = async (plan) => ({ pid: 42, exitCode: null,
      kill() { w.killed.push(plan.id) },
      logPaths: { log: logFile, err: logFile } })
    const baseProbe = w.deps.probe
    w.deps.probe = async (url, ms) => {
      fs.appendFileSync(logFile, 'loading chunk\n')
      return baseProbe(url, ms)
    }
    const sup = new EngineSupervisor(w.deps)
    const p = prof('e1', LAUNCH)
    // 旧逻辑下这个预算会在第一轮探活后就到点：改卡死判定后，日志在动就不许报超时。
    p.runtime.ready_timeout_ms = 10
    await sup.ensure(p, {})
    assert.equal(w.probeCalls.length, 4)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('⭐ 探活一开始不通、后来通了 ⇒ 正常上线（冷启动就是这样的）', async () => {
  const w = makeWorld({ probeResults: [false, false, true] })
  const r = await w.sup.ensure(prof('e1', LAUNCH), {})
  assert.equal(r.action, 'start')
  assert.equal(w.probeCalls.length, 3)
  assert.ok(r.waited_ms > 0)
})

test('探活自己抛异常（连接被拒）⇒ 当成"还没上线"继续等，不是致命错', async () => {
  const w = makeWorld()
  let n = 0
  w.deps.probe = async () => { n += 1; if (n < 3) throw new Error('ECONNREFUSED'); return true }
  const sup = new EngineSupervisor(w.deps)
  const r = await sup.ensure(prof('e1', LAUNCH), {})
  assert.equal(r.action, 'start')
})

test('spawn 自己就失败 ⇒ 报得出是哪台引擎', async () => {
  const w = makeWorld()
  w.deps.spawn = async () => { throw new Error('python 不在这儿') }
  const sup = new EngineSupervisor(w.deps)
  await assert.rejects(() => sup.ensure(prof('e1', LAUNCH), {}), (e) => {
    assert.equal(e.code, 'ENGINE_SPAWN_FAILED')
    assert.match(e.message, /e1/)
    return true
  })
})

//  边界

test('⭐ 名片没写 runtime（作者自己起的引擎）⇒ 放行，⛔ 不假装起了它', async () => {
  const w = makeWorld()
  const p = prof('e9', CALL, { runtime: null })
  const r = await w.sup.ensure(p, {})
  assert.equal(r.action, 'not-ours')
  assert.equal(r.base_url, p.base_url)
  assert.equal(w.spawned.length, 0)
})

test('⭐⭐ 两个「开进程那一步吃进去」的位 ⇒ 当场拒绝，⛔ 不许挑一个送', async () => {
  // 静默丢掉第二个的表现是「选了不生效、不报错、声音不对」
  // 这个仓库里最难查的一种坏法。
  const w = makeWorld()
  const p = prof('e1', [
    { name: 'aa', applies_at: 'launch' },
    { name: 'bb', applies_at: 'launch' },
  ])
  await assert.rejects(() => w.sup.ensure(p, { aa: '/1', bb: '/2' }), (e) => {
    assert.equal(e.code, 'ENGINE_TOO_MANY_LAUNCH_SLOTS')
    assert.match(e.message, /aa/)
    assert.match(e.message, /bb/, '两个位的名字都要说出来，接引擎的人才知道改哪儿')
    return true
  })
  assert.equal(w.spawned.length, 0)
})

test('没给引擎 ⇒ 报得清楚，不是 undefined 崩在里面', async () => {
  const w = makeWorld()
  await assert.rejects(() => w.sup.ensure(null, {}), (e) => e.code === 'ENGINE_UNKNOWN')
})

test('关一台没在跑的 ⇒ 什么都不做，不抛（幂等）', () => {
  const w = makeWorld()
  assert.equal(w.sup.stop('nobody'), false)
})

test('⭐ stop() 通知调用方该引擎已关闭（执行器据此作废该地址的驻留）', async () => {
  const stopped = []
  const w = makeWorld({ onStopped: (id) => stopped.push(id) })
  await w.sup.ensure(prof('e1', LAUNCH), { model: '/a' })
  assert.equal(w.sup.stop('e1', '空闲'), true)
  assert.deepEqual(stopped, ['e1'])
  assert.equal(w.sup.stop('e1'), false)
  assert.deepEqual(stopped, ['e1'], '未在运行的进程没有可作废的驻留')
})

test('⭐ 进程自行退出（异常终止、被系统终止）也通知调用方：不通知时，下一次合成会认为权重已经切换过，实际用默认权重合成', async () => {
  const { EventEmitter } = require('node:events')
  const stopped = []
  const w = makeWorld({ onStopped: (id) => stopped.push(id) })
  let proc = null
  w.deps.spawn = async (plan) => {
    proc = new EventEmitter()
    proc.pid = 1
    proc.exitCode = null
    proc.kill = () => { w.killed.push(plan.id) }
    w.spawned.push({ plan, proc })
    return proc
  }
  const sup = new EngineSupervisor(w.deps)
  await sup.ensure(prof('e1', CALL), {})
  assert.deepEqual(stopped, [], '还在跑，不该报退出')
  proc.exitCode = 1
  proc.emit('exit', 1, null)
  assert.deepEqual(stopped, ['e1'])
  assert.equal(sup.status().e1, undefined, '退出即移除记录，下一次合成才会重新启动进程')
  await sup.ensure(prof('e1', CALL), {})
  assert.equal(w.spawned.length, 2, '异常退出后需要真正重新启动一个进程')
})

test('kill 自己抛异常 ⇒ 咽掉，册子照样清干净', async () => {
  const w = makeWorld()
  w.deps.spawn = async (plan) => {
    const proc = { pid: 1, exitCode: null, kill() { throw new Error('已经没了') } }
    w.spawned.push({ plan, proc })
    return proc
  }
  const sup = new EngineSupervisor(w.deps)
  await sup.ensure(prof('e1', LAUNCH), {})
  assert.equal(sup.stop('e1'), true)
  assert.equal(sup.status().e1, undefined, '关不掉就赖在册子里 = 这台引擎再也起不来了')
})

test('全部关掉', async () => {
  const w = makeWorld({ probeResults: [true, true] })
  await w.sup.ensure(prof('a', CALL), {})
  await w.sup.ensure(prof('bb', CALL), {})
  w.sup.stopAll()
  assert.deepEqual(Object.keys(w.sup.status()), [])
})

//  给界面看的进度

test('⭐ 加载途中问一句「在干什么」要答得上来（冷启动要等一分钟，不能一片空白）', async () => {
  const w = makeWorld({ probeResults: [false, true] })
  const seen = []
  w.deps.probe = async () => {
    seen.push(JSON.parse(JSON.stringify(w.sup.status())))
    return seen.length >= 2
  }
  const sup = new EngineSupervisor(w.deps)
  w.sup = sup
  const p = prof('e1', LAUNCH)
  p.runtime.ready_timeout_ms = 180000
  await sup.ensure(p, {})
  assert.equal(seen[0].e1.phase, 'loading')
  assert.match(seen[0].e1.detail, /正在加载模型/, '加载期要有话说，不再许诺一个总预算')
  assert.ok(!sup.status().e1.phase, '上线之后就不该再显示"正在加载"')
  assert.equal(sup.status().e1.running, true)
})

test('状态里有 pid / 起来的时间 / 是不是按需档', async () => {
  const w = makeWorld()
  await w.sup.ensure(prof('e1', LAUNCH), {})
  const s = w.sup.status().e1
  assert.equal(s.running, true)
  assert.equal(typeof s.pid, 'number')
  assert.equal(s.on_demand, true)
})

//  守卫

test('⛔ 守卫：supervisor.js 的代码里不许出现任何引擎 id / 模型位名', () => {
  const src = fs.readFileSync(path.join(__dirname, 'supervisor.js'), 'utf8')
  const code = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'))
    .join('\n')
  for (const banned of ['gpt', 'sovits', 'indextts', 'IndexTTS']) {
    assert.ok(!code.includes(banned),
      `supervisor.js 的代码里出现了 ${banned} —— 装一台谁都没见过的引擎，这个文件必须一个字都不用改`)
  }
})

test('⛔ 守卫：这一层不许自己去解端口冲突（那 90 行留在启动脚本里）', () => {
  const src = fs.readFileSync(path.join(__dirname, 'supervisor.js'), 'utf8')
  const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
  for (const banned of ['netstat', 'Get-NetTCPConnection', 'LISTENING', 'TIME_WAIT']) {
    assert.ok(!code.includes(banned), `端口冲突的判定不在这一层，出现了 ${banned}`)
  }
})

//  stdio：管道只在 supervisor 手里

test('⭐ stdio 的引擎：探活带上 plan 与进程（经管道探），connectionOf 交出管道', async () => {
  const conn = { closed: false }
  const probeArgs = []
  const { EventEmitter } = require('node:events')
  const w = makeWorld({
    buildPlan: (profile) => ({ id: profile.id, launchable: true, transport: 'stdio',
      base_url: null, ready_url: null, ready_endpoint: '/health', ready_timeout_ms: 5000 }),
    spawn: async (plan) => {
      const proc = Object.assign(new EventEmitter(), { pid: 7, exitCode: null, stdioTransport: conn, kill() {} })
      w.spawned.push({ plan, proc })
      return proc
    },
  })
  w.deps.probe = async (url, ms, where) => { probeArgs.push({ url, where }); return true }
  w.sup = new EngineSupervisor(w.deps)
  const p = prof('s1', [], { base_url: null, transport: 'stdio' })
  const r = await w.sup.ensure(p, {})
  assert.equal(r.action, 'start')
  assert.equal(probeArgs.length, 1)
  assert.equal(probeArgs[0].url, null)
  assert.equal(probeArgs[0].where.plan.transport, 'stdio')
  assert.equal(probeArgs[0].where.proc, w.spawned[0].proc)
  assert.equal(w.sup.connectionOf('s1'), conn)
  assert.equal(w.sup.status().s1.transport, 'stdio')
})

test('⭐ 进程自己退出 ⇒ 从名册上划掉，下一次 ensure 重新拉起，不复用一条断了的管道', async () => {
  const { EventEmitter } = require('node:events')
  const w = makeWorld({
    probeResults: [true, true],
    spawn: async (plan) => {
      const proc = Object.assign(new EventEmitter(), { pid: 100 + w.spawned.length, exitCode: null,
        stdioTransport: { closed: false }, kill() {} })
      w.spawned.push({ plan, proc })
      return proc
    },
  })
  const p = prof('s2', [], { transport: 'stdio' })
  await w.sup.ensure(p, {})
  w.spawned[0].proc.exitCode = 1
  w.spawned[0].proc.emit('exit', 1, null)
  assert.equal(w.sup.connectionOf('s2'), null)
  assert.ok(w.logs.some((l) => /s2 退出了/.test(l)))
  const r = await w.sup.ensure(p, {})
  assert.equal(r.action, 'start')
  assert.equal(w.spawned.length, 2)
})

test('relaunch 时旧进程的 exit 晚到，不许把新起的那份划掉', async () => {
  const { EventEmitter } = require('node:events')
  const w = makeWorld({
    probeResults: [true, true],
    spawn: async (plan) => {
      const proc = Object.assign(new EventEmitter(), { pid: 100 + w.spawned.length, exitCode: null, kill() {} })
      w.spawned.push({ plan, proc })
      return proc
    },
  })
  const p = prof('s3', LAUNCH)
  await w.sup.ensure(p, { model: '/a' })
  await w.sup.ensure(p, { model: '/b' })
  w.spawned[0].proc.emit('exit', 0, null)
  assert.equal(w.sup.status().s3.running, true, '新进程还在名册上')
})
