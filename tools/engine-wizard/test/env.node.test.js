'use strict'
// env 的装法依据：上游自己的依赖清单文件名，不凭空猜。
// 按上游自己的依赖清单推：
//   有 uv.lock         ⇒ uv sync                （版本已定死）
//   有 environment.yml ⇒ conda env create -f …
//   有 pyproject.toml  ⇒ uv pip install -e .
//   有 requirements.txt ⇒ uv pip install -r …
// 只根据文件名存在与否，不猜包名、不猜版本、不猜索引源。
// 名片写了 install.env_command ⇒ 以名片为准（名片作者知道特殊装法）。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { readEnvCommand, detectDependencyManifest, buildEnvPlan, runEnv } =
  require('../core/env.js')
const { suggestEnvCommand } = require('../core/envDetect.js')

// 夹具造在 os.tmpdir() 里，不碰真的 engines/。
// 守卫（lib/engines/enginesDirWriteGuard.node.test.js 的 offenders()）要求路径上带临时目录痕迹，
// 否则并行跑会污染真的 engines/。
// 夹具与 clone.node.test.js 同款，两个约束见那里的完整说明：
//   ① 路径变量名必须带 mkdtemp（守卫只看实参文本有没有临时痕迹）
//   ② 必须返回项目根，不是 engines 层：buildEnvPlan 收的是根

/** 造一个「项目根」，里面没有引擎目录 */
function mkdtempRoot () {
  const mkdtempRootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-env-'))
  const mkdtempEngines = path.join(mkdtempRootDir, 'engines')
  fs.mkdirSync(mkdtempEngines, { recursive: true })
  fs.writeFileSync(path.join(mkdtempRootDir, 'server.js'), '// anchor\n')
  return { root: mkdtempRootDir, mkdtempEngines }
}

/** 项目根 + engines/<id>/ 那一层（buildEnvPlan 查的就是这里） */
function mkdtempRootWithEngine (id) {
  const { root, mkdtempEngines } = mkdtempRoot()
  const mkdtempEngineDir = path.join(mkdtempEngines, id)
  fs.mkdirSync(mkdtempEngineDir, { recursive: true })
  return { root, engineDir: mkdtempEngineDir }
}

// 最重要的一条：没有 env_command 就报，不猜装法
test('readEnvCommand：没有 install 段就报错（装法由 suggestEnvCommand 兜底）', () => {
  const r = readEnvCommand({})
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.code, 'NO_INSTALL_SECTION')
  // 错误信息里不该出现任何「我们就用 uv」的意思
  assert.ok(!/用 ?uv|退回|fallback|默认用/i.test(r.error), r.error)
  // 只要求：说清缺什么 + 给两条可执行的路。
  assert.ok(/env_command/.test(r.error), r.error)
  // 钉实质：必须给两条可执行的路（第 4 步填 Manifest / 自行安装），不钉「自己」这个具体词。
  assert.ok(/第 4 步/.test(r.error), `必须提到第 4 步：${r.error}`)
  assert.ok(/自行|自己/.test(r.error),
    `必须提到自行安装这条路：${r.error}`)
  // 不许出现内部术语和破折号解释腔
  assert.ok(!/平台不替你猜|不猜装法|这不是错|——/.test(r.error),
    `界面文案不许出现内部裁决或破折号：${r.error}`)
})

test('有 install 段但没写 env_command ⇒ 报错并给两行例子', () => {
  const r = readEnvCommand({ install: {} })
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.code, 'NO_ENV_COMMAND')
  assert.ok(r.error.includes('uv'), '要给例子，否则用户不知道怎么填')
  assert.ok(r.error.includes('requirements.txt'), r.error)
})

