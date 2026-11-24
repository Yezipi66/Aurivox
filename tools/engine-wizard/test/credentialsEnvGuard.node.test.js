'use strict'
// G2 守卫：下载凭据的平台侧出口只有一个（hfToken.downloadEnv），凭据环境变量
// 的字面量不许在白名单之外的任何代码里出现。
//
// 守的是逻辑：「令牌只走子进程 env」这条构造性保证，靠的是出口唯一。第二个地方
// 自己拼一遍凭据 env（比如从 process.env 直接抄），令牌就会从那条没被审计的
// 通路漏出去——构造性保证就退化成了「每处记得脱敏」。
//
// 守卫自证：对夹具目录跑同一条扫描，白名单外的凭据字面量必须被抓。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..', '..', '..')

// 允许出现凭据环境变量字面量的文件（剥注释后）：
//   lib/downloadEnv 的唯一实现；调用方一律走 hfToken.downloadEnv()。
const CREDENTIAL_ENV_WHITELIST = [
  'tools/engine-wizard/core/hfToken.js',
]

const CREDENTIAL_ENV_RE = /HF_TOKEN|HUGGING_FACE_HUB_TOKEN|MODELSCOPE_API_TOKEN/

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
      // 测试文件不参与本守卫：测试断言 env 的形状是合法消费（测的是那个唯一出口）。
      if (/\.node\.test\.js$/.test(e.name)) continue
      const rel = path.relative(root, full).replace(/\\/g, '/')
      const code = stripComments(fs.readFileSync(full, 'utf8'))
      if (CREDENTIAL_ENV_RE.test(code) && !CREDENTIAL_ENV_WHITELIST.includes(rel)) {
        offences.push(rel + ': 凭据环境变量字面量只允许出现在 '
          + CREDENTIAL_ENV_WHITELIST.join(' / '))
      }
    }
  }
  walk(root)
  return offences
}

test('G2：真仓库现状——凭据 env 字面量只在白名单内', () => {
  const offences = scan(ROOT)
  assert.deepStrictEqual(offences, [],
    '凭据环境变量出现了第二条通路：\n' + offences.join('\n'))
})

test('G2 守卫自己能红：夹具里第二处凭据字面量必须被抓', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'g2-fixture-'))
  try {
    fs.mkdirSync(path.join(d, 'lib', 'x'), { recursive: true })
    fs.writeFileSync(path.join(d, 'lib', 'x', 'sneaky-env.js'),
      'const env = { HF_TOKEN: readFromSomewhere() }\n', 'utf8')
    const offences = scan(d)
    assert.ok(offences.some((o) => o.includes('sneaky-env.js')),
      '夹具里的第二处凭据字面量必须被抓：' + offences.join(' | '))
  } finally {
    fs.rmSync(d, { recursive: true, force: true })
  }
})
