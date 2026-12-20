'use strict'
// 第 2 步：用户可以跳过任意包、可以换 torch 后端；什么都不改时装法与原来一致。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { buildEnvPlan } = require('../core/env.js')
const { EXCLUDES_FILE } = require('../core/installChoices.js')

function mkdtempEngine (files) {
  const mkdtempRootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-choices-'))
  fs.writeFileSync(path.join(mkdtempRootDir, 'server.js'), '// anchor\n')
  const mkdtempEngineDir = path.join(mkdtempRootDir, 'engines', 'demo')
  fs.mkdirSync(mkdtempEngineDir, { recursive: true })
  for (const [name, text] of Object.entries(files)) {
    fs.writeFileSync(path.join(mkdtempEngineDir, name), text)
  }
  return { root: mkdtempRootDir, dir: mkdtempEngineDir }
}

const envArgv = (p) => p.steps.filter((s) => s.kind === 'env' && !s.skipIfExists)
  .map((s) => s.argv.join(' '))

const LOCK = [
  'version = 1', '',
  '[[package]]', 'name = "torch"', 'version = "2.8.0+cu128"',
  'source = { registry = "https://download.pytorch.org/whl/cu128" }', '',
  '[[package]]', 'name = "torchaudio"', 'version = "2.8.0+cu128"', '',
].join('\n')

test('什么都不改 ⇒ 装法与原来一致，也不写排除文件', () => {
  const { root, dir } = mkdtempEngine({ 'requirements.txt': 'numpy\ntorch==2.1.0\n' })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, exclude: [], execute: true })
  assert.strictEqual(p.ok, true)
  assert.strictEqual(p.choices.applied, false)
  assert.ok(!envArgv(p).join(' ').includes('--excludes'))
  assert.ok(!fs.existsSync(path.join(dir, EXCLUDES_FILE)))
})

// 选的后端与 PyPI 会给的那个一致时不必改写：Windows 上 PyPI 的 torch 就是 CPU 版。
test('Windows 上选 CPU ⇒ 装法不变（PyPI 给的本来就是 CPU）', () => {
  const { root } = mkdtempEngine({ 'requirements.txt': 'numpy\ntorch\n' })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'cpu',
    platform: 'win32', execute: true })
  assert.strictEqual(p.choices.applied, false)
  assert.ok(!envArgv(p).join(' ').includes('--excludes'))
})

// 这条是「选中推荐档反而不生效」的回归用例：
//   Intel 机器上推荐值就是 ipex，判据若写成「所选 == 推荐就不改写」，
//   选了 XPU 仍从 PyPI 装成 CPU 版。
test('所选后端等于本机推荐（Intel 选 XPU）⇒ 照样改写，第三段从 xpu 索引装', () => {
  const { root, dir } = mkdtempEngine({ 'requirements.txt': 'numpy\ntorch\ntorchaudio\n' })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'ipex',
    recommendedBackend: 'ipex', platform: 'win32', execute: true })
  assert.strictEqual(p.choices.applied, true)
  const argv = envArgv(p)
  assert.strictEqual(argv.length, 3, `应当是主装 + torch 追加 + torchcodec 补装三步：${argv.join(' | ')}`)
  assert.match(argv[1], /--index-url https:\/\/download\.pytorch\.org\/whl\/xpu$/)
  // torchcodec 与 torch 同渠道补装：torchaudio 2.9 起音频解码走 torchcodec。
  // 目标解释器必须跟着命令一起出现，否则 uv 会装进平台自己的虚拟环境。
  assert.match(argv[2], /install -p .+torchcodec --index-url https:\/\/download\.pytorch\.org\/whl\/xpu$/)
  assert.strictEqual(fs.readFileSync(path.join(dir, EXCLUDES_FILE), 'utf8'),
    'torch\ntorchaudio\n')
})

test('跳过普通包 ⇒ --excludes 排除文件，名字按 PEP 503 归一', () => {
  const { root, dir } = mkdtempEngine({ 'requirements.txt': 'numpy\nLibRosa\n' })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, exclude: ['LibRosa'], execute: true })
  assert.strictEqual(p.choices.applied, true)
  assert.match(envArgv(p)[0], /-r requirements\.txt --excludes \.wizard-excludes\.txt$/)
  assert.strictEqual(fs.readFileSync(path.join(dir, EXCLUDES_FILE), 'utf8'), 'librosa\n')
})