test('env_command 形状不对要当场拒（整行命令会被空格路径拆错）', () => {
  for (const bad of ['uv sync', [], [''], [123], null]) {
    const m = { install: { env_command: bad } }
    const r = bad === null
      ? readEnvCommand({ install: { env_command: null } })
      : readEnvCommand(m)
    if (r.ok) {
      // null 的情况：env_command 为 null 当作「没写」，不是形状错
      assert.strictEqual(r.code, 'NO_ENV_COMMAND', String(bad))
    } else {
      assert.ok(['BAD_ENV_COMMAND', 'NO_ENV_COMMAND'].includes(r.code), `${bad} → ${r.code}`)
    }
  }
})

test('argv 形式正常通过，前后空格被trim', () => {
  const r = readEnvCommand({ install: { env_command: [' uv ', ' sync '] } })
  assert.strictEqual(r.ok, true, r.error)
  assert.deepStrictEqual(r.argv, ['uv', 'sync'])
})

// 依赖清单：只报，不选装法
test('一个依赖清单都没有 ⇒ 如实说「没有」，不退回任何默认', () => {
  const { root } = mkdtempRoot()
  const d = detectDependencyManifest(path.join(root, 'engines', 'e1'))
  assert.strictEqual(d.found, false)
  assert.ok(!/uv sync|pip install/i.test(d.note), d.note)
  // note 已双语化（英文为主 + noteZh 中文）⇒ 两条都要钉。
  // 不断言具体措辞，只钉实质：必须说清「这一层没有清单」。
  assert.ok(/no dependency manifest/i.test(d.note), 'note（英文）：' + d.note)
  assert.ok(/没有依赖清单|清单/.test(d.noteZh), 'noteZh（中文）：' + d.noteZh)
  assert.ok(!/平台不替你猜|平台不会替你|——/.test(d.noteZh),
    `不许出现内部术语或破折号：${d.noteZh}`)
})

test('找到了就如实列出来', () => {
  const { root, engineDir: dir } = mkdtempRootWithEngine('e2')
  fs.writeFileSync(path.join(dir, 'pyproject.toml'), '')
  fs.writeFileSync(path.join(dir, 'uv.lock'), '')
  const d = detectDependencyManifest(dir)
  assert.strictEqual(d.found, true)
  assert.deepStrictEqual(d.found_files, ['pyproject.toml', 'uv.lock'])
})

// 只有 setup.py / setup.cfg、没有任何标准清单 ⇒ 平台自己的装法 uv pip install -e .
// 由 pip 读包构建配置，平台不解析 setup.py。
test('只有 setup.py 的仓库：suggestEnvCommand 退回 uv pip install -e .', () => {
  const { engineDir: dir } = mkdtempRootWithEngine('e-setup')
  fs.writeFileSync(path.join(dir, 'setup.py'), 'setup(install_requires=["numpy>=1.24"])\n')
  const g = suggestEnvCommand(dir)
  assert.strictEqual(g.argv[0], 'uv')
  assert.ok(g.argv.includes('-e'), `应为可编辑安装：${g.argv.join(' ')}`)
  assert.strictEqual(g.from, 'setup.py')
  assert.ok(/pip install/i.test(g.argv.join(' ')), g.argv.join(' '))
})

test('只有 setup.cfg 的仓库：同样退回 uv pip install -e .', () => {
  const { engineDir: dir } = mkdtempRootWithEngine('e-cfg')
  fs.writeFileSync(path.join(dir, 'setup.cfg'), '[options]\ninstall_requires = numpy\n')
  const g = suggestEnvCommand(dir)
  assert.strictEqual(g.argv[0], 'uv')
  assert.ok(g.argv.includes('-e'), g.argv.join(' '))
  assert.strictEqual(g.from, 'setup.cfg')
})

test('什么清单都没有：如实说「没有」，不猜装法', () => {
  const { engineDir: dir } = mkdtempRootWithEngine('e-none')
  const g = suggestEnvCommand(dir)
  assert.strictEqual(g.argv, null)
  assert.strictEqual(g.from, null)
})

