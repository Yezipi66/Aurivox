'use strict'

// torchcodec 的补装规则：torchaudio 2.9 起官方把音频解码移交 TorchCodec，
//   之后的轮子 METADATA 不再声明 torchcodec 依赖，纯按清单装会漏装。
//   这里只回答两件事：要不要补装（版本规则）、从哪个渠道装（渠道探测）。
//   真正的安装与 import 验证由 envInstall 的步骤与 verifyEngineEnvImports 执行。

const { spawnSync } = require('node:child_process')

// torchaudio 2.9 是分界线：这版起 torchaudio.load 走 torchcodec。
const TORCHAUDIO_CODEC_MIN = { major: 2, minor: 9 }

// 从一条依赖声明里取版本号：`torchaudio==2.11.1+xpu` => 2.11.1；没有版本返回 null。
function parseTorchaudioSpecVersion (spec) {
  const s = String(spec || '')
  if (!/^torchaudio\b/i.test(s.trim())) return null
  const m = s.match(/(?:==|>=|>|~=)\s*v?(\d+)\.(\d+)(?:\.(\d+))?/i)
  if (!m) return null
  return { major: Number(m[1]), minor: Number(m[2]), patch: m[3] ? Number(m[3]) : 0, raw: `${m[1]}.${m[2]}${m[3] ? '.' + m[3] : ''}` }
}

// 版本是否达到 2.9：主版本更大即算，同级比 minor；解析不出来的不算达标。
function atLeastTorchAudio29 (version) {
  if (!version) return false
  const min = TORCHAUDIO_CODEC_MIN
  if (version.major !== min.major) return version.major > min.major
  return version.minor >= min.minor
}

// 版本规则入口：spec 里钉了版本就按版本判；没钉住（走后端索引解析）返回 unknown，
//   由调用方结合「重路由后从官方索引装最新版」的事实决定，不得静默判 false。
function judgeTorchcodecNeed (specs) {
  const list = Array.isArray(specs) ? specs : []
  for (const s of list) {
    const v = parseTorchaudioSpecVersion(s)
    if (!v) continue
    return { need: atLeastTorchAudio29(v), version: v.raw, decided_by: 'spec' }
  }
  return { need: null, version: null, decided_by: 'unknown' }
}

// 默认探测实现：exec 收到完整 argv，返回 { status, stdout, stderr }。
function defaultProbeExec (argv, timeoutMs) {
  const r = spawnSync(argv[0], argv.slice(1), {
    cwd: process.cwd(),
    windowsHide: true,
    shell: false,
    encoding: 'utf8',
    timeout: timeoutMs || 120000,
    maxBuffer: 8 * 1024 * 1024,
  })
  return { status: r.status, stdout: String(r.stdout || ''), stderr: String(r.stderr || '') }
}

// 从 uv --dry-run 的输出里取 torchcodec 的解析版本；取不到就当探测成功但版本未知。
function parseResolvedVersion (text) {
  const m = String(text || '').match(/torchcodec[=\s-]+v?(\d+\.\d+(?:\.\d+)?)/i)
  return m ? m[1] : null
}

// 渠道探测：按候选顺序逐个试，第一个能解析出 torchcodec 的渠道胜出。
//   候选由调用方给出（torch 当前索引在前、PyPI 兜底在后）；uvPrefix 指向已解析的
//   uv 可执行文件（不传就用 PATH 上的 uv）；全部失败时报错必须带上探测过哪些渠道。
// @param {{candidates: Array<{channel:string, args?:string[]}>, exec?:Function, uvPrefix?:string[], python?:string, timeoutMs?:number}} input
//   python：目标解释器。探测必须按它解析，否则拿到的是平台环境的结论：
//   同一份索引对 3.13 有 win_amd64 轮子、对 3.10 没有，探测说「能装」而装的时候必然失败。
// @returns {{ok:true, channel:string, version:string|null}
//   | {ok:false, probed:Array<{channel:string, detail:string}>}}
function probeTorchcodecChannels (input = {}) {
  const exec = typeof input.exec === 'function' ? input.exec : defaultProbeExec
  const uvPrefix = Array.isArray(input.uvPrefix) && input.uvPrefix.length ? input.uvPrefix : ['uv']
  const target = input.python ? ['-p', input.python] : []
  const candidates = Array.isArray(input.candidates) ? input.candidates : []
  const probed = []
  for (const c of candidates) {
    const args = [...uvPrefix, 'pip', 'install', '--dry-run', ...target, 'torchcodec', ...(c.args || [])]
    let r
    try {
      r = exec(args, input.timeoutMs)
    } catch (e) {
      probed.push({ channel: c.channel, detail: e.message })
      continue
    }
    const ok = r && r.status === 0
    if (ok) {
      // uv 把「Would install ...」写在 stderr，两路都要看，否则版本永远记成未知。
      const version = parseResolvedVersion(r.stdout) || parseResolvedVersion(r.stderr)
      return { ok: true, channel: c.channel, version }
    }
    const detail = ((r && (r.stderr || r.stdout)) || '').trim().split(/\r?\n/).slice(-3).join(' | ')
    probed.push({ channel: c.channel, detail: detail || `exit ${r ? r.status : 'unknown'}` })
  }
  return { ok: false, probed }
}

// 探测失败的报错：渠道清单要完整，这是使用者判断「换哪个渠道」的唯一依据。
function probeFailureResult (probed) {
  const names = probed.map((p) => p.channel).join(', ')
  const detail = probed.map((p) => `${p.channel}: ${p.detail}`).join('; ')
  return {
    ok: false,
    code: 'TORCHCODEC_NO_CHANNEL',
    error: `torchcodec is required by torchaudio >= 2.9, but none of the probed channels `
      + `can resolve it (${names}). Pick another channel explicitly or install it by hand.`,
    errorZh: `torchaudio 2.9 起需要 torchcodec，但探测过的渠道都解析不出它（${names}）。`
      + '请改选其他渠道，或自行安装。',
    probed,
    detail,
  }
}

// 安装步的 argv：渠道胜出后按该渠道的索引参数装，默认与 torch 同渠道。
function buildTorchcodecInstallArgv (channelArgs) {
  return ['uv', 'pip', 'install', 'torchcodec', ...(channelArgs || [])]
}

module.exports = {
  TORCHAUDIO_CODEC_MIN,
  parseTorchaudioSpecVersion,
  atLeastTorchAudio29,
  judgeTorchcodecNeed,
  defaultProbeExec,
  parseResolvedVersion,
  probeTorchcodecChannels,
  probeFailureResult,
  buildTorchcodecInstallArgv,
}
