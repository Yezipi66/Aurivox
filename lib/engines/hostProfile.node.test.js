// buildHostProfile 的行为守卫：这一次选中的那一份模型，到底有没有真的到达引擎。
//
// 宿主填 init_args 里的 {checkpoints} 时不看启动命令行，它是从这份 profile_json 的
// runtime.checkpoints 自己取的。所以只在启动计划的占位符表里顶替是不够的，而且不会
// 报错：进程照起、请求照收、声音是底模的。
//
// 自检句：改「送什么给引擎」之前，先问这份数据是谁读进去的。

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

const { buildHostProfile } = require('./hostProfile')
const { listEngines } = require('./registry')

// 不写死任何引擎 id：从注册表里挑一台真的声明了底模目录的。一台都没有就跳过：那是
// 「盘上没有可测对象」，不是「测试失败」。
function pickEngineWithCheckpoints() {
  let ids = []
  try { ids = listEngines().map((e) => (typeof e === 'string' ? e : e.id)) } catch { return null }
  for (const id of ids) {
    try {
      const p = buildHostProfile(id)
      if (p && p.runtime && p.runtime.checkpoints) return { id, profile: p }
    } catch { /* 这台解析不出来是别的测试的事 */ }
  }
  return null
}

test('⭐⭐⭐ 选中的那一份模型必须落进 runtime.checkpoints（宿主只认这里）', (t) => {
  const found = pickEngineWithCheckpoints()
  if (!found) return t.skip('盘上没有声明了底模目录的引擎')

  const OVER = path.resolve('/tmp/aurivox-test-picked-model')
  const withOver = buildHostProfile(found.id, process.env, { checkpointsOverride: OVER })

  assert.equal(withOver.runtime.checkpoints, OVER,
    '顶替值没到 runtime.checkpoints ⇒ 宿主会照旧装底模，而且一声不吭')
  // 顶替的是装哪一份模型，不是「这台引擎变成了另一台」。
  assert.equal(withOver.id, found.profile.id)
  assert.deepEqual(withOver.call, found.profile.call)
})

test('⛔ 顶替不许污染没顶替的那一份（解析结果是共享的）', (t) => {
  const found = pickEngineWithCheckpoints()
  if (!found) return t.skip('盘上没有声明了底模目录的引擎')

  const before = found.profile.runtime.checkpoints
  buildHostProfile(found.id, process.env, { checkpointsOverride: '/tmp/x' })
  const after = buildHostProfile(found.id).runtime.checkpoints

  assert.equal(after, before,
    '顶替一次之后底模目录就回不去了 ⇒ 换过一次模型，之后每次启动都用那一份')
})

test('没顶替 / 顶替空值 ⇒ 一个字都不动', (t) => {
  const found = pickEngineWithCheckpoints()
  if (!found) return t.skip('盘上没有声明了底模目录的引擎')

  const base = found.profile.runtime.checkpoints
  assert.equal(buildHostProfile(found.id).runtime.checkpoints, base)
  assert.equal(buildHostProfile(found.id, process.env, {}).runtime.checkpoints, base)
  assert.equal(buildHostProfile(found.id, process.env, { checkpointsOverride: '' }).runtime.checkpoints, base)
  assert.equal(buildHostProfile(found.id, process.env, { checkpointsOverride: null }).runtime.checkpoints, base)
})

test('⭐⭐ 守卫：写 profile_json 的那个人必须把顶替值传下去', () => {
  // 这条钉的是接线，不是行为：hostProfile 支持顶替、而 writeHostProfile 不往下传的
  // 话，上面三条照样全绿，实际运行时却一份都传不到。测试绕开了「数据怎么被读进来」
  // 那一步，就会漏掉这一类断线。
  const src = require('node:fs').readFileSync(
    path.join(__dirname, 'engine-launch-plan.cjs'), 'utf8')
  const m = src.match(/writeHostProfileTo\(([^)]*)\)/)
  assert.ok(m, 'engine-launch-plan.cjs 里找不到 writeHostProfileTo 调用')
  assert.ok(/opts/.test(m[1]),
    'writeHostProfile 拿到的选项没有传给下一层 ⇒ 选中的模型到不了引擎')
})