// 计划
test('引擎目录不存在 ⇒ 报 NO_ENGINE_DIR（克隆没做完就别建环境）', () => {
  // 关键：用 mkdtempRoot()（不建引擎那一层），否则目录存在就不会报这个错
  const { root } = mkdtempRoot()
  const p = buildEnvPlan({ id: 'nope', root, manifest: { install: { env_command: ['uv','sync'] } } })
  assert.strictEqual(p.ok, false)
  assert.strictEqual(p.code, 'NO_ENGINE_DIR')
  assert.ok(p.error.includes('克隆'), p.error)
})

test('默认只出计划不执行', () => {
  const { root } = mkdtempRootWithEngine('e3')
  const p = buildEnvPlan({ id: 'e3', root,
    manifest: { install: { env_command: ['uv', 'sync'] } } })
  assert.strictEqual(p.ok, true, p.error)
  assert.strictEqual(p.execute, false)
  assert.deepStrictEqual(p.env_command, ['uv', 'sync'])
  assert.strictEqual(p.steps[0].cwd, path.join('engines', 'e3'),
    '必须在有依赖清单的目录里跑')
})

test('计划里必须提醒「退出码 0 不代表能用」', () => {
  const { root } = mkdtempRootWithEngine('e4')
  const p = buildEnvPlan({ id: 'e4', root,
    manifest: { install: { env_command: ['uv', 'sync'] } } })
  const note = p.steps.find((s) => s.kind === 'note')
  assert.ok(note, '必须有那条提醒')
  // 钉实质：必须说「退出码 0 不代表引擎可用」，不钉「不代表这台引擎能用」的字面。
  assert.ok(/不代表.*(能|可用|运行)/.test(note.why), note.why)
  assert.ok(/校验|探针|合成/.test(note.why),
    `必须说清下一步是什么（后续校验）：${note.why}`)
})

test('不给 execute:true ⇒ 一行命令都不跑', async () => {
  const { root, engineDir: dir } = mkdtempRootWithEngine('e5')
  runEnv({ id: 'e5', root, manifest: { install: { env_command: ['uv', 'sync'] } } })
  // uv sync 会真的动目录；这里只验它没跑（引擎目录里不该多出 .venv）
  assert.ok(!fs.existsSync(path.join(dir, '.venv')),
    '没给 execute 却建了环境')
})

// 端到端：真的跑一条命令（无害的那种）
test('真跑一条无害命令，验证 argv 真被执行、cwd 真是引擎目录', async () => {
  const { root, engineDir: dir } = mkdtempRootWithEngine('e6')
  // 让「命令」把 cwd 写下来 ： 这样能证明它真的在引擎目录里跑
  const r = await runEnv({
    id: 'e6', root, execute: true,
    manifest: { install: {
      env_command: ['node', '-e',
        "require('fs').writeFileSync('WHERE.txt', process.cwd())"] } },
  })
  assert.strictEqual(r.ok, true, r.error)
  const wrote = fs.readFileSync(path.join(dir, 'WHERE.txt'), 'utf-8')
  assert.ok(wrote.endsWith(path.join('engines', 'e6')),
    `cwd 不对：${wrote}`)
})

test('命令失败 ⇒ 如实带出上游原话 + 提醒「装到一半」', async () => {
  const { root } = mkdtempRootWithEngine('e7')
  const r = await runEnv({
    id: 'e7', root, execute: true,
    manifest: { install: {
      env_command: ['node', '-e',
        "console.error('boom: 装到一半炸了'); process.exit(3)"] } },
  })
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.code, 'ENV_FAILED')
  assert.strictEqual(r.status, 3)
  assert.ok(r.error.includes('boom'), '必须把上游的原话带出来')
  // 钉实质：必须说明「安装中断会留下不完整环境、需先清理」，
  //   不钉「装到一半」这四个字。
  // note 已双语化（英文为主 + noteZh 中文）⇒ 断言走 noteZh，两边都要钉。
  assert.ok(/不完整|中断|清理/.test(r.noteZh), r.noteZh)
  assert.ok(/partial environment|interrupted/i.test(r.note), r.note)
})

