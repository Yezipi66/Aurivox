'use strict'
// 第 2 步「额外安装的包」：包名必填、版本选填，拼成一条 uv pip install 排在最后。
//   包名写错不拦（uv 会说），只拦会改掉命令意思的输入（开关、空格、路径）。
//   另守「新环境带 pip」：有的上游运行时自己用 pip 装包，没有 pip 就以 sys.exit 退出。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { normalizeExtraPackages } = require('../core/extraPackages.js')
const envMod = require('../core/env.js')

function mkdtempEngine (id) {
  const mkdtempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-extra-'))
  const mkdtempEngineDir = path.join(mkdtempRoot, 'engines', id)
  fs.mkdirSync(mkdtempEngineDir, { recursive: true })
  fs.writeFileSync(path.join(mkdtempRoot, 'server.js'), '// anchor\n')
  fs.writeFileSync(path.join(mkdtempEngineDir, 'requirements.txt'), 'numpy\n')
  return mkdtempRoot
}

test('包名照收，版本选填：只写版本号按 == 钉，写了比较符原样拼', () => {
  const r = normalizeExtraPackages([
    { name: 'spacy' },
    { name: 'en-core-web-sm', version: '3.8.0' },
    { name: 'numpy', version: '>=1.26,<2' },
    { name: 'misaki[en]', version: '' },
    { name: '  ' },
  ])
  assert.deepStrictEqual(r.specs, ['spacy', 'en-core-web-sm==3.8.0', 'numpy>=1.26,<2', 'misaki[en]'])
  assert.deepStrictEqual(r.rejected, [])
})

test('拼错的包名不拦（交给 uv 报）；会变成开关或路径的输入要拦', () => {
  const ok = normalizeExtraPackages([{ name: 'spacyy' }])
  assert.deepStrictEqual(ok.specs, ['spacyy'], '拼写错误不是平台能判的，照样交给 uv')
  const bad = normalizeExtraPackages([
    { name: '--index-url' }, { name: 'a b' }, { name: '../x' }, { name: 'ok', version: '1.0 --pre' },
  ])
  assert.deepStrictEqual(bad.specs, [])
  assert.strictEqual(bad.rejected.length, 4)
  for (const r of bad.rejected) assert.ok(r.whyZh && r.why, '被拦的每一条都要说出理由')
})

test('同一个包写两遍只装一次（名字按 PEP 503 规整后比）', () => {
  const r = normalizeExtraPackages([{ name: 'Foo_Bar' }, { name: 'foo-bar', version: '1' }])
  assert.deepStrictEqual(r.specs, ['Foo_Bar'])
})

test('计划里多出一条装额外包的步骤，排在最后，装进引擎自己的环境', () => {
  const root = mkdtempEngine('extra1')
  const p = envMod.buildEnvPlan({ id: 'extra1', root, manifest: {},
    extraPackages: [{ name: 'spacy' }, { name: 'click', version: '8.1.7' }] })
  assert.strictEqual(p.ok, true, p.error)
  const env = p.steps.filter((s) => s.kind === 'env')
  const last = env[env.length - 1]
  assert.strictEqual(last.extra, true, '额外包那一步要排在最后')
  assert.deepStrictEqual(last.argv.slice(-2), ['spacy', 'click==8.1.7'])
  const py = last.argv[last.argv.indexOf('-p') + 1]
  assert.ok(py && py.split(/[\\/]/).join('/').includes('engines/extra1/.venv'),
    `额外包要装进引擎自己的环境：${last.argv.join(' ')}`)
  assert.deepStrictEqual(p.extraPackages.specs, ['spacy', 'click==8.1.7'])
})

test('没填额外包 ⇒ 不多出步骤', () => {
  const root = mkdtempEngine('extra2')
  const p = envMod.buildEnvPlan({ id: 'extra2', root, manifest: {} })
  assert.strictEqual(p.ok, true, p.error)
  assert.ok(!p.steps.some((s) => s.extra), '没填就不该有额外包那一步')
})

test('新环境带 --seed（装上 pip）', () => {
  const root = mkdtempEngine('extra3')
  const p = envMod.buildEnvPlan({ id: 'extra3', root, manifest: {} })
  assert.strictEqual(p.ok, true, p.error)
  const build = p.steps.find((s) => s.kind === 'env' && s.skipIfExists)
  assert.ok(build, '没有建环境那一步')
  assert.ok(build.argv.includes('--seed'), `建环境没带 --seed：${build.argv.join(' ')}`)
})
