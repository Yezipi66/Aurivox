'use strict'
// 第 2/3 步的环境包管理：列出引擎环境已安装的包及其依赖关系，按需补装一个包。
// 只使用引擎自己的解释器与 uv，不开放任意命令执行。

const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { engineVenvPythonAbs, withTargetPython } = require('./envDetect')
const { childEnvFor, resolveUv } = require('./envInstall')
const { normalizeExtraPackages } = require('./extraPackages')

const SCRIPT = path.join(__dirname, '..', 'py', 'env_packages.py')

function envPythonFor (root, id) {
  const py = engineVenvPythonAbs(root, id)
  return py && fs.existsSync(py) ? py : null
}

function buildInstallArgv (uvArgv, py, specs) {
  const argv = (uvArgv || []).slice()
  if (!argv.length) return argv
  if (argv[0] === 'uv') return withTargetPython([...argv, 'pip', 'install', ...specs], py)
  // resolveUv 从平台 venv 找到 uv 时给的是 <python> -m uv；这条形态自己插 -p。
  const base = [...argv, 'pip', 'install']
  const at = base.indexOf('install')
  if (py && !base.includes('-p') && !base.includes('--python')) {
    base.splice(at + 1, 0, '-p', py)
  }
  return [...base, ...specs]
}

function runJson (argv, root, timeoutMs, expectJson = true) {
  return new Promise((resolve) => {
    const child = spawn(argv[0], argv.slice(1), {
      cwd: root,
      windowsHide: true,
      shell: false,
      env: childEnvFor(root),
    })
    let stdout = ''
    let stderr = ''
    let done = false
    let timedOut = false
    const finish = (r) => { if (!done) { done = true; resolve(r) } }
    child.stdout.on('data', (b) => { stdout += b.toString('utf8') })
    child.stderr.on('data', (b) => { stderr += b.toString('utf8') })
    child.on('error', (e) => finish({ ok: false, code: 'SPAWN_FAILED',
      error: e.message, errorZh: '无法启动环境检查。', stdout, stderr }))
    child.on('close', (code) => {
      if (timedOut) {
        finish({ ok: false, code: 'TIMEOUT', status: code,
          error: 'Command timed out and was terminated.',
          errorZh: '命令超时，进程已终止。', stdout, stderr })
        return
      }
      if (code !== 0) {
        finish({ ok: false, code: 'ENV_FAILED', status: code,
          error: stderr.trim() || stdout.trim() || `Command exited with code ${code}.`,
          errorZh: stderr.trim() || stdout.trim() || `命令退出码为 ${code}。`,
          stdout, stderr })
        return
      }
      if (!expectJson) {
        finish({ ok: true, code: 'OK', stdout, stderr })
        return
      }
      const line = stdout.trim().split(/\r?\n/).filter(Boolean).pop() || ''
      let parsed
      try { parsed = JSON.parse(line) } catch (e) {
        finish({ ok: false, code: 'BAD_PROBE_OUTPUT',
          error: `The environment check returned invalid JSON: ${e.message}`,
          errorZh: '环境检查返回的不是合法 JSON。', stdout, stderr })
        return
      }
      finish({ ...parsed, stdout, stderr })
    })
    if (timeoutMs > 0) {
      setTimeout(() => {
        timedOut = true
        try { child.kill('SIGKILL') } catch (e) { /* 进程已退出 */ }
      }, timeoutMs).unref()
    }
  })
}

async function listEnvironmentPackages (root, id) {
  const py = envPythonFor(root, id)
  if (!py) return { ok: false, code: 'NO_ENV',
    error: `This engine has no environment at engines/${id}/.venv.`,
    errorZh: `这台引擎还没有环境：engines/${id}/.venv。` }
  return runJson([py, SCRIPT], root, 60000)
}

async function installPackage (root, id, input) {
  const py = envPythonFor(root, id)
  if (!py) return { ok: false, code: 'NO_ENV',
    error: `This engine has no environment at engines/${id}/.venv.`,
    errorZh: `这台引擎还没有环境：engines/${id}/.venv。` }
  const norm = normalizeExtraPackages([{
    name: (input && input.name) || '',
    version: (input && input.version) || '',
  }])
  if (norm.rejected.length) return { ok: false, code: 'BAD_PACKAGE',
    error: norm.rejected[0].why, errorZh: norm.rejected[0].whyZh }
  if (!norm.specs.length) return { ok: false, code: 'BAD_PACKAGE',
    error: 'A package name is required.', errorZh: '请填写包名。' }
  const uv = resolveUv(root)
  if (!uv.ok) return { ok: false, code: 'NO_UV',
    error: uv.why, errorZh: uv.whyZh || uv.why }
  const argv = buildInstallArgv(uv.argv, py, norm.specs)
  const r = await runJson(argv, root, 10 * 60 * 1000, false)
  return { ...r, spec: norm.specs[0], argv }
}

module.exports = {
  SCRIPT, envPythonFor, buildInstallArgv, listEnvironmentPackages, installPackage,
}
