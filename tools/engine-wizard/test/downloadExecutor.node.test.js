'use strict'
// 下载命令的执行者分层：hf / 魔搭命令由平台解释器执行，其余按名片原样。
//
// 守的是「状态 → 执行者」，不是实现：
//   ① 裸工具名 + 平台脚本在 ⇒ 换成平台脚本路径，runner = platform
//   ② 裸工具名 + 平台脚本不在 ⇒ 原样执行，runner = as-declared（ENOENT 会如实说话）
//   ③ 带路径 / {engine_python} 展开后的命令 ⇒ 不动，runner = as-declared
//   ④ 入口清单照同一把尺子打 runner 标（界面与执行端同源）

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { applyExecutorTiers, platformScriptPath } = require('../core/downloadExecutor.js')
const { buildEngineDownloadEntries } = require('../core/wizardbridge.js')

function mkdtempRoot (opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-exec-'))
  // 平台解释器与它的脚本（空文件即可，不执行）
  const scripts = path.join(root, 'venv', process.platform === 'win32' ? 'Scripts' : 'bin')
  fs.mkdirSync(scripts, { recursive: true })
  fs.writeFileSync(path.join(scripts, process.platform === 'win32' ? 'python.exe' : 'python'), '')
  for (const t of (opts.tools || [])) {
    fs.writeFileSync(path.join(scripts, process.platform === 'win32' ? t + '.exe' : t), '')
  }
  return { root, scripts }
}

test('裸 hf + 平台脚本在 ⇒ 换成平台脚本，runner=platform', () => {
  const { root, scripts } = mkdtempRoot({ tools: ['hf'] })
  const r = applyExecutorTiers(['hf', 'download', 'org/repo', '--local-dir', 'cp'], root)
  assert.equal(r.argv[0], path.join(scripts, process.platform === 'win32' ? 'hf.exe' : 'hf'))
  assert.deepEqual(r.argv.slice(1), ['download', 'org/repo', '--local-dir', 'cp'])
  assert.equal(r.runner, 'platform')
})

test('裸 modelscope 与 huggingface-cli 同样走平台脚本', () => {
  const { root, scripts } = mkdtempRoot({ tools: ['modelscope', 'huggingface-cli'] })
  const m = applyExecutorTiers(['modelscope', 'download', '--model', 'org/r'], root)
  assert.equal(m.argv[0], path.join(scripts, process.platform === 'win32' ? 'modelscope.exe' : 'modelscope'))
  assert.equal(m.runner, 'platform')
  const h = applyExecutorTiers(['huggingface-cli', 'download', 'org/r'], root)
  assert.equal(h.argv[0], path.join(scripts, process.platform === 'win32' ? 'huggingface-cli.exe' : 'huggingface-cli'))
})

test('平台脚本不在 ⇒ 原样执行，runner=as-declared（ENOENT 如实说话）', () => {
  const { root } = mkdtempRoot()
  const r = applyExecutorTiers(['hf', 'download', 'org/repo'], root)
  assert.equal(r.argv[0], 'hf')
  assert.equal(r.runner, 'as-declared')
})

test('带路径命令与引擎解释器命令不动（as-declared）', () => {
  const { root } = mkdtempRoot({ tools: ['hf'] })
  const py = process.platform === 'win32'
    ? path.join(root, 'engines', 'e', '.venv', 'Scripts', 'python.exe')
    : path.join(root, 'engines', 'e', '.venv', 'bin', 'python')
  const r1 = applyExecutorTiers([py, '-m', 'huggingface_hub.commands.huggingface_cli', 'download', 'org/r'], root)
  assert.equal(r1.argv[0], py)
  assert.equal(r1.runner, 'as-declared')
  const r2 = applyExecutorTiers(['python', 'download.py', '--hf'], root)
  assert.equal(r2.argv[0], 'python')
  assert.equal(r2.runner, 'as-declared')
})

test('platformScriptPath：不认识的工具返回 null', () => {
  const { root } = mkdtempRoot()
  assert.equal(platformScriptPath(root, 'wget'), null)
  assert.equal(platformScriptPath(root, ''), null)
})

// 入口清单与执行端同一把尺子：post_download 的裸 hf 命令 ⇒ entry.runner = platform
// （名片 models.source.command 不经入口清单，它走每文件下载路径，另行分层。）
test('⭐ 入口清单给裸 hf 命令打 runner 标（界面与执行端同源）', () => {
  const { root } = mkdtempRoot({ tools: ['hf'] })
  const dir = path.join(root, 'engines', 'demo')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    id: 'demo',
    models: { post_download: { command: ['hf', 'download', 'org/repo', '--local-dir', '{checkpoints}'] } },
  }))
  const e = buildEngineDownloadEntries(root, 'demo').find((x) => x.kind === 'manifest')
  assert.ok(e, 'post_download 命令应当成为入口')
  assert.equal(e.runner, 'platform', `入口 runner 标应与执行分层一致：${JSON.stringify(e.runner)}`)
})
