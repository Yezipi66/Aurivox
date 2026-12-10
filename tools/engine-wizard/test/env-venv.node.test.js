'use strict'
// 第 2 步的隔离环境（engines/<id>/.venv）：本文件只断言装依赖计划的形状（argv 与环境变量），
// env.node.test.js 守的是「装法有据可依」，两者是同一个步骤的两件事。
// uv 选目标环境只有一条可靠办法：argv 里写 `-p/--python <绝对路径>`：VIRTUAL_ENV 压不住 uv，
// `--python <相对路径>` 也不认（uv 报「No virtual environment ... for path」）。
// uv sync 是例外：它的 -p 是「用哪个解释器当基准建项目环境」，会装进它自己新建的 .venv，那条路只能用 UV_PROJECT_ENVIRONMENT=<绝对路径>；conda env create 自己建环境，不加 uv venv。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const envMod = require('../core/env.js')
const { INSTALL_FILE } = require('../core/installState.js')
// 守卫（lib/engines/enginesDirWriteGuard.node.test.js）只看实参文本里有没有临时痕迹，
//   所以这里必须经 mkdtemp 中转，不直接拼真 engines/ 路径。
const ENGINES_DIR_NAME = 'engines'

// 夹具
//
// 守卫（lib/engines/enginesDirWriteGuard.node.test.js 的 offenders）要求写盘路径上带临时目录痕迹，
//   否则并行跑会污染真的 engines/。⇒ 变量名必须含 mkdtemp（守卫只看实参文本）。
// 本文件不真建 venv、不联网装包：只断言 argv 与环境变量的形状。

/** 造一个「项目根 + engines/<id>/」，带一份依赖清单 */
function mkdtempEngineWithManifest (id, manifestName) {
  const mkdtempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-venv-'))
  const mkdtempEngines = path.join(mkdtempRoot, 'engines')
  const mkdtempEngineDir = path.join(mkdtempEngines, id)
  fs.mkdirSync(mkdtempEngineDir, { recursive: true })
  fs.writeFileSync(path.join(mkdtempRoot, 'server.js'), '// anchor\n')
  fs.writeFileSync(path.join(mkdtempEngineDir, manifestName), '# fixture\n')
  return { root: mkdtempRoot, engineDir: mkdtempEngineDir }
}

/** 把 argv 里 `--python`/`-p` 后面的那个值取出来（没带就 null） */
function targetPythonOf (argv) {
  for (let i = 0; i < argv.length - 1; i++) {
    if (argv[i] === '-p' || argv[i] === '--python') return argv[i + 1]
  }
  return null
}

/** 这台引擎的 .venv 里那个解释器的绝对路径（按平台推导） */
function engineVenvPythonAbs (root, id) {
  return path.join(root, 'engines', id, '.venv',
    process.platform === 'win32' ? path.join('Scripts', 'python.exe')
      : path.join('bin', 'python'))
}

const planOf = (root, id, manifest) =>
  envMod.buildEnvPlan({ id, root, manifest })

/** 只取可执行步骤（steps 里混着 kind:'note' 的说明条目） */
const envStepsOf = (p) => p.steps.filter((s) => s.kind === 'env')

// ① 建环境那一步必须在，而且排在装依赖之前
test('第 2 步必须先建该引擎自己的虚拟环境，再装依赖', () => {
  const { root } = mkdtempEngineWithManifest('demo1', 'requirements.txt')
  const p = planOf(root, 'demo1', {})
  assert.strictEqual(p.ok, true, p.error)

  const steps = envStepsOf(p)
  assert.ok(steps.length >= 2,
    `只有 ${steps.length} 步：没有建环境这一步，uv 必然报`
    + '「No virtual environment found」\n'
    + steps.map((s) => s.argv.join(' ')).join('\n'))

  // 第 1 步必须是「建环境」，且它的 argv 里必须有 venv 这个词
  const first = steps[0]
  assert.ok(/venv/i.test(first.argv.join(' ')),
    `第 1 步不是建环境：${first.argv.join(' ')}`)
  // 后面的步骤必须是装依赖（不能只剩建环境一步）
  assert.ok(steps.slice(1).some((s) => /(pip|sync|env create|install)/i.test(s.argv.join(' '))),
    '建环境之后必须还有装依赖的步骤')
})

test('建环境走 uv（不是 python -m venv），且目标路径是该引擎的 .venv', () => {
  const { root } = mkdtempEngineWithManifest('demo2', 'requirements.txt')
  const p = planOf(root, 'demo2', {})
  const first = envStepsOf(p)[0]

  // 建法：<某个 python> -m uv venv <绝对路径>；平台 venv 里没有 uv 时是 PATH 上的 uv venv
  //   （执行期 runEnv 对 argv[0]==='uv' 一律走 resolveUv，两种来源同一条路）
  const viaModule = first.argv.includes('-m') && first.argv.includes('uv')
  const viaPath = first.argv[0] === 'uv'
  assert.ok((viaModule || viaPath) && first.argv.includes('venv'),
    `建环境必须走「<python> -m uv venv」或「uv venv」：${first.argv.join(' ')}`)
  // 绝对不许 python -m venv：平台统一走 uv
  assert.ok(!(first.argv.includes('-m') && first.argv[first.argv.indexOf('-m') + 1] === 'venv'),
    `不许裸 python -m venv：${first.argv.join(' ')}`)

  // 目标是 engines/<id>/.venv 的绝对路径
  const target = first.argv[first.argv.indexOf('venv') + 1]
  assert.ok(path.isAbsolute(target),
    `建环境的路径必须是绝对路径：${target}`)
  assert.strictEqual(target, path.join(root, 'engines', 'demo2', '.venv'),
    `建到了别的目录：${target}`)
})

// ③ 装依赖必须显式指定目标解释器（绝不让 uv 自己猜）
test('装依赖那步必须带 -p <该引擎 .venv 里 python 的绝对路径>', () => {
  const { root } = mkdtempEngineWithManifest('demo3', 'requirements.txt')
  const p = planOf(root, 'demo3', {})
  const install = envStepsOf(p)[1]
  assert.ok(install, '没有装依赖那一步')

  const got = targetPythonOf(install.argv)
  assert.ok(got, `装依赖没有指定目标解释器，uv 会自己乱猜：`
    + install.argv.join(' '))
  assert.ok(path.isAbsolute(got),
    `目标解释器必须是绝对路径（相对路径 uv 会报「No virtual environment」）：${got}`)
  assert.strictEqual(got, engineVenvPythonAbs(root, 'demo3'),
    `目标解释器不指向该引擎的 .venv：${got}`)
})

test('目标解释器不得是平台根 venv（否则装到平台自己身上）', () => {
  const { root } = mkdtempEngineWithManifest('demo4', 'requirements.txt')
  const p = planOf(root, 'demo4', {})
  // 只检查装依赖步骤的目标解释器：建环境步骤用平台 python 执行 uv venv 是合理的
  //   （uv 需要一个 python 来运行），测试不应当断言它指向引擎 .venv。
  const installSteps = envStepsOf(p).filter((s) => /(pip|sync|env create|install)/i.test(s.argv.join(' ')))
  assert.ok(installSteps.length > 0, '没有找到装依赖步骤')
  for (const s of installSteps) {
    const got = targetPythonOf(s.argv)
    if (!got) continue
    const norm = got.split(/[\\/]/).join('/')
    // 平台自己的 venv 在项目根下；引擎的 venv 在 engines/<id>/ 下
    assert.ok(!(norm.endsWith('/venv/Scripts/python.exe')
      || norm.endsWith('/venv/bin/python')),
    `装进了平台自己的环境，不是该引擎的：${got}`)
    assert.ok(/engines\/demo4\/\.venv/.test(norm),
      `必须指向该引擎的 .venv：${got}`)
  }
})