test('⭐⭐⭐ 守卫：真正 spawn 的那个人必须把选中的模型写进 profile_json', () => {
  // 这条钉的是最容易静默失效的一环：平台自己起引擎时，如果只 spawn 不写这份文件
  // （或者写了但没带上顶替值），进程照起、请求照收、声音是底模的。
  const src = require('node:fs').readFileSync(
    path.join(__dirname, 'spawnEngine.js'), 'utf8')
  assert.ok(/writeHostProfileTo\(/.test(src),
    'spawnEngine 没有写 profile_json ⇒ 宿主会读到上一次留在盘上的那份')
  assert.ok(/checkpointsOverride/.test(src),
    'spawnEngine 写了 profile_json 但没带上这一次选中的模型')
  assert.ok(/slotPaths/.test(src),
    'spawnEngine 写了 profile_json 但没带上每一位那一份路径')
  // 顺序：写文件必须在 spawn 之前。反了的话宿主开口就是「读不了解析结果」，而真正
  // 的原因（平台还没来得及写）已经看不见了。
  assert.ok(src.indexOf('writeHostProfileTo(') < src.indexOf('spawn(plan.python'),
    '先 spawn 后写文件 ⇒ 宿主读到的是上一次那份')
})

test('⭐⭐ 每一位那一份路径要落进 runtime.slot_paths（宿主只认这里）', () => {
  // 夹具自造：这条要钉的是这一段代码，借盘上名片会因「那台名片没声明底模目录」而一直跳过。
  const os = require('node:os')
  const fs = require('node:fs')
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-slotpaths-')))
  const dir = path.join(root, 'engines', 'two-slot')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'two-slot',
    label: 'Two Slot',
    runtime: {
      python: 'engines/two-slot/.venv',
      entry: '../../lib/engines/host.py',
      args: ['--profile-json', '{profile_json}'],
      checkpoints: 'models/two-slot/base',
    },
    call: {
      kind: 'cli',
      argv: ['{engine_python}', '-m', 'x', '--ckpt', '{checkpoints}'],
      bind: { output_path: '--out' },
      seed: 'none',
    },
    param_keys: [],
    payload_keys: [],
    params: { load_time: [], call_time: [], schema: {} },
  }, null, 2))
  try {
    const paths = {
      llama: path.resolve(root, 'assets', 'u', 'models', 'two-slot', 'llama'),
      codec: path.resolve(root, 'assets', 'u', 'models', 'two-slot', 'codec.safetensors'),
    }
    const base = buildHostProfile('two-slot', {}, { enginesDir: path.join(root, 'engines'), localRoot: root })
    const withSlots = buildHostProfile('two-slot', {}, {
      enginesDir: path.join(root, 'engines'), localRoot: root, slotPaths: paths,
    })

    assert.equal(base.runtime.slot_paths, undefined, '没给位路径时不落这个键')
    assert.deepEqual(withSlots.runtime.slot_paths, paths,
      '位路径没到 profile_json ⇒ 名片在 init_args 里写 {llama} 会「填不出来」')
    // 底模目录那一条不动：那一位落在哪个键，与底模在哪，是两件事。
    assert.equal(withSlots.runtime.checkpoints, base.runtime.checkpoints)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// 名片可以不读正文：vc 这类方法转换的是已有音频。平台不因为「TTS 一般都要文本」
//   就先拦一道；要不要文本由宿主按「这张名片绑没绑 text」自己判（host.py 的 requires_text）。
test('不绑 call.bind.text 的名片也装得上：引擎可以不读正文', () => {
  const os = require('node:os')
  const fs = require('node:fs')
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-notext-')))
  const dir = path.join(root, 'engines', 'no-text')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    contract_version: 2,
    id: 'no-text',
    label: 'No Text',
    runtime: {
      python: 'engines/no-text/.venv',
      entry: '../../lib/engines/host.py',
      args: ['--profile-json', '{profile_json}', '--host', '{host}', '--port', '{port}'],
    },
    call: {
      kind: 'cli',
      argv: ['{engine_python}', '-m', 'x'],
      bind: { output_path: '--out' },
      seed: 'none',
    },
    param_keys: [],
    payload_keys: [],
    params: { load_time: [], call_time: [], schema: {} },
  }, null, 2))
  try {
    const host = buildHostProfile('no-text', {},
      { enginesDir: path.join(root, 'engines'), localRoot: root })
    assert.equal(host.call.bind.text, undefined, '没绑文本就不该凭空长出一个 --text')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// cli 形态允许声明「文本从标准输入进」：这类上游没有 --text 开关。
test('call.text_via="stdin" 的名片装得上（cli 键表）', () => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-stdin-')))
  const dir = path.join(root, 'engines', 'stdin-cli')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    contract_version: 2, id: 'stdin-cli', label: 'Stdin CLI',
    runtime: { python: 'engines/stdin-cli/.venv', entry: '../../lib/engines/host.py' },
    call: {
      kind: 'cli', argv: ['{engine_python}', '-m', 'demo.cli'],
      bind: { output_path: '--output' }, text_via: 'stdin', seed: 'none',
    },
    param_keys: [], payload_keys: [], params: { load_time: [], call_time: [], schema: {} },
  }))
  try {
    const host = buildHostProfile('stdin-cli', {},
      { enginesDir: path.join(root, 'engines'), localRoot: root })
    assert.strictEqual(host.call.text_via, 'stdin')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// 落点注入：名片没声明时 profile_json 恒有确定值（记录 > 名片遗留 > 约定）。

function writeInjectCard (tmpdir, withDeclared, recordDir) {
  const fs = require('node:fs')
  const enginesDir = path.join(tmpdir, 'engines')
  const id = 'wobble-inject'
  fs.mkdirSync(path.join(enginesDir, id), { recursive: true })
  const card = {
    contract_version: 4,
    registration: {
      id,
      label: { en: 'Wobble Inject', zh: '注入实验' },
      environment: {
        python: `engines/${id}/.venv`,
        entry: '../../lib/engines/host.py',
        cwd: `engines/${id}`,
      },
      capabilities: { requires_reference_audio: false },
    },
    invocation: {
      kind: 'cli',
      cli: {
        argv: ['{engine_python}', '-m', 'wobble.cli', '--model-dir', '{checkpoints}', '--out', '{output_path}'],
        bind: {},
        returns: 'file',
        seed: 'none',
        args: {},
      },
    },
  }
  if (withDeclared) card.registration.runtime = { checkpoints: `engines/${id}/cp` }
  fs.writeFileSync(path.join(enginesDir, id, 'manifest.json'), JSON.stringify(card))
  if (recordDir) {
    fs.writeFileSync(path.join(enginesDir, id, 'wizard.json'),
      JSON.stringify({ downloadDir: recordDir, source: 'manual' }))
  }
  return enginesDir
}

test('⭐⭐ 名片没声明底模目录 ⇒ profile_json 注入约定兜底（宿主 {checkpoints} 不断粮）', (t) => {
  const fs = require('node:fs')
  const os = require('node:os')
  const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-inject-'))
  t.after?.(() => { try { fs.rmSync(tmpdir, { recursive: true, force: true }) } catch {} })
  const enginesDir = writeInjectCard(tmpdir, false, null)
  const p = buildHostProfile('wobble-inject', process.env, { enginesDir })
  assert.equal(p.runtime.checkpoints, 'engines/wobble-inject/checkpoints')
})

test('⭐ 下载记录优先于名片声明（注入与状态同一条链）', (t) => {
  const fs = require('node:fs')
  const os = require('node:os')
  const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-inject-'))
  t.after?.(() => { try { fs.rmSync(tmpdir, { recursive: true, force: true }) } catch {} })
  const enginesDir = writeInjectCard(tmpdir, true, 'engines/wobble-inject/weights/recorded')
  const p = buildHostProfile('wobble-inject', process.env, { enginesDir })
  assert.equal(p.runtime.checkpoints, 'engines/wobble-inject/weights/recorded')
})
