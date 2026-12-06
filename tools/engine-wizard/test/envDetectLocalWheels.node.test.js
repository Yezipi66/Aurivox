'use strict'
// suggestEnvCommand 的 requirements.txt 路线应当优先本机预编译的 wheel 目录
// （tools/wheels），与 tools/deploy/bootstrap.js 部署安装时的行为对齐。
// 回归背景：真实遇到过一次装某个引擎时，requirements.txt 里的 jieba_fast / pyopenjtalk
// 在本机没有编译器，装到一半现场编译报 "Microsoft Visual C++ 14.0 or greater is
// required" 而失败，即便仓库里 tools/wheels/ 下已经放着一份能直接用的预编译轮子，
// 向导生成的安装命令原来根本没有 --find-links 这一段，白白浪费了那份轮子。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { suggestEnvCommand } = require('../core/envDetect.js')

/** 造一个「项目根」，里面有 server.js 锚点和 engines/<id>/ 一层。 */
function mkdtempRootWithEngine (id) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-env-wheels-'))
  fs.writeFileSync(path.join(root, 'server.js'), '// anchor\n')
  const engineDir = path.join(root, 'engines', id)
  fs.mkdirSync(engineDir, { recursive: true })
  return { root, engineDir }
}

test('requirements.txt 路线：tools/wheels 下有轮子时，命令带上 --find-links', () => {
  const { root, engineDir } = mkdtempRootWithEngine('e-wheels')
  fs.writeFileSync(path.join(engineDir, 'requirements.txt'), 'jieba_fast==0.53\n')
  const wheelsDir = path.join(root, 'tools', 'wheels')
  fs.mkdirSync(wheelsDir, { recursive: true })
  fs.writeFileSync(path.join(wheelsDir, 'jieba_fast-0.53-cp311-cp311-win_amd64.whl'), '')

  const g = suggestEnvCommand(engineDir)
  assert.strictEqual(g.from, 'requirements.txt')
  const i = g.argv.indexOf('--find-links')
  assert.ok(i >= 0, `argv 应带 --find-links：${g.argv.join(' ')}`)
  assert.strictEqual(g.argv[i + 1], wheelsDir)
  fs.rmSync(root, { recursive: true, force: true })
})

test('requirements.txt 路线：tools/wheels 不存在时，命令不变（旧行为）', () => {
  const { root, engineDir } = mkdtempRootWithEngine('e-no-wheels')
  fs.writeFileSync(path.join(engineDir, 'requirements.txt'), 'numpy\n')

  const g = suggestEnvCommand(engineDir)
  assert.deepStrictEqual(g.argv, ['uv', 'pip', 'install', '-r', 'requirements.txt'])
  assert.ok(!g.argv.includes('--find-links'), g.argv.join(' '))
  fs.rmSync(root, { recursive: true, force: true })
})

test('requirements.txt 路线：tools/wheels 存在但是空目录，命令不变', () => {
  const { root, engineDir } = mkdtempRootWithEngine('e-empty-wheels')
  fs.writeFileSync(path.join(engineDir, 'requirements.txt'), 'numpy\n')
  fs.mkdirSync(path.join(root, 'tools', 'wheels'), { recursive: true })

  const g = suggestEnvCommand(engineDir)
  assert.ok(!g.argv.includes('--find-links'), g.argv.join(' '))
  fs.rmSync(root, { recursive: true, force: true })
})

test('requirements.txt 路线：tools/wheels 里有非 .whl 文件时不算数', () => {
  const { root, engineDir } = mkdtempRootWithEngine('e-wrong-ext')
  fs.writeFileSync(path.join(engineDir, 'requirements.txt'), 'numpy\n')
  const wheelsDir = path.join(root, 'tools', 'wheels')
  fs.mkdirSync(wheelsDir, { recursive: true })
  fs.writeFileSync(path.join(wheelsDir, 'README.txt'), 'not a wheel\n')

  const g = suggestEnvCommand(engineDir)
  assert.ok(!g.argv.includes('--find-links'), g.argv.join(' '))
  fs.rmSync(root, { recursive: true, force: true })
})