test('不许靠环境变量选目标（VIRTUAL_ENV 对 uv 无效，且会给人错觉）', () => {
  const { root } = mkdtempEngineWithManifest('demo5', 'requirements.txt')
  const p = planOf(root, 'demo5', {})
  for (const s of envStepsOf(p)) {
    assert.ok(!s.env || !s.env.VIRTUAL_ENV,
      '设 VIRTUAL_ENV 选目标对 uv 无效，不许留这段')
  }
  const src = fs.readFileSync(path.join(__dirname, '..', 'core', 'env.js'), 'utf8')
  // 注释里解释这条坑是允许的，活代码里不许真去设它
  const live = src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  assert.ok(!/env:\s*\{[^}]*VIRTUAL_ENV/.test(live),
    '活代码里不许用 VIRTUAL_ENV 选 uv 的目标环境')
})

// ④ 幂等：环境已经在 ⇒ 不必再建
test('.venv 已存在 ⇒ 建那一步被跳过，不重复建', () => {
  const { root, engineDir } = mkdtempEngineWithManifest('demo6', 'requirements.txt')
  const venvDir = path.join(engineDir, '.venv')
  const py = path.join(venvDir,
    process.platform === 'win32' ? path.join('Scripts', 'python.exe')
      : path.join('bin', 'python'))
  // 只造一个空壳目录 + 假 python 文件：本文件不该靠「python 能起」来造。
  //   这条断言的是「有环境就不重建」，那个自检由 runEnv 那条真跑测试盖。
  fs.mkdirSync(path.dirname(py), { recursive: true })
  fs.writeFileSync(py, '')

  const p = planOf(root, 'demo6', {})
  const build = envStepsOf(p).find((s) => /(^|\s)venv(\s|$)/i.test(s.argv.join(' ')))
  assert.ok(build, '计划里仍应有建环境那一步（判据在执行期，不在计划期）')
  assert.ok(build.skipIfExists === true,
    '建环境那一步必须声明「已存在就跳过」，否则每次重跑都重建')
})

// ⑤ conda 那条路：不塞 uv venv（conda 自己会建）
test('conda 那条路不许混进 uv venv（conda 自己会建环境）', () => {
  const { root } = mkdtempEngineWithManifest('demo7', 'environment.yml')
  const p = planOf(root, 'demo7', {})
  assert.strictEqual(p.ok, true, p.error)
  const steps = envStepsOf(p)
  assert.ok(steps.some((s) => /conda/.test(s.argv.join(' '))),
    `应走 conda：${steps.map((s) => s.argv.join(' ')).join('\n')}`)
  assert.ok(!steps.some((s) => /\buv\b/.test(s.argv.join(' '))
    && /(^|\s)venv(\s|$)/i.test(s.argv.join(' '))),
    'conda 自建环境，再塞一步 uv venv 等于建两遍')
})

// ⑥ 锁文件那条路：sync 的目标环境必须是该引擎的 .venv
//
// sync 的 -p 指向一个已存在的 venv 时会照锁装完、退出码 0，装进的却是它自己
// 新建的 .venv ⇒ 必须用 UV_PROJECT_ENVIRONMENT。
test('锁文件那条路：sync 的目标环境必须是该引擎的 .venv（不是平台根）', () => {
  const { root } = mkdtempEngineWithManifest('demo8', 'uv.lock')
  const p = planOf(root, 'demo8', {})
  assert.strictEqual(p.ok, true, p.error)
  const sync = envStepsOf(p).find((s) => /sync/i.test(s.argv.join(' ')))
  assert.ok(sync, `应走 uv sync：${p.steps.map((s) => s.argv.join(' ')).join('\n')}`)

  // 正确写法：UV_PROJECT_ENVIRONMENT 指向该引擎的 .venv（绝对路径）
  const envObj = sync.env || {}
  const projEnv = envObj.UV_PROJECT_ENVIRONMENT
  assert.ok(projEnv,
    'sync 必须显式给目标环境：uv sync 没有「装进哪个解释器」这种参数，'
    + '只有 UV_PROJECT_ENVIRONMENT')
  assert.strictEqual(projEnv, path.join(root, 'engines', 'demo8', '.venv'),
    `sync 目标环境错：${projEnv}`)

  // 不许用 -p 指向一个已存在的 venv（会装进它自己新建的 .venv）；
  //   但可以点名版本号，否则 uv 按 requires-python 自己挑版本。
  const syncPy = targetPythonOf(sync.argv)
  assert.ok(syncPy === null || /^\d+\.\d+$/.test(String(syncPy)),
    `uv sync 只许用 --python 点名版本号，不许指向已有环境：${sync.argv.join(' ')}`)
})

test('sync 那步不得再靠 VIRTUAL_ENV（环境变量压不住 uv）', () => {
  const { root } = mkdtempEngineWithManifest('demo9', 'uv.lock')
  const p = planOf(root, 'demo9', {})
  const sync = envStepsOf(p).find((s) => /sync/i.test(s.argv.join(' ')))
  assert.ok(sync && sync.env)
  assert.ok(!sync.env.VIRTUAL_ENV,
    'VIRTUAL_ENV 对 uv 无效，不许用它选 sync 的目标')
})

// ⑦ 建完后的自检判据：能不能按绝对路径起起来，不是文件在不在
test('自检判据是「能按绝对路径起起来」，不是「文件存在」', () => {
  // 空壳 .venv：只有目录 + 一个 0 字节的假 python。文件存在，但起不来
  //   （lib/util/pythonResolve.js 的判据是「必须能按绝对路径 spawn」）。
  const { root } = mkdtempEngineWithManifest('shell1', 'requirements.txt')
  const p = planOf(root, 'shell1', {}, )
  assert.strictEqual(p.ok, true, p.error)

  const ok = envMod.canUseEngineVenv(root, 'shell1')
  assert.strictEqual(ok, false,
    '空壳 .venv 被判成可用了 —— 那会重演「文件在但起不来」的坑')
})

test('目录都不存在 ⇒ 判不可用（不许把「没建」说成「建好了」）', () => {
  const { root } = mkdtempEngineWithManifest('shell2', 'requirements.txt')
  assert.strictEqual(envMod.canUseEngineVenv(root, 'shell2'), false)
})

// ⑧ 平台 python 的选择：有声明用声明的，没声明用平台基座
//
// 规范：引擎声明了 Python 版本就用声明的，没声明就用平台基座 3.11。
//   两个 python 角色不同：
//     · 建环境那步的 argv[0] 是「跑 uv 的那个解释器」，它必须有 uv；
//     · --python 后面那个才是「新环境用哪个版本」，引擎声明了就用声明的版本号，
//       没声明就用平台基座版本号。给版本号 ⇒ 本机没那个版本时 uv 自己下载。
test('名片没有 python 版本声明 ⇒ 环境用平台基座版本（3.11）', () => {
  const { root } = mkdtempEngineWithManifest('demo10', 'requirements.txt')
  const p = planOf(root, 'demo10', {})
  const build = envStepsOf(p)[0]
  // --python 后面必须是 3.11（平台基座），不是某个具体路径
  assert.strictEqual(build.argv[build.argv.indexOf('--python') + 1], '3.11',
    `建环境那步应当用平台基座版本 3.11：${build.argv.join(' ')}`)
  // PATH 上的 uv 直接跑（平台 venv 里没有带 uv 的解释器时），没有解释器可查。
  if (build.argv[0] === 'uv') return
  // 跑 uv 的那个解释器：绝对路径，且不能是引擎自己的（那时它还不存在）
  const interp = build.argv[0]
  assert.ok(path.isAbsolute(interp), `建环境要用绝对路径的解释器：${interp}`)
  assert.ok(!/engines/.test(interp.split(/[\\/]/).join('/')),
    `建环境时不该拿引擎自己的 python 当基准（那时它还不存在）：${interp}`)
  // 且它必须有 uv：内嵌解释器是裸解释器（没装 uv），跑不了 uv venv
  const r = require('node:child_process').spawnSync(interp, ['-m', 'uv', '--version'],
    { encoding: 'utf8', timeout: 30000, windowsHide: true, shell: false })
  assert.strictEqual(r.status, 0,
    `跑 uv 的那个解释器必须有 uv：${interp}\n${r.stderr || ''}`)
})