test('只出计划（execute 不为 true）⇒ 不写文件', () => {
  const { root, dir } = mkdtempEngine({ 'requirements.txt': 'numpy\n' })
  buildEnvPlan({ id: 'demo', root, manifest: {}, exclude: ['numpy'] })
  assert.ok(!fs.existsSync(path.join(dir, EXCLUDES_FILE)))
})

test('requirements 换后端 ⇒ torch 从主安装排除，另从所选后端 index 装，去掉本地版本后缀', () => {
  const { root, dir } = mkdtempEngine({
    'requirements.txt': 'numpy\ntorch==2.1.0+cu118 ; sys_platform == "win32"\n' })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'ipex',
    recommendedBackend: 'cuda', execute: true })
  const argv = envArgv(p)
  assert.strictEqual(argv.length, 2)
  assert.match(argv[1], /install .*torch==2\.1\.0 --index-url https:\/\/download\.pytorch\.org\/whl\/xpu$/)
  // 必须强制重装：PyPI 装过同名同版本的 CPU 版时，uv 只会回一句 Checked 就结束，
  //   索引里的 GPU 轮子一个都不落盘，而退出码仍是 0。
  assert.match(argv[1], /--reinstall-package torch/,
    `追加步没有强制重装，已装的 CPU 版会让它空转：${argv[1]}`)
  assert.strictEqual(fs.readFileSync(path.join(dir, EXCLUDES_FILE), 'utf8'), 'torch\n')
})

test('所选后端没有官方 index ⇒ 如实报错，不装', () => {
  const { root } = mkdtempEngine({ 'requirements.txt': 'torch==2.1.0\n' })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'directml',
    recommendedBackend: 'cpu' })
  assert.strictEqual(p.ok, false)
  assert.strictEqual(p.code, 'BACKEND_NO_INDEX')
  assert.ok(p.errorZh && p.error)
})

test('锁文件路线跳包 ⇒ --no-install-package', () => {
  const { root } = mkdtempEngine({ 'uv.lock': LOCK })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'cuda',
    recommendedBackend: 'cuda', exclude: ['numpy'] })
  // sync 路线要把 Python 版本点名，否则它按 requires-python 自己挑。
  assert.ok(/^uv sync( --no-install-package \S+)*( --python [\d.]+)?$/.test(envArgv(p)[0]), envArgv(p)[0])
  assert.ok(envArgv(p)[0].includes('--no-install-package numpy'))
})

test('锁文件路线：所选后端与锁一致 ⇒ 照锁装，不另装 torch', () => {
  const { root } = mkdtempEngine({ 'uv.lock': LOCK })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'cuda',
    recommendedBackend: 'ipex' })
  assert.match(envArgv(p)[0], /^uv sync( --python [\d.]+)?$/, envArgv(p)[0])
})

test('锁文件路线：换到别的后端 ⇒ 跳过 torch 系，从所选 index 装同一版本', () => {
  const { root } = mkdtempEngine({ 'uv.lock': LOCK })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'ipex',
    recommendedBackend: 'cuda', exclude: ['torchaudio'], platform: 'win32' })
  const argv = envArgv(p)
  assert.match(argv[0], /^uv sync --no-install-package torch --no-install-package torchaudio( --python [\d.]+)?$/, argv[0])
  assert.match(argv[1], /install .*torch==2\.8\.0 --index-url https:\/\/download\.pytorch\.org\/whl\/xpu$/)
  assert.ok(!argv[1].includes('torchaudio'))
})

test('pyproject 路线跳包 ⇒ -e 加 --excludes', () => {
  const { root } = mkdtempEngine({
    'pyproject.toml': '[project]\nname = "x"\ndependencies = [\n  "numpy",\n  "gradio",\n]\n' })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, exclude: ['gradio'] })
  assert.match(envArgv(p)[0], /install .*-e \. --excludes \.wizard-excludes\.txt$/)
})

test('名片自己写了装法 ⇒ 不能单独跳包，命令原样', () => {
  const { root } = mkdtempEngine({ 'requirements.txt': 'numpy\n' })
  const manifest = { install: { env_command: ['uv', 'pip', 'install', '-r', 'requirements.txt'] } }
  const p = buildEnvPlan({ id: 'demo', root, manifest, exclude: ['numpy'] })
  assert.strictEqual(p.choices.supported, false)
  assert.ok(!JSON.stringify(p.steps).includes('--excludes'))
})

