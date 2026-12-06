// 「引擎配置」那一段的清单与纯函数（OptionalConfig.jsx 渲染；文件名不叫 optionalConfig.js，大小写不敏感的文件系统上会和组件撞名，可单独测）。
//
// 每一项缺着时平台都有答案（两侧兜底，见 lib/engines/profile.js 的 DEFAULTS）。
// 写了数就必须写出处（平台 checkMeasuredSources 的规矩）：添加时出处先记 estimated。
// 第 5 步试运行不改这里：量到的两项超时只存在本机（lib/engines/localTimings.js），
// 名片里写的值原样留着，平台在本机上按本机的值用。

// 不填时平台的答案。数值与 lib/engines/profile.js 的 DEFAULTS 一致（有守卫测试钉住）。
export const PLATFORM_DEFAULTS = Object.freeze({
  timeout_ms: 300000,
  max_chars: 50,
  ready_timeout_ms: 240000,
})

// 平台通用宿主的启动脚本（与 lib/engines/profile.js 的 isSharedHost 同一判据）。
export const SHARED_HOST_RE = /(^|[\\/])lib[\\/]engines[\\/]host\.py$/

// 启动两件套的惯例值：环境目录与第 2 步建环境的推导同款，启动脚本是平台通用宿主。
export function launchConventions (id) {
  return {
    python: `engines/${id}/.venv`,
    entry: '../../lib/engines/host.py',
  }
}

// 给名片的 runtime 打补丁：空串与 undefined 视为删除，删光了整段去掉。纯函数，基于传入的最新名片。
export function withRuntimePatch (manifest, patch) {
  const cur = manifest || {}
  const next = { ...(cur.runtime || {}), ...patch }
  for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === '') delete next[k]
  const out = { ...cur, runtime: Object.keys(next).length ? next : undefined }
  if (out.runtime === undefined) delete out.runtime
  return out
}

// 引擎目录与启动脚本两格都没写 ⇒ 填惯例值；写过任何一格 ⇒ 原样返回同一个对象（不触发重渲染）。
export function withLaunchConventions (manifest, conv) {
  const rt = (manifest && manifest.runtime) || {}
  if (!conv || rt.python !== undefined || rt.entry !== undefined) return manifest
  return withRuntimePatch(manifest, { python: conv.python, entry: conv.entry })
}

export function get (obj, keyPath) {
  return keyPath.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)
}