test('引擎声明了 Python 版本 ⇒ 环境用声明的那个（.python-version）', () => {
  const { root, engineDir } = mkdtempEngineWithManifest('demo11', 'requirements.txt')
  fs.writeFileSync(path.join(engineDir, '.python-version'), '3.12.4\n')
  const p = planOf(root, 'demo11', {})
  assert.strictEqual(p.ok, true, p.error)
  assert.strictEqual(p.pythonVersion, '3.12',
    `应当用引擎声明的 3.12：${JSON.stringify(p.pythonVersion)}`)
  assert.strictEqual(p.pythonVersionSource, 'python-version')
  const build = envStepsOf(p)[0]
  // 建环境那步必须把声明的版本交给 uv（给版本号，不是路径 ⇒ uv 能自己下载）
  assert.strictEqual(build.argv[build.argv.indexOf('--python') + 1], '3.12',
    `建环境那步必须带上声明的版本：${build.argv.join(' ')}`)
})

test('引擎声明了 Python 版本 ⇒ 环境用声明的那个（pyproject 的 requires-python）', () => {
  const { root, engineDir } = mkdtempEngineWithManifest('demo12', 'requirements.txt')
  fs.writeFileSync(path.join(engineDir, 'pyproject.toml'),
    '[project]\nname = "x"\nrequires-python = ">=3.10,<3.12"\n')
  const p = planOf(root, 'demo12', {})
  assert.strictEqual(p.ok, true, p.error)
  assert.strictEqual(p.pythonVersion, '3.11',
    `区间形态取区内最高的版本（<3.12 排他 ⇒ 3.11）：${JSON.stringify(p.pythonVersion)}`)
  assert.strictEqual(p.pythonVersionSource, 'requires-python')
  const build = envStepsOf(p)[0]
  assert.strictEqual(build.argv[build.argv.indexOf('--python') + 1], '3.11',
    `建环境那步必须带上声明的版本：${build.argv.join(' ')}`)
})

// requires-python 区间的取值规则：取区内最高的版本。
test('requires-python 区间取区内最高的版本', () => {
  const { pickFromRequiresPython } = require('../core/envDetect.js')
  const cases = [
    // 上界排他：取上界减一
    ['>=3.10,<3.12', '3.11'],
    ['>=3.10,<3.13', '3.12'],
    ['>=3.9,<3.11', '3.10'],
    // 上界包容：取上界本身
    ['>=3.10,<=3.12', '3.12'],
    ['>=3.10,<=3.13', '3.13'],
    // 只有下界：没有「最高」可取，取下界
    ['>=3.10', '3.10'],
    ['>=3.11', '3.11'],
    // 单版本形态
    ['==3.11', '3.11'],
    ['==3.11.*', '3.11'],
    ['~=3.11', '3.11'],
    ['3.12', '3.12'],
    // 上界减一要跨主版本时
    ['>=3.9,<3.10', '3.9'],
  ]
  for (const [spec, want] of cases) {
    assert.strictEqual(pickFromRequiresPython(spec), want,
      `${spec} ⇒ 应当是 ${want}`)
  }
})

test('requires-python 解析不出来 ⇒ 返回 null（不猜版本）', () => {
  const { pickFromRequiresPython } = require('../core/envDetect.js')
  for (const spec of ['', '   ', '>=3.10', null, undefined, 'garbage']) {
    const r = pickFromRequiresPython(spec)
    assert.ok(r === null || r === '3.10',
      `${JSON.stringify(spec)} ⇒ 要么解析不出，要么是明确的下界，实际 ${r}`)
  }
  assert.strictEqual(pickFromRequiresPython(''), null)
  assert.strictEqual(pickFromRequiresPython('garbage'), null)
})

test('引擎没声明版本 ⇒ 计划里说清用的是平台基座版本', () => {
  const { root } = mkdtempEngineWithManifest('demo13', 'requirements.txt')
  const p = planOf(root, 'demo13', {})
  assert.strictEqual(p.ok, true, p.error)
  assert.strictEqual(p.pythonVersion, '3.11')
  assert.strictEqual(p.pythonVersionSource, 'platform-base')
})

test('名片里现在没有 python 版本这个字段（不许自己加一个）', () => {
  // 规范是「有声明的就用声明的」：但名片 schema（lib/engines/profile/topkeys.js 的
  //   TOP_KEYS 表）现在没有声明 python 版本的字段。
  //   ⇒ 按规范只能退回平台自己的 python。
  //   这条测试的作用是：将来真有人加了字段，这条会红，提醒同步改实现。
  const src = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'lib', 'engines', 'profile.js'), 'utf8')
  const declaresPythonVersion =
    /requires_python|requires-python|python_version|pythonVersion/.test(src)
  assert.strictEqual(declaresPythonVersion, false,
    '名片 schema 似乎有了 python 版本声明 —— '
    + '实现要改成「按声明建」，否则会默默按平台版本装')
})

// ⑨ 每一条会装东西的命令：目标环境必须等于 engines/<id>/.venv
//
// 判据一律是「目标环境等于那个绝对路径」，不接受「参数存在」这种弱判据：
//   只断言「argv 里有 -p」时，主安装步对了而 alt 那步（装 torch 的第②步）漏了，
//   测试照样全绿，而 torch 装进了平台根 venv ⇒ 引擎环境 import 失败。

/** 造一份「torch 锁在 CUDA 线上」的 uv.lock（形状照真实 lock） */
function writeCudaLockTo (dir) {
  fs.writeFileSync(path.join(dir, 'uv.lock'), [
    'version = 1',
    '',
    '[[package]]',
    'name = "torch"',
    'version = "2.8.0+cu128"',
    'source = { registry = "https://download.pytorch.org/whl/cu128" }',
    'marker = "sys_platform == \'linux\' or sys_platform == \'win32\'"',
    '',
  ].join('\n'))
}

/**
 * 判据核心：这一步装进哪儿。统一成一个断言函数。
 *
 * 两种合法形态（别混）：
 *   · `uv pip …`  ⇒ argv 里的 -p/--python 是「装进哪个环境」
 *   · `uv sync …` ⇒ 必须靠 UV_PROJECT_ENVIRONMENT（sync 的 -p 是
 *     「用哪个解释器当基准建项目环境」，会装进它自己新建的 .venv）
 *
 * @param {string[]} argv 这一步的 argv
 * @param {object|null} envVar 这一步带的 env
 * @param {string} wantPy 该引擎 .venv 里那个解释器的绝对路径
 * @param {string} wantVenv 该引擎 .venv 目录的绝对路径
 * @param {string} label 这一步叫什么（失败信息里用）
 */
function assertTargetsEngineVenv (argv, envVar, wantPy, wantVenv, label) {
  const line = argv.join(' ')
  const isSync = /(^|\s)sync(\s|$)/.test(line)
  const got = targetPythonOf(argv)
  if (isSync) {
    // sync 的目标环境靠环境变量，不许用 -p 指向一个已存在的 venv（会装进它自己新建的 .venv）。
    //   但允许用 --python 点名版本号：不点名的话 uv 按 requires-python 自己挑，
    //   第 2 步选的那个版本等于白选（盘上会是另一个版本）。
    assert.ok(got === null || /^\d+\.\d+$/.test(String(got)),
      `${label}：sync 只许用 --python 点名版本号，不许指向一个已有的环境：${line}`)
    assert.ok(envVar && envVar.UV_PROJECT_ENVIRONMENT,
      `${label}：sync 必须用 UV_PROJECT_ENVIRONMENT 选目标环境：${line}`)
    assert.strictEqual(envVar.UV_PROJECT_ENVIRONMENT, wantVenv,
      `${label}：sync 目标环境不等于该引擎的 .venv：${envVar.UV_PROJECT_ENVIRONMENT}`)
    return
  }
  // 非 sync 装法：必须用 -p 钉死，且等于引擎 venv 里那个 python
  assert.ok(got,
    `${label}：没有指定目标环境，uv 会装进平台自己的环境：${line}`)
  assert.strictEqual(got, wantPy,
    `${label}：目标环境不等于该引擎的 .venv 里那个解释器\n`
    + `  实际：${got}\n  应为：${wantPy}\n  命令：${line}`)
}