// 回归：真实遇到过一份 requirements.txt 只直接声明了 torchaudio，torch 是
// pytorch-lightning 的传递依赖，不在清单里任何一行。换后端时如果只重装
// torchaudio、不带上 torch，主安装落下的 torch 版本和重装出来的 torchaudio
// 版本各管各的，装得上但互相不兼容（import 失败）。
test('requirements 只声明 torchaudio（没有 torch 那一行）换后端 ⇒ torch 也要跟着一起排除、一起重装', () => {
  const { root, dir } = mkdtempEngine({ 'requirements.txt': 'numpy\ntorchaudio\n' })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'ipex',
    recommendedBackend: 'cuda', execute: true })
  const argv = envArgv(p)
  assert.strictEqual(argv.length, 3, `应当是主装 + torch 追加 + torchcodec 补装三步：${argv.join(' | ')}`)
  // 主安装命令要把 torch 和 torchaudio 都排除，即便 torch 没有出现在 requirements.txt 里。
  assert.strictEqual(fs.readFileSync(path.join(dir, EXCLUDES_FILE), 'utf8'),
    'torchaudio\ntorch\n')
  // 追加步骤要把 torch 和 torchaudio 一起从同一个后端 index 重装，而不是只重装 torchaudio。
  assert.match(argv[1], /--reinstall-package torchaudio/, argv[1])
  assert.match(argv[1], /--reinstall-package torch\b/, argv[1])
  assert.match(argv[1], /\btorchaudio\b.*\btorch\b|\btorch\b.*\btorchaudio\b/, argv[1])
  assert.match(argv[1], /--index-url https:\/\/download\.pytorch\.org\/whl\/xpu$/, argv[1])
  // torchcodec 补装步跟在 torch 后面，同渠道，并且指定目标解释器。
  assert.match(argv[2], /install -p .+torchcodec --index-url https:\/\/download\.pytorch\.org\/whl\/xpu$/, argv[2])
})

// 对照：用户显式要跳过 torch 时，尊重用户的选择，不强行把它塞回来重装。
test('requirements 只声明 torchaudio，但用户显式排除了 torch ⇒ 不强行补回 torch', () => {
  const { root, dir } = mkdtempEngine({ 'requirements.txt': 'numpy\ntorchaudio\n' })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'ipex',
    recommendedBackend: 'cuda', exclude: ['torch'], execute: true })
  const argv = envArgv(p)
  assert.strictEqual(fs.readFileSync(path.join(dir, EXCLUDES_FILE), 'utf8'),
    'torch\ntorchaudio\n')
  assert.ok(!argv[1].includes('--reinstall-package torch '), argv[1])
})

const PY_OPTIONAL_TORCH = [
  '[project]',
  'name = "demo"',
  'requires-python = ">=3.11"',
  'dependencies = [',
  '  "numpy>=1.26.0",',
  ']',
  '',
  '[project.optional-dependencies]',
  'cpu = [',
  '  "torch>=2.2",',
  '  "torchaudio>=2.2.0",',
  ']',
  'cuda = [',
  '  "torch>=2.2",',
  '  "torchaudio>=2.2.0",',
  ']',
  '',
  '[tool.uv.sources]',
  'torch = [',
  '  { index = "pytorch-cpu", extra = "cpu" },',
  ']',
  '',
].join('\n')

test('pyproject 主依赖没有 torch、可选组按后端分了 cpu/cuda ⇒ 按所选后端装 Torch 系，specs 只列主依赖', () => {
  const { root, dir } = mkdtempEngine({ 'pyproject.toml': PY_OPTIONAL_TORCH })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'cpu',
    recommendedBackend: 'cpu', platform: 'linux', execute: true })
  assert.strictEqual(p.ok, true)
  assert.strictEqual(p.choices.applied, true)
  assert.deepStrictEqual(p.specs, ['numpy>=1.26.0'])
  const argv = envArgv(p)
  assert.strictEqual(argv.length, 3, `应当是主装 + torch 追加 + torchcodec 补装三步：${argv.join(' | ')}`)
  assert.match(argv[0], /install .*-e \.$/, '主安装保持原样，不挂空的 --excludes')
  assert.ok(!argv[0].includes('--excludes'), argv[0])
  assert.match(argv[1], /install .*--reinstall-package torch .*--reinstall-package torchaudio .*\btorch\b.*\btorchaudio\b.*--index-url https:\/\/download\.pytorch\.org\/whl\/cpu$/, argv[1])
  assert.ok(!argv[1].includes('torch>='), '只写下界的约束放宽成裸包名，交给 torch/torchaudio 同档对齐')
  assert.match(argv[2], /install -p .+torchcodec --index-url https:\/\/download\.pytorch\.org\/whl\/cpu$/, argv[2])
  assert.ok(!fs.existsSync(path.join(dir, EXCLUDES_FILE)), '主依赖里没有 torch，不需要排除文件')
})

