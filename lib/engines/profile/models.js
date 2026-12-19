'use strict'

// 这台引擎的底模（权重）从哪来、齐不齐。
// 路径只写在 runtime.checkpoints 里，而那一行只有启动器读，界面上零展示 ⇒ 装的人
// 根本不知道该往哪儿放；安装计划（installPlan.js）从头到尾没有「拉底模」这一步 ⇒
// 放没放对、放齐没有，平台既不查也不说。表现是引擎起不来，而报错来自上游代码深处。
// 路径不在这里重写一遍，它就是 runtime.checkpoints：同一个事实两处写，迟早会不一致。
// 这一段只回答另外三个问题：听不听环境变量、哪几个文件算齐、拿不到时怎么办。
//
// source.command 是名片自己写的一条 argv，平台不认识任何下载器：HF、ModelScope、直链、
// 网盘，各家不同；平台一旦替谁生成命令，就等于把那一家写进 lib/，而且生成错了不会
// 报错，只会下到一半或者下错版本。名片说什么就打印什么，只打印不执行。
//
// external：有些运行必需的权重不是引擎自己带的，而是它的第三方包在 import 或运行时
// 拉下来的。引擎自己声明的那些之外，这一整类默认隐形：平台校验会通过，用户和平台
// 都不知道它存在。external 就是把它从隐形变成声明：名字、谁拉的、缺了会怎样。
// （parseUpstream 的「上游从哪来、钉在哪一版」也住在这里：同属「这台引擎的成品从哪
//   来」。）
const { plainObject, stringArray, profileError } = require('./fields')
const { PLACEHOLDER_TOKEN_RE } = require('../placeholder')

// checkpoints_env 已弃用（v0.1.2 / CONTRACT_VERSION 4）：权重落点不再由名片声明，
//   改由第 3 步的下载快照（engines/<id>/wizard.json）提供；占位符 {checkpoints} 仍认，
//   值取自快照。旧名片里的 checkpoints_env 不再被读取。
const MODELS_KEYS = Object.freeze(['required', 'hint', 'source', 'external', 'post_download'])
// 已弃用的键：接受但不再读（落点由第 3 步快照或名片声明给出）。
//   旧名片可能还写着它们，静默忽略，不让整份档案解析失败。
const MODELS_DEPRECATED_KEYS = Object.freeze(['checkpoints_env'])

// external 里每一项的键，刻意很少：它回答的是「这东西是什么」，不是「怎么装」。
const MODELS_EXTERNAL_KEYS = Object.freeze(['name', 'label', 'via', 'needed_by'])
const MODELS_SOURCE_KEYS = Object.freeze(['url', 'license_gate', 'command', 'cwd'])

// post_download：下载完成后的声明式后处理。三种形态：command（补齐命令，平台只
// 执行并展示进度、不解释内容）、extract（声明的压缩包解压到引擎目录内的相对路径）、
// mkdir（预建空目录）。三种至少声明一种；占位符由向导在执行前展开。
const MODELS_POST_KEYS = Object.freeze(['command', 'extract', 'mkdir'])
// extract 支持的压缩格式：zip 与 tar 系。其他扩展名在名片校验层就拒，
// 不等到下载完成才发现解压不了。
const MODELS_POST_EXTRACT_EXTS = Object.freeze(['.zip', '.tar.gz', '.tgz', '.tar'])
const MODELS_POST_PLACEHOLDERS = Object.freeze([
  'engine_python', 'checkpoints', 'engine_dir', 'root',
])
const POST_TOKEN_RE = /\{([a-z_]+)\}/g

// command 里允许出现的占位符。和 launchPlan.js 的那一套是同一批名字，但故意不 require
// 它：那个文件回答的是「怎么起进程」，跟下模型无关，为了共用三个字符串把两件事绑在
// 一起，改一边就得动另一边。
// 名字表各写各的；词法（一对花括号算不算占位符）共用 placeholder.js 那一条。
const MODELS_PLACEHOLDERS = Object.freeze(['root', 'engine_dir', 'checkpoints', 'engine_python'])

const MODELS_SOURCE_CWDS = Object.freeze(['engine_dir', 'root'])

// 落点开关名：值跟在它后面的那个词就是下载目标。只认这一族写法，
//   不把命令里任意一个带斜杠的词当成落点（作者/仓库 也带斜杠，那不是落点）。
const DEST_FLAG_RE = /^--?[a-z0-9_-]*(dir|directory|dest|destination|output|out|path|save|target|to)$/i

