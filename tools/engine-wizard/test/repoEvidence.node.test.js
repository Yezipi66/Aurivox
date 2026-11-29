'use strict'
// 第 3 步「这台仓库是哪来的」证据：平台判断不了哪个仓库是必需的权重，
//   能做的只是说出处：文件+行号，或者文档里写了什么，由人自己看着判断。
// 本文件守三处：
//   ① extractDownloadCommands / extractRepoLinks 要带上行号（和链接的上下文）；
//   ② scanScriptDownloadCommands 对 README 与 .py 两条路都要带行号；
//   ③ scriptRepoRows 把行号原样交出去，不再写死 null。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  extractDownloadCommands, extractRepoLinks, scanScriptDownloadCommands, scriptRepoRows,
} = require('../core/wizardbridge.js')

test('README 下载命令带行号：证据，不是判定', () => {
  const md = '# x\n\n找个地方说点别的\n\n```bash\nhf download org/weights --local-dir checkpoints\n```\n'
  const [cmd] = extractDownloadCommands(md)
  assert.ok(cmd, '没提取到命令')
  // 命令在代码块里，第 6 行（1-based）才是它。
  assert.strictEqual(cmd.line, 6, `行号不对：${JSON.stringify(cmd)}`)
})

test('文档正文的仓库链接：带行号与这一行写了什么，不带「必需」之类的判断', () => {
  const md = '第一行占位\n\n模型效果可以参考 https://huggingface.co/Org/Related-Model 这个项目。\n'
  const [link] = extractRepoLinks(md)
  assert.ok(link, '没提取到链接')
  assert.strictEqual(link.line, 3)
  assert.ok(link.context.includes('Org/Related-Model'), '上下文要包含这一行原文')
  assert.ok(!('required' in link), '不许出现必需这个判断字段')
})

test('scanScriptDownloadCommands：.py 里的下载调用也带行号', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-repo-evid-'))
  try {
    fs.writeFileSync(path.join(dir, 'fetch.py'), [
      'import huggingface_hub',
      '',
      '',
      "huggingface_hub.snapshot_download('org/weights', local_dir='ckpt')",
      '',
    ].join('\n'))
    const [c] = scanScriptDownloadCommands(dir)
    assert.ok(c, '没扫到下载调用')
    assert.strictEqual(c.line, 4, `行号不对：${JSON.stringify(c)}`)
    const [row] = scriptRepoRows(dir)
    assert.strictEqual(row.line, 4, 'scriptRepoRows 把行号丢了')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
