'use strict'

// pkg_resources 定向兜底：装完真导入验证，缺了补 setuptools<81，补完复探。
//   口径与 torchcodec 相同：平台装了什么就在当刻验证什么，不等引擎跑起来才发现。
//   probeImport / runStep / resolveUv 全部可注入，不碰真环境。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { ensurePkgResources, runEnv } = require('../core/envInstall.js')

function tmpRoot () {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wz-pkgres-'))
  fs.writeFileSync(path.join(root, 'server.js'), '')
  fs.mkdirSync(path.join(root, 'engines', 'pkgtest'), { recursive: true })
  // 让核心依赖自检有东西可验（uv.lock 里锁了 torch），自检过了 pkg_resources 兜底才会跑。
  fs.writeFileSync(path.join(root, 'engines', 'pkgtest', 'uv.lock'), [
    'version = 1',
    '',
    '[[package]]',
    'name = "torch"',
    'version = "2.8.0+cu128"',
    'source = { registry = "https://download.pytorch.org/whl/cu128" }',
    'marker = "sys_platform == \'linux\' or sys_platform == \'win32\'"',
    '',
  ].join('\n'))
  return root
}

const MISSING = { ok: false, mod: 'pkg_resources', code: 'MODULE_NOT_FOUND', detail: 'No module named' }
const OK = { ok: true, mod: 'pkg_resources', code: 'OK', detail: '' }
const UV = { ok: true, argv: ['C:/fake-tools/uv.exe'] }

function stubRunStep (log) {
  return (step, root, timeoutMs, argv) => {
    log.push(argv)
    return { ok: true, status: 0, stdout: 'installed', stderr: '' }
  }
}

test('缺 pkg_resources ⇒ 定向补装 setuptools<81，补完复探通过', async () => {
  const root = tmpRoot()
  const probes = [MISSING, OK]
  const argvs = []
  const r = await ensurePkgResources(root, 'pkgtest', {
    probeImport: () => probes.shift() || OK,
    runStep: stubRunStep(argvs),
    resolveUv: () => UV,
    timeoutMs: 5000,
  })
  assert.strictEqual(r.ok, true, r.error)
  assert.strictEqual(r.checked, true)
  assert.strictEqual(r.fixed, true)
  assert.strictEqual(argvs.length, 1)
  const joined = argvs[0].join(' ')
  assert.ok(joined.includes('setuptools<81'), joined)
  assert.ok(joined.includes('pip'), '走 uv pip install，不动别的包')
  assert.ok(joined.includes('pkgtest'), '必须钉进这台引擎自己的环境')
})

test('补装命令没跑成 ⇒ ok:false，报错带输出', async () => {
  const root = tmpRoot()
  const r = await ensurePkgResources(root, 'pkgtest', {
    probeImport: () => MISSING,
    runStep: () => ({ ok: false, status: 1, stdout: '', stderr: 'resolution failed' }),
    resolveUv: () => UV,
  })
  assert.strictEqual(r.ok, false)
  assert.match(r.error, /resolution failed/)
})

test('补装后仍导入不了 ⇒ ok:false，复探结果如实带出', async () => {
  const root = tmpRoot()
  const r = await ensurePkgResources(root, 'pkgtest', {
    probeImport: () => MISSING,
    runStep: () => ({ ok: true, status: 0, stdout: '', stderr: '' }),
    resolveUv: () => UV,
  })
  assert.strictEqual(r.ok, false, '装完必须复探，不许口头宣布成功')
})

test('pkg_resources 本来就在 ⇒ 不补装，checked 为真', async () => {
  const root = tmpRoot()
  const argvs = []
  const r = await ensurePkgResources(root, 'pkgtest', {
    probeImport: () => OK,
    runStep: stubRunStep(argvs),
    resolveUv: () => UV,
  })
  assert.strictEqual(r.ok, true)
  assert.strictEqual(r.fixed, false)
  assert.strictEqual(argvs.length, 0, '不缺就不许动 pip')
})

test('环境起不来（探不动）⇒ 不下结论也不补装，交给环境自检去报', async () => {
  const root = tmpRoot()
  const argvs = []
  const r = await ensurePkgResources(root, 'pkgtest', {
    probeImport: () => ({ ok: false, mod: 'pkg_resources', code: 'NO_ENGINE_PYTHON', detail: 'no venv' }),
    runStep: stubRunStep(argvs),
    resolveUv: () => UV,
  })
  assert.strictEqual(r.checked, false)
  assert.strictEqual(argvs.length, 0)
})

test('runEnv 全程：步骤跑完自动做一次兜底，stepsRun 里有补装记录', async () => {
  const root = tmpRoot()
  const argvs = []
  let pkgProbeCount = 0
  const r = await runEnv({
    id: 'pkgtest',
    root,
    execute: true,
    manifest: {},
    timeoutMs: 5000,
    runStep: stubRunStep(argvs),
    probeImport: (r2, id, mod) => ({ ok: true, mod, code: 'OK', detail: '' }),
    probePkgResources: (r2, id, mod) =>
      (mod === 'pkg_resources' ? (++pkgProbeCount === 1 ? MISSING : OK) : OK),
    resolveUv: () => UV,
  })
  assert.strictEqual(r.ok, true, r.error)
  const fallback = (r.stepsRun || []).filter((s) => s.pkgResources)
  assert.strictEqual(fallback.length, 1, `stepsRun=${JSON.stringify(r.stepsRun)}`)
  assert.strictEqual(fallback[0].code, 'PKG_RESOURCES_FALLBACK')
  assert.ok(fallback[0].argv.join(' ').includes('setuptools<81'))
})

test('runEnv 全程：兜底补完仍缺 ⇒ PKG_RESOURCES_FALLBACK_FAILED，且说明安装本身是好的', async () => {
  const root = tmpRoot()
  const r = await runEnv({
    id: 'pkgtest',
    root,
    execute: true,
    manifest: {},
    timeoutMs: 5000,
    runStep: () => ({ ok: true, status: 0, stdout: '', stderr: '' }),
    probeImport: (r2, id, mod) => ({ ok: true, mod, code: 'OK', detail: '' }),
    probePkgResources: (r2, id, mod) =>
      (mod === 'pkg_resources' ? MISSING : OK),
    resolveUv: () => UV,
  })
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.code, 'PKG_RESOURCES_FALLBACK_FAILED')
  assert.match(r.noteZh, /失败的只是 pkg_resources 兜底/)
})
