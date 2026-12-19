'use strict'

// 引擎子进程的环境。两条拉起路径共用这一份：
//   lib/engines/spawnEngine.js      平台常驻地起一台引擎
//   tools/engine-wizard/core/hostRunner.js  第 5 步临时起一台宿主做试运行
// 两处各写一遍的话，向导里验不过而平台跑得起来（或者反过来），
// 而差别只在环境变量上，排查时看不出是哪一处漏了。

const fs = require('node:fs')

const P = require('../paths')
const { withFfmpegSharedEnv } = require('../audio/ffmpeg')

// 继承来的这几个必须删掉：不删，继承值会盖掉这里指定的位置。
const INHERITED_CACHE_KEYS = ['MODELSCOPE_CACHE', 'HF_HOME', 'HUGGINGFACE_HUB_CACHE', 'TORCH_HOME']

// 代理变量一律剥掉：引擎按直连取网，不沿用宿主进程的代理。
//   宿主可能跑在一个带 http_proxy 的环境里（例如本机沙箱给出的转发端口），
//   子进程默认继承父进程的全部环境，代理会一路传进引擎、再传给引擎内部要联网
//   的库。带 SSRF 防护的库（如 NLTK）一见到「走代理」就拒绝下载：引擎需要什么
//   数据都得等人在外部先补好，第 5 步永远卡在加载失败。删掉代理，引擎像在普通
//   终端里跑一样直连；需要代理的部署在引擎自己的环境里显式设置即可。
//   大小写两种都要删：Windows 环境变量名不区分大小写，但 process.env 的键名
//   保留原始写法，只删一种会漏。no_proxy 与代理成对，留着会让读环境的人以为
//   这台仍走代理，一并清掉。
const INHERITED_PROXY_KEYS = [
  'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy',
  'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY',
]

/**
 * 构造给引擎子进程的环境。
 *
 * 运行期缓存按引擎隔离（`engines/<id>/.cache/`），不共用全局目录：
 *   共用时同一个公共模型只存一份，省磁盘；代价是落在平台视野之外、与别的引擎
 *   互相污染、删一台引擎也带不走它。引擎自己拉的权重本来就该跟着引擎走，
 *   落点可预测，第 3 步和第 5 步才说得清「它在哪」。
 *   id 缺失时退回全局目录（`models/engine-pulled/`），只给不知道是哪台的调用方。
 *
 * ffmpeg 可执行文件目录由 host.py 摆进 PATH；FFmpeg 共享库的搜索路径在这里补
 *   （torchcodec 在 Python 启动后按动态库搜索路径找 libav*.so，必须在起进程前给）。
 *   那样手工拉起宿主时也一致，不必依赖调用方。
 *
 * @param {object} [opts]
 * @param {NodeJS.ProcessEnv} [opts.base] 继承的 env，默认 process.env
 * @param {string} [opts.id] 引擎 id：缓存落到它的目录下
 * @param {string} [opts.root] 项目根（测试夹具可指定；默认平台根）
 * @returns {NodeJS.ProcessEnv}
 */
function engineChildEnv (opts = {}) {
  const env = Object.assign({}, opts.base || process.env)

  // broker 自己跑在别的 venv 里，继承后引擎 import 到的不是引擎 venv 里的包，
  //   症状是「加载失败」而环境本身没问题。
  delete env.PYTHONPATH
  delete env.PYTHONHOME
  delete env.VIRTUAL_ENV

  // 引擎直连取网，不沿用宿主的代理（理由见 INHERITED_PROXY_KEYS）。
  for (const k of INHERITED_PROXY_KEYS) delete env[k]

  for (const k of INHERITED_CACHE_KEYS) delete env[k]
  const pulled = P.engineCacheDirs(opts.id)
  env.MODELSCOPE_CACHE = pulled.modelscope
  env.HF_HOME = pulled.huggingface
  env.TORCH_HOME = pulled.torch
  for (const dir of Object.values(pulled)) {
    try { fs.mkdirSync(dir, { recursive: true }) } catch (_) { /* 建不了就让引擎自己报错 */ }
  }

  withFfmpegSharedEnv(env, opts.root || P.APP_DIR)
  return env
}

module.exports = { engineChildEnv, INHERITED_CACHE_KEYS, INHERITED_PROXY_KEYS }