'use strict'
// 第 2 步「装哪些包」的选择：跳过任意包、换 torch 后端、或接受「升级 torch」的建议。
// 只改写平台从上游清单推出的装法；名片自己写的 env_command 与 conda 不改。
// 跳过用 uv 的排除实现：锁文件走 --no-install-package，其余走 --excludes。
// 用户什么都没改（不跳包、后端等于推荐）时原样返回，装法逐项不改动。

const fs = require('node:fs')
const path = require('node:path')

const TORCH_TRIO = ['torch', 'torchaudio', 'torchvision']
const EXCLUDES_FILE = '.wizard-excludes.txt'

function normName (name) {
  return String(name || '').trim().toLowerCase().replace(/[-_.]+/g, '-')
}

function specName (spec) {
  return normName(String(spec).split(/[<>=!~\[;@\s]/)[0])
}

function readChoices (input) {
  const exclude = new Set()
  for (const n of Array.isArray(input.exclude) ? input.exclude : []) {
    const k = normName(n)
    if (k) exclude.add(k)
  }
  const backend = typeof input.backend === 'string' && input.backend ? input.backend : null
  // upgradeTorch：使用者接受「把 torch 升到本机后端上可用版本」这条建议。
  //   true = 接受，false/null = 不接受（保持上游钉的版本）。
  //   建议本身由探测层给出（core/torchVersionProbe.js），这里只消费结果。
  const upgradeTorch = input.upgradeTorch === true
  // torchSuggestion：探测层给出的建议（{declared, suggested, pythonVersion, ...}）。
  //   没有建议时是 null；接受升级却没有建议 ⇒ 如实报出来，不闷头改版本。
  const torchSuggestion = input.torchSuggestion || null
  // versionOverrides：使用者为某个包选定的版本（包名⇒版本号）。
  //   改版本要改清单本身，不能靠排除（见 versionOverrides.js 文件头）。
  const versionOverrides = {}
  for (const [name, ver] of Object.entries(input.versionOverrides || {})) {
    const k = normName(name)
    const v = String(ver == null ? '' : ver).trim()
    if (k && v) versionOverrides[k] = v
  }
  // platform：测试注入点（默认 process.platform），判「PyPI 的 torch 是不是 CUDA 版」用。
  const platform = typeof input.platform === 'string' && input.platform ? input.platform : null
  // pythonVersion：这次真正要建的 Python 版本（人在第 2 步下拉里选的，或按声明推出来的）。
  //   判 torch 版本的 ABI 要用它，不能用目录里的声明：两者可能不一致。
  const pythonVersion = typeof input.pythonVersion === 'string' && input.pythonVersion
    ? input.pythonVersion : null
  return { exclude, backend, upgradeTorch, torchSuggestion, versionOverrides, platform, pythonVersion }
}

function backendOption (key) {
  const { BACKEND_PREFERENCE } = require('./hardware')
  return (BACKEND_PREFERENCE || []).find((b) => b.key === key) || null
}

function detectRecommended () {
  try {
    const hw = require('./hardware')
    const r = hw.recommendBackend(hw.detectGpus())
    return r && r.recommended ? r.recommended : null
  } catch (e) { return null }
}

function noIndexError (key) {
  const opt = backendOption(key)
  const label = opt ? opt.label : key
  return {
    ok: false, code: 'BACKEND_NO_INDEX',
    error: `The platform cannot build an install command for ${label}. `
      + 'Click Torch to skip it and install it yourself, or choose another backend.',
    errorZh: `平台无法生成 ${label} 的安装命令。`
      + '可点击 torch 将其设为不安装后自行安装，或改选其他后端。',
  }
}

/**
 * 这个后端在本机平台 + 这个 Python 上没有任何 torch 轮子。
 *   与「后端没有 index」不同：这时有索引，但索引里这一档一个轮子都没发过。
 *   拼命令前就拦住，别让 uv 抛一句「no version of torch==X」。
 */
function noTorchWheelError (key, pyVersion, family) {
  const opt = backendOption(key)
  const label = opt ? opt.label : key
  const where = family === 'win' ? 'Windows' : (family === 'linux' ? 'Linux' : 'macOS')
  return {
    ok: false, code: 'BACKEND_NO_TORCH_WHEEL',
    error: `The ${label} backend has no torch wheel for Python ${pyVersion} on ${where}. `
      + 'Changing the torch version will not help: choose another backend, or use an older Python.',
    errorZh: `${label} 后端在 Python ${pyVersion}（${where}）上没有 torch 轮子，`
      + '换哪个 torch 版本都装不上。请改选其他后端，或把 Python 版本降下来。',
  }
}

/** 锁文件明写的 +cu121 / +cu128 ⇒ 那一档；没有就返回 null。 */
function pinnedCudaFrom (pin) {
  const m = String((pin && pin.version) || '').match(/\+cu(\d+)/i)
  return m ? `cu${m[1]}` : null
}

/** 这条命令要装的是上游锁定的版本时才带后缀；改过版本（升级 / 覆盖）时不带。 */
function torchOpts (opts, pin, pinned = true) {
  return { ...opts, pinned: pinned ? pinnedCudaFrom(pin) : null }
}

/**
 * 后端 → 拼进 uv pip install 的索引参数。
 *   非 CUDA 后端索引固定，一条 --index-url。
 *   CUDA 把全部官方候选索引交给 uv，按锁定的 torch 版本自行解析；
 *   锁文件明写 +cuXXX 时只给那一个索引，照抄上游，不让解析器换档。
 */
function torchIndexArgs (key, opts = {}) {
  const opt = backendOption(key)
  if (!opt || !opt.index) return { error: noIndexError(key) }
  if (key !== 'cuda') return { args: ['--index-url', opt.index] }
  const { cudaIndexArgs } = require('./backendTorchSupport')
  return { args: cudaIndexArgs(opts.pinned) }
}

function torchAlt (specs, names, key, opts = {}) {
  const opt = backendOption(key)
  const resolved = torchIndexArgs(key, opts)
  if (resolved.error) return { error: resolved.error }
  const whyZh = key === 'cuda' && !opts.pinned
    ? `锁死上游的 torch 版本，把 CUDA 官方候选索引一起交给 uv，由它挑能装的那一档。`
    : `按所选后端，从 ${opt.label} 官方 index 安装 ${names.join('、')}。`
  // 必须强制重装：PyPI 装上来的同名同版本包（CPU 版）在 uv 眼里已经满足
  //   「torch」这个不带版本的要求，它只会回一句 Checked 就结束，索引里的
  //   GPU 轮子一个都不会落到盘上。后端选择因此变成空转，而退出码仍是 0。
  const rein = names.flatMap((n) => ['--reinstall-package', n])
  return {
    alt: {
      then: ['uv', 'pip', 'install', ...rein, ...specs, ...resolved.args],
      why: `Reinstall ${names.join(', ')} from the official ${opt.label} index, as selected.`,
      whyZh,
      needs: names,
    },
  }
}

function lockRoute (dir, guess, ch, recommended) {
  const hw = require('./hardware')
  let text = ''
  try { text = fs.readFileSync(path.join(dir, guess.from), 'utf8') } catch (e) { text = '' }
  const pin = text ? hw.readTorchPin(text, ch.platform) : null
  const family = (text && hw.readTorchFamilyPins(text)) || []
  const wanted = family.filter((p) => !ch.exclude.has(p.name))

  let skipTorch = []
  let alt = null
  const target = ch.backend || recommended
  if (ch.backend && pin && reroutesTorch(ch)) {
    if (pin.backend !== ch.backend && wanted.length) {
      // 其余后端是固定索引，用下界表判「这一档有没有发过轮子」。
      //   CUDA 的索引由 uv 在安装时解析，平台不预判，也编不出下界。
      if (ch.backend !== 'cuda') {
        const { minTorchFor, platformFamily } = require('./backendTorchSupport')
        const { readEnginePythonVersion, PLATFORM_BASE_PYTHON } = require('./envDetect')
        const { abiTag } = require('./torchVersionProbe')
        // 判 ABI 要用「这次真正要建的版本」：人在下拉里选的版本压过目录里的声明。
        const declaredPy = readEnginePythonVersion(dir)
        const pyForAbi = ch.pythonVersion
          || (declaredPy ? declaredPy.version : PLATFORM_BASE_PYTHON)
        const abi = abiTag(pyForAbi)
        const family = platformFamily(ch.platform || process.platform)
        if (!abi || !family || !minTorchFor(ch.backend, abi, family)) {
          return noTorchWheelError(ch.backend, pyForAbi, family)
        }
      }
      const common = { dir, pythonVersion: ch.pythonVersion }
      const r = torchAlt(wanted.map((p) => `${p.name}==${p.plain}`),
        wanted.map((p) => p.name), ch.backend, torchOpts(common, pin))
      if (r.error) return r.error
      alt = r.alt
      skipTorch = wanted.map((p) => p.name)
    }
  } else if (guess.alternative) {
    const keep = (guess.alternative.needs || []).filter((n) => !ch.exclude.has(n))
    skipTorch = keep
    if (keep.length) {
      const pins = (guess.alternative.familyPins || []).filter((p) => keep.includes(p.name))
      const r = torchAlt(pins.map((p) => `${p.name}==${p.plain}`), keep, target,
        { dir, pythonVersion: ch.pythonVersion })
      if (r.error) return r.error
      alt = { ...guess.alternative, then: r.alt.then, needs: keep }
    }
  }
  const skip = [...new Set([...skipTorch, ...ch.exclude])]
  return {
    guess: {
      ...guess,
      argv: ['uv', 'sync', ...skip.flatMap((n) => ['--no-install-package', n])],
      alternative: alt,
    },
  }
}

// PyPI 上的 torch 在哪个平台属于哪个后端：
//   Windows / macOS 只有 CPU 轮子，CUDA / XPU / ROCm 都在各自的官方索引；
//   Linux x86_64 的 PyPI torch 是 CUDA 版。
// 判据只能是「所选后端 == PyPI 会给的那个」，不能是「所选后端 == 本机推荐」：
//   后者在 Intel 机器上会走进一条死路，选中推荐档（ipex）反而不改路，
//   torch 从 PyPI 装成 CPU 版，界面上的选择等于没生效。
function pypiTorchBackend (platform) {
  return (platform || process.platform) === 'linux' ? 'cuda' : 'cpu'
}

function reroutesTorch (ch) {
  if (!ch.backend) return false
  return ch.backend !== pypiTorchBackend(ch.platform)
}

// 未选后端也可能必须重路由：Linux 的 PyPI torch 本来就是 CUDA 版，
//   推荐又是 CPU 时照默认装会把 CUDA 版装进没有 N 卡的环境（Linux CPU 陷阱）。
//   只认显式声明的目标（platform）：调用方什么都没给时计划必须原样，探测只读不写。
function torchMustReroute (ch, recommended) {
  if (reroutesTorch(ch)) return true
  if (ch.platform == null) return false
  return !ch.backend && pypiTorchBackend(ch.platform) === 'cuda' && recommended === 'cpu'
}

/**
 * 上游声明里有哪些 torch 系包（用哪个版本）。
 *
 * 升级时整族一起升：torch 与 torchaudio 的版本必须配对，
 *   只升一个会留下版本不配对的那一个（症状是 import 时找不到依赖库）。
 *   上游没声明的兄弟包不凭空加。
 *
 * @returns {{name:string, spec:string}[]}
 */
function declaredTorchFamily (dir, guess, route) {
  const out = []
  for (const s of declaredSpecs(dir, guess, route)) {
    const n = specName(s)
    if (!TORCH_TRIO.includes(n)) continue
    if (out.some((x) => x.name === n)) continue
    out.push({ name: n, spec: s.replace(/\+[\w.]+/, '') })
  }
  return out
}

/**
 * 「接受升级建议」这条路线：上游钉的 torch 版本在本机后端上不可用，
 *   使用者接受改成那个后端上可用的版本。
 *
 * 产出两件事：
 *   ① 主安装步跳过 torch 系（上游钉的版本装不上，硬装必然失败）；
 *   ② 追加一步：从本机后端的官方 index 装建议版本的 torch 整族。
 *
 * @param {string} dir 引擎目录
 * @param {object} guess suggestEnvCommand 的结果
 * @param {object} ch readChoices 的结果
 * @param {string} recommended 本机推荐的后端 key
 * @param {string} route 装法路线
 * @param {boolean} write 是否写排除清单文件（执行期才写）
 * @returns {{guess:object}|{ok:false, code:string}}
 */
function upgradeTorchRoute (dir, guess, ch, recommended, route, write) {
  const target = ch.backend || recommended
  const opt = backendOption(target)
  if (!opt || !opt.index) return noIndexError(target)
  const suggestion = ch.torchSuggestion
  if (!suggestion || !suggestion.suggested) {
    return {
      ok: false, code: 'NO_TORCH_SUGGESTION',
      error: 'No Torch version was proposed for this backend, so the upgrade cannot be applied.',
      errorZh: '没有为该后端提出可用的 Torch 版本，无法执行这次升级。',
    }
  }
  const version = suggestion.suggested
  // 整族：上游声明了哪些就升哪些，没声明的不加。
  const family = declaredTorchFamily(dir, guess, route)
  const specs = family.length
    ? family.map((p) => `${p.name}==${version}`)
    : [`torch==${version}`]
  const names = family.length ? family.map((p) => p.name) : ['torch']

  const r = torchAlt(specs, names, target,
    torchOpts({ dir, pythonVersion: ch.pythonVersion }, null, false))
  if (r.error) return r.error
  const alt = {
    ...r.alt,
    why: `The upstream pins Torch ${suggestion.declared}, which has no wheel for `
      + `Python ${suggestion.pythonVersion} on the ${opt.label} backend. `
      + `Installing version ${version} from the official ${opt.label} index instead.`,
    whyZh: `上游把 Torch 钉在 ${suggestion.declared}，而该版本在 ${opt.label} 后端上`
      + `没有适配 Python ${suggestion.pythonVersion} 的轮子。`
      + `改为从 ${opt.label} 官方 index 安装版本 ${version}。`,
  }

  // 主安装步：跳过 torch 系。
  const skipNames = [...new Set([...ch.exclude, ...names])]
  // 界面显示的那条 spec：torch 系换成升级后的版本，其余包照上游原文。
  //   界面显示的必须与真正装进去的那条一致，
  //   而 torch 系是被排除后单独装的（清单里那几行不算数）。
  const upstream = declaredSpecs(dir, guess, route)
  const finalSpecs = upstream.length
    ? upstream.map((s) => {
      const n = normName(String(s).split(/[<>=!~\s]/)[0])
      const hit = specs.find((x) => normName(String(x).split(/[<>=!~\s]/)[0]) === n)
      return hit || s
    })
    : specs
  if (route === 'lock') {
    return {
      guess: {
        ...guess,
        argv: ['uv', 'sync', ...skipNames.flatMap((n) => ['--no-install-package', n])],
        alternative: alt,
      },
      specs: finalSpecs,
    }
  }
  if (write) {
    fs.writeFileSync(path.join(dir, guess.cwd || '.', EXCLUDES_FILE),
      skipNames.join('\n') + '\n')
  }
  return {
    guess: { ...guess, argv: [...guess.argv, '--excludes', EXCLUDES_FILE], alternative: alt },
    specs: finalSpecs,
  }
}

// 平台不解析 setup.py / setup.cfg（那是任意 Python，读不完也读不全），
// 依赖由 pip 从包构建配置自己解析。这两个文件因此不能当「清单」读 spec。
function isOpaqueBuildConfig (from) {
  return from === 'setup.py' || from === 'setup.cfg'
}

function declaredSpecs (dir, guess, route) {
  if (isOpaqueBuildConfig(guess && guess.from)) return []
  // 锁文件路线：核对的清单是同目录 pyproject 的声明。
  //   锁文件本身含全部传递依赖，拿它当清单会把传递依赖全列成顶层依赖
  //   （与界面 planDependencies 同一口径：lock 只用来判 torch 后端）。
  let from = guess && guess.from
  if (route === 'lock' || /uv\.lock$/i.test(from || '')) from = 'pyproject.toml'
  let text = ''
  try { text = fs.readFileSync(path.join(dir, from), 'utf8') } catch (e) { return [] }
  if (route === 'pyproject' || /pyproject\.toml$/i.test(from)) {
    return require('./probe').probePyproject(text).dependencies || []
  }
  return text.split(/\r?\n/)
    .map((l) => l.replace(/#.*$/, '').split(';')[0].trim())
    .filter((l) => l && !l.startsWith('-') && !/^(?:git\+|https?:|file:|\.{1,2}[\\/])/i.test(l))
}

/**
 * 这条依赖声明的环境标记在当前平台上是否成立。
 *
 * 只判两种最常用的平台标记（`sys_platform` / `platform_system` 的等值比较）：
 *   上游常见写法是 `deepspeed==0.15.1; sys_platform == 'linux'`，
 *   在 Windows 上那行本来就不装，判据不能要求它在盘上。
 * 其余标记（python_version 之类）不评估，保守按「要装」：
 *   宁可多要求一次重装，也不要误判为可跳过而漏包。
 */
function markerAllowsPlatform (marker, osName) {
  const plat = osName || process.platform
  const m = String(marker || '').trim()
  if (!m) return true
  // `A or B` 是上游常见写法（`sys_platform == 'darwin' or sys_platform == 'win32'`）：
  //   任一成立即允许。只认由 or 连接的整段，不把 `and` 混进来。
  if (/\bor\b/i.test(m)) {
    return m.split(/\bor\b/i).some((part) => markerAllowsPlatform(part.trim(), plat))
  }
  // 含 and 的复合条件（`... and python_version >= '3.8'`）不评估，保守按「要装」。
  if (/\band\b/i.test(m)) return true
  const sp = m.match(/sys_platform\s*==\s*['"]([^'"]+)['"]/)
  if (sp) return sp[1].toLowerCase() === String(plat).toLowerCase()
  const ps = m.match(/platform_system\s*==\s*['"]([^'"]+)['"]/)
  if (ps) {
    const name = { win32: 'windows', linux: 'linux', darwin: 'darwin' }[plat] || ''
    return ps[1].toLowerCase() === name
  }
  // 架构标记：x86_64 / AMD64 与 aarch64 / arm64 两套别名按 process.arch 归一。
  const pm = m.match(/platform_machine\s*==\s*['"]([^'"]+)['"]/)
  if (pm) {
    const arch = String(process.arch || '').toLowerCase()
    const want = pm[1].toLowerCase()
    if (arch === 'x64') return want === 'x86_64' || want === 'amd64'
    if (arch === 'arm64') return want === 'aarch64' || want === 'arm64'
    return arch === want
  }
  return true
}

/**
 * 上游声明的依赖包名（干净列表，供完成判定用）。
 *
 * 与 declaredSpecs 的差别：
 *   ① 返回「包名」（PEP 503 归一），不带版本约束：完成判定只问「装上没有」，
 *      不比版本（版本由 uv 按 index / 锁文件决定；torch 装出来带 +xpu 后缀）。
 *   ② 按环境标记过滤：`; sys_platform == 'linux'` 这类在当前平台不成立的条目
 *      不算「必须装」。
 *   ③ 锁文件路线读同目录 pyproject 的声明：锁文件含全部传递依赖，
 *      拿它当清单会把传递依赖全列成顶层依赖。
 * 读不到清单 / 平台不解析的构建配置 ⇒ null（判据退回老路）。
 *
 * @param {string} dir 引擎目录
 * @param {object} guess suggestEnvCommand 的结果（取 from）
 * @returns {string[]|null}
 */
function declaredDeps (dir, guess) {
  const from = guess && guess.from
  if (!from) return null
  if (isOpaqueBuildConfig(from)) return null
  const isLock = /uv\.lock$/i.test(from)
  const isPyproject = /pyproject\.toml$/i.test(from)
  const readFrom = (isLock || isPyproject) ? 'pyproject.toml' : from
  let text = ''
  try { text = fs.readFileSync(path.join(dir, readFrom), 'utf8') } catch (e) { return null }

  const entries = (isLock || isPyproject)
    ? (require('./probe').probePyproject(text).dependencies || [])
    : text.split(/\r?\n/)
      .map((l) => l.replace(/#.*$/, '').trim())
      .filter((l) => l && !l.startsWith('-') && !/^(?:git\+|https?:|file:|\.{1,2}[\\/])/i.test(l))

  const names = entries.map((raw) => {
    const s = String(raw)
    const semi = s.indexOf(';')
    const marker = semi >= 0 ? s.slice(semi + 1) : ''
    if (!markerAllowsPlatform(marker)) return null
    const name = (semi >= 0 ? s.slice(0, semi) : s).split(/[<>=!~\[]/)[0].trim()
    return name ? normName(name) : null
  }).filter(Boolean)
  return names.length ? names : null
}

// 后端 → 上游 pyproject 里承载 Torch 系依赖的可选依赖组。
//   上游常把同一组依赖按后端拆成 cpu / cuda 两个 extra；选了哪个后端就取哪一组。
//   没有同名组时按候选顺序退到同 API 的组（例如 ROCm 与 CUDA 用同一份 Torch 依赖）。
const BACKEND_TORCH_EXTRAS = {
  cpu: ['cpu', 'cpu-only'],
  cuda: ['cuda', 'gpu'],
  rocm: ['rocm', 'cuda', 'gpu'],
  ipex: ['ipex', 'xpu', 'cpu'],
  mps: ['mps', 'cpu'],
  zluda: ['zluda', 'cuda', 'gpu'],
  directml: ['directml', 'cpu'],
}

// 只写了下界的约束（torch>=2.2）在单独安装时可以放宽成裸包名：
//   让 runEnv 的 torch/torchaudio 同档对齐逻辑按索引上的实际版本配对，
//   否则 torch 与 torchaudio 会各挑最新、次版本错开。带上限或精确钉住的保留原样。
function relaxLowerBound (spec) {
  const s = String(spec || '').trim()
  const m = s.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)((?:\[[^\]]*\])?)\s*((?:(?:>=|>)\s*[0-9][0-9A-Za-z.+!*-]*(?:\s*,\s*)?)+)$/)
  return m ? m[1] + (m[2] || '') : s
}

/**
 * 上游把 Torch 系放在可选依赖组里时，按所选后端取对应的那一组。
 *   只读同目录 pyproject.toml；没有 pyproject 或没有匹配的组返回 null。
 * @param {string} dir 引擎目录
 * @param {object} guess suggestEnvCommand 的结果（取 cwd）
 * @param {string} backend 所选后端 key
 * @returns {{group:string, specs:string[], names:string[]}|null}
 */
function optionalTorchSpecs (dir, guess, backend) {
  if (!backend) return null
  const base = path.join(dir, (guess && guess.cwd) || '.')
  let text = ''
  try { text = fs.readFileSync(path.join(base, 'pyproject.toml'), 'utf8') } catch (e) { return null }
  const groups = require('./probe').probePyproject(text).optionalDependencies || {}
  const order = BACKEND_TORCH_EXTRAS[backend] || [backend]
  for (const key of order) {
    const list = groups[key]
    if (!Array.isArray(list)) continue
    const specs = list
      .map((s) => String(s).trim())
      .filter((s) => TORCH_TRIO.includes(specName(s)))
      .map((s) => relaxLowerBound(s).replace(/\+[\w.]+/, ''))
    if (!specs.length) continue
    if (!specs.some((s) => specName(s) === 'torch')) specs.push('torch')
    return { group: key, specs, names: specs.map(specName) }
  }
  return null
}

// 仅 GPU 后端可用的包：在无显卡机器上要么装不上、要么 import 时缺 CUDA 库，
//   体积还大（TensorRT 系单包就上百 MB 到 GB）。上游常按 sys_platform == 'linux'
//   把它们写进依赖表，与有没有显卡无关，CPU 后端要主动跳过。
const GPU_ONLY_NAMES = new Set([
  'deepspeed', 'onnxruntime-gpu', 'onnxruntime-directml', 'xformers',
  'flash-attn', 'flash-attention', 'triton', 'pytorch-triton',
  'bitsandbytes', 'cuda-python', 'pynvml', 'nvidia-ml-py',
])
// GPU 版 onnxruntime 在 CPU 后端换成 CPU 版：导入名同为 onnxruntime，
//   只是链接的库不同。版本约束照搬（onnxruntime-gpu==1.18.0 → onnxruntime==1.18.0）。
const CPU_COUNTERPARTS = { 'onnxruntime-gpu': 'onnxruntime', 'onnxruntime-directml': 'onnxruntime' }

function isGpuOnlyPackage (name) {
  const n = normName(name)
  return GPU_ONLY_NAMES.has(n) || n.startsWith('tensorrt') || n.startsWith('nvidia-') ||
    n.startsWith('cupy') || n.startsWith('cuda-')
}

/**
 * 上游清单里的原始 spec（保留 `; sys_platform == ...` 环境标记）。
 *   declaredSpecs 对 requirements 路线会剥掉标记，判「这条在当前平台装不装」
 *   不能拿剥过标记的那份：darwin/win32 专用的 onnxruntime 会被当成 linux 已声明。
 */
function specsWithMarkers (dir, guess, route) {
  const from = guess && guess.from
  if (!from || isOpaqueBuildConfig(from)) return []
  let text = ''
  try { text = fs.readFileSync(path.join(dir, from), 'utf8') } catch (e) { return [] }
  if (route === 'lock' || /uv\.lock$/i.test(from)) {
    try { text = fs.readFileSync(path.join(dir, 'pyproject.toml'), 'utf8') } catch (e) { return [] }
    return require('./probe').probePyproject(text).dependencies || []
  }
  if (route === 'pyproject' || /pyproject\.toml$/i.test(from)) {
    return require('./probe').probePyproject(text).dependencies || []
  }
  return text.split(/\r?\n/)
    .map((l) => l.replace(/#.*$/, '').trim())
    .filter((l) => l && !l.startsWith('-') && !/^(?:git\+|https?:|file:|\.{1,2}[\\/])/i.test(l))
}

/**
 * CPU 后端下从上游清单里挑出要跳过的 GPU 专属包，以及要改装的 CPU 对应包。
 *   只对生效后端为 CPU 时生效；CUDA / ROCm 等后端保持上游清单原样。
 *   只看当前平台标记成立的条目（sys_platform == 'linux' 在 Windows 上本就不装）。
 *
 * @returns {{skip:string[], extras:string[]}}
 */
function cpuGpuOnlyAdjustments (dir, guess, route, ch, recommended) {
  const target = ch.backend || recommended
  if (target !== 'cpu') return { skip: [], extras: [] }
  const plat = ch.platform || process.platform
  const specs = specsWithMarkers(dir, guess, route)
  const skip = []
  const extras = []
  const hasCpuOnnx = specs.some((s) => {
    const semi = s.indexOf(';')
    return specName(s) === 'onnxruntime' &&
      markerAllowsPlatform(semi >= 0 ? s.slice(semi + 1) : '', plat)
  })
  const added = new Set()
  for (const s of specs) {
    const semi = s.indexOf(';')
    const marker = semi >= 0 ? s.slice(semi + 1) : ''
    if (!markerAllowsPlatform(marker, plat)) continue
    const name = specName(s)
    if (!name || ch.exclude.has(name) || !isGpuOnlyPackage(name)) continue
    skip.push(name)
    const cpuName = CPU_COUNTERPARTS[name]
    if (cpuName && !hasCpuOnnx && !added.has(cpuName)) {
      added.add(cpuName)
      const raw = (semi >= 0 ? s.slice(0, semi) : s).trim()
      const at = raw.search(/[<>=!~\[@\s]/)
      extras.push(cpuName + (at >= 0 ? raw.slice(at) : ''))
    }
  }
  // 锁文件路线：uv.lock 里还锁着 torch 的 CUDA 运行库（nvidia-*、triton 等），
  //   只跳过 torch 自己挡不住它们；按锁里的包名再筛一遍 GPU 专属项。
  if (route === 'lock') {
    let lockText = ''
    try { lockText = fs.readFileSync(path.join(dir, guess.from), 'utf8') } catch (e) { lockText = '' }
    for (const m of lockText.matchAll(/^\s*name\s*=\s*"([^"]+)"/gm)) {
      const name = normName(m[1])
      if (!name || skip.includes(name) || ch.exclude.has(name) || !isGpuOnlyPackage(name)) continue
      skip.push(name)
    }
  }
  return { skip, extras }
}

function pipRoute (dir, guess, ch, recommended, route, write, optionalTorch) {
  const target = ch.backend || recommended
  let torch = []
  if (torchMustReroute(ch, recommended)) {
    for (const s of declaredSpecs(dir, guess, route)) {
      const n = specName(s)
      if (TORCH_TRIO.includes(n) && !ch.exclude.has(n)) torch.push(s.replace(/\+[\w.]+/, ''))
    }
    // torch 自己可能不是 requirements.txt 里的一行：上游常只直接声明 torchaudio /
    //   torchvision，torch 作为别的包（如 pytorch-lightning）的传递依赖落地，版本
    //   由解析器决定，不受这条重路由管。torchaudio/torchvision 的二进制扩展对 torch
    //   的 ABI 绑得很死，缺了 torch 这一条，主安装装出来的 torch 版本和下面单独从
    //   后端 index 重装的 torchaudio 版本各管各的，装得上但 import 不了
    //   （回归：真实遇到过一份 requirements.txt 只声明了 torchaudio，主安装
    //   落下 torch==2.15.0，重路由单独装出 torchaudio==2.11.0+cu130，两者不兼容）。
    //   只要重路由命中了 trio 里任意一员，就把 torch 自己也收进来，让它跟 trio
    //   其余成员从同一个后端 index 一起重装，由 uv 解析出互相兼容的一对版本。
    if (torch.length && !torch.some((s) => specName(s) === 'torch') && !ch.exclude.has('torch')) {
      torch.push('torch')
    }
  }
  let alt = null
  if (torch.length) {
    const r = torchAlt(torch, torch.map(specName), target,
      { dir, pythonVersion: ch.pythonVersion })
    if (r.error) return r.error
    alt = r.alt
  } else if (optionalTorch) {
    // 主依赖里没有 Torch：按所选后端从上游对应的可选依赖组取 Torch 系，从后端官方 index 安装。
    const specs = optionalTorch.specs.filter((s) => !ch.exclude.has(specName(s)))
    const names = specs.map(specName)
    if (specs.length) {
      const r = torchAlt(specs, names, target, { dir, pythonVersion: ch.pythonVersion })
      if (r.error) return r.error
      const opt = backendOption(target)
      const label = opt ? opt.label : target
      alt = {
        ...r.alt,
        why: `Install the Torch family listed under the upstream optional "${optionalTorch.group}" extra `
          + `from the official ${label} index.`,
        whyZh: `上游在可选依赖组「${optionalTorch.group}」中列出了 Torch 系依赖，`
          + `按所选后端从 ${label} 官方 index 安装。`,
      }
    }
  }
  const names = [...new Set([...ch.exclude, ...torch.map(specName)])]
  // 没有要挪走的包、没有要跳过的包，也没有可选依赖组的 Torch 步：装法保持上游原样。
  if (names.length === 0 && !alt) return { guess }
  if (write && names.length) fs.writeFileSync(path.join(dir, guess.cwd || '.', EXCLUDES_FILE), names.join('\n') + '\n')
  return {
    guess: {
      ...guess,
      argv: names.length ? [...guess.argv, '--excludes', EXCLUDES_FILE] : guess.argv,
      alternative: alt,
    },
  }
}

/**
 * 「选依赖版本」这条路线：使用者为某些包选了别的版本。
 *
 * 产出两件事：
 *   ① 主安装步指向改写过的清单副本（上游文件保持原样）；
 *   ② torch 被改版本时，主安装步跳过 torch 系，追加一步从该后端的官方
 *      index 装所选版本（index 是命令级参数，不能靠清单表达）。
 *
 *
 * @param {string} dir 引擎目录
 * @param {object} guess suggestEnvCommand 的结果
 * @param {object} ch readChoices 的结果
 * @param {string} recommended 本机推荐的后端 key
 * @param {string} route 装法路线
 * @param {boolean} write 是否写清单副本（执行期才写）
 * @returns {{guess:object}|{ok:false, code:string, error:string, errorZh:string}}
 */
function versionOverrideRoute (dir, guess, ch, recommended, route, write, pythonVersion) {
  const vo = require('./versionOverrides')
  const overrides = ch.versionOverrides || {}
  const names = Object.keys(overrides)
  // 没有要改的版本 ⇒ 最终 spec 就是上游原文。
  if (!names.length) return { guess, specs: upstreamSpecs(dir, guess) }

  // 锁文件路线不做：版本已经锁死，改它等于改 lock 的内容，平台不替上游改。
  if (route === 'lock') {
    return {
      ok: false,
      code: 'VERSION_OVERRIDE_ON_LOCK',
      error: 'The upstream provides a lock file, so the versions are already pinned. '
        + 'The platform cannot change a pinned version without editing the lock file.',
      errorZh: '上游提供了锁文件，版本已经定死。'
        + '平台无法在不改动锁文件的前提下更改已锁定的版本。',
    }
  }

  const from = guess.from
  const isPyproject = route === 'pyproject'
  // setup.py / setup.cfg 不是可改写的清单：平台不解析它，也就没法替使用者改版本。
  if (isOpaqueBuildConfig(from)) {
    return {
      ok: false,
      code: 'VERSION_OVERRIDE_UNSUPPORTED',
      error: 'The dependency list is declared by the package build configuration '
        + `(${from}), which the platform does not parse, so a version cannot be chosen.`,
      errorZh: '依赖列表由包构建配置（' + from + '）声明，平台不解析该文件，'
        + '无法为某个包选定版本。',
    }
  }
  const upstreamPath = path.join(dir, from || '')

  // 先在内存里改一遍：计划阶段（execute 不带）不能写盘。
  let text = ''
  try { text = fs.readFileSync(upstreamPath, 'utf8') } catch (e) { text = '' }
  if (!text) {
    return {
      ok: false,
      code: 'MANIFEST_UNREADABLE',
      error: `Cannot read the dependency manifest (${from}).`,
      errorZh: `读不到依赖清单（${from}）。`,
    }
  }
  const r = isPyproject
    ? vo.rewritePyproject(text, overrides)
    : vo.rewriteManifest(text, overrides)
  if (!r.changed.length) {
    return {
      ok: false,
      code: 'NO_VERSION_OVERRIDE_APPLIED',
      error: `None of the chosen versions match a package in ${from}: ${r.missing.join(', ')}`,
      errorZh: `所选版本没有一项对得上 ${from} 里的包：${r.missing.join('、')}`,
    }
  }

  // torch 系那几行：上游钉的版本在本机后端上可能装不上。
  //   改写清单时它们也要一起改，否则选一个普通包的版本就会把 torch
  //   静默降级成装不上的那一版。
  //   使用者显式选了 torch 就照他选的来；没选就取本机后端上可用的版本。
  const target = ch.backend || recommended
  let torchTarget = ''
  const torchPicked = names.filter((n) => TORCH_TRIO.includes(normName(n)))
  // 判 torch 版本要 Python 的 ABI。调用方没给时自己算：
  //   引擎声明了就用声明的，没声明用平台基座（与 suggestTorchUpgrade 同口径）。
  //   不自己算的话，缺了这一项就静默不改 torch ⇒ 界面显示上游那个版本、
  //   实际装进去的是另一个版本（两处不一致）。
  let pyVer = pythonVersion
  if (!pyVer) {
    try {
      const { readEnginePythonVersion, PLATFORM_BASE_PYTHON } = require('./envDetect')
      const declared = readEnginePythonVersion(dir)
      pyVer = declared ? declared.version : PLATFORM_BASE_PYTHON
    } catch (e) { pyVer = null }
  }
  if (!torchPicked.length && pyVer) {
    try {
      const { judgeTorchVersion } = require('./torchVersionProbe')
      // 平台族要跟着调用方声明的 platform 走（缺省才是当前平台）；漏传会让判据在
      // macOS 上查 mac 族的空轮子表，把可用的 torch 版本误判成装不上。
      const j = judgeTorchVersion({
        dir, backend: target, pythonVersion: pyVer,
        platform: ch.platform || process.platform,
      })
      // 只有在「上游那版装不上」时才换：装得上就照上游的版本。
      if (j && j.ok === false && j.suggested) torchTarget = j.suggested
    } catch (e) { /* 判不出来 ⇒ 照上游的版本装，不闷头换 */ }
  }
  let finalText = r.text
  let torchRewritten = []
  if (torchTarget && !isPyproject) {
    const tr = vo.rewriteTorchFamily(text, overrides, {
      torchVersion: torchTarget,
      torchNames: TORCH_TRIO,
    })
    if (tr.changed.length || tr.torchRewritten.length) {
      finalText = tr.text
      torchRewritten = tr.torchRewritten
    }
  }
  // 改写之后每个包的最终 spec：界面照这份显示，
  //   就不必自己拿「上游原文 + 手写版本」拼一条出来（那份会和这里分叉）。
  const finalSpecs = isPyproject
    ? (require('./probe').probePyproject(finalText).dependencies || [])
    : specsFromManifestText(finalText)

  // 清单副本：执行期才写盘。计划阶段也写（它是平台自己的辅助文件，
  //   与 .wizard-excludes.txt 同一性质），这样计划里显示的命令就是真命令。
  const localName = vo.LOCAL_MANIFEST
  if (write) {
    fs.writeFileSync(path.join(dir, guess.cwd || '.', localName), finalText, 'utf8')
  }

  let argv = [...(guess.argv || [])]
  let alt = null
  // torch 系里被改过的：使用者显式选的，或按本机后端自动改的。
  const torchChanged = [...new Set([
    ...names.filter((n) => TORCH_TRIO.includes(normName(n))),
    ...torchRewritten,
  ])]
  // 自动改写时用的是本机后端上可用的那个版本。
  const torchVersions = {}
  for (const n of torchChanged) {
    const k = normName(n)
    torchVersions[k] = overrides[n] || overrides[k] || torchTarget
  }

  if (isPyproject) {
    // uv pip install -e . 读的是 pyproject 本身，改副本没用。
    // 所以拆成两步：先按副本装依赖，再装项目本体（-e 不带依赖）。
    const rel = argv[argv.indexOf('-e') + 1]
    const base = ['uv', 'pip', 'install', '-r', localName]
    const project = ['uv', 'pip', 'install', '-e', rel, '--no-deps']
    argv = base
    alt = { then: project, needs: [] }
  } else {
    // requirements 路线：把 -r 指到副本。
    const i = argv.indexOf('-r')
    if (i >= 0) argv[i + 1] = localName
    else argv = [...argv, '-r', localName]
  }

  if (torchChanged.length) {
    // torch 换版本 ⇒ index 也要跟着换（index 是命令级参数）。
    const target = ch.backend || recommended
    const opt = backendOption(target)
    if (!opt || !opt.index) {
      const err = noIndexError(target)
      return { ok: false, code: err.code, error: err.error, errorZh: err.errorZh }
    }
    // 主命令跳过 torch 系（清单里改过的那几行装不了：index 不同）。
    const skipNames = [...new Set([...ch.exclude, ...torchChanged.map(normName)])]
    const skipFile = EXCLUDES_FILE
    if (write) {
      fs.writeFileSync(path.join(dir, guess.cwd || '.', skipFile),
        skipNames.join('\n') + '\n')
    }
    if (argv.includes('-r')) argv = [...argv, '--excludes', skipFile]
    else argv = [...argv, ...skipNames.flatMap((n) => ['--no-install-package', n])]
    // 追加一步：按所选版本从该后端的官方 index 装。
    const specs = torchChanged.map((n) => `${normName(n)}==${torchVersions[normName(n)]}`)
    const names2 = torchChanged.map(normName)
    const ta = torchAlt(specs, names2, target,
      torchOpts({ dir, pythonVersion }, null, false))
    if (ta.error) return ta.error
    alt = ta.alt
  }

  return { guess: { ...guess, argv, alternative: alt }, specs: finalSpecs }
}

/**
 * 从改写后的清单文本里抽出每个包的最终 spec。
 *
 * 为什么界面要这个：pill 上显示的那条 spec 必须与真正装进去的那条一致。
 *   界面自己拿「上游原文 + 手写版本」拼一条出来，就会与后端写进清单副本的
 *   那条分叉（约束形式不同：上游写 >= 的时候拼出来的是 ==）。
 *   所以界面只渲染后端算好的这一份，不自己拼。
 *
 * @param {string} text 清单全文（改写后的）
 * @returns {string[]} 每个包的 spec，按清单里的顺序
 */
function specsFromManifestText (text) {
  const out = []
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim()
    if (!t || t.startsWith('#') || t.startsWith('-')) continue
    if (/^(?:git\+|https?:|file:|\.{1,2}[\\/])/i.test(t)) continue
    out.push(t)
  }
  return out
}

/**
 * @param {string} dir 引擎目录
 * @param {object} guess suggestEnvCommand 的结果
 * @param {{backend?:string, exclude?:string[], recommendedBackend?:string,
 *          upgradeTorch?:boolean, torchSuggestion?:object,
 *          versionOverrides?:object,
 *          execute?:boolean}} input
 * @returns {{guess:object, choices:object}|{ok:false, code:string}}
 */
function applyInstallChoices (dir, guess, input = {}) {
  const ch = readChoices(input)
  const argv = (guess && guess.argv) || []
  const route = argv[1] === 'sync' ? 'lock'
    : argv[0] === 'conda' ? 'conda'
      : argv.includes('-e') ? 'pyproject'
        : argv.includes('-r') ? 'requirements' : 'other'
  // 本机推荐的后端：使用者没选后端时也要知道是哪一个。
  //   否则判 torch 版本那一步没有后端可比 ⇒ 判不出来 ⇒ torch 系不被改写
  //   ⇒ 界面显示的是上游那个版本、实际装进去的是另一个版本（两处不一致）。
  //   探测口径与 suggestTorchUpgrade 相同（本机 GPU 推出来的推荐后端）。
  const recommended = input.recommendedBackend || detectRecommended()
  // CPU 后端跳过上游清单里的 GPU 专属包，并改装 CPU 对应包（如 onnxruntime）。
  //   写进 ch.exclude 后，主安装命令的 --excludes 与界面「不安装」清单自然一致。
  const auto = (route === 'conda' || route === 'other')
    ? { skip: [], extras: [] }
    : cpuGpuOnlyAdjustments(dir, guess, route, ch, recommended)
  for (const n of auto.skip) ch.exclude.add(n)
  const summary = { supported: route !== 'conda' && route !== 'other',
    backend: ch.backend, excluded: [...ch.exclude],
    upgradeTorch: ch.upgradeTorch,
    versionOverrides: { ...ch.versionOverrides } }
  // 主依赖里没有 Torch 系、而上游把 Torch 放在按后端划分的可选依赖组里时，
  //   选中的后端决定装哪一组：否则界面上的后端选择对这类引擎没有效果。
  const declared = declaredSpecs(dir, guess, route)
  const declaredHasTorch = declared.some((s) => TORCH_TRIO.includes(specName(s)))
  const optionalTorch = (!declaredHasTorch && (route === 'pyproject' || route === 'requirements'))
    ? optionalTorchSpecs(dir, guess, ch.backend || recommended)
    : null
  // 接受升级建议 ⇒ 走升级路线（它自带「跳过 torch 系 + 追加装建议版本」两步）。
  //   它排在换后端那条路线前面：升级是使用者明确表达的一次选择，
  //   换后端只是「选了哪个 index」。
  if (ch.upgradeTorch) {
    if (!summary.supported) {
      return {
        ok: false, code: 'BACKEND_NO_INDEX',
        error: 'The install method is declared by the Manifest, so the platform '
          + 'cannot change the Torch version.',
        errorZh: '安装方式由 Manifest 指定，平台无法改动 Torch 版本。',
      }
    }
    const r = upgradeTorchRoute(dir, guess, ch, recommended, route, input.execute === true)
    if (!r.guess) return r
    return { guess: r.guess, choices: { ...summary, applied: true }, specs: r.specs, autoExtras: auto.extras }
  }
  // 选依赖版本 ⇒ 走改写清单那条路线（改清单，不是排除）。
  //   它排在换后端那条路线前面：选版本是使用者明确表达的一次选择。
  if (Object.keys(ch.versionOverrides).length) {
    if (!summary.supported) {
      return {
        ok: false, code: 'VERSION_OVERRIDE_UNSUPPORTED',
        error: 'The install method is declared by the Manifest, so the platform '
          + 'cannot change a dependency version.',
        errorZh: '安装方式由 Manifest 指定，平台无法改动依赖版本。',
      }
    }
    const r = versionOverrideRoute(dir, guess, ch, recommended, route, input.execute === true,
      input.pythonVersion)
    if (!r.guess) return r
    return { guess: r.guess, choices: { ...summary, applied: true }, specs: r.specs, autoExtras: auto.extras }
  }
  // 只有真正会改变安装来源的后端选择才算改动：所选后端与 PyPI 默认给的那一档
  //   相同时（Windows 为 CPU，Linux 为 CUDA），主安装命令无需改写；仍按「已改动」
  //   处理会让界面显示已应用，实际装法一字未变。与推荐后端比较不算数：Intel
  //   机器上推荐 ipex，而 PyPI 给的是 CPU，选 ipex 必须改写，选 CPU 不该改写。
  const changed = ch.exclude.size > 0 || torchMustReroute(ch, recommended) || !!optionalTorch
  if (!summary.supported || !changed) {
    // 明确选了后端、而它与 PyPI 默认一致时照锁装：推导装法时按真机推荐预埋的
    //   跳包与补装建议要剥掉，不然无 GPU 机器上的推荐会悄悄盖掉界面上的选择。
    if (ch.backend && route === 'lock') {
      const argv = []
      for (let i = 0; i < guess.argv.length; i += 1) {
        if (guess.argv[i] === '--no-install-package') { i += 1; continue }
        argv.push(guess.argv[i])
      }
      return { guess: { ...guess, argv, alternative: null },
        choices: { ...summary, applied: false }, specs: upstreamSpecs(dir, guess), autoExtras: auto.extras }
    }
    // 没有要改的版本时，界面照样要显示「最终要装的那条 spec」。
    //   这一份就是上游原文（没改过就是它），但仍由后端给，
    //   免得界面与后端各认一份、各拼一条出来。
    return { guess, choices: { ...summary, applied: false }, specs: upstreamSpecs(dir, guess), autoExtras: auto.extras }
  }

  const r = route === 'lock' ? lockRoute(dir, guess, ch, recommended)
    : pipRoute(dir, guess, ch, recommended, route, input.execute === true, optionalTorch)
  if (!r.guess) return r
  return { guess: r.guess, choices: { ...summary, applied: true }, specs: upstreamSpecs(dir, guess), autoExtras: auto.extras }
}

/**
 * 读上游清单里每个包的 spec（没改过版本时的那一份）。
 *
 * @param {string} dir 引擎目录
 * @param {object} guess suggestEnvCommand 的结果
 * @returns {string[]} 每个包的 spec；读不到清单时返回 null
 */
function upstreamSpecs (dir, guess) {
  const from = guess && guess.from
  if (!from) return null
  if (isOpaqueBuildConfig(from)) return null
  // 锁文件路线读同目录 pyproject 的依赖声明：锁文件本身含传递依赖，不是顶层清单。
  const readFrom = /uv\.lock$/i.test(from) ? 'pyproject.toml' : from
  let text = ''
  try { text = fs.readFileSync(path.join(dir, readFrom), 'utf8') } catch (e) { return null }
  if (/pyproject\.toml$/i.test(readFrom)) {
    const deps = require('./probe').probePyproject(text).dependencies || []
    return deps.length ? deps : null
  }
  const specs = specsFromManifestText(text)
  return specs.length ? specs : null
}

module.exports = {
  applyInstallChoices, normName, specName, EXCLUDES_FILE,
  declaredTorchFamily,
  versionOverrideRoute,
  specsFromManifestText,
  declaredSpecs,
  declaredDeps,
  markerAllowsPlatform,
  optionalTorchSpecs,
}