test('同一个 pyproject 选 cuda ⇒ 取 cuda 可选组，从 CUDA 官方索引装', () => {
  const { root } = mkdtempEngine({ 'pyproject.toml': PY_OPTIONAL_TORCH })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'cuda',
    recommendedBackend: 'cuda', platform: 'linux' })
  assert.strictEqual(p.ok, true)
  const argv = envArgv(p)
  assert.match(argv[1], /--index-url https:\/\/download\.pytorch\.org\/whl\/cu\d+/, argv[1])
  assert.ok(!argv[1].includes('whl/cpu'), argv[1])
})

test('Windows 选 CPU 也按可选 cpu 组从 CPU 索引装，而不是走 PyPI 默认', () => {
  const { root } = mkdtempEngine({ 'pyproject.toml': PY_OPTIONAL_TORCH })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'cpu',
    recommendedBackend: 'cpu', platform: 'win32' })
  assert.strictEqual(p.ok, true)
  assert.strictEqual(p.choices.applied, true)
  const argv = envArgv(p)
  assert.match(argv[1], /--index-url https:\/\/download\.pytorch\.org\/whl\/cpu$/, argv[1])
})

test('pyproject 路线选依赖版本 ⇒ specs 是解析出的依赖项，不是整份 pyproject 原文', () => {
  const { root } = mkdtempEngine({
    'pyproject.toml': '[project]\nname = "demo"\ndependencies = [\n  "einops>=0.8.0",\n  "numpy>=1.26.0",\n]\n',
  })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {},
    versionOverrides: { einops: '0.8.1' }, pythonVersion: '3.11' })
  assert.strictEqual(p.ok, true)
  assert.ok(Array.isArray(p.specs))
  assert.ok(p.specs.includes('einops>=0.8.1'), JSON.stringify(p.specs))
  assert.ok(p.specs.includes('numpy>=1.26.0'), JSON.stringify(p.specs))
  assert.ok(!p.specs.some((s) => /\[project\]|^name\s*=/.test(s)),
    'specs 不许混入 pyproject 的其它行：' + JSON.stringify(p.specs))
})

const REQ_GPU_ONLY = [
  'numpy==1.26.4',
  'deepspeed==0.15.1; sys_platform == \'linux\'',
  'onnxruntime-gpu==1.18.0; sys_platform == \'linux\'',
  'onnxruntime==1.18.0; sys_platform == \'darwin\' or sys_platform == \'win32\'',
  'tensorrt-cu12==10.13.3.9; sys_platform == \'linux\'',
  'tensorrt-cu12-libs==10.13.3.9; sys_platform == \'linux\'',
  'torch==2.3.1',
  'torchaudio==2.3.1',
].join('\n')

test('Linux 选 CPU ⇒ 跳过 GPU 专属包（deepspeed/onnxruntime-gpu/tensorrt），改装 CPU 版 onnxruntime', () => {
  const { root, dir } = mkdtempEngine({ 'requirements.txt': REQ_GPU_ONLY })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'cpu',
    recommendedBackend: 'cpu', platform: 'linux', pythonVersion: '3.11', execute: true })
  assert.strictEqual(p.ok, true)
  assert.strictEqual(p.choices.applied, true)
  for (const n of ['deepspeed', 'onnxruntime-gpu', 'tensorrt-cu12', 'tensorrt-cu12-libs']) {
    assert.ok(p.choices.excluded.includes(n), `应跳过 ${n}：${p.choices.excluded.join(', ')}`)
  }
  assert.ok(!p.choices.excluded.includes('onnxruntime'), 'CPU 版 onnxruntime 不是被跳过的那一侧')
  const excludes = fs.readFileSync(path.join(dir, EXCLUDES_FILE), 'utf8')
  assert.match(excludes, /^deepspeed$/m)
  assert.match(excludes, /^onnxruntime-gpu$/m)
  assert.match(excludes, /^tensorrt-cu12$/m)
  const argv = envArgv(p)
  assert.match(argv[0], /--excludes \.wizard-excludes\.txt$/)
  assert.ok(argv.some((a) => /install -p .+ onnxruntime==1\.18\.0$/.test(a)),
    `应补装 CPU 版 onnxruntime：${argv.join(' | ')}`)
  assert.ok(!argv.some((a) => /onnxruntime-gpu/.test(a) && /install/.test(a)),
    '不能去装 onnxruntime-gpu')
})