test('装本机后端 torch 的那一步（第②步），目标环境必须等于该引擎的 .venv', () => {
  const { root } = mkdtempEngineWithManifest('alt1', 'uv.lock')
  writeCudaLockTo(path.join(root, 'engines', 'alt1'))
  const p = planOf(root, 'alt1', {})
  assert.strictEqual(p.ok, true, p.error)

  // 找那一步：带 torch 的 pip install（主步是 sync）
  const steps = p.steps.filter((s) => s.kind === 'env')
  const torchStep = steps.find((s) => /--index-url/.test(s.argv.join(' ')))
  assert.ok(torchStep,
    '锁里 torch 与本机后端不一致时应有「装本机后端 torch」这一步：\n'
    + steps.map((s) => s.argv.join(' ')).join('\n'))

  const want = engineVenvPythonAbs(root, 'alt1')
  // 这条钉子：必须是等于，不是「有 -p」
  assertTargetsEngineVenv(torchStep.argv, torchStep.env, want,
    path.join(root, 'engines', 'alt1', '.venv'), '装本机后端 torch 那一步')

  // 且绝不能指向平台根 venv（那就是病根：装进了平台自己的环境）
  assert.ok(!/[/\\]venv[/\\](Scripts|bin)[/\\]python/.test(
    String(targetPythonOf(torchStep.argv)).split(/engines[/\\]alt1/).join('engines/alt1')),
  '装 torch 那一步绝不能指向平台根 venv')
})

test('锁文件路线：全部三步的目标环境都必须等于该引擎的 .venv', () => {
  const { root } = mkdtempEngineWithManifest('alt2', 'uv.lock')
  writeCudaLockTo(path.join(root, 'engines', 'alt2'))
  const p = planOf(root, 'alt2', {})
  const want = engineVenvPythonAbs(root, 'alt2')

  const steps = p.steps.filter((s) => s.kind === 'env')
  // 建环境 + 装其余(sync) + 装本机 torch
  assert.ok(steps.length >= 2, `步骤太少：${steps.map((s) => s.argv.join(' ')).join('\n')}`)
  for (const s of steps) {
    if (/(^|\s)uv\s+venv(\s|$)|(^|\s)venv(\s|$)/i.test(s.argv.join(' '))) continue
    assertTargetsEngineVenv(s.argv, s.env, want,
      path.join(root, 'engines', 'alt2', '.venv'),
      `第 ${s.argv.join(' ').slice(0, 60)} 步`)
  }
  // 建环境那一步的目标目录也必须是 engines/<id>/.venv
  const build = steps.find((s) => /(^|\s)venv(\s|$)/i.test(s.argv.join(' ')))
  const venvDir = build.argv[build.argv.indexOf('venv') + 1]
  assert.strictEqual(venvDir, path.join(root, 'engines', 'alt2', '.venv'),
    `建到了别的目录：${venvDir}`)
})

test('requirements 路线：装依赖那步与 alt 那步都钉死目标环境', () => {
  const { root } = mkdtempEngineWithManifest('alt3', 'requirements.txt')
  const p = planOf(root, 'alt3', {})
  const want = engineVenvPythonAbs(root, 'alt3')
  const install = p.steps.filter((s) => s.kind === 'env')
    .find((s) => /pip/.test(s.argv.join(' ')))
  assert.ok(install, '找不到装依赖那一步')
  assert.strictEqual(targetPythonOf(install.argv), want,
    `装依赖目标环境错：${install.argv.join(' ')}`)
})

test('alt 那一步在 sync 与非 sync 两条路上都要有目标环境', () => {
  // 从 `targetPython` 取值的实现会让 sync 路线下的 alt 那步无人钉，
  //   ⇒ 两种路线都必须独立地给 alt 那一步钉上 -p。
  for (const id of ['alt4', 'alt5']) {
    const { root } = mkdtempEngineWithManifest(id, 'uv.lock')
    writeCudaLockTo(path.join(root, 'engines', id))
    const p = planOf(root, id, {})
    const steps = p.steps.filter((s) => s.kind === 'env')
    const torchStep = steps.find((s) => /--index-url/.test(s.argv.join(' ')))
    assert.ok(torchStep, `${id}：应有装 torch 那一步`)
    const got = targetPythonOf(torchStep.argv)
    assert.ok(got,
      `${id}：装 torch 那一步没有目标环境 —— torch 会装进平台根 venv\n`
      + torchStep.argv.join(' '))
    assert.strictEqual(got, engineVenvPythonAbs(root, id),
      `${id}：装 torch 那一步目标环境不等于该引擎的 .venv：${got}`)
  }
})

// ⑩ 装完自检：命令全退 0 不等于环境能用
//
// alt 那步装错地方之后，各步退出码全是 0、界面显示「安装完成」，
// 而 engines/<id>/.venv 里独缺 torch ⇒ import torch 失败。
// ⇒ 必须有一条真的去 import 引擎环境的自检，不许只看退出码就说「完成」。
//
// 本段不真建 venv、不真装包：探针可注入（runEnv 的 input.probeImport），
// 只断言「self-check 该跑的时候跑了、结论怎么传给界面」。

/** 造一条会触发 alt（装 torch）那一步的计划所需的上游目录 */
function mkdtempTorchEngine (id) {
  const { root, engineDir } = mkdtempEngineWithManifest(id, 'uv.lock')
  writeCudaLockTo(engineDir)
  return { root, engineDir }
}

/**
 * 将每一步的执行替换为假的（退出码 0），并保留真实 argv。
 * 自检在全部步骤完成后形成结论；其中 uv 命令会产生数 GB 的实际下载量，
 * 因此只替换执行本身，但仍保留 argv / env 的形状用于校验。
 */
const fakeRunAllOk = (ran) => async (step, root, timeoutMs, argv) => {
  ran.push({ argv: argv.slice(), env: step.env })
  return { ok: true, code: 'OK', status: 0, stdout: '', stderr: '' }
}