// path 名片键路径；kind 控件；source 出处键（写了数就得写）；fallback 不填时平台怎么办。
export const OPTIONAL_KEYS = [
  { path: 'max_chars', kind: 'number', source: 'max_chars_source',
    en: 'Longest text per request', zh: '单次请求最长字符数',
    fallbackEn: `default ${PLATFORM_DEFAULTS.max_chars}`, fallbackZh: `默认 ${PLATFORM_DEFAULTS.max_chars}` },
  { path: 'timeout_ms', kind: 'number', source: 'timeout_ms_source',
    en: 'Request timeout (ms)', zh: '单次请求超时（毫秒）',
    fallbackEn: `default ${PLATFORM_DEFAULTS.timeout_ms}`, fallbackZh: `默认 ${PLATFORM_DEFAULTS.timeout_ms}` },
  { path: 'runtime.ready_timeout_ms', kind: 'number', source: 'runtime.ready_timeout_ms_source',
    en: 'Ready timeout (ms)', zh: '就绪等待（毫秒）',
    fallbackEn: `default ${PLATFORM_DEFAULTS.ready_timeout_ms}`, fallbackZh: `默认 ${PLATFORM_DEFAULTS.ready_timeout_ms}` },
  { path: 'runtime.ready_endpoint', kind: 'text',
    en: 'Ready endpoint', zh: '就绪端点',
    fallbackEn: '/health with the shared host', fallbackZh: '通用宿主默认 /health' },
  { path: 'capabilities.requires_reference_audio', kind: 'bool',
    en: 'Needs reference audio', zh: '是否需要参考音频',
    fallbackEn: 'follows the binding', fallbackZh: '按绑定推导',
    // 不预填：只有找到承载 ref_audio 的参数才需要参考音频，答案在 call.bind 里（profile.js 按它推导）。
    hintEn: 'Left unset, the platform follows call.bind: a bound ref_audio slot means the engine takes reference audio.',
    hintZh: '不写时平台看 call.bind：绑了参考音频槽位就要参考音频，没绑就不要。',
    ctrlTitleEn: 'Only written when you set it here.',
    ctrlTitleZh: '只有在这里改了才会写进文件。' },
  { path: 'capabilities.reference_clip_seconds', kind: 'range',
    en: 'Reference audio duration (s)', zh: '参考音频时长（秒）',
    fallbackEn: 'no limit', fallbackZh: '不限制',
    hintEn: 'blank means no limit', hintZh: '留空默认无限制',
    // 这一项的提示说明「为什么值得填」：不填时平台不拦，填了才拦。
    noteEn: 'A longer reference recording means slower feature extraction, higher memory usage, and a longer wait for the first audio byte.',
    noteZh: '参考音频越长，特征提取越慢，内存占用越高，首字节延迟也越高。' },
  // call.returns 不在这里：它和输出槽位（output_path 该不该填）是同一件事的两面，
  //   摆在必填区的槽位旁边（RequiredFields.jsx），四档 file / dir / bytes / generator 一处说完。
  //   两处各列一份选项时已经分叉过一次：那边缺 bytes / generator，这边缺 dir。
  { path: 'call.generator_sample_rate', kind: 'number', when: (m) => get(m, 'call.returns') === 'generator',
    en: 'Generator sample rate (Hz)', zh: '生成器采样率（Hz）',
    fallbackEn: 'read at run time from the chunks or the engine object', fallbackZh: '运行时从每块产出或引擎对象读取' },
  { path: 'runtime.args', kind: 'list',
    en: 'Extra start arguments', zh: '额外启动参数',
    fallbackEn: 'shared host: --profile-json / --host / --port', fallbackZh: '通用宿主默认 --profile-json / --host / --port' },
  // 不填时就是平台安装目录（即项目根）。只有引擎自己的资产按它目录解路径时才需要填 engines/<id>。
  // 证据：envCheck.js 的 checkEngineEnvShallow()、spawnEngine.js 的 spawnFromPlan()、launchPlan.js 的 buildLaunchPlan() 均以平台安装目录（项目根）作为默认 rootDir。
  { path: 'runtime.cwd', kind: 'text',
    en: 'Working directory', zh: '工作目录',
    fallbackEn: 'project root', fallbackZh: '项目根',
    hintEn: 'project root; absolute paths work', hintZh: '相对项目根，可填绝对路径',
  },
  { path: 'call.init_args', kind: 'json',
    en: 'Constructor arguments', zh: '构造参数',
    fallbackEn: 'none', fallbackZh: '无',
    hintEn: 'only when the engine class needs it', hintZh: '仅当引擎类构造函数需要时填写',
  },
  // 通用宿主的高级调用声明：生成页不出现，只在引擎的调用形态特殊时才需要。
  //   这些键与 call.init_args 同属「怎么把请求交给上游」，不是平台自己的开关。
  { path: 'call.pack_kwargs_as', kind: 'text',
    en: 'Pack arguments into', zh: '参数打包为',
    fallbackEn: 'send by parameter name', fallbackZh: '按参数名逐个发送',
    hintEn: 'For a method that takes one dict instead of named parameters: every argument is packed under this name.',
    hintZh: '方法收一个字典而不是逐个命名参数时填写：所有参数都装进这个名字下。',
  },
  { path: 'call.generator_item', kind: 'text',
    en: 'Generator chunk shape', zh: '生成器每块形状',
    fallbackEn: 'dict', fallbackZh: 'dict',
    hintEn: 'dict or tuple_sr_audio; only used when the return mode is generator.',
    hintZh: 'dict 或 tuple_sr_audio；只在返回方式为 generator 时使用。',
  },
  { path: 'call.preimport_env', kind: 'json',
    en: 'Environment before import', zh: '导入前环境变量',
    fallbackEn: 'none', fallbackZh: '无',
    hintEn: 'Set before the engine modules are imported; for settings that must exist at import time.',
    hintZh: '在引擎模块导入前设置；用于必须在导入时就存在的配置。',
  },
  { path: 'call.preimport_modules', kind: 'list',
    en: 'Modules imported first', zh: '优先导入的模块',
    fallbackEn: 'none', fallbackZh: '无',
    hintEn: 'Imported in order before the engine class loads; used to fix import order.',
    hintZh: '在引擎类加载前按顺序导入；用于固定导入顺序。',
  },
  { path: 'call.append_sys_path', kind: 'list',
    en: 'Extra sys.path entries', zh: '额外 sys.path 目录',
    fallbackEn: 'none', fallbackZh: '无',
    hintEn: 'Appended to sys.path before import; relative paths resolve against the project root.',
    hintZh: '导入前追加到 sys.path；相对路径以项目根为准。',
  },
  { path: 'call.param_aliases', kind: 'json',
    en: 'Parameter aliases', zh: '参数别名',
    fallbackEn: 'none', fallbackZh: '无',
    hintEn: 'Maps a platform parameter name to the name the upstream method actually accepts.',
    hintZh: '把平台的参数名映射到上游方法实际接受的参数名。',
  },
  { path: 'call.hooks', kind: 'json',
    en: 'Call hooks', zh: '调用钩子',
    fallbackEn: 'none', fallbackZh: '无',
    hintEn: 'before_call / after_call code that adjusts the arguments or the result for this engine.',
    hintZh: 'before_call / after_call 代码，用于在调用前后调整参数或结果。',
  },
  { path: 'call.init_chain', kind: 'json',
    en: 'Constructor chain', zh: '构造链',
    fallbackEn: 'none', fallbackZh: '无',
    hintEn: 'Builds intermediate objects before the final constructor; each step can set attributes on the object it built.',
    hintZh: '在最终构造之前先构造中间对象；每一步可以设置该对象的属性。',
  },
  { path: 'call.weight_setters', kind: 'json',
    en: 'Weight setters', zh: '权重热切换',
    fallbackEn: 'none', fallbackZh: '无',
    hintEn: 'Maps a call parameter to the upstream method that switches a model at run time.',
    hintZh: '把调用参数接到上游的换模型方法上。',
  },
]