/** 相对落点：不绝对、不带协议，按 models.source.cwd 解析。 */
function isRelativeDest(tok) {
  const t = String(tok == null ? '' : tok).trim()
  if (!t || t.startsWith('-')) return false
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return false      // URL 不是落点
  if (/^[a-z]:/i.test(t) || t.startsWith('/') || t.startsWith('\\')) return false  // 绝对路径不是相对写法
  return true
}

/**
 * 命令有没有指出模型下到哪里。
 * 两种写法都收：{checkpoints} 占位符，或落点开关后面跟一个相对路径。
 *   这条判据只拦「完全没说落点」的命令（那种会下到工具自己的缓存里，
 *   下完平台照样说底模没放），不替作者判断路径写得对不对。
 */
function commandHasDestination(command) {
  for (let i = 0; i < command.length; i++) {
    const tok = String(command[i])
    if (tok.includes('{checkpoints}')) return true
    // 等号写法（--local-dir=checkpoints）把开关与值放在同一个词里。
    const eq = tok.match(/^(--?[a-z0-9_-]+)=(.+)$/i)
    if (eq && DEST_FLAG_RE.test(eq[1]) && isRelativeDest(eq[2])) return true
    const prev = i > 0 ? String(command[i - 1]) : ''
    if (DEST_FLAG_RE.test(prev) && isRelativeDest(tok)) return true
  }
  return false
}

function parseModelsSource(manifest, raw) {
  if (raw === undefined || raw === null) return null
  const s = plainObject(manifest, 'models.source', raw)

  for (const k of Object.keys(s)) {
    if (!MODELS_SOURCE_KEYS.includes(k)) {
      throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
        `引擎 ${manifest.id} 的 manifest.json 里 models.source.${k} 平台不认识` +
        `认识的只有 ${MODELS_SOURCE_KEYS.join(' / ')}。`,
        { id: manifest.id, key: `models.source.${k}` })
    }
  }

  let command = null
  if (s.command !== undefined && s.command !== null) {
    if (!Array.isArray(s.command) || s.command.length === 0 ||
        s.command.some((x) => typeof x !== 'string' || !x.trim())) {
      throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
        `引擎 ${manifest.id} 的 models.source.command 必须是一个非空的字符串数组` +
        '（argv 形式，例如 ["modelscope","download","--model","作者/仓库","--local_dir","{checkpoints}"]）' +
        '写成一整行命令会在带空格的路径上被拆错，那种错很难查。',
        { id: manifest.id, key: 'models.source.command', value: s.command })
    }
    command = s.command.map((x) => x.trim())
    // 占位符写错必须当场抛。写错了的表现是「命令原样打出来，用户照抄，下到一个叫
    // {checkpoint} 的目录里」：没有任何一步会报错。
    for (const part of command) {
      const found = String(part).match(PLACEHOLDER_TOKEN_RE) || []
      for (const tok of found) {
        const name = tok.slice(1, -1)
        if (!MODELS_PLACEHOLDERS.includes(name)) {
          throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
            `引擎 ${manifest.id} 的 models.source.command 里有平台不认识的占位符 ${tok}` +
            `认识的只有 ${MODELS_PLACEHOLDERS.map((n) => `{${n}}`).join(' / ')}。`,
            { id: manifest.id, key: 'models.source.command', value: tok })
        }
      }
    }
    if (!commandHasDestination(command)) {
      throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
        `引擎 ${manifest.id} 的 models.source.command 没有指出模型下到哪里：` +
        '要么出现 {checkpoints}，要么在落点开关（例如 --local-dir / --output-dir / --dest）后面写一个相对路径。' +
        '两种写法平台都只打印不执行；相对路径按 models.source.cwd 解析。' +
        '如果这个下载器真的不接收目标目录，请去掉 command 只留 hint，把话说清楚让人手动放。',
        { id: manifest.id, key: 'models.source.command', value: command })
    }
  }

  const cwd = s.cwd === undefined || s.cwd === null ? 'engine_dir' : s.cwd
  if (!MODELS_SOURCE_CWDS.includes(cwd)) {
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 的 models.source.cwd 只能是 ${MODELS_SOURCE_CWDS.join(' / ')}，` +
      `现在写的是 ${JSON.stringify(s.cwd)}`,
      { id: manifest.id, key: 'models.source.cwd', value: s.cwd })
  }

  return {
    url: typeof s.url === 'string' && s.url.trim() ? s.url.trim() : null,
    // 「要先去网站上点同意才能下」。显式写出来，是因为它的失败长得像网络故障
    // （401/403），而真正的解法是去开一次浏览器：猜不出来的。
    license_gate: s.license_gate === true,
    command,
    cwd,
  }
}

/** models.external：第三方包在运行时拉的、但运行必需的权重。 */
function parseModelsExternal(manifest, raw) {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 的 models.external 必须是一个数组`,
      { id: manifest.id, key: 'models.external' })
  }
  return raw.map((e, i) => {
    const o = plainObject(manifest, `models.external[${i}]`, e)
    for (const k of Object.keys(o)) {
      if (!MODELS_EXTERNAL_KEYS.includes(k)) {
        throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
          `引擎 ${manifest.id} 的 models.external[${i}].${k} 平台不认识` +
          `认识的只有 ${MODELS_EXTERNAL_KEYS.join(' / ')}。`,
          { id: manifest.id, key: `models.external[${i}].${k}` })
      }
    }
    for (const k of ['name', 'via', 'needed_by']) {
      if (typeof o[k] !== 'string' || !o[k].trim()) {
        throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
          `引擎 ${manifest.id} 的 models.external[${i}].${k} 缺了` +
          ' 这三项都是「缺了就说不清」的：名字是给人看的，via 是谁拉的，' +
          'needed_by 是缺了会怎样（不写就变成「不知道重不重要」）。',
          { id: manifest.id, key: `models.external[${i}].${k}` })
      }
    }
    return {
      name: o.name,
      label: o.label || o.name,
      via: o.via,
      needed_by: o.needed_by,
    }
  })
}