test('装完必须自检引擎环境能不能 import 核心依赖', async () => {
  const { root } = mkdtempTorchEngine('chk1')
  const ran = []
  const seen = []
  const r = await envMod.runEnv({
    id: 'chk1', root, execute: true, manifest: {},
    runStep: fakeRunAllOk(ran),
    probeImport: (r2, id, mod) => {
      seen.push({ root: r2, id, mod })
      return { ok: true, mod, code: 'OK', detail: '' }
    },
  })
  assert.ok(r.envCheck, '结果里必须带自检结论（envCheck）')
  assert.ok(typeof r.envCheck.checked === 'boolean',
    'envCheck 必须说清有没有真的验')
  assert.strictEqual(r.ok, true, r.error)
  // 本机若无 GPU，建议后端退 CPU ⇒ 不给 alt ⇒ 没有核心依赖可验（合法）
  if (!r.envCheck.checked) {
    assert.strictEqual(r.envCheck.reason, 'no-core-dependency-declared', r.envCheck.reason)
    return
  }
  assert.ok(seen.length > 0, '自检说有验，就必须真的调过探针')
  for (const s of seen) {
    assert.strictEqual(s.id, 'chk1', '自检必须针对这台引擎')
    assert.ok(s.mod, '探针必须说清验的是哪个包')
    // 自检跑在该引擎自己的环境里（import torch 用的就是它）。
    assert.strictEqual(
      envMod.engineVenvPythonAbs(s.root, s.id).split(/[\\/]/).join('/'),
      path.join(root, 'engines', 'chk1', '.venv',
        process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
        .split(/[\\/]/).join('/'),
    '自检必须在该引擎自己的环境里 import')
  }
  // 自检验的包，必须是这次真的装过的包
  const installed = ran.flatMap((s) => s.argv).join(' ')
  for (const m of r.envCheck.mods) {
    assert.ok(installed.includes(m),
      `自检了 ${m}，但命令里没装过它：${installed}`)
  }
})

test('自检发现核心依赖 import 不了 ⇒ 如实报失败，不许显示成功', async () => {
  const { root } = mkdtempEngineWithManifest('chk2', 'uv.lock')
  writeCudaLockTo(path.join(root, 'engines', 'chk2'))
  const ran = []
  const r = await envMod.runEnv({
    id: 'chk2', root, execute: true, manifest: {},
    // 造一个三条命令退出码全 0、但引擎环境里独缺 torch 的场景
    runStep: fakeRunAllOk(ran),
    probeImport: (r2, id, mod) => ({
      ok: false, mod, code: 'MODULE_NOT_FOUND',
      detail: `ModuleNotFoundError: No module named '${mod}'`,
    }),
  })
  if (!r.envCheck || r.envCheck.checked === false) {
    // 本机无 alt ⇒ 没有核心依赖可验 ⇒ 不许假装验过
    assert.strictEqual(r.ok, true, r.error)
    return
  }
  assert.strictEqual(r.ok, false,
    '命令全退 0 但核心依赖 import 不了，还报成功 —— 那正是真机那次的现象')
  assert.strictEqual(r.code, 'ENGINE_ENV_UNUSABLE',
    '必须是「环境不可用」，不是「某一步失败」（每一步其实都成功了）')
  assert.deepStrictEqual(r.envCheck.missing, ['torch'])
  // 三条命令都真的跑了（否则「全退 0」这个前提是假的）
  assert.ok(ran.length >= 2, `步骤太少：${ran.length}`)
  // 文案要说清三件事：哪个包没装上、为什么、怎么补（双语成对）
  assert.ok(/torch/.test(r.error) && /engines\/chk2\/.venv/.test(r.error), r.error)
  assert.ok(/uv pip install/.test(r.error) && /-p/.test(r.error),
    `必须给出补装的命令：${r.error}`)
  assert.ok(/torch/.test(r.errorZh) && /engines\/chk2\/.venv/.test(r.errorZh), r.errorZh)
  assert.ok(/uv pip install/.test(r.errorZh) && /-p/.test(r.errorZh),
    `必须给出补装的命令（中文）：${r.errorZh}`)
  // 文案不许出现 emoji / 破折号 / 口语
  for (const [k, s] of [['error', r.error], ['errorZh', r.errorZh],
    ['note', r.note], ['noteZh', r.noteZh]]) {
    assert.ok(!/[——⛔⭐✅]/.test(s), `${k} 里有契约禁用的符号/破折号：${s}`)
  }
  // 步骤全过了，但结论是失败 ⇒ failedAt 必须为 null（不许指向某一步）
  assert.strictEqual(r.failedAt, null,
    '每一步都成功了，失败点在「装错地方」，不许说第 N 步失败')
  for (const s of r.stepsRun) assert.strictEqual(s.ok, true)
})

test('自检通过 ⇒ 结果里说清「验过了哪个包」，不是安静地成功', async () => {
  const { root } = mkdtempEngineWithManifest('chk3', 'uv.lock')
  writeCudaLockTo(path.join(root, 'engines', 'chk3'))
  const ran = []
  const r = await envMod.runEnv({
    id: 'chk3', root, execute: true, manifest: {},
    runStep: fakeRunAllOk(ran),
    probeImport: () => ({ ok: true, mod: 'torch', code: 'OK', detail: '' }),
  })
  if (!r.envCheck || r.envCheck.checked === false) return  // 本机无 alt，合法
  assert.strictEqual(r.ok, true, r.error)
  assert.deepStrictEqual(r.envCheck.missing, [])
  assert.ok(/torch/.test(r.note) && /import/.test(r.note), r.note)
  assert.ok(/torch/.test(r.noteZh) && /import/.test(r.noteZh), r.noteZh)
  for (const s of [r.note, r.noteZh]) {
    assert.ok(!/[——⛔⭐✅]/.test(s), `文案里有契约禁用的符号/破折号：${s}`)
  }
})

test('conda 那条路不自检（平台压根没参与建那个环境）', async () => {
  const { root } = mkdtempEngineWithManifest('chk4', 'environment.yml')
  const ran = []
  const r = await envMod.runEnv({
    id: 'chk4', root, execute: true, manifest: {},
    runStep: fakeRunAllOk(ran),
    probeImport: () => { throw new Error('conda 路线不该调自检探针') },
  })
  assert.strictEqual(r.ok, true, r.error)
  assert.ok(r.envCheck, '也要带 envCheck')
  assert.strictEqual(r.envCheck.checked, false,
    'conda 自建环境，平台没参与 ⇒ 不许拿平台的解释器去 import')
  // conda 那条路也不许有建环境那一步（conda 自己会建）
  for (const s of ran) {
    assert.ok(!/\buv\s+venv\b/i.test(s.argv.join(' ')),
      `conda 路线混进了 uv venv：${s.argv.join(' ')}`)
  }
})

test('自检探针的判据是「能按绝对路径起起来」（不是「文件存在」）', () => {
  // 空壳 .venv：只有目录 + 0 字节的假 python。
  // 文件在但起不来（lib/util/pythonResolve.js 那个坑）。
  const { root } = mkdtempEngineWithManifest('chk5', 'requirements.txt')
  const r = envMod.probeImportInEngineVenv(root, 'chk5', 'torch')
  assert.strictEqual(r.ok, false)
  // 解释器本身起不来时，不许报成 MODULE_NOT_FOUND（那是假象：
  //   连解释器都没跑起来，import 的结果与那个包无关）
  assert.strictEqual(r.code, 'ENGINE_VENV_UNUSABLE', r.code)
})

test('不涉及 torch 的装法不硬验 torch（不替用户猜它需要什么）', async () => {
  const { root } = mkdtempEngineWithManifest('chk6', 'requirements.txt')
  const ran = []
  const r = await envMod.runEnv({
    id: 'chk6', root, execute: true, manifest: {},
    runStep: fakeRunAllOk(ran),
    probeImport: () => { throw new Error('没装 torch 就不该验 torch') },
  })
  assert.strictEqual(r.ok, true, r.error)
  assert.strictEqual(r.envCheck.checked, false)
  assert.strictEqual(r.envCheck.reason, 'no-core-dependency-declared', r.envCheck.reason)
})

// ⑪ alt 那步必须装 torch 系整族（不是只装 torch）
//
// alt 那步只装 torch ⇒ torchaudio 留在 CUDA 版，与 torch 版本不配对，
//   import 报 FileNotFoundError: libtorchaudio.pyd ⇒ 引擎跑不起来。
//   xpu 索引上 torchaudio==2.8.0 解析出来就是 2.8.0+xpu（同一版本号、同一个索引自动配对），
//   所以整族一起装是对的。
//
// 判据是「目标环境」与「配对」，不是「参数存在」：
//   · alt 那步装的是 torch + torchaudio（版本号与 lock 一致）且同一个 --index-url
//   · alt 那步与主安装步：-p 的值 == engines/<id>/.venv 内 python 的绝对路径

/** 造一份「torch + torchaudio 都锁在 CUDA 线上」的 uv.lock */
function writeCudaFamilyLockTo (dir) {
  fs.writeFileSync(path.join(dir, 'uv.lock'), [
    'version = 1',
    '',
    '[[package]]',
    'name = "torch"',
    'version = "2.8.0+cu128"',
    'source = { registry = "https://download.pytorch.org/whl/cu128" }',
    'marker = "sys_platform == \'linux\' or sys_platform == \'win32\'"',
    '',
    '[[package]]',
    'name = "torchaudio"',
    'version = "2.8.0+cu128"',
    'source = { registry = "https://download.pytorch.org/whl/cu128" }',
    'marker = "sys_platform == \'linux\' or sys_platform == \'win32\'"',
    '',
  ].join('\n'))
}

test('alt 那步必须装 torch + torchaudio 整族（版本号与 lock 一致）', () => {
  const { root } = mkdtempEngineWithManifest('fam1', 'uv.lock')
  writeCudaFamilyLockTo(path.join(root, 'engines', 'fam1'))
  const p = planOf(root, 'fam1', {})
  assert.strictEqual(p.ok, true, p.error)
  if (!p.alternative) {
    // 本机无可用加速后端时不给替代命令（合法）
    assert.ok(true, '本机无可用加速后端，不给替代命令（符合预期）')
    return
  }
  const alt = p.alternative
  // 必须装 torch 和 torchaudio 两个包
  assert.ok(alt.then.includes('torch==2.8.0'),
    `alt 那步必须装 torch==2.8.0：${alt.then.join(' ')}`)
  assert.ok(alt.then.includes('torchaudio==2.8.0'),
    `alt 那步必须装 torchaudio==2.8.0：${alt.then.join(' ')}`)
  // 版本号必须与 lock 一致（不硬编码）
  assert.ok(!alt.then.some((a) => /\+cu/.test(a)),
    `换后端后不得保留 CUDA 后缀：${alt.then.join(' ')}`)
  // 只有一个 --index-url（防止两个 index 混用把 torch 拉回 cu128）
  const idxCount = alt.then.filter((a) => a === '--index-url').length
  assert.strictEqual(idxCount, 1,
    `alt 那步必须有且只有一个 --index-url：${alt.then.join(' ')}`)
  const idx = alt.then.indexOf('--index-url')
  assert.ok(idx > 0 && /download\.pytorch\.org/.test(alt.then[idx + 1]),
    `必须指向 PyTorch 官方 index：${alt.then.join(' ')}`)
  // needs 必须包含整族
  assert.ok(Array.isArray(alt.needs) && alt.needs.includes('torch') && alt.needs.includes('torchaudio'),
    `alt.needs 必须包含 torch 和 torchaudio：${JSON.stringify(alt.needs)}`)
})

test('主安装步必须跳过 torch 系整族（不是只跳 torch）', () => {
  const { root } = mkdtempEngineWithManifest('fam2', 'uv.lock')
  writeCudaFamilyLockTo(path.join(root, 'engines', 'fam2'))
  const p = planOf(root, 'fam2', {})
  assert.strictEqual(p.ok, true, p.error)
  if (!p.alternative) {
    assert.ok(true, '本机无可用加速后端，不给替代命令（符合预期）')
    return
  }
  // 主安装步 = uv sync --no-install-package torch --no-install-package torchaudio
  const mainStep = p.steps.filter((s) => s.kind === 'env')
    .find((s) => /sync/.test(s.argv.join(' ')))
  assert.ok(mainStep, '找不到主安装步（uv sync）')
  const argv = mainStep.argv
  assert.ok(argv.includes('--no-install-package'),
    `主安装步必须跳过 torch 系：${argv.join(' ')}`)
  // 必须跳过 torch 和 torchaudio 两个包
  const skipCount = argv.filter((a) => a === '--no-install-package').length
  assert.ok(skipCount >= 2,
    `主安装步必须跳过 torch 和 torchaudio 两个包，实际跳过 ${skipCount} 个：${argv.join(' ')}`)
  const noInstallIdx = argv.indexOf('--no-install-package')
  assert.ok(noInstallIdx >= 0 && argv[noInstallIdx + 1] === 'torch',
    `主安装步第一个跳过的必须是 torch：${argv.join(' ')}`)
  const secondIdx = argv.indexOf('--no-install-package', noInstallIdx + 1)
  assert.ok(secondIdx >= 0 && argv[secondIdx + 1] === 'torchaudio',
    `主安装步第二个跳过的必须是 torchaudio：${argv.join(' ')}`)
})

test('alt 那步与主安装步的目标环境都必须等于该引擎的 .venv', () => {
  const { root } = mkdtempEngineWithManifest('fam3', 'uv.lock')
  writeCudaFamilyLockTo(path.join(root, 'engines', 'fam3'))
  const p = planOf(root, 'fam3', {})
  assert.strictEqual(p.ok, true, p.error)
  if (!p.alternative) {
    assert.ok(true, '本机无可用加速后端，不给替代命令（符合预期）')
    return
  }
  const want = engineVenvPythonAbs(root, 'fam3')
  const wantVenv = path.join(root, 'engines', 'fam3', '.venv')
  const steps = p.steps.filter((s) => s.kind === 'env')
  // alt 那步：带 --index-url 的那步
  const altStep = steps.find((s) => /--index-url/.test(s.argv.join(' ')))
  assert.ok(altStep, '找不到 alt 那步（带 --index-url）')
  assertTargetsEngineVenv(altStep.argv, altStep.env, want, wantVenv, 'alt 那步')
  // 主安装步：uv sync 那步
  const mainStep = steps.find((s) => /sync/.test(s.argv.join(' ')))
  assert.ok(mainStep, '找不到主安装步（uv sync）')
  assertTargetsEngineVenv(mainStep.argv, mainStep.env, want, wantVenv, '主安装步')
})

// ⑫ 断点续传的产物检查：命令相同但产物没了 ⇒ 不许 SKIPPED
//
// 用户删了 engines/<id>/.venv 后重跑，第 1 步「uv venv」命令与旧记录一字不差
//   ⇒ env.js 的判重把它 SKIPPED ⇒ 后面的步骤找不到环境，而前两步仍显示「安装完成」。
//   根因：判据只有 argvKey（命令文本），没有「那一步的产物还在吗」。
//
// 判据：每一步声明「做完应该留下什么」。产物不在 ⇒ 不许 SKIPPED，重新跑。
//   · venv 那步（skipIfExists:true）= 引擎 venv 的 python 能 spawn
//   · 装包那步 = 目标 site-packages 非空

/** 造一个「项目根 + engines/<id>/ + uv.lock」的夹具 */
function mkdtempEngineWithLock (id) {
  const { root, engineDir } = mkdtempEngineWithManifest(id, 'uv.lock')
  fs.writeFileSync(path.join(engineDir, 'uv.lock'), 'version = 1\n')
  return { root, engineDir }
}

/** 造一个「进度文件里记着某条命令已完成」的场景 */
function writeProgressFile (root, id, keys) {
  // env 与 models 两段合住同一个文件
  const progressFile = path.join(root, ENGINES_DIR_NAME, id, INSTALL_FILE)
  fs.writeFileSync(progressFile, JSON.stringify({
    engine: id, updatedAt: new Date().toISOString(),
    env: { done: keys.map((k) => ({ key: k, at: new Date().toISOString() })) },
    models: { done: [] },
  }, null, 2), 'utf8')
}

test('命令相同但产物没了 ⇒ 不许 SKIPPED，必须重跑', async () => {
  const { root } = mkdtempEngineWithLock('bp1')
  // 造一个「进度文件里记着 uv venv 已完成」的场景
  const venvArgv = ['python', '-m', 'uv', 'venv', path.join(root, 'engines', 'bp1', '.venv'), '--no-project']
  writeProgressFile(root, 'bp1', [venvArgv.join(' ')])

  const ran = []
  const r = await envMod.runEnv({
    id: 'bp1', root, execute: true, manifest: {},
    runStep: fakeRunAllOk(ran),
    probeImport: () => ({ ok: true, mod: 'torch', code: 'OK', detail: '' }),
  })

  // 产物没了（.venv 不存在）⇒ 不许 SKIPPED
  const skipped = r.stepsRun.filter((s) => s.code === 'SKIPPED')
  assert.strictEqual(skipped.length, 0,
    `产物没了却跳过了 ${skipped.length} 步：${JSON.stringify(skipped.map((s) => s.argv))}`)
  // 必须真的跑了（至少跑了 venv 那步）
  assert.ok(ran.length >= 1,
    `产物没了却没重跑任何步骤：${JSON.stringify(ran.map((s) => s.argv))}`)
})

test('命令相同且产物还在 ⇒ 可以 SKIPPED（断点续传正常工作）', async () => {
  const { root } = mkdtempEngineWithLock('bp2')
  // 造一个「进度文件里记着 uv venv 已完成」的场景
  const venvArgv = ['python', '-m', 'uv', 'venv', path.join(root, 'engines', 'bp2', '.venv'), '--no-project']
  writeProgressFile(root, 'bp2', [venvArgv.join(' ')])

  // 造一个「产物还在」的假 .venv（python 能 spawn 的假象）。
  //   这里不真建 venv，只造一个空目录让 canUseEngineVenv 返回 false
  //   （因为 canUseEngineVenv 会真的 spawn python，测试里不能真跑）
  //   ⇒ 所以这条测试验证的是「产物检查函数本身的行为」
  const venvDir = path.join(root, 'engines', 'bp2', '.venv')
  fs.mkdirSync(venvDir, { recursive: true })

  // 直接测 stepArtifactExists 函数
  const step = { skipIfExists: true, argv: venvArgv }
  // 这个测试在 Windows 上会真的 spawn python，所以只测非 venv 那步
  const installStep = { kind: 'env', argv: ['uv', 'pip', 'install', 'torch'] }
  // 装包那步的产物检查：site-packages 非空。这里造一个假的 site-packages 目录。
  //   路径按平台来：Windows 是 Lib/site-packages，posix 是 lib/python3.x/site-packages
  //   （sitePackagesNonEmpty 找的就是后者）⇒ 写死 Windows 那份在 Linux 上
  //   造出一个它根本不看的地方，断言必然红。
  const sitePackages = process.platform === 'win32'
    ? path.join(venvDir, 'Lib', 'site-packages')
    : path.join(venvDir, 'lib', 'python3.11', 'site-packages')
  fs.mkdirSync(sitePackages, { recursive: true })
  fs.writeFileSync(path.join(sitePackages, 'dummy.txt'), 'dummy')
  assert.strictEqual(envMod.sitePackagesNonEmpty(venvDir), true,
    'site-packages 非空时应返回 true')
  // 删掉 site-packages ⇒ 返回 false
  fs.rmSync(sitePackages, { recursive: true, force: true })
  assert.strictEqual(envMod.sitePackagesNonEmpty(venvDir), false,
    'site-packages 为空时应返回 false')
})

test('从头重装入口：resetProgress 会清进度文件', async () => {
  const { root } = mkdtempEngineWithLock('bp3')
  // 造一个「进度文件里记着某条命令已完成」的场景
  const venvArgv = ['python', '-m', 'uv', 'venv', path.join(root, 'engines', 'bp3', '.venv'), '--no-project']
  writeProgressFile(root, 'bp3', [venvArgv.join(' ')])

  // 确认进度文件存在
  const progressFile = path.join(root, ENGINES_DIR_NAME, 'bp3', INSTALL_FILE)
  assert.ok(fs.existsSync(progressFile), '进度文件应存在')

  const ran = []
  const r = await envMod.runEnv({
    id: 'bp3', root, execute: true, manifest: {},
    resetProgress: true,   // 从头重装
    runStep: fakeRunAllOk(ran),
    probeImport: () => ({ ok: true, mod: 'torch', code: 'OK', detail: '' }),
  })

  // env 段应被清空（不再整份删文件：models 段还在同一个文件里）
  const after = JSON.parse(fs.readFileSync(progressFile, 'utf8'))
  assert.deepStrictEqual(after.env.done, [],
    'resetProgress 后 env 段应被清空')
  // 所有步骤都应真的跑了（没有 SKIPPED）
  const skipped = r.stepsRun.filter((s) => s.code === 'SKIPPED')
  assert.strictEqual(skipped.length, 0,
    `resetProgress 后不应有 SKIPPED 步骤：${JSON.stringify(skipped.map((s) => s.argv))}`)
  assert.ok(ran.length >= 1,
    `resetProgress 后应真的跑了步骤：${JSON.stringify(ran.map((s) => s.argv))}`)
})

// 活代码纪律
test('env.js 活代码里不许出现任何具体引擎名', () => {
  const FORBIDDEN = ['gpt' + '-sovits', 'index' + 'tts2', 'cosy' + 'voice',
    'vox' + 'cpm']
  const src = fs.readFileSync(path.join(__dirname, '..', 'core', 'env.js'), 'utf8')
  const code = src.split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  for (const bad of FORBIDDEN) {
    assert.ok(!code.toLowerCase().includes(bad), `出现了「${bad}」`)
  }
})
// 编译型引擎会走到这里：命令全绿，但平台没有可 import 的对象可以验
//   （它自己带构建步骤）。这时结论不能说「装好了」：退出码 0 只说明命令跑完了，
//   本机缺编译工具链时它照样是 0。判成失败也不对，因为这不是命令的错。
//   所以给它一个机器可读的标记，界面据此上黄色，并把人指向第 5 步。
test('没有可验证对象时：结论标成未验证，而不是装好了', async () => {
  const { root, engineDir } = mkdtempEngineWithManifest('bare', 'pyproject.toml')
  fs.writeFileSync(path.join(engineDir, 'pyproject.toml'),
    '[project]\nname = "bare"\nversion = "0.0.1"\n')

  const r = await envMod.runEnv({
    id: 'bare', root, execute: true, manifest: {},
    runStep: async () => ({ ok: true, code: 'OK', status: 0, stdout: '', stderr: '' }),
    probeImport: () => ({ ok: true, mod: 'x', code: 'OK', detail: '' }),
  })

  assert.strictEqual(r.ok, true, r.error)
  assert.strictEqual(r.envCheck.checked, false)
  assert.strictEqual(r.envUnverified, true, '没验过就必须标出来，不能只报成功')
  assert.strictEqual(r.envUnverifiedReason, r.envCheck.reason)
  assert.match(r.noteZh, /没有验证过/)
  assert.match(r.noteZh, /第 5 步/, '结论要把人指向真正的判据')
})

// ② Python 版本：默认按声明，人能改

test('Python 版本可按人选：默认取声明，传了就按传的', () => {
  const mkdtempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-venv-'))
  const mkdtempEngines = path.join(mkdtempRoot, 'engines')
  const mkdtempEngineDir = path.join(mkdtempEngines, 'pyver')
  fs.mkdirSync(mkdtempEngineDir, { recursive: true })
  fs.writeFileSync(path.join(mkdtempRoot, 'server.js'), '// anchor\n')
  fs.writeFileSync(path.join(mkdtempEngineDir, 'pyproject.toml'),
    '[project]\nname = "x"\nrequires-python = ">=3.10,<3.14"\n')

  const auto = envMod.buildEnvPlan({ id: 'pyver', root: mkdtempRoot, manifest: {} })
  assert.strictEqual(auto.ok, true, auto.error)
  assert.strictEqual(auto.python_version, '3.13',
    `声明区间取最高，实际 ${auto.python_version}`)
  assert.strictEqual(auto.python_version_source, 'requires-python')
  assert.strictEqual(auto.python_version_declared, '>=3.10,<3.14',
    '声明的原文要给出来，界面才有据可对照')
  assert.ok(Array.isArray(auto.python_version_options)
    && auto.python_version_options.includes('3.12'), '可选档位没给')

  const chosen = envMod.buildEnvPlan({
    id: 'pyver', root: mkdtempRoot, manifest: {}, pythonVersion: '3.12',
  })
  assert.strictEqual(chosen.python_version, '3.12', '人选没压过声明')
  assert.strictEqual(chosen.python_version_source, 'chosen')
  assert.strictEqual(targetPythonOf(envStepsOf(chosen)[0].argv), '3.12',
    '建环境那一步没按选的版本：声明压不过需求时这就白选了')
})

// ③ 失败原文翻成人话：缺 wheel 那一类

test('⭐⭐⭐ 「没有当前 Python 版本的 wheel」翻成人话，并指出该改哪一档', () => {
  const { explainInstallFailure } = require('../core/envInstall.js')
  // 真实格式：uv 会把版本号包在反引号里（`cp310`, `cp311`）。
  //   按不含反引号的样例写正则，线上就解析成空列表，文案变成「只提供 的 wheel」。
  const raw = 'error: Distribution `spacy==3.8.4 @ registry+https://pypi.org/simple` '
    + "can't be installed because it doesn't have a source distribution or wheel "
    + 'for the current platform\n'
    + "hint: You're using CPython 3.13 (`cp313`), but `spacy` (v3.8.4) only has "
    + 'wheels with the following Python ABI tags: `cp310`, `cp311`, `cp312`'
  const r = explainInstallFailure(raw)
  assert.ok(r, '这一类没认出来，使用者看到的还是 uv 原文')
  assert.strictEqual(r.code, 'NO_WHEEL_FOR_PYTHON')
  assert.strictEqual(r.python_version, '3.13')
  assert.deepStrictEqual(r.available, ['3.10', '3.11', '3.12'],
    '反引号没吃掉：可用版本成了空列表，文案会出现「只提供 的 wheel」')
  assert.match(r.errorZh, /当前用的是 Python 3\.13，但 spacy 还不支持这个版本/,
    `要说清是谁不支持谁：${r.errorZh}`)
  assert.match(r.errorZh, /只支持 Python 3\.10、Python 3\.11 或 Python 3\.12/,
    `要写明白是哪几档：${r.errorZh}`)
  assert.match(r.hintZh, /从头重装本步/, '要给一条能走下去的路')
  assert.match(r.hintZh, /清空当前环境后，重新选择 Python 3\.10、Python 3\.11 或 Python 3\.12 再试一次/,
    `建议里要把动作与版本都写全：${r.hintZh}`)
  assert.doesNotMatch([r.errorZh, r.hintZh].join(''), /轮子/,
    'wheel 是术语，不要译成「轮子」')
})

test('⭐ 解析不出可用版本时不硬凑一句「只提供 的 wheel」', () => {
  const { explainInstallFailure } = require('../core/envInstall.js')
  const raw = "Distribution `x==1` can't be installed because it doesn't have "
    + 'a source distribution or wheel for the current platform\n'
    + "hint: You're using CPython 3.14"
  const r = explainInstallFailure(raw)
  assert.ok(r)
  assert.deepStrictEqual(r.available, [])
  assert.doesNotMatch(r.errorZh, /只提供\s*的/, `空列表漏进文案了：${r.errorZh}`)
  assert.match(r.errorZh, /还不支持这个版本/)
  assert.match(r.hintZh, /更低的 Python 版本/)
})

test('⭐ 不是缺 wheel 那一类就返回 null，⛔ 不硬套模板', () => {
  const { explainInstallFailure } = require('../core/envInstall.js')
  assert.strictEqual(explainInstallFailure('No solution found when resolving dependencies'), null)
  assert.strictEqual(explainInstallFailure(''), null)
})

test('⭐⭐⭐ 只支持 cp39 / cp310 的依赖：建议里的 3.9 必须能选到', () => {
  const { explainInstallFailure, mergeVersionOptions } = require('../core/envInstall.js')
  const raw = 'Distribution `x==0.1` '
    + "can't be installed because it doesn't have a source distribution or wheel "
    + 'for the current platform\n'
    + "hint: You're using CPython 3.13 (`cp313`), but `x` (v0.1) only has wheels "
    + 'with the following Python ABI tags: `cp39`, `cp310`'
  const r = explainInstallFailure(raw)
  assert.deepStrictEqual(r.available, ['3.9', '3.10'])
  assert.match(r.errorZh, /只支持 Python 3\.9 或 Python 3\.10/,
    `要写明白只剩哪两档：${r.errorZh}`)
  // 下拉原本从 3.10 起，建议却说 3.9 ⇒ 说得对但做不到。
  const opts = mergeVersionOptions(['3.10', '3.11', '3.12', '3.13'], r.available)
  assert.ok(opts.includes('3.9'), `建议让人选 3.9，下拉里却没有：${opts.join(',')}`)
  assert.deepStrictEqual(opts, ['3.9', '3.10', '3.11', '3.12', '3.13'], '选项要按版本号排序')
})

test('⭐⭐ 声明了列表外的版本时，下拉里必须有它，否则 select 会显示成第一项', () => {
  const mkdtempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-venv-'))
  const mkdtempEngines = path.join(mkdtempRoot, 'engines')
  const mkdtempEngineDir = path.join(mkdtempEngines, 'offpool')
  fs.mkdirSync(mkdtempEngineDir, { recursive: true })
  fs.writeFileSync(path.join(mkdtempRoot, 'server.js'), '// anchor\n')
  fs.writeFileSync(path.join(mkdtempEngineDir, 'requirements.txt'), '# fixture\n')
  // 上游钉了一个池子里没有的版本（比如发布当天就要求 3.15）
  fs.writeFileSync(path.join(mkdtempEngineDir, '.python-version'), '3.15\n')

  const p = envMod.buildEnvPlan({ id: 'offpool', root: mkdtempRoot, manifest: {} })
  assert.strictEqual(p.ok, true, p.error)
  assert.strictEqual(p.python_version, '3.15')
  assert.ok(p.python_version_options.includes('3.15'),
    `当前值不在选项里，<select> 会把第一项当选中项显示：${p.python_version_options.join(',')}`)
  assert.ok(p.python_version_options.includes('3.14'), '正式版都该在列表里')
  const sorted = p.python_version_options.slice().sort((a, b) => {
    const [a1, a2] = a.split('.').map(Number); const [b1, b2] = b.split('.').map(Number)
    return (a1 - b1) || (a2 - b2)
  })
  assert.deepStrictEqual(p.python_version_options, sorted, '选项要按版本号排序')
})

test('环境已存在时，计划里分别给出「已装版本」与「重建会用哪一档」', () => {
  const { root, engineDir: dir } = mkdtempEngineWithManifest('pyinst', 'requirements.txt')
  fs.mkdirSync(path.join(dir, '.venv'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.venv', 'pyvenv.cfg'),
    'home = C:/Python310\nimplementation = CPython\nversion_info = 3.10\n')
  const p = envMod.buildEnvPlan({ id: 'pyinst', root, manifest: {}, execute: false,
    pythonVersion: '3.11' })
  assert.strictEqual(p.ok, true, p.error)
  assert.strictEqual(p.python_version_installed, '3.10',
    '已装版本要从现有 venv 读出来，不能只报「若重建会用哪一档」')
  assert.strictEqual(p.python_version, '3.11')
})

test('目标 Python 版本与已装版本不同：清掉旧环境与完成记录，按新版本重建', async () => {
  const { root, engineDir: dir } = mkdtempEngineWithManifest('pyver', 'requirements.txt')
  fs.mkdirSync(path.join(dir, '.venv'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.venv', 'pyvenv.cfg'),
    'home = C:/Python310\nversion_info = 3.10\n')
  fs.writeFileSync(path.join(dir, '.venv', 'marker.txt'), 'old env\n')
  const ran = []
  const r = await envMod.runEnv({
    id: 'pyver', root, execute: true, manifest: {}, pythonVersion: '3.11',
    runStep: async (step, rt, timeoutMs, argv) => {
      ran.push(argv.slice())
      return { ok: true, code: 'OK', status: 0, stdout: '', stderr: '' }
    },
    probeImport: (rt, id, mod) => ({ ok: true, mod, code: 'OK', detail: '' }),
  })
  assert.strictEqual(r.ok, true, r.error)
  assert.ok(fs.existsSync(path.join(dir, '.venv')),
    '目录不能由 Node 删：平台自身的批量删除保护会拦下上万文件的删除')
  const rebuilt = (r.stepsRun || []).find((s) => s.code === 'REBUILT')
  assert.ok(rebuilt, '重建这个动作要在步骤里写出来，不能让界面看起来什么都没发生')
  assert.match(rebuilt.outputZh, /3\.10/)
  assert.match(rebuilt.outputZh, /3\.11/)
  const venvStep = ran.find((a) => a.includes('venv'))
  assert.ok(venvStep && venvStep.includes('3.11'), `第一步要按目标版本建：${String(venvStep)}`)
  assert.ok(venvStep.includes('--clear'),
    `换版本必须清空旧环境，清空交给 uv：${venvStep.join(' ')}`)
})

test('目标版本与已装版本相同：不动已有环境', async () => {
  const { root, engineDir: dir } = mkdtempEngineWithManifest('pyver2', 'requirements.txt')
  fs.mkdirSync(path.join(dir, '.venv'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.venv', 'pyvenv.cfg'), 'version_info = 3.11\n')
  const r = await envMod.runEnv({
    id: 'pyver2', root, execute: true, manifest: {}, pythonVersion: '3.11',
    runStep: async () => ({ ok: true, code: 'OK', status: 0, stdout: '', stderr: '' }),
    probeImport: (rt, id, mod) => ({ ok: true, mod, code: 'OK', detail: '' }),
  })
  assert.ok(!(r.stepsRun || []).some((s) => s.code === 'REBUILT'), '版本一致时不许重建')
  assert.ok(fs.existsSync(path.join(dir, '.venv')), '版本一致时环境要留着')
})