export const SOURCES = ['estimated', 'measured', 'upstream']

// 按键路径写一个值；undefined = 删掉这个键，删空的段一并删掉。原对象不动。
export function setPath (obj, keyPath, value) {
  const keys = keyPath.split('.')
  const root = { ...(obj || {}) }
  let cur = root
  const chain = [root]
  for (let i = 0; i < keys.length - 1; i++) {
    cur[keys[i]] = { ...(cur[keys[i]] || {}) }
    cur = cur[keys[i]]
    chain.push(cur)
  }
  const last = keys[keys.length - 1]
  if (value === undefined) delete cur[last]
  else cur[last] = value
  for (let i = keys.length - 2; i >= 0; i--) {
    const parent = chain[i]
    if (parent[keys[i]] && Object.keys(parent[keys[i]]).length === 0) delete parent[keys[i]]
  }
  return root
}

// 这一项该不该显示成一行：写了值就显示；
// 就绪端点在启动脚本不是通用宿主时平台答不出，生成器采样率在生成器形态下必填，这两种也显示。
export function rowVisible (m, item) {
  if (item.when && !item.when(m)) return false
  if (get(m, item.path) !== undefined) return true
  if (item.path === 'runtime.ready_endpoint') {
    const entry = get(m, 'runtime.entry')
    return !!entry && !SHARED_HOST_RE.test(entry)
  }
  if (item.path === 'call.generator_sample_rate') return true
  return false
}

// 添加一项时写进名片的起始值。
function initialValue (item) {
  if (item.kind === 'number') {
    const k = item.path.split('.').pop()
    return PLATFORM_DEFAULTS[k] !== undefined ? PLATFORM_DEFAULTS[k] : 24000
  }
  if (item.kind === 'bool') return true
  // 时长区间默认不限制：这一项缺着时平台不检查，填了才拦。
  // 起点值不许写死某台引擎的范围（某台引擎的区间是它自己的约束，不是通用默认）。
  if (item.kind === 'range') return null
  if (item.kind === 'select') return item.options[0]
  if (item.kind === 'list') return []
  if (item.kind === 'json') return {}
  if (item.path === 'runtime.ready_endpoint') return '/health'
  return ''
}

export function addItem (m, item) {
  let next = setPath(m, item.path, initialValue(item))
  if (item.source && get(next, item.source) === undefined) next = setPath(next, item.source, 'estimated')
  return next
}

export function removeItem (m, item) {
  let next = setPath(m, item.path, undefined)
  if (item.source) next = setPath(next, item.source, undefined)
  return next
}

// 平台替名片答了的那几项（lib/engines/profile.js 产出的 profile.defaulted），
//   且表单里此刻也没写：界面给它们挂「默认」。defaulted 是盘上这张名片的读数，
//   表单里已经写了值的以表单为准，不再算平台兜底。
export function platformDefaultedRows (m, defaulted) {
  const set = new Set(Array.isArray(defaulted) ? defaulted : [])
  return OPTIONAL_KEYS.filter((it) => set.has(it.path) && get(m, it.path) === undefined)
}

// 本机上第 5 步试运行量过的那几项（profile.value_sources 里记成 local 的）：
//   不在名片里、不算平台兜底，界面单独挂「本机测得」，并说明它在本机优先于名片。
//   表单里写没写都列出来：名片写了也照样被本机的值盖过，要让人看见。
export function localMeasuredRows (sources) {
  const src = sources && typeof sources === 'object' ? sources : {}
  return OPTIONAL_KEYS.filter((it) => src[it.path] === 'local')
}