// post_download 里所有路径只收引擎目录内的相对路径：带盘符、绝对路径、.. 段的
// 一律当无效声明，不让下载后处理把文件写到引擎目录之外。
function modelsPostRelative (manifest, key, value) {
  const raw = String(value == null ? '' : value).trim().replace(/\\/g, '/')
  const parts = raw.split('/').filter((s) => s && s !== '.')
  if (!raw || /^[A-Za-z]:/.test(raw) || raw.startsWith('/') ||
      parts.some((s) => s === '..')) {
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 的 ${key} 必须是引擎目录内的相对路径` +
      '（禁盘符、绝对路径与 ..）',
      { id: manifest.id, key, value })
  }
  return parts.join('/')
}

function parseModelsPostDownload(manifest, raw) {
  if (raw === undefined || raw === null) return null
  const p = plainObject(manifest, 'models.post_download', raw)
  for (const k of Object.keys(p)) {
    if (!MODELS_POST_KEYS.includes(k)) {
      throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
        `引擎 ${manifest.id} 的 models.post_download.${k} 平台不认识` +
        `认识的只有 ${MODELS_POST_KEYS.join(' / ')}。`,
        { id: manifest.id, key: `models.post_download.${k}` })
    }
  }
  const command = p.command
  if (command !== undefined &&
      (!Array.isArray(command) || command.length === 0 ||
        command.some((x) => typeof x !== 'string' || !x.trim()))) {
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 的 models.post_download.command 必须是非空字符串数组（argv 形式）`,
      { id: manifest.id, key: 'models.post_download.command', value: command })
  }
  let argv = null
  if (command !== undefined) {
    argv = command.map((x) => x.trim())
    for (const part of argv) {
      for (const tok of String(part).match(POST_TOKEN_RE) || []) {
        const name = tok.slice(1, -1)
        if (!MODELS_POST_PLACEHOLDERS.includes(name)) {
          throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
            `引擎 ${manifest.id} 的 models.post_download.command 里有平台不认识的占位符 ${tok}` +
            `认识的只有 ${MODELS_POST_PLACEHOLDERS.map((n) => `{${n}}`).join(' / ')}。`,
            { id: manifest.id, key: 'models.post_download.command', value: tok })
        }
      }
    }
  }
  const extract = []
  if (p.extract !== undefined) {
    if (!Array.isArray(p.extract)) {
      throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
        `引擎 ${manifest.id} 的 models.post_download.extract 必须是数组`,
        { id: manifest.id, key: 'models.post_download.extract', value: p.extract })
    }
    for (const [i, item] of p.extract.entries()) {
      const o = plainObject(manifest, `models.post_download.extract[${i}]`, item)
      for (const k of Object.keys(o)) {
        if (k !== 'archive' && k !== 'to') {
          throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
            `引擎 ${manifest.id} 的 models.post_download.extract[${i}].${k} 平台不认识` +
            '认识的只有 archive / to。',
            { id: manifest.id, key: `models.post_download.extract[${i}].${k}` })
        }
      }
      const archive = modelsPostRelative(
        manifest, `models.post_download.extract[${i}].archive`, o.archive)
      if (!MODELS_POST_EXTRACT_EXTS.some((e) => archive.toLowerCase().endsWith(e))) {
        throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
          `引擎 ${manifest.id} 的 models.post_download.extract[${i}].archive 不是支持的压缩格式` +
          `支持的只有 ${MODELS_POST_EXTRACT_EXTS.join(' / ')}。`,
          { id: manifest.id, key: `models.post_download.extract[${i}].archive`, value: archive })
      }
      extract.push({ archive, to: modelsPostRelative(
        manifest, `models.post_download.extract[${i}].to`, o.to) })
    }
  }
  const mkdir = []
  if (p.mkdir !== undefined) {
    if (!Array.isArray(p.mkdir)) {
      throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
        `引擎 ${manifest.id} 的 models.post_download.mkdir 必须是字符串数组`,
        { id: manifest.id, key: 'models.post_download.mkdir', value: p.mkdir })
    }
    for (const [i, d] of p.mkdir.entries()) {
      mkdir.push(modelsPostRelative(manifest, `models.post_download.mkdir[${i}]`, d))
    }
  }
  if (!argv && !extract.length && !mkdir.length) {
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 的 models.post_download 是空声明：` +
      'command / extract / mkdir 至少要写一项',
      { id: manifest.id, key: 'models.post_download' })
  }
  const out = {}
  if (argv) out.command = argv
  if (extract.length) out.extract = extract
  if (mkdir.length) out.mkdir = mkdir
  return out
}

function parseModels(manifest) {
  const raw = manifest.models
  // 没写 models 段是合法的：那表示这台引擎没有需要单独放置的底模，或者作者还没
  // 来得及说。不能当成「底模缺失」：那是把「没说」当成「没有」。
  if (raw === undefined || raw === null) return null
  const m = plainObject(manifest, 'models', raw)

  for (const k of Object.keys(m)) {
    if (!MODELS_KEYS.includes(k) && !MODELS_DEPRECATED_KEYS.includes(k)) {
      throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
        `引擎 ${manifest.id} 的 manifest.json 里 models.${k} 平台不认识` +
        `认识的只有 ${MODELS_KEYS.join(' / ')}。` +
        '通常是拼写错误（拼写错误被静默忽略，表现为体检一直说底模就绪，而实际未放置）。',
        { id: manifest.id, key: `models.${k}` })
    }
  }

  const required_files = stringArray(manifest, 'models.required', m.required)
  for (const f of required_files) {
    if (/^([A-Za-z]:[\\/]|[\\/])/.test(f)) {
      throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
        `引擎 ${manifest.id} 的 models.required 里 ${JSON.stringify(f)} 是绝对路径` +
        '这里每一项都是**相对底模目录**的路径（例如 "config.yaml" 或 "v2/s2G2333k.pth"）。',
        { id: manifest.id, key: 'models.required', value: f })
    }
  }

  return {
    // 听哪个环境变量报底模目录（名字，不是值）。规矩与 base_url_env 一致：平台不认识
    // 任何具体的变量名，名片说听谁才去读谁。
    checkpoints_env: typeof m.checkpoints_env === 'string' && m.checkpoints_env.trim()
      ? m.checkpoints_env.trim() : null,
    // 哪几个文件在了才算「底模齐」。
    // 显式写 `required: []` 表示这台引擎不使用本地权重（例如云端服务），平台按
    // 「无需检查」处理；没写 required 只是「未声明」，仍返回状态未知。
    required: required_files,
    no_local_weights: Array.isArray(m.required) && required_files.length === 0,
    hint: typeof m.hint === 'string' && m.hint.trim() ? m.hint.trim() : null,
    source: parseModelsSource(manifest, m.source),
    // 第三方包在运行时拉的、但运行必需的权重。空数组 = 这台引擎没有这一类。平台不去
    // 查它们在不在（那是那个包自己的事），只负责把它们说出来，让「隐形」变成「声明」。
    external: parseModelsExternal(manifest, m.external),
    // 引擎自己声明的补齐入口：运行期才知道的第三方资源由它自己拉，平台只跑并显示进度。
    post_download: parseModelsPostDownload(manifest, m.post_download),
  }
}

// upstream：上游从哪来、钉在哪一版。上游源码不进仓库，commit 号是唯一必须留在 git 里
// 的上游信息：删了上游的 .git 之后再也拿不回来，丢了它安装脚本就不知道该拉哪一版。
// 严格程度故意分两处，不要合并：
// - 这里（合成路径要走的解析器）宽松：读不出来就交 null。一台引擎已经安装完成、
//   正在运行，不该因为「commit 未记录」而无法合成：那是把「档案不全」当成「引擎坏了」。
// - 拉源码那一侧严格：钉不出 commit 就不能把那一版确定下来。严格检查在
//   tools/engine-wizard/core/（clone.js / env.js，顺序在前、目录必须空）。
// - 真名片另有守卫测试（realManifests）盯着，保证我们自己这两台不许漏。
//
// 兼容旧写法：`"upstream": "https://..."` 这种裸字符串是对象形态之前的写法，只有
// 地址没有版本号。不抛错，但 commit 交 null ⇒ 拉源码那一侧会拦下来并说清楚。
function parseUpstream(manifest) {
  const raw = manifest.upstream
  if (raw === undefined || raw === null) return null

  if (typeof raw === 'string') {
    const url = raw.trim()
    if (!url) return null
    return { url, commit: null, commit_unknown_reason: null, license: null }
  }

  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 的 manifest.json 里 upstream 必须是一个对象（或旧写法的地址字符串），` +
      `现在写的是 ${JSON.stringify(raw)}`,
      { id: manifest.id, key: 'upstream', value: raw })
  }

  const url = typeof raw.url === 'string' ? raw.url.trim() : ''
  if (!url) {
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 的 manifest.json 里 upstream.url 是空的` +
      '不写地址，安装的人无从知道这台引擎的源码该去哪儿拉。',
      { id: manifest.id, key: 'upstream.url', value: raw.url })
  }

  // commit 只认完整 40 位 sha。短 sha 会随仓库长大而歧义，标签和分支会移动，三者
  // 都答不了「半年后我还能不能装回一模一样的版本」。
  let commit = null
  if (raw.commit !== undefined && raw.commit !== null) {
    if (typeof raw.commit !== 'string' || !/^[0-9a-f]{40}$/.test(raw.commit.trim())) {
      throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
        `引擎 ${manifest.id} 的 upstream.commit 必须是完整的 40 位十六进制 sha，` +
        `现在写的是 ${JSON.stringify(raw.commit)}` +
        '短 sha 会随仓库长大而变得有歧义，分支和标签会移动，' +
        '这三种都回答不了「半年后还能不能装回一模一样的版本」。' +
        '真的没有就写 null，并在 upstream.commit_unknown_reason 里说清为什么。',
        { id: manifest.id, key: 'upstream.commit', value: raw.commit })
    }
    commit = raw.commit.trim()
  }

  // 写了 null 就必须说明为什么，与「这类数填了要说出处」是同一条道理。空着不是
  // 错，但空着而没有解释，半年后没人分得清是「拿不回来了」还是「忘了写」。
  const reason = typeof raw.commit_unknown_reason === 'string'
    ? raw.commit_unknown_reason.trim() : ''
  if (commit === null && 'commit' in raw && !reason) {
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 的 upstream.commit 写了 null 却没写 upstream.commit_unknown_reason` +
      '「拿不回来了」和「忘了写」必须能区分开：前者是既成事实，后者是待办。',
      { id: manifest.id, key: 'upstream.commit_unknown_reason' })
  }

  return {
    url,
    commit,
    commit_unknown_reason: reason || null,
    license: typeof raw.license === 'string' && raw.license.trim()
      ? raw.license.trim() : null,
  }
}

module.exports = {
  parseModelsSource, parseModelsExternal, parseModels, parseUpstream, parseModelsPostDownload,
}