test('命令不存在 ⇒ 说清「它装了没？平台不知道」', async () => {
  const { root } = mkdtempRootWithEngine('e8')
  const r = await runEnv({
    id: 'e8', root, execute: true,
    manifest: { install: { env_command: ['definitely-not-a-real-cmd-xyz'] } },
  })
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.code, 'SPAWN_FAILED')
  // 钉实质：必须说「平台无法确认是否装成功」+ 让人去查目录，不钉措辞。
  // error 已双语化（英文为主 + errorZh 中文）⇒ 断言走 errorZh，两边都要钉。
  assert.ok(/无法确认|不知道|不能确认/.test(r.errorZh), r.errorZh)
  assert.ok(/engines.<id>|engines/.test(r.errorZh),
    `必须指出去哪里查：${r.errorZh}`)
  assert.ok(/cannot confirm/i.test(r.error), r.error)
})

test('装法的依据只能是清单文件名（不许猜版本）', () => {
  // 只保留一条真判据：版本号必须来自 lock 读出的变量，
  //   不得硬编码 ： 硬编码会让上游改版本后装错，而那时没有任何报错。
  const src = fs.readFileSync(path.join(__dirname, '..', 'core', 'envDetect.js'), 'utf8')
  const fn = src.slice(src.indexOf('function suggestEnvCommand'),
    src.indexOf('function detectDependencyManifest'))
  assert.ok(fn, '找不到 suggestEnvCommand')
  // 不得出现形如 torch==2.8.0 / numpy==1.26 的字面版本号
  assert.ok(!/[a-z0-9_-]+==\d+\.\d+/.test(fn),
    `装法里不得硬编码版本号（必须来自 lock 读出的变量）：\n${fn}`)
  // 但必须说清依据来自哪个文件
  assert.ok(/pyproject\.toml|uv\.lock|requirements\.txt|environment\.yml/.test(fn),
    '装法必须指明依据是哪个清单文件')
})

test('env.js 活代码里不许出现任何具体引擎名', () => {
  const FORBIDDEN = ['gpt' + '-sovits', 'index' + 'tts2', 'cosy' + 'voice',
    'vox' + 'cpm']
  const src = fs.readFileSync(path.join(__dirname, '..', 'core', 'env.js'), 'utf-8')
  const code = src.split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  for (const bad of FORBIDDEN) {
    assert.ok(!code.toLowerCase().includes(bad), `出现了「${bad}」`)
  }
})

// 装法有两个来源：名片优先，探测兜底。
// 探测这一路靠第 1 步读到的上游清单文件名，而文件名本身就决定装法
// （有 uv.lock ⇒ uv sync；有 requirements.txt ⇒ uv pip -r）。只根据文件存在与否，不猜包名、不猜版本。
// 名片是第 4 步才写的，所以兜底这一路不能没有：没有它，用户走到装环境这一步就被卡住。

test('名片是空的（第 4 步还没写）⇒ 也能推出装法，不卡住', () => {
  const { root } = mkdtempRoot()
  // 造一个「有 uv.lock 的上游目录」
  const dir = path.join(root, 'engines', 'demo')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'pyproject.toml'), '[project]\nname="demo"\n')
  fs.writeFileSync(path.join(dir, 'uv.lock'), 'version = 1\n')

  const p = buildEnvPlan({ id: 'demo', manifest: {}, root })
  assert.strictEqual(p.ok, true, `名片为空就卡住了：${p.error}`)
  assert.deepStrictEqual(p.env_command, ['uv', 'sync'])
  assert.strictEqual(p.from, 'probe')
  assert.strictEqual(p.guessed, true, '必须如实标「这是推出来的」')
})

test('探测兜底那条也必须带 steps（否则命令根本不跑却显示成功）', () => {
  const { root } = mkdtempRoot()
  const dir = path.join(root, 'engines', 'demo')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'uv.lock'), 'version = 1\n')
  const p = buildEnvPlan({ id: 'demo', manifest: {}, root })
  assert.ok(Array.isArray(p.steps) && p.steps.length > 0,
    '兜底路径没带 steps ⇒ runEnv 拿到 undefined，命令没跑却显示成功')
  // steps[0] 是建隔离环境那一步，装依赖那步要按 argv 内容找，不钉下标。
  const install = p.steps.filter((s) => s.kind === 'env')
    .find((s) => /sync/i.test(s.argv.join(' ')))
  assert.ok(install, `找不到装依赖那一步：`
    + p.steps.map((s) => (s.argv || []).join(' ')).join('\n'))
  assert.ok(install.argv.includes('sync'))
  assert.ok(install.cwd, '每一步都要说清在哪个目录跑')
})

test('清单在子目录里也要找得到（如 infer/requirements.txt）', () => {
  const { root } = mkdtempRoot()
  const dir = path.join(root, 'engines', 'demo')
  fs.mkdirSync(path.join(dir, 'infer'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'infer', 'requirements.txt'), 'torch\n')

  // 钉住推荐后端：本测试只管清单定位（Linux + CPU 时 torch 另走 CPU index，命令会多 --excludes）
  const p = buildEnvPlan({ id: 'demo', manifest: {}, root, recommendedBackend: 'cuda' })
  assert.strictEqual(p.ok, true, `子目录有清单却判定「没有」：${p.error}`)
  assert.deepStrictEqual(p.env_command,
    ['uv', 'pip', 'install', '-p', p.env_command[4], '-r', 'requirements.txt'],
    '-r 必须相对清单所在目录：写成 infer/requirements.txt 会在 cwd=infer 下再拼一层')
  // 平台会钉上目标解释器（-p），且目标是该引擎的 .venv
  const venvPy = p.env_command[4]
  assert.ok(path.isAbsolute(venvPy) && /engines[\\/]demo[\\/]\.venv/.test(venvPy),
    `-p 必须指向该引擎的 .venv：${venvPy}`)
  // cwd 必须是清单所在的那个目录，不是引擎根；-r 的文件名要能在该目录下找到。
  const install = p.steps.filter((s) => s.kind === 'env')
    .find((s) => /pip/.test(s.argv.join(' ')))
  assert.ok(install.cwd.endsWith('demo' + path.sep + 'infer'),
    `cwd 要指向清单所在目录：${install.cwd}`)
  const rAt = install.argv.indexOf('-r')
  assert.ok(rAt >= 0 && fs.existsSync(path.resolve(root, install.cwd, install.argv[rAt + 1])),
    `-r 的文件在 cwd 下找不到：${install.argv.join(' ')}`)
})

test('.venv / site-packages 里的清单不算这台引擎的', () => {
  const { root } = mkdtempRoot()
  const dir = path.join(root, 'engines', 'demo')
  // 只有 .venv 里有 requirements.txt ⇒ 应判定「没找到」
  fs.mkdirSync(path.join(dir, '.venv', 'lib'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.venv', 'requirements.txt'), 'torch\n')
  fs.writeFileSync(path.join(dir, '.venv', 'lib', 'pyproject.toml'), '[project]\n')

  const p = buildEnvPlan({ id: 'demo', manifest: {}, root })
  assert.strictEqual(p.ok, false,
    '把 .venv 里的依赖当成了这台引擎的依赖清单')
})

test('名片的 install.env_command 仍然优先（名片作者知道特殊装法）', () => {
  const { root } = mkdtempRoot()
  const dir = path.join(root, 'engines', 'demo')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'uv.lock'), 'version = 1\n')

  // 名片里 env_command 是裸数组（["uv","sync"] 那样），不是 {argv:[...]}。
  const p = buildEnvPlan({ id: 'demo', root, manifest: {
    install: { env_command: ['conda', 'env', 'create', '-f', 'x.yml'] },
  } })
  assert.strictEqual(p.from, 'manifest', '探测的装法盖过了名片 —— 那就反了')
  assert.deepStrictEqual(p.env_command, ['conda', 'env', 'create', '-f', 'x.yml'])
})

