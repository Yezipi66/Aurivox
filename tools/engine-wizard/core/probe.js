'use strict'

// 探测上游仓库的声明：读 pyproject.toml / requirements.txt / LICENSE，产出平台的引擎名片草稿。
// 只读文本不执行上游代码；认不出的字段如实留空，由界面提示使用者补齐。
const TOML_LINE = {
  name: /^\s*name\s*=\s*["']([^"']+)["']/,
  scripts: /^\s*([\w-]+)\s*=\s*["']([\w.]+):(\w+)["']\s*$/,
  where: /^\s*where\s*=\s*\[\s*["']([^"']+)["']/,
  requiresPython: /requires-python\s*=\s*["']([^"']+)["']/,
  license: /^\s*license\s*=\s*["']([^"']+)["']/,
  deps: /^\s*["']([\w.\-]+)\s*(?:[<>=!~][^"']*)?["']\s*,?\s*$/,
}

function probePyproject (text) {
  const out = { found: false, scripts: {}, srcRoot: null, dependencies: [], optionalDependencies: {} }
  if (typeof text !== 'string') return out

  let inScripts = false
  let inProject = false
  let inDeps = false
  let inOptional = false
  let optionalGroup = null

  const pushSpec = (list, raw) => {
    const spec = String(raw || '').replace(/,$/, '').trim().replace(/^["']|["']$/g, '')
    if (spec) list.push(spec)
  }

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue

    if (/^\[project\.scripts\]$/.test(line)) {
      inScripts = true; inOptional = false; optionalGroup = null; continue
    }
    // 可选依赖（extras）不是运行时依赖：默认不装，不能算进 dependencies，
    //   否则 dev 组里的 pytest / black 会被当成「必须装上」。
    //   按组保留：上游把 Torch 系放在 cpu / cuda 这类组里时，第 2 步要按所选后端取。
    if (/^\[project\.optional-dependencies\]/.test(line)) {
      inScripts = false; inDeps = false; inOptional = true; optionalGroup = null
      out.found = true
      continue
    }
    if (/^dependencies\s*=\s*\[/.test(line)) {
      inDeps = true; inProject = false; inOptional = false; continue
    }
    if (/^\[project\.dependencies\]$/.test(line)) {
      inDeps = true; inProject = false; inOptional = false; continue
    }
    if (/^optional-dependencies\s*=\s*\{/.test(line)) { inDeps = false; continue }
    if (/^\[/.test(line)) {
      inScripts = false; inDeps = false; inOptional = false; optionalGroup = null
      if (/^\[project\]$/.test(line)) inProject = true
      out.found = true
      continue
    }

    if (inScripts) {
      const m = line.match(TOML_LINE.scripts)
      if (m) out.scripts[m[1]] = { module: m[2], attr: m[3] }
      continue
    }
    if (inOptional) {
      const start = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*\[(.*)$/)
      if (start) {
        optionalGroup = start[1]
        if (!out.optionalDependencies[optionalGroup]) out.optionalDependencies[optionalGroup] = []
        const rest = start[2]
        if (rest.trim()) {
          for (const m of rest.matchAll(/["']([^"']+)["']/g)) {
            pushSpec(out.optionalDependencies[optionalGroup], m[1])
          }
        }
        if (rest.includes(']')) optionalGroup = null
        continue
      }
      if (optionalGroup) {
        const m = line.match(TOML_LINE.deps)
        if (m) pushSpec(out.optionalDependencies[optionalGroup], line)
        if (/^\]/.test(line)) optionalGroup = null
      }
      continue
    }
    if (inDeps) {
      // 只取「包名 + 版本约束」这一行（"torch>=2.5.0"，这行 TOML 惯例是裸字符串）
      const m = line.match(TOML_LINE.deps)
      if (m) pushSpec(out.dependencies, line)
      continue
    }

    if (inProject) {
      if (!out.name) {
        const m = line.match(TOML_LINE.name)
        if (m) out.name = m[1]
      }
      const m = line.match(TOML_LINE.requiresPython)
      if (m) out.requiresPython = m[1]
      const m2 = line.match(TOML_LINE.license)
      if (m2 && !out.license) out.license = m2[1]
    }
    const w = line.match(TOML_LINE.where)
    if (w) out.srcRoot = w[1]
  }
  return out
}

function parseRequirements (text) {
  const out = { found: false, dependencies: [], specs: [], markers: [], skipped: 0 }
  if (typeof text !== 'string' || !text) return out
  out.found = true

  const seen = new Set()
  let continued = false

  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim()

    // 续行：上一行以 \ 结尾 ⇒ 这一行是它的延续，不是独立依赖
    if (continued) {
      if (line.endsWith('\\')) continue
      continued = false
      if (!line) continue
      // 续行落在新行之后：只有当它自己是一整条依赖时才收（-r 这类选项行不算）
    }

    if (!line || line.startsWith('#')) continue

    // 行尾注释要剥掉：包名==1.0  # 说明 ⇒ 包名==1.0
    const hash = line.indexOf('#')
    if (hash >= 0) line = line.slice(0, hash).trim()
    if (!line) continue

    // 行尾续行标记：本行不是一条完整依赖，下一行才是它的延续
    if (line.endsWith('\\')) { continued = true; continue }

    // 选项行：-r / -e / -c / --index-url / --hash / --find-links
    if (line.startsWith('-')) { out.skipped++; continue }

    // 环境标记 ; 之后是条件，只取分号前的依赖声明；
    //   条件本身留下来（markers 与 specs 对齐）：依赖标注要判「上游声明用于哪个平台」时用它。
    const semi = line.indexOf(';')
    const marker = semi >= 0 ? line.slice(semi + 1).trim() : ''
    if (semi >= 0) line = line.slice(0, semi).trim()
    if (!line) { out.skipped++; continue }

    // 直连来源：git+https / http(s) / file / 本地路径 ⇒ 不是普通依赖
    if (/^(?:git\+|https?:|file:|\.{1,2}[\\/])/i.test(line)) { out.skipped++; continue }
    // PEP 508 直引：包名 @ https://… ⇒ 同样不是普通依赖
    if (/@\s*\S/.test(line)) { out.skipped++; continue }

    const m = line.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)\s*(.*)$/)
    if (!m) { out.skipped++; continue }
    const name = m[1]
    const tail = m[2]
    // 名字后面只能跟三种东西（PEP 508 的形状）：
    //   ① extras：fastapi[all]
    //   ② 紧贴的版本约束：torch>=2.5.0 / torch == 2.5.0 里第二种不合法
    //   ③ 或者什么都没有（裸包名）
    // 关键：合法的比较算子必须是两个字符或单个 < >，单个 = 不是算子：它是赋值。
    // 这条规则同时挡住了 TOML 赋值行：
    //   name = "speechkit"        ⇒ 尾随 = "speechkit"，是赋值
    //   license = "Apache-2.0"    ⇒ 同上
    //   requires-python = ">=3.10" ⇒ 同上
    if (tail && !/^(?:\[[^\]]*\])?(?:===|==|!=|<=|>=|~=|<|>)/.test(tail)) {
      out.skipped++; continue
    }

    const key = name.toLowerCase().replace(/[-_.]+/g, '-')
    if (seen.has(key)) continue
    seen.add(key)
    out.dependencies.push(name)
    out.specs.push(name + tail.replace(/\s+/g, ''))
    out.markers.push(marker)
  }
  return out
}

/**
 * 从 LICENSE 正文的头部识别许可证，返回 SPDX 标识或 null。
 *
 * 认的是标准许可证写在开头的自我声明短语，不是靠正文相似度推断：
 *   Apache 的开头写着「Apache License / Version 2.0」；
 *   MIT 的写着「MIT License」或「Permission is hereby granted, free of charge」；
 *   BSD 的写着「Redistribution and use in source and binary forms」；
 *   GPL 的写着「GNU GENERAL PUBLIC LICENSE / Version N」；
 *   MPL 的写着「Mozilla Public License Version N」；
 *   Unlicense 的写着「This is free and unencumbered software」。
 * 认不出返回 null，调用方按「只看到文件」如实报，不编一个。
 *
 * 单行形态也认：整篇就是一行「MIT」或 SPDX 标识。
 *
 * @param {string} text LICENSE 文件正文
 * @returns {string|null} SPDX 标识
 */
function recognizeLicenseText (text) {
  if (typeof text !== 'string' || !text.trim()) return null
  // 只看前 4KB：标准许可证的声明都在开头，正文后半段是条款
  const head = text.slice(0, 4096)
  const flat = head.replace(/\s+/g, ' ')

  // 单行形态：整篇只有一行，内容是 SPDX 标识本身
  const oneLine = text.trim()
  if (!oneLine.includes('\n') && oneLine.length <= 64) {
    const m = oneLine.match(/^\s*(?:SPDX-License-Identifier:\s*)?([A-Za-z0-9.\-+]+)\s*$/)
    if (m && SPDX_KNOWN.has(m[1])) return m[1]
  }

  // SPDX 标识行（有些仓库在文件里直接写这一行）
  const spdxLine = head.match(/SPDX-License-Identifier:\s*([A-Za-z0-9.\-+]+)/)
  if (spdxLine && SPDX_KNOWN.has(spdxLine[1])) return spdxLine[1]

  // 标准头部短语
  if (/Apache License\s+Version 2\.0/i.test(flat)) return 'Apache-2.0'
  if (/Apache License\s+Version 1\.1/i.test(flat)) return 'Apache-1.1'
  if (/MIT License/i.test(flat)) return 'MIT'
  if (/Permission is hereby granted, free of charge/i.test(flat)) return 'MIT'
  if (/Redistribution and use in source and binary forms/i.test(flat)) {
    if (/neither the name/i.test(flat)) return 'BSD-3-Clause'
    return 'BSD-2-Clause'
  }
  if (/GNU GENERAL PUBLIC LICENSE\s+Version 3/i.test(flat)) return 'GPL-3.0'
  if (/GNU GENERAL PUBLIC LICENSE\s+Version 2/i.test(flat)) return 'GPL-2.0'
  if (/GNU LESSER GENERAL PUBLIC LICENSE\s+Version 3/i.test(flat)) return 'LGPL-3.0'
  if (/GNU LESSER GENERAL PUBLIC LICENSE\s+Version 2\.1/i.test(flat)) return 'LGPL-2.1'
  if (/GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3/i.test(flat)) return 'AGPL-3.0'
  if (/Mozilla Public License\s+Version 2\.0/i.test(flat)) return 'MPL-2.0'
  if (/This is free and unencumbered software released into the public domain/i.test(flat)) return 'Unlicense'
  if (/Creative Commons Attribution 4\.0/i.test(flat)) return 'CC-BY-4.0'
  return null
}

// 单行形态认得的标识：只收常见的，不在表里的不认（避免把一句普通英文当标识）
const SPDX_KNOWN = new Set([
  'MIT', 'Apache-2.0', 'Apache-1.1', 'BSD-2-Clause', 'BSD-3-Clause',
  'GPL-2.0', 'GPL-3.0', 'LGPL-2.1', 'LGPL-3.0', 'AGPL-3.0',
  'MPL-2.0', 'ISC', 'Unlicense', 'CC0-1.0', 'CC-BY-4.0',
])

/** 从 setup.py 文本里读 `name=`：只正则读文本，绝不 import 它 */
function parseSetupPyName (text) {
  if (typeof text !== 'string' || !text) return null
  const m = text.match(/^\s*name\s*=\s*["']([^"']+)["']/m)
  return m ? m[1].trim() || null : null
}

/** 探测一个依赖清单文件名：决定我们走 uv pip 还是上游脚本 */
function detectDependencyFile (filenames) {
  // note 是用户可见的（StepPrepare 的「依赖清单」那栏直接渲染它）⇒
  //   只说「识别到哪个文件」，不说「因此用哪种装法」，
  //   那是判据，属维护者的信息。装法由 suggestEnvCommand 单独产出。
  const order = [
    { f: 'pyproject.toml', kind: 'pyproject' },
    { f: 'uv.lock', kind: 'lock' },
    { f: 'requirements.txt', kind: 'requirements' },
    { f: 'environment.yml', kind: 'conda' },
    { f: 'setup.py', kind: 'setup' },
  ]
  const hit = []
  for (const o of order) if (filenames.includes(o.f)) hit.push(o)
  if (hit.length === 0) {
    return { found: false,
    note: 'No dependency manifest found (pyproject.toml / uv.lock / requirements.txt / '
      + 'environment.yml) — follow the project README to install, or use a '
      + 'repository that ships one.',
    noteZh: '未找到依赖清单（pyproject.toml / uv.lock / requirements.txt / '
      + 'environment.yml）。请按项目 README 安装，或改用带依赖清单的仓库。' }
  }
  return {
    found: true,
    primary: hit[0],
    all: hit,
    note: hit.map((h) => h.f).join('；'),
  }
}

function probeProject (input = {}) {
  const py = probePyproject(input.pyproject)
  const req = parseRequirements(input.requirements)
  const files = input.filenames || []
  const deps = detectDependencyFile(files)
  const values = {}
  const sources = {}
  const unfilled = []

  // 包名 ⇒ call.module
  // 来源优先级：pyproject 的 [project.name] → pyproject 的 scripts 模块名 → setup.py 的 name=。
  // 顺序与 detectDependencyFile 一致（pyproject 优先）。
  let packageName = py.name || null
  // 来源与值同进同出：没有值就没有来源。
  // 不预写一个来源再等值来填：那样会出现「值是空的，来源却写得很确定」，
  // 界面上读起来就成了「平台在 pyproject 里读到了包名」，那是假的。
  let packageNameFrom = py.name ? 'pyproject.toml [project.name]' : null
  if (!packageName && Object.keys(py.scripts).length) {
    // 没有 [project.name]？退一步用 console 脚本的模块名（还是读出来的，不是推断的）
    packageName = Object.values(py.scripts)[0].module.split('.')[0]
    const first = Object.keys(py.scripts)[0]
    packageNameFrom =
      `pyproject.toml [project.scripts]（${first} = ${Object.values(py.scripts)[0].module}）`
  }
  if (!packageName && input.setupPy) {
    // setup.py 可能是 setuptools.setup(name=...)，也可能是 distutils.core.setup(name=...)，
    //   两者都读 name 字段
    const fromSetup = parseSetupPyName(input.setupPy)
    if (fromSetup) { packageName = fromSetup; packageNameFrom = 'setup.py name=' }
  }

  // 兜底：packaging 元数据全无时，用「顶层含 __init__.py 的目录」候选
  //   （目录由调用方扫好后传进来，probe 自己不发起请求，保持纯函数）。
  //   单候选：填进去，但来源写清是目录扫描、是猜的：只有这一个目录像包，
  //     「像」不是「是」，sources 里明说猜的，使用者看到来源自会复核。
  //   多候选：不静默选。几个目录都像主包时替使用者挑一个，等于替他做决定，
  //     选错了安装与校验照着错的模块名走，全炸；候选列出来还给他。
  //   先 trim 再判空：空格串 trim 前是真值，trim 后是空串，
  //   要是先过滤再 trim，一个空格串就能把单候选污染成多候选。
  const pkgDirs = Array.isArray(input.packageDirs)
    ? input.packageDirs
        .filter((d) => typeof d === 'string')
        .map((d) => d.trim())
        .filter(Boolean)
    : []
  if (!packageName && pkgDirs.length === 1) {
    packageName = pkgDirs[0]
    packageNameFrom = `顶层目录扫描（${pkgDirs[0]}/__init__.py 存在）：唯一候选，是猜的，需复核`
  }

  if (packageName) {
    values['call.module'] = packageName
    sources['call.module'] = packageNameFrom
  } else {
    if (pkgDirs.length > 1) {
      // 多候选：不选，把清单给使用者，由他指定主包
      unfilled.push({
        key: 'call.module',
        why: `Neither [project.name] nor [project.scripts] in pyproject, and setup.py `
          + `declares no name. The repository has ${pkgDirs.length} top-level python `
          + `package directories (${pkgDirs.join(', ')}); the platform cannot tell which `
          + `one is the engine's main package — pick one.`,
        whyZh: `pyproject 里既没有 [project.name] 也没有 [project.scripts]，setup.py `
          + `里也没写 name。顶层扫到 ${pkgDirs.length} 个 python 包目录`
          + `（${pkgDirs.join('、')}），平台无法判断哪个是主包，请选一个`,
        example: pkgDirs[0],
      })
    } else {
      unfilled.push({
        key: 'call.module',
        why: 'Neither [project.name] nor [project.scripts] in pyproject, and setup.py '
          + 'declares no name; the python package name cannot be read from these files; '
          + 'check the source directory.',
        whyZh: 'pyproject 里既没有 [project.name] 也没有 [project.scripts]，'
          + 'setup.py 里也没写 name：python 包名读不出来，得看源码目录',
        example: 'my_tts',
      })
    }
  }

  // console 脚本 ⇒ runtime.entry
  const scriptNames = Object.keys(py.scripts)
  if (scriptNames.length === 1) {
    values['runtime.entry'] = scriptNames[0]
    sources['runtime.entry'] = `pyproject.toml [project.scripts].${scriptNames[0]}`
  } else if (scriptNames.length > 1) {
    unfilled.push({
      key: 'runtime.entry',
      why: `Upstream provides ${scriptNames.length} commands (${scriptNames.join(', ')}), ` 
        + 'cannot tell which one is the inference service.',
      whyZh: `上游给了 ${scriptNames.length} 个命令（${scriptNames.join(', ')}）`
        + '，平台无法判断其中哪个是推理服务',
      example: scriptNames[0],
    })
  } else {
    unfilled.push({
      key: 'runtime.entry',
      why: 'pyproject has no [project.scripts] — upstream likely only '
        + 'provides a python API, with no ready-made service command.',
      whyZh: 'pyproject 里没有 [project.scripts] ⇒ 上游可能只提供 python API，'
        + '没有现成的服务命令',
      example: 'serve.py / api.py（要我们自己写）',
    })
  }

  // src 布局 ⇒ 装法
  if (py.srcRoot) {
    values.installMode = 'pyproject-src-layout'
    sources.installMode = `pyproject.toml [tool.setuptools.packages.find].where = ${py.srcRoot}`
  }

  // 许可证 ⇒ license
  // pyproject 写了 license 就用它（那是最精确的来源）。
  //   没写时读 LICENSE 正文的头部：标准许可证会在开头写明自己是哪一种，
  //   照它的原话转成 SPDX 标识，这不是平台在推断，是转录上游的自我声明。
  //   正文认不出就只报「有这个文件」，不靠相似度推断。
  //   值字段只装许可证标识（SPDX id 或 pyproject 里写的原文），不装句子。
  //   这条字段是直接渲染到界面上的（StepPrepare.jsx 的 plan-kv）：
  //     一旦在这里塞「LICENSE file detected (LICENSE)」这种句子，
  //     界面上就会出现一句英文描述，而它本该是元数据。
  //   ⇒ 「只看到许可证文件、读不出是哪一种」这个事实放在 licenseEvidence，
  //   由界面翻译成人话（license + licenseFile + licenseEvidence 三者一起显示）。
  let license = py.license || null
  let licenseFrom = py.license ? 'pyproject.toml [project.license]' : null
  // 事实字段（机器读）：'file-only' = 只看到许可证文件，没读出是哪一种。
  let licenseEvidence = py.license ? 'identifier' : null
  if (!license && input.licenseText) {
    const recognized = recognizeLicenseText(input.licenseText)
    if (recognized) {
      license = recognized
      licenseFrom = `LICENSE 文件正文（${input.licenseFile || 'LICENSE'}）`
      licenseEvidence = 'identifier'
    }
  }
  if (!license && input.licenseFile) {
    licenseEvidence = 'file-only'
  }

  return {
    values, sources, unfilled,
    meta: {
      packageName,
      packageNameFrom,
      consoleScripts: py.scripts,
      srcRoot: py.srcRoot,
      requiresPython: py.requiresPython || null,
      license,
      licenseFrom,
      licenseEvidence,
      licenseFile: input.licenseFile || null,
      dependencies: deps,
      // 第 1 步顺手把 requirements 的包名也读出来（与第 2 步同一份解析器）
      requirementPackages: req.dependencies,
    },
  }
}


// 这个仓库能不能照「pip 安装包本体」装：有 pyproject 的构建段（build-system / project）
// 或根目录有 setup.py / setup.cfg，pip install -e . 就能装，且 pip 自己会读
// setup.py 的 install_requires。平台不解析 setup.py，让 pip 去读（那是它的事）。
// 没有这些就说不清装法，交回给使用者。
function isPipInstallable (pyprojectText, opts = {}) {
  if (typeof pyprojectText === 'string' && pyprojectText) {
    if (/^\s*\[build-system\]/m.test(pyprojectText)) return true
    if (/^\s*\[project\]/m.test(pyprojectText)) return true
  }
  return Boolean(opts.setupPy || opts.setupCfg)
}

function planDependencies (text, opts = {}) {
  const pyDeps = probePyproject(text).dependencies || []
  const reqParsed = parseRequirements(opts.requirements)
  const fromPyproject = pyDeps.length > 0
  const deps = fromPyproject ? pyDeps : reqParsed.specs
  const source = fromPyproject ? 'pyproject.toml' : 'requirements.txt'

  const hw = opts.hardware || null        // 没检测就不判断（不推断）

  if (deps.length === 0) {
    // 标准清单读不出依赖，但仓库是 pip 安装包（有构建段或 setup.py / setup.cfg）：
    //   不硬挡。平台用自己的装法 uv pip install -e .，pip 自己读 setup.py 的
    //   install_requires，一行都不用平台解析。依赖数标 0，界面照「装包本体」走。
    if (isPipInstallable(text, opts)) {
      return {
        ok: true,
        dep_source: 'package',
        dep_count: 0,
        deps: {
          total: 0,
          normal: { count: 0, packages: [], action: 'sync' },
          torch: { count: 0, packages: [], action: 'choose-backend' },
        },
        hardware: hw ? {
          cpu: hw.cpu || null,
          memory: hw.memory || null,
          gpus: hw.gpus || [],
          recommended: hw.recommended, reason: hw.reason, reasonZh: hw.reasonZh,
          confidence: hw.confidence, caveat: hw.caveat, caveatZh: hw.caveatZh,
          options: hw.options,
        } : null,
        verdict: 'unknown',
        note: 'The dependency list is not readable from pyproject.toml or '
          + 'requirements.txt, but this repository is a pip-installable package. '
          + 'The platform installs it with `uv pip install -e .`; pip resolves '
          + 'the dependencies from the package build configuration itself '
          + '(setup.py / setup.cfg), which the platform does not parse.',
        noteZh: 'pyproject.toml 或 requirements.txt 里读不出依赖列表，'
          + '但这个仓库是可 pip 安装的包。平台用自己的装法 uv pip install -e . '
          + '安装，依赖由 pip 从包自身的构建配置（setup.py / setup.cfg）解析，'
          + '平台不解析 setup.py。',
      }
    }
    // 两份清单都没有才说「读不到」，且只说读不到，不提换仓库。
    const hadReq = typeof opts.requirements === 'string' && opts.requirements
    return {
      ok: false,
      code: 'NO_DEPENDENCIES',
      error: (hadReq
        ? 'The upstream requirements.txt has no readable dependency line '
          + '(every line may be an option, a direct link, or a continuation).\n'
        : 'This repository has neither pyproject.toml with a dependency list '
          + 'nor a readable requirements.txt, so the dependency list cannot be read.\n')
        + 'It may live in uv.lock, a subdirectory, or a file named differently; '
        + 'follow the upstream instructions to install.',
      errorZh: (hadReq
        ? '上游的 requirements.txt 里没有读到依赖行'
          + '（每一行都是选项、直连来源或续行）。\n'
        : '这个仓库既没有带依赖列表的 pyproject.toml，也没有能读的 '
          + 'requirements.txt，读不到依赖列表。\n')
        + '它可能放在 uv.lock、子目录里，或换了别的文件名；请按上游说明自行安装。',
      dep_source: null,
    }
  }

  // 拆包：只有 torch 系需要单独处理
  const { splitTorchPackages } = require('./hardware')
  const { torchish, rest } = splitTorchPackages(deps)

  // 环境标记：requirements 路线在 parseRequirements 里与 specs 对齐存进 markers；
  //   pyproject 路线的 marker 仍在 spec 文本里。两处都归一到「包名 → marker」。
  const markerByName = new Map()
  if (!fromPyproject && Array.isArray(reqParsed.markers)) {
    reqParsed.specs.forEach((s, i) => {
      const n = String(s).split(/[<>=!~\[]/)[0].trim().toLowerCase().replace(/[-_.]+/g, '-')
      if (n) markerByName.set(n, reqParsed.markers[i] || '')
    })
  }

  // torch 系：每一个都判一次绿/黄/白（不只判一个就代表全部）
  const { markerAllowsPlatform } = require('./installChoices')
  // 平台名句式固定：一个直接写；两个「A或B」；三个「A，B或C」。
  //   中英文各自同一规则，blocked / allowed 共用这一句，只差结尾那半句。
  const joinPlatforms = (list) => {
    if (list.length <= 1) return list.join('')
    if (list.length === 2) return `${list[0]}或${list[1]}`
    return `${list.slice(0, -1).join('，')}或${list[list.length - 1]}`
  }
  const joinPlatformsEn = (list) => {
    if (list.length <= 1) return list.join('')
    if (list.length === 2) return `${list[0]} or ${list[1]}`
    return `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}`
  }
  // 平台名按上游声明的顺序取（不去重重排）：声明多少个都能依次表达清楚。
  //   current 标记本机那个，界面要突出时用加粗，不改顺序。
  const platformNamesOf = (marker) => {
    const out = []
    const grab = (re) => {
      let m
      while ((m = re.exec(String(marker || '')))) out.push(m[1])
    }
    grab(/sys_platform\s*==\s*['"]([^'"]+)['"]/g)
    grab(/platform_system\s*==\s*['"]([^'"]+)['"]/g)
    const seen = new Set()
    const names = []
    for (const n of out) {
      const k = String(n).toLowerCase()
      if (seen.has(k)) continue
      seen.add(k)
      names.push({ name: n, current: (hw && hw.os) ? k === String(hw.os).toLowerCase() : false })
    }
    return names
  }
  const platformSentence = (marker) => {
    const names = platformNamesOf(marker)
    const text = names.map((x) => x.name)
    return {
      zh: `上游声明适用于${joinPlatforms(text)}平台`,
      en: `Declared for ${joinPlatformsEn(text)}`,
      names,
    }
  }
  const torchGroup = torchish.map((spec) => {
    const name = spec.split(/[<>=!~\[]/)[0].trim().toLowerCase()
    const isMain = name === 'torch'
    // 平台适用性：上游用 sys_platform / platform_system 声明「只在某平台装」时，
    //   本机能不能装是快照里取 os 就能算出的事实，不该回「无法判断」。
    const semi = spec.indexOf(';')
    const marker = semi >= 0
      ? spec.slice(semi + 1).trim()
      : (markerByName.get(name.replace(/[-_.]+/g, '-')) || '')
    const platformAllowed = markerAllowsPlatform(marker, hw && hw.os)
    const sentence = marker ? platformSentence(marker) : null
    const platform = marker
      ? (platformAllowed
        ? {
            allowed: true, marker, names: sentence.names,
            why: `${sentence.en}.`,
            whyZh: `${sentence.zh}。`,
          }
        : {
            allowed: false, marker, names: sentence.names,
            why: `${sentence.en}; not recommended on this machine.`,
            whyZh: `${sentence.zh}，不推荐安装。`,
          })
      : null
    // 上游没有写版本，也没有写 +cuXXX 这类后缀：这一行的问题不是「后端不明」，
    //   而是「uv 会装成什么」。写清后者才有用，让人自己确认等于没说。
    //   这也是这一格该给的答案：requirements 路线没有 lock，说「lock 里没写」是假话。
    const unpinned = !/[<>=!~]/.test(spec) && !/\+\w/.test(spec)
    // 只对 torch 本体做后端判断；torchvision/torchaudio 是跟着 torch 走的
    const j = isMain && hw
      ? require('./hardware').judgeTorchSpec(spec, hw.recommended)
      : null
    const platformBlocked = platform && !platform.allowed
    // 平台适用、但没有后端结论（onnxruntime 这类不跟随 torch 的包）：
    //   说出平台事实，不拿「后端」去问一个没有后端概念的包。
    const platformOkNoBackend = platform && platform.allowed && !j
    return {
      spec, name,
      isMain,
      verdict: platformBlocked ? 'mismatch' : (j ? j.verdict : 'unknown'),
      platform,
      platformBlocked,
      why: platformBlocked ? platform.why
        : (platformOkNoBackend ? platform.why
          : (unpinned
            ? (isMain
                ? 'The upstream pins no version, so uv installs what PyPI publishes: '
                  + 'a CPU build on Windows and macOS, a CUDA build on Linux. '
                  + 'Pick a backend above to install a GPU build instead.'
                : 'It follows torch, and the upstream pins neither — uv decides both.')
            : (j ? j.why
              : (isMain ? 'This machine was not detected — cannot tell whether this package will work.'
                : 'Upstream declares no backend for this package — the platform does not guess.')))),
      whyZh: platformBlocked ? platform.whyZh
        : (platformOkNoBackend ? platform.whyZh
          : (unpinned
            ? (isMain
                ? '上游没有写版本，uv 会装 PyPI 上的默认发行版：'
                  + 'Windows 与 macOS 上是 CPU 版，Linux 上是 CUDA 版。'
                  + '要装 GPU 版，请在上方选择后端。'
                : '它跟随 torch，而上游两个都没有写版本，由 uv 一并解析。')
            : (j ? j.whyZh
              : (isMain ? '未检测本机，无法判断该包能否使用'
                : '上游没有声明这个包的后端，平台不猜。')))),
    }
  })

  // 整体结论 = torch 本体那一行的判定
  const mainRow = torchGroup.find((r) => r.isMain) || null
  const overall = mainRow ? mainRow.verdict : (hw ? 'unknown' : 'unknown')

  // 本机不装的包：平台条件不成立（sys_platform / platform_system 与快照不符）。
  //   uv 按 marker 本来也不会装它们，这里点名是为了让界面直接把它们放进「不安装」，
  //   使用者看得见，不用自己去读那行条件。
  const skippedKey = (s) => String(s).split(/[<>=!~\[]/)[0].trim().toLowerCase().replace(/[-_.]+/g, '-')
  const platformSkipped = []
  for (const p of torchGroup) {
    if (p.platformBlocked) platformSkipped.push(skippedKey(p.spec))
  }
  for (const s of rest) {
    const semi = String(s).indexOf(';')
    const marker = semi >= 0 ? String(s).slice(semi + 1).trim() : (markerByName.get(skippedKey(s)) || '')
    if (!markerAllowsPlatform(marker, hw && hw.os)) platformSkipped.push(skippedKey(s))
  }

  return {
    ok: true,
    platformSkipped: [...new Set(platformSkipped)],
    // 这次依赖是从哪个文件读出来的：界面与维护者都要知道，
    //   不然「怎么读到的」这件事就只能靠推断。
    dep_source: source,
    dep_count: deps.length,
    deps: {
      total: deps.length,
      // 除 torch 外的依赖直接同步即可，只有 torch 要先选定后端。
      normal: { count: rest.length, packages: rest, action: 'sync' },
      torch: { count: torchGroup.length, packages: torchGroup, action: 'choose-backend' },
    },
    hardware: hw ? {
      os: hw.os || null,
      arch: hw.arch || null,
      python: hw.python || null,
      cpu: hw.cpu || null,
      memory: hw.memory || null,
      gpus: hw.gpus || [],
      recommended: hw.recommended, reason: hw.reason, reasonZh: hw.reasonZh,
      confidence: hw.confidence, caveat: hw.caveat, caveatZh: hw.caveatZh,
      options: hw.options,
    } : null,
    verdict: overall,
  }
}

module.exports = {
  probePyproject, probeProject, detectDependencyFile, planDependencies,
  parseRequirements, parseSetupPyName, recognizeLicenseText, isPipInstallable,
}