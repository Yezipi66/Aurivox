'use strict'

// 下载命令的执行者分层（Owner 2026-11-24 裁决）：
//   hf / 魔搭类命令一律用**平台解释器**执行（venv/Scripts 里的同名脚本），令牌由平台
//   统一注入；引擎自己的解释器只留给真正的上游脚本与 {engine_python} 形态的命令
//   （installs_env 标注那类）。名片与嗅探结果只声明「来源」，不声明用哪个解释器跑。
//
// 平台侧没有对应脚本时如实标 as-declared 照原样执行：spawn 的 ENOENT 会把
// 「平台环境没装 hf」这句话带给使用者，比静默换一个解释器诚实。

const fs = require('node:fs')
const path = require('node:path')

// 裸工具名 → 平台 venv 里的脚本名。只认裸名；带路径的命令按名片原样执行。
const PLATFORM_TOOLS = {
  hf: 'hf',
  'huggingface-cli': 'huggingface-cli',
  huggingface_cli: 'huggingface-cli',
  modelscope: 'modelscope',
}

/** 平台解释器里这个工具的可执行文件路径；不在名单内返回 null。 */
function platformScriptPath (root, tool) {
  const name = PLATFORM_TOOLS[String(tool || '').toLowerCase()]
  if (!name) return null
  return process.platform === 'win32'
    ? path.join(root, 'venv', 'Scripts', name + '.exe')
    : path.join(root, 'venv', 'bin', name)
}

/**
 * 执行者分层：展开后的下载命令 argv 进，分层后的 argv 出。
 * 两种形态都算平台执行：裸工具名（换成平台脚本），或命令构建层已换好的平台脚本路径。
 * @returns {{ argv: string[], runner: 'platform'|'as-declared' }}
 *          platform = 平台解释器执行；as-declared = 按名片原样（引擎解释器 / 带路径命令）。
 */
function applyExecutorTiers (argv, root) {
  const head = String((argv && argv[0]) || '')
  const bare = head.replace(/\.(exe|cmd|bat)$/i, '')
  if (!Object.prototype.hasOwnProperty.call(PLATFORM_TOOLS, bare)) {
    // 命令构建层（downloadCmdArgv）已经把 hf / 魔搭换成平台脚本：认出这类路径，
    //   runner 仍标 platform（界面与执行端同一把尺子）。
    if (isPlatformScriptPath(head, root)) {
      return { argv, runner: 'platform' }
    }
    return { argv, runner: 'as-declared' }
  }
  const script = platformScriptPath(root, bare)
  if (!fs.existsSync(script)) {
    return { argv, runner: 'as-declared' }
  }
  return { argv: [script].concat(argv.slice(1)), runner: 'platform' }
}

function isPlatformScriptPath (head, root) {
  if (!head || !path.isAbsolute(head)) return false
  const scriptsRoot = path.join(root, 'venv', process.platform === 'win32' ? 'Scripts' : 'bin')
  const norm = (p) => String(p).toLowerCase()
  const h = norm(path.resolve(head))
  const r = norm(scriptsRoot) + path.sep
  return h.startsWith(r)
}

module.exports = { PLATFORM_TOOLS, platformScriptPath, applyExecutorTiers }