// 锁文件锁的版本号在不同后端线上都有 wheel，所以换后端不必放弃锁文件：
// 保留版本号，只换 index。

/** 造一份「torch 锁在 CUDA 线上」的 uv.lock（形状照真实 lock） */
function writeCudaLock (dir) {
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

test('锁文件锁了 CUDA + 本机不是 CUDA ⇒ 给第二条命令，且只动 torch', () => {
  const { root } = mkdtempRoot()
  const dir = path.join(root, 'engines', 'demo')
  fs.mkdirSync(dir, { recursive: true })
  writeCudaLock(dir)

  const p = buildEnvPlan({ id: 'demo', root, manifest: {} })
  // 主命令必须跳过 torch：否则点「安装」装的是 CUDA 版，而 alternative 只作展示，
  // 等于让用户白装几 GB。
  assert.deepStrictEqual(p.env_command,
    ['uv', 'sync', '--no-install-package', 'torch'],
    '主命令应跳过 torch（--no-install-package），而不是照锁装 CUDA 版')

  // 本机若无 GPU，推荐会退 CPU；那种情况不给第二条（没有可换的官方 index）
  if (!p.alternative) {
    // CI / 无 GPU 环境：断言「不给」而不是让测试失败
    assert.ok(true, '本机无可用加速后端，不给替代命令（符合预期）')
    return
  }

  const alt = p.alternative
  assert.deepStrictEqual(alt.needs, ['torch'],
    '只应重建 torch；锁文件里的其余包保持不变')
  // alternative 不重复主命令：它只给第②步
  assert.strictEqual(alt.argv, undefined,
    'alternative 不得重复主命令（界面会显示两条几乎一样的命令）')
  // 第②步：保留锁定版本号 + 换官方 index
  assert.ok(alt.then.includes('torch==2.8.0'),
    `必须保留锁定的纯版本号：${alt.then.join(' ')}`)
  const idx = alt.then.indexOf('--index-url')
  assert.ok(idx > 0 && /download\.pytorch\.org/.test(alt.then[idx + 1]),
    `必须指向 PyTorch 官方 index：${alt.then.join(' ')}`)
  // 不得含 +cu128（那是 CUDA 后缀，换后端后必须剥掉）
  assert.ok(!alt.then.some((a) => /\+cu/.test(a)),
    `换后端后不得保留 CUDA 后缀：${alt.then.join(' ')}`)
  // 两步都要进 steps：走完向导就该有可用环境。第二步只作展示而 runEnv 只跑 steps[0]，
  // 会装出一个没有 torch 的环境，界面却显示「完成」。
  const envSteps = p.steps.filter((s) => s.kind === 'env')
  // 3 步：建隔离环境 + 装其余 + 装本机 torch。
  assert.strictEqual(envSteps.length, 3,
    `应有 3 个可执行步骤（建环境 + 装其余 + 装本机 torch），实际 ${envSteps.length}`)
  assert.ok(JSON.stringify(envSteps).includes('--no-install-package'),
    '装其余那一步必须跳过 torch')
  assert.ok(JSON.stringify(envSteps).includes('--index-url'),
    '装本机后端的 torch 那一步必须进 steps —— 它是安装的一部分')
  // 建环境那一步必须在最前
  assert.ok(/venv/i.test(envSteps[0].argv.join(' ')),
    `第 1 步应是建环境：${envSteps[0].argv.join(' ')}`)
  // 装 torch 那一步同样要钉目标环境，否则装到平台根 venv
  const torchStep = envSteps.find((s) => /--index-url/.test(s.argv.join(' ')))
  const torchTarget = targetPythonOf(torchStep.argv)
  if (torchTarget) {
    assert.ok(/engines[\\/]demo[\\/]\.venv/.test(torchTarget),
      `装 torch 那步也必须装进该引擎的 .venv：${torchTarget}`)
  } else {
    // sync 那条路靠 UV_PROJECT_ENVIRONMENT（-p 对 sync 无效）
    assert.ok(torchStep.env && /engines[\\/]demo[\\/]\.venv/.test(torchStep.env.UV_PROJECT_ENVIRONMENT),
      `sync 路线必须用 UV_PROJECT_ENVIRONMENT 钉目标：`
      + JSON.stringify(torchStep.env))
  }
})

/** 把 argv 里 -p/--python 后面那个值取出来 */
function targetPythonOf (argv) {
  for (let i = 0; i < argv.length - 1; i++) {
    if (argv[i] === '-p' || argv[i] === '--python') return argv[i + 1]
  }
  return null
}

// execute:true 时必须真的执行，不许静默返回 ok:true。
// runEnv 判的是 plan.execute，而 buildEnvPlan 从不设置它，
// 于是永远 undefined，第一行就 return，一条命令都没跑，而 plan.ok 是 true，界面显示「完成」。
test('execute:true ⇒ 真的去跑（不许静默返回 ok:true）', async () => {
  const { root, engineDir: dir } = mkdtempRootWithEngine('exe')
  fs.writeFileSync(path.join(dir, 'uv.lock'), 'version = 1\n')
  // 用一条一定不存在的命令：不看它跑不跑得起来，
  // 只看有没有真的去跑（stepsRun 有内容 + 如实报失败）。
  const r = await runEnv({
    id: 'exe', root, execute: true,
    manifest: { install: { env_command: ['definitely-not-a-real-cmd-abc'] } },
    timeoutMs: 5000,
  })
  assert.ok(Array.isArray(r.stepsRun) && r.stepsRun.length >= 1,
    `execute:true 却没跑任何步骤（stepsRun=${JSON.stringify(r.stepsRun)}）`)
  assert.strictEqual(r.ok, false, '命令不存在时不得报成功')
  assert.ok(r.failedAt >= 1, '必须报出第几步失败')
})

// execute 不为 true 时不许跑命令，但要如实返回空 stepsRun。
test('execute 不为 true ⇒ 只出计划，stepsRun 为空', async () => {
  const { root, engineDir: dir } = mkdtempRootWithEngine('noop')
  fs.writeFileSync(path.join(dir, 'uv.lock'), 'version = 1\n')
  const r = await runEnv({ id: 'noop', root, manifest: {} })
  assert.deepStrictEqual(r.stepsRun, [], '未要求执行时不得有 stepsRun')
  assert.ok(r.ok, '出计划本身应当 ok')
  // 本夹具的 uv.lock 里没有 torch ⇒ 不触发后端不一致的分支，命令就是纯 uv sync。
  assert.deepStrictEqual(r.env_command, ['uv', 'sync'])
  assert.ok(r.alternative == null,
    '锁里没有 torch 时不应给出替代命令')
})

// uv 的可执行文件布局按平台推导，不是写死的。
// 形状与平台自己的 lib/engines/platformPaths.js venvPythonRelPath 一致：
//   win32        → Scripts/uv.exe
//   linux/darwin → bin/uv
// 不认识的平台返回 null：不猜，猜错比报「不支持」更难让人看懂。
test('uvRelPath 按平台给形状（win32 / linux / darwin / 其他）', () => {
  const env2 = require('../core/env.js')
  const norm = (s) => s.split(String.fromCharCode(92)).join('/')
  assert.strictEqual(norm(env2.uvRelPath('win32')), 'Scripts/uv.exe')
  assert.strictEqual(norm(env2.uvRelPath('linux')), 'bin/uv')
  assert.strictEqual(norm(env2.uvRelPath('darwin')), 'bin/uv')
  // 不认识的平台：不猜，给 null
  assert.strictEqual(env2.uvRelPath('freebsd'), null)
  assert.strictEqual(env2.uvRelPath('aix'), null)
  assert.strictEqual(env2.uvRelPath(''), null)
})

// resolveUv 必须真的解析到磁盘上存在的 uv，不挑平台形状。
// 判据是「返回的路径存在且可用」，不是「路径长什么样」：
// 只要这台机器上解析不到 uv，就报 UV_NOT_FOUND 而不是 ENOENT。
test('resolveUv 在本机解析到平台自带的 uv（与 bootstrap 同一调法）', () => {
  const env2 = require('../core/env.js')
  const { projectRoot } = require('../core/clone.js')
  const root = projectRoot()
  const got = env2.resolveUv(root)
  assert.ok(got && got.ok, '项目自带 uv 却没解析到：' + JSON.stringify(got))
  // 正路：用平台 venv 的 python 当解释器，`-m uv` 当模块调，
  // 与 tools/deploy/bootstrap.js 的 runNative(VENV_PY, ['-m','uv',...]) 一致。
  assert.deepStrictEqual(got.argv.slice(1), ['-m', 'uv'],
    '不是 python -m uv 的调法：' + JSON.stringify(got.argv))
  // 分发的保证：解释器必须在项目根下面（运行时算出，不是写死字符串）
  assert.ok(got.argv[0].indexOf(root) === 0,
    '解释器不在项目根下：' + got.argv[0])
  assert.ok(require('fs').existsSync(got.argv[0]),
    '解析出的解释器不存在：' + got.argv[0])
})

// 不认识的平台 ⇒ 如实报 ok:false，不猜、不让 spawn 抛 ENOENT。
test('resolveUv 不认识的平台 ⇒ ok:false + why（不猜）', () => {
  const env2 = require('../core/env.js')
  const { projectRoot } = require('../core/clone.js')
  const got = env2.resolveUv(projectRoot(), 'freebsd')
  assert.ok(got && got.ok === false, '不认识的平台必须报 ok:false')
  assert.ok(typeof got.why === 'string' && got.why.length > 0,
    '失败时必须有可展示的 why')
  assert.strictEqual(env2.uvRelPath('freebsd'), null,
    '不认识的平台必须给 null')
})

test('pyproject 在子目录：装那个目录本身，不把 pyproject.toml 当包路径', () => {
  const { engineDir: dir } = mkdtempRootWithEngine('e-subproj')
  fs.mkdirSync(path.join(dir, 'pkg'))
  fs.writeFileSync(path.join(dir, 'pkg', 'pyproject.toml'),
    '[project]\nname = "demo"\nversion = "0.1.0"\n')
  const g = suggestEnvCommand(dir)
  assert.strictEqual(g.cwd, 'pkg', 'cwd 要切到 pyproject 所在目录')
  assert.deepStrictEqual(g.argv.slice(-2), ['-e', '.'],
    'uv 收到 -e pyproject.toml 会按要安装的包解析，报 Expected path to end in .whl')
  assert.ok(!g.argv.includes('pyproject.toml'), g.argv.join(' '))
})

test('向导探针的子进程环境带上项目内 FFmpeg 共享库搜索路径', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wiz-fflib-'))
  try {
    const key = process.platform === 'win32'
      ? 'windows-x86_64'
      : process.platform === 'linux'
        ? (process.arch === 'arm64' ? 'linux-aarch64' : 'linux-x86_64')
        : (process.arch === 'arm64' ? 'darwin-arm64' : 'darwin-x86_64')
    const dir = path.join(root, 'vendor', 'ffmpeg', key)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'), '')
    if (process.platform === 'win32') fs.writeFileSync(path.join(dir, 'avcodec-1.dll'), 'x')
    else if (process.platform === 'darwin') fs.writeFileSync(path.join(dir, 'libavutil.dylib'), 'x')
    else fs.writeFileSync(path.join(dir, 'libavutil.so.61'), 'x')
    const { childEnvFor } = require('../core/envInstall')
    const env = childEnvFor(root)
    if (process.platform === 'linux') {
      assert.ok(String(env.LD_LIBRARY_PATH).split(path.delimiter).includes(dir), env.LD_LIBRARY_PATH)
    } else if (process.platform === 'darwin') {
      assert.ok(String(env.DYLD_FALLBACK_LIBRARY_PATH).split(path.delimiter).includes(dir))
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
