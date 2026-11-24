'use strict'
// G1 守卫：权重落点全仓只有一个解析实现，下载记录的出入口只在白名单。
//
// 守的是逻辑，不是某次实现细节：
//   - 下载记录（wizard.json 的 downloadDir）的「读取」只允许 lib/engines/checkpoints.js
//     （链序与坏值防御的唯一实现）；「写入」只允许 tools/engine-wizard/core/wizardbridge.js
//     （手动改存放位置、下载开始/结束固化，两处）。
//   - 已退役的旧实现名零残留：weightsDirFor / resolveCheckpointsRel /
//     readDownloadSnapshot / readWeightsSnapshot。
//   - 第二份实现是这次事故（两条链优先级相反）的结构性根因，回来一次就是下一次事故。
//
// 守卫自证：对夹具目录跑同一条扫描，违规必须被抓（不改仓库也能证明守卫能红）。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..', '..', '..')

// 允许出现 downloadDir 字面量的文件（剥注释后）。读与写各一个文件，多一个都算第二份实现。
const DOWNLOAD_DIR_WHITELIST = [
  'lib/engines/checkpoints.js',
  'tools/engine-wizard/core/wizardbridge.js',
]

// 已退役的实现名：任何地方再出现都算旧链回来了。
const RETIRED_NAMES = [
  'weightsDirFor',
  'resolveCheckpointsRel',
  'readDownloadSnapshot',
  'readWeightsSnapshot',
]

// 扫描时跳过的目录：依赖、产物、用户数据、快照，都不是代码。
const SKIP_DIRS = new Set([
  'node_modules', '.git', 'backup', '.workbuddy', 'venv', 'models', 'vendor',
  '.venv', 'engines', 'cache', 'state', 'logs', 'outputs', 'data', '.staging',
  'dist', 'tmp', '.hermes', '.zwork',
])
const CODE_EXT = /\.(js|cjs|mjs|jsx|py)$/

function stripComments (src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
}

function scan (root) {
  const offences = []
  const walk = (dir) => {
    let entries
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch (_) { return }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue
        walk(full)
        continue
      }
      if (!CODE_EXT.test(e.name)) continue
      // 测试夹具合法地写 wizard.json/downloadDir（它们测的是那个唯一读者），不参与本守卫。
      if (/\.node\.test\.js$/.test(e.name)) continue
      const rel = path.relative(root, full).replace(/\\/g, '/')
      const code = stripComments(fs.readFileSync(full, 'utf8'))
      if (code.includes('downloadDir') && !DOWNLOAD_DIR_WHITELIST.includes(rel)) {
        offences.push(rel + ': downloadDir 只允许出现在白名单'
          + '（读 lib/engines/checkpoints.js，写 tools/engine-wizard/core/wizardbridge.js）')
      }
      for (const name of RETIRED_NAMES) {
        if (code.includes(name)) offences.push(rel + ': 已退役的落点实现 ' + name + ' 又出现了')
      }
    }
  }
  walk(root)
  return offences
}

test('G1：真仓库现状——落点单实现，记录出入口只在白名单', () => {
  const offences = scan(ROOT)
  assert.deepStrictEqual(offences, [],
    '落点解析出现了第二份实现或第二个记录出入口：\n' + offences.join('\n'))
})

test('G1 守卫自己能红：夹具里的第二个记录读者必须被抓', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'g1-fixture-'))
  try {
    fs.mkdirSync(path.join(d, 'lib', 'x'), { recursive: true })
    fs.writeFileSync(path.join(d, 'lib', 'x', 'second-reader.js'),
      'function sneaky (raw) { return JSON.parse(raw).downloadDir }\n', 'utf8')
    const offences = scan(d)
    assert.ok(offences.some((o) => o.includes('second-reader.js')),
      '夹具里的第二个读者必须被抓：' + offences.join(' | '))
  } finally {
    fs.rmSync(d, { recursive: true, force: true })
  }
})

test('G1 守卫自己能红：已退役的实现名必须被抓', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'g1-fixture-'))
  try {
    fs.mkdirSync(path.join(d, 'lib', 'y'), { recursive: true })
    fs.writeFileSync(path.join(d, 'lib', 'y', 'old-chain.js'),
      'module.exports = function weightsDirFor () { return null }\n', 'utf8')
    const offences = scan(d)
    assert.ok(offences.some((o) => o.includes('weightsDirFor')),
      '已退役的实现名必须被抓：' + offences.join(' | '))
  } finally {
    fs.rmSync(d, { recursive: true, force: true })
  }
})