test('Linux 选 CUDA ⇒ 保持上游清单原样，不跳过 GPU 包', () => {
  const { root } = mkdtempEngine({ 'requirements.txt': REQ_GPU_ONLY })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'cuda',
    recommendedBackend: 'cuda', platform: 'linux', pythonVersion: '3.11' })
  assert.strictEqual(p.choices.applied, false)
  assert.deepStrictEqual(p.choices.excluded, [])
  const argv = envArgv(p)
  assert.ok(!argv.some((a) => a.includes('--excludes')), argv.join(' | '))
  assert.ok(!argv.some((a) => / onnxruntime==/.test(a)), argv.join(' | '))
})

test('Windows 选 CPU ⇒ linux 专属的 GPU 包按平台标记本就不装，不误报跳过也不改装 onnxruntime', () => {
  const { root } = mkdtempEngine({ 'requirements.txt': REQ_GPU_ONLY })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'cpu',
    recommendedBackend: 'cpu', platform: 'win32', pythonVersion: '3.11' })
  assert.strictEqual(p.ok, true)
  assert.deepStrictEqual(p.choices.excluded, [])
  const argv = envArgv(p)
  assert.ok(!argv.some((a) => / onnxruntime==/.test(a)), argv.join(' | '))
})

const LOCK_CUDA_DEPS = [
  'version = 1', '',
  '[[package]]', 'name = "torch"', 'version = "2.8.0"', '',
  '[[package]]', 'name = "torchaudio"', 'version = "2.8.0"', '',
  '[[package]]', 'name = "nvidia-cublas-cu12"', 'version = "12.8.4"', '',
  '[[package]]', 'name = "nvidia-cudnn-cu12"', 'version = "9.10.2.21"', '',
  '[[package]]', 'name = "triton"', 'version = "3.4.0"', '',
  '[[package]]', 'name = "numpy"', 'version = "2.2.6"', '',
].join('\n')

test('锁文件路线选 CPU ⇒ uv sync 也跳过锁里的 nvidia-* 与 triton', () => {
  const { root } = mkdtempEngine({
    'pyproject.toml': '[project]\nname = "demo"\nversion = "0.1.0"\nrequires-python = ">=3.10,<3.12"\ndependencies = ["torch==2.8.*", "numpy==2.2.6"]\n',
    'uv.lock': LOCK_CUDA_DEPS,
  })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'cpu',
    recommendedBackend: 'cpu', platform: 'linux', pythonVersion: '3.11' })
  assert.strictEqual(p.ok, true)
  const argv = envArgv(p)
  assert.match(argv[0], /^uv sync\b/, argv.join(' | '))
  for (const n of ['torch', 'torchaudio', 'nvidia-cublas-cu12', 'nvidia-cudnn-cu12', 'triton']) {
    assert.ok(argv[0].includes(`--no-install-package ${n}`), `应跳过 ${n}：${argv[0]}`)
  }
  assert.ok(p.choices.excluded.includes('nvidia-cublas-cu12'), p.choices.excluded.join(', '))
  assert.ok(p.choices.excluded.includes('triton'), p.choices.excluded.join(', '))
  assert.ok(!argv[0].includes('--no-install-package numpy'), argv[0])
})

test('platform_machine 标记按架构判定：x64 Linux 选 CPU 跳过 onnxruntime-gpu 并改装 CPU 版 onnxruntime', () => {
  if (process.arch !== 'x64') return
  const { root } = mkdtempEngine({
    'requirements.txt': [
      'torch==2.2.0',
      'numpy==1.23.4',
      'onnxruntime; platform_machine == "aarch64" or platform_machine == "arm64"',
      'onnxruntime-gpu==1.18.0; platform_machine == "x86_64" or platform_machine == "AMD64"',
    ].join('\n'),
  })
  const p = buildEnvPlan({ id: 'demo', root, manifest: {}, backend: 'cpu',
    recommendedBackend: 'cpu', platform: 'linux', pythonVersion: '3.11', execute: true })
  assert.strictEqual(p.ok, true)
  assert.deepStrictEqual(p.choices.excluded, ['onnxruntime-gpu'])
  const argv = envArgv(p)
  assert.ok(argv.some((a) => /install -p .+ onnxruntime==1\.18\.0$/.test(a)),
    `应补装 CPU 版 onnxruntime：${argv.join(' | ')}`)
})
