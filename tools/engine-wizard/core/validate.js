'use strict'
const path = require('path')
const { SECTIONS_BY_KEY, PARAM_FIELDS_BY_KEY, DANGER } = require('./fieldmeta')

// 平台的派生器（导出的、稳定的）。它是「一份 parameters[] → 5 份视图」那一步的权威。
const { deriveParameterViews } = require(
  path.resolve(__dirname, '..', '..', '..', 'lib', 'engines', 'parameterDeclaration.js')
)
// v0.1.1：校验器收裸名片，三节或扁平都可能是输入，先投影成扁平再校验。
const { fromV011 } = require(
  path.resolve(__dirname, '..', '..', '..', 'lib', 'engines', 'contract.js')
)

// 平台的字段判据原语：required / requiredBool / positiveInt / parseClipSeconds。
// 「这个键缺了算不算缺」不重写在这里，直接问平台自己：
// 三个函数判「缺」的方式各不相同（空串算不算缺、null 算不算缺），
// 抄一遍就会漂。
const platform = require(
  path.resolve(__dirname, '..', '..', '..', 'lib', 'engines', 'profile', 'fields.js')
)

// 平台的解析器。路径从向导自己的位置算回去：向导是独立工具，
// 不假定自己被放在哪（可以被拷走单独用）。
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..')
let _profile = null
function platformProfile () {
  if (!_profile) _profile = require(path.join(REPO_ROOT, 'lib', 'engines', 'profile.js'))
  return _profile
}
let _hostProfile = null
function hostProfile () {
  if (!_hostProfile) _hostProfile = require(path.join(REPO_ROOT, 'lib', 'engines', 'hostProfile.js'))
  return _hostProfile
}
let _registry = null
function registry () {
  if (!_registry) {
    _registry = require(path.join(REPO_ROOT, 'lib', 'engines', 'registry.js'))
  }
  return _registry
}

function locate (keyPath, manifest) {
  // key 形如 'parameters[3].phase' / 'runtime.python' / 'manifest.json 里…'
  if (typeof keyPath !== 'string') return null
  const m = keyPath.match(/^(\w+)(?:\[(\d+)\])?\.?(\w+)?$/)
  if (!m) return { section: null, field: keyPath }
  const [, section, index, field] = m
  const meta = SECTIONS_BY_KEY[section]
  return {
    section,
    field: field || section,
    index: index === undefined ? null : Number(index),
    sectionMeta: meta || null,
    danger: meta ? meta.danger : DANGER.BLOCK,
  }
}

function diagnose (rawManifest) {
  // v0.1.1：三节名片先投影成扁平视图，下面所有字段检查都认这一份。
  // 从向导内存送来的扁平对象经 fromV011 幂等返回，行为不变。
  const manifest = fromV011(rawManifest)
  const out = []
  const push = (level, code, message, where) => out.push({ level, code, message, ...where })

  // ---- 1. 交给平台的派生链（它抛 = 硬错）----------------------------
  try {
    resolveFromObject(manifest)
  } catch (e) {
    const at = locate(e.key, manifest)
    push('error', e.code || 'ENGINE_MANIFEST_INVALID',
      e.message, at || {})
    // 派生失败就别往下检了：后面的结论会建立在错的前提上
    return out
  }

  // ---- 2. 平台不拦、但会「设了没效果」的那一类 ------------------------

  // ---- 2a. 模型来源：平台读名片时会拒收的那几条，提前在这里报 --------
  //   命令没有落点、缺的文件写了绝对路径、占位符拼错，这些都只在
  //   resolveEngineProfile 里抛。少了这一步，界面显示「平台校验通过」，
  //   而落盘后平台拒收这台引擎，报错指向一个刚编辑过的 JSON 键。
  try {
    platformProfile().parseModels(manifest)
  } catch (e) {
    const at = locate(e.key, manifest)
    push('error', e.code || 'ENGINE_MANIFEST_INVALID',
      e.message, at || { section: 'models', field: 'models', sectionMeta: null, danger: DANGER.BLOCK })
  }

  // ---- 2b. 权重位：形态与参数名同样只在平台解析时校验 ------------------
  //   kind 写了不认识的值、applies_at 与 param 互相矛盾、param 不在 param_keys 里，
  //   这三类平台都会当场拒收；界面提前报，别让人落盘后才发现。
  try {
    const { normalizeWeightSlots } = require(path.join(REPO_ROOT, 'lib', 'assets', 'modelLayout.js'))
    const { checkSlotSwitching, checkSlotParams } = require(path.join(REPO_ROOT, 'lib', 'engines', 'profile', 'maps.js'))
    const { resolveBaseUrl, inferTransport } = require(path.join(REPO_ROOT, 'lib', 'engines', 'profile.js'))
    const slots = normalizeWeightSlots(manifest.weights)
    // 声明了 switch 的位还要判「这台引擎有没有地址可发」，判据必须与平台解析时同一份：
    // 地址由名片的 default_base_url / base_url_env 解析，transport 由 runtime 推。
    // 少传这两个参数，base_url 会是 undefined，于是每张声明了 switch 的名片都被判成
    // 「没有监听地址」，而平台那边读得进去：校验层比平台更严，界面拦住一张本来能用的名片。
    const baseInfo = resolveBaseUrl(manifest, process.env)
    checkSlotSwitching(manifest, slots, inferTransport(manifest, baseInfo), baseInfo.base_url)
    checkSlotParams(manifest, slots)
  } catch (e) {
    const at = locate(e.key, manifest)
    push('error', e.code || 'ENGINE_MANIFEST_INVALID',
      e.message, at || { section: 'weights', field: 'weights', sectionMeta: SECTIONS_BY_KEY.weights || null, danger: DANGER.BLOCK })
  }

  const ps = Array.isArray(manifest.parameters) ? manifest.parameters : []
  ps.forEach((p, i) => {
    if (!p || typeof p !== 'object') return
    const meta = PARAM_FIELDS_BY_KEY[p.name] ? PARAM_FIELDS_BY_KEY[p.name] : null
    const where = { section: 'parameters', field: p.name, index: i,
      sectionMeta: meta || null, danger: DANGER.SILENT }

    if (p.phase === undefined) {
      push('info', 'PHASE_DEFAULTED',
        `参数「${p.name}」没写 phase，默认按 call（每次调用）处理。`, where)
    }
    if (p.tier === undefined) {
      push('info', 'TIER_DEFAULTED',
        `参数「${p.name}」未声明 tier，默认归入 advanced（进阶档），常用档仅显示常用项。`, where)
    }
    if (p.label === undefined) {
      push('warn', 'LABEL_MISSING',
        `参数「${p.name}」没有 label，界面上会显示英文参数名。`, where)
    }
  })

  // weights[].applies_at：填错不报错，但模型换了声音不变
  const ws = Array.isArray(manifest.weights) ? manifest.weights : []
  ws.forEach((w, i) => {
    if (!w || typeof w !== 'object') return
    const where = { section: 'weights', field: w.id || `第${i + 1}个`,
      index: i, sectionMeta: SECTIONS_BY_KEY.weights, danger: DANGER.SILENT }
    if (w.applies_at === undefined) {
      push('warn', 'WEIGHT_APPLIES_AT_MISSING',
        `模型位「${w.id || i + 1}」没写 applies_at，运行中换不了权重（下拉照列，但选择不会发出去）。`, where)
    }
  })

  // ---- 3. 顶层结构：id 是结构性的（目录名即 id，缺了无从注册）；
  //   label / runtime 降为提示：label 缺了界面退回 id，runtime 的环境路径按约定
  //   （engines/<id>/.venv）推导，子项的物理缺口在 3b 里各自判。
  if (manifest.id === undefined) {
    push('error', 'ENGINE_MANIFEST_INCOMPLETE',
      `少了顶层必填项「id」。`, {
      section: 'id', field: 'id', sectionMeta: SECTIONS_BY_KEY.id || null,
      danger: DANGER.BLOCK,
    })
  }
  for (const key of ['label', 'runtime']) {
    if (manifest[key] === undefined) {
      push('warn', 'TOP_LEVEL_MISSING',
        key === 'label'
          ? '没有顶层 label：界面上会显示 id 代替。'
          : '没有顶层 runtime：环境路径按约定 engines/<id>/.venv 推导，需要时再补。',
        { section: key, field: key, sectionMeta: SECTIONS_BY_KEY[key] || null,
          danger: DANGER.SILENT })
    }
  }

  // ---- 3b. 必填项（缺一个就拼不出一次尝试）---------------------------
  //
  // 报 error 的只有：call.bind.output_path（call.returns 是 file 时）、runtime.entry，
  //   以及启动脚本不是通用宿主时的 runtime.ready_endpoint。
  // 参考音频槽位、runtime.python、模型权重的交付缺了只给提示：拼得出一次尝试，第 5 步真跑如实暴露。
  // 其余各项缺了平台推断或用保守默认，这里不报缺；写了值才校验值本身。
  //
  // 判据不重写：缺不缺、值成不成立，直接调平台自己的 required / positiveInt / parseClipSeconds。
  const rt = manifest.runtime || {}
  const callObj = (manifest.call && typeof manifest.call === 'object') ? manifest.call : {}
  const bindObj = callObj.bind || {}
  // argv 里的槽位占位符：位置参数没有开关名，去处只能写在 argv 里（{text} 这种）。
  //   写了也算声明过这一项，必填区那两格随之不再要求 bind。
  const argvSlots = new Set()
  for (const word of (Array.isArray(callObj.argv) ? callObj.argv : [])) {
    for (const m of String(word).matchAll(/\{(text|ref_audio|ref_text|output_path)\}/g)) argvSlots.add(m[1])
  }
  const returns = callObj.returns || 'file'
  const isSharedHost = platformProfile().isSharedHost
  // 三个输入槽位是通用宿主读的（lib/engines/hostProfile.js）。引擎自带服务脚本、
  // 又没写 call 段的（老引擎自己起 HTTP），平台不经宿主调它，槽位无处可去，不要求。
  const needsBind = !!manifest.call || (!!rt.entry && isSharedHost(rt.entry))
  const REQUIRED_KEYS = [
    // text 不在必填里：有的引擎不读正文（vc 这类转换已有音频的方法），
    //   它也没有对应的 capability 开关能表达「不需要文本」。
    // ref_audio 降为提示（见下方 REF_AUDIO_UNBOUND）：合成时如实报，不拦。
    { path: 'call.bind.output_path', v: bindObj.output_path, section: 'call',
      when: needsBind && returns === 'file' && !argvSlots.has('output_path') },
    { path: 'runtime.entry', v: rt.entry, section: 'runtime' },
    // 启动脚本不是平台通用宿主 ⇒ 平台不知道就绪端点，照旧必填。
    { path: 'runtime.ready_endpoint', v: rt.ready_endpoint, section: 'runtime',
      when: !!rt.entry && !isSharedHost(rt.entry) },
  ]
  // ref_audio：显式写了 true 而没绑槽位 ⇒ 降为提示。合成时平台会在响应的
  //   platform_warnings 里说「本次未携带参考音频」，引擎输出照常透传。
  //   没写 = 按绑定推导（profile.js）：没绑就是不要参考音频，不提示。
  if (needsBind && (manifest.capabilities || {}).requires_reference_audio === true &&
      !argvSlots.has('ref_audio') && !bindObj.ref_audio) {
    push('warn', 'REF_AUDIO_UNBOUND',
      '引擎声明了需要参考音频，但没有绑定槽位：合成时将不带参考音频（音色可能不对），'
        + '引擎输出会照常透传。',
      { section: 'call', field: 'call.bind.ref_audio',
        sectionMeta: SECTIONS_BY_KEY.call || null, danger: DANGER.SILENT })
  }
  // runtime.python：按约定 engines/<id>/.venv 推导，缺了不再是拦下理由。
  if (!rt.python) {
    push('warn', 'RUNTIME_PYTHON_CONVENTION',
      '没有 runtime.python：平台按约定 engines/<id>/.venv 推导；'
        + '推导不出时引擎无法启动。',
      { section: 'runtime', field: 'runtime.python',
        sectionMeta: SECTIONS_BY_KEY.runtime || null, danger: DANGER.SILENT })
  }
  for (const slot of argvSlots) {
    if (!String(bindObj[slot] || '').trim()) continue
    push('error', 'CALL_SLOT_DECLARED_TWICE',
      `「call.bind.${slot}」与「call.argv」里的 {${slot}} 同时声明了同一个槽位，宿主会拒。二者只留一个。`,
      { section: 'call', field: `call.bind.${slot}`,
        sectionMeta: SECTIONS_BY_KEY.call || null, danger: DANGER.BLOCK })
  }
  for (const req of REQUIRED_KEYS) {
    if (req.when === false) continue
    try {
      platform.required({ id: manifest.id }, req.path, req.v, '')
    } catch (e) {
      push('error', e.code || 'ENGINE_MANIFEST_INCOMPLETE',
        `少了必填项「${req.path}」。`, {
          section: req.section, field: req.path, sectionMeta: SECTIONS_BY_KEY[req.section] || null,
          danger: DANGER.BLOCK,
        })
    }
  }

  // 模型权重：引擎得说清从哪个参数收权重（call.weights）。降为提示：
  //   命令里没有 {checkpoints} 时引擎从它自己的默认位置读权重，第 5 步真跑
  //   会如实暴露；这里只负责把这件事说在前面。
  if (needsBind) {
    // 落点来自第 3 步快照（不在名片里）：这里拿不到 appDir/id，就先不传 ⇒ 平台不知道落点时不拦。
    const wp = hostProfile().weightsProblem({ ...manifest, call: callObj })
    if (wp) {
      push('warn', 'WEIGHT_BINDING_MISSING',
        wp.field === 'call.weights'
          ? `「call.weights」的值不成立：${wp.why}。`
          : `引擎不知道从哪个参数读权重（${wp.why}）。合成时若命令里没有 {checkpoints}，引擎将从它自己的默认位置读权重。`,
        { section: 'call', field: wp.field, sectionMeta: SECTIONS_BY_KEY.call || null,
          danger: DANGER.SILENT })
    }
  }

  // 文本入口两种写法，且只能写一种：call.bind.text 是命令行开关，
  //   call.text_via="stdin" 是正文走子进程的标准输入。
  //   宿主见到两个都写、或 text_via 写了别的值，会在每次请求时抛错。
  //   那要跑到第 5 步才发现，这里提前拦。
  if (callObj.text_via !== undefined) {
    const where = { section: 'call', field: 'call.text_via',
      sectionMeta: SECTIONS_BY_KEY.call || null, danger: DANGER.BLOCK }
    if (callObj.text_via !== 'stdin') {
      push('error', 'CALL_TEXT_VIA_INVALID',
        `「call.text_via」只认 "stdin"，现在写的是 ${JSON.stringify(callObj.text_via)}。`, where)
    } else if (bindObj.text) {
      push('error', 'CALL_TEXT_VIA_CONFLICT',
        '「call.text_via」与「call.bind.text」同时声明了文本入口，宿主会拒。二者只留一个。', where)
    }
  }

  // 可选的数：写了才查值（正整数）。
  const caps = manifest.capabilities || {}
  const OPTIONAL_INTS = [
    ['runtime.ready_timeout_ms', rt.ready_timeout_ms, 'runtime'],
    ['timeout_ms', manifest.timeout_ms, 'timeout_ms'],
    ['max_chars', manifest.max_chars, 'max_chars'],
    ['capabilities.output_sample_rate', caps.output_sample_rate, 'capabilities'],
  ]
  for (const [keyPath, v, section] of OPTIONAL_INTS) {
    if (v === undefined || v === null) continue
    try {
      platform.positiveInt({ id: manifest.id }, keyPath, v)
    } catch (e) {
      push('error', e.code || 'ENGINE_MANIFEST_INVALID_VALUE',
        `「${keyPath}」的值不成立：${e.message}`, {
          section, field: keyPath, sectionMeta: SECTIONS_BY_KEY[section] || null, danger: DANGER.BLOCK,
        })
    }
  }
  if (caps.requires_reference_audio !== undefined && typeof caps.requires_reference_audio !== 'boolean') {
    push('error', 'ENGINE_MANIFEST_INVALID_VALUE',
      `「capabilities.requires_reference_audio」必须是 true 或 false，现在写的是 ${JSON.stringify(caps.requires_reference_audio)}。`, {
        section: 'capabilities', field: 'capabilities.requires_reference_audio',
        sectionMeta: SECTIONS_BY_KEY.capabilities || null, danger: DANGER.BLOCK,
      })
  }

  // reference_clip_seconds：缺 = 不限制（平台按 null 处理）；写了才查形状。
  if (caps.reference_clip_seconds !== undefined && caps.reference_clip_seconds !== null) {
    // 平台只收 null 或 [最短秒, 最长秒]（profile/fields.js 的 parseClipSeconds）。
    try {
      platform.parseClipSeconds({ id: manifest.id }, caps.reference_clip_seconds)
    } catch (e) {
      push('error', e.code || 'ENGINE_MANIFEST_INVALID_VALUE',
        `「capabilities.reference_clip_seconds」的值不成立：${e.message}`, {
        section: 'capabilities', field: 'capabilities.reference_clip_seconds',
        sectionMeta: SECTIONS_BY_KEY.capabilities || null, danger: DANGER.BLOCK,
      })
    }
  }

  // ---- 4. _source 硬规则（profile.js checkMeasuredSources，落盘前提前报）--
  const MEASURED_SOURCES = Object.freeze(['measured', 'upstream', 'estimated'])
  // [数据键, _source 键, 所在段, 段名]。前两个在顶层，第三个在 runtime 段内。
  const MEASURED_PAIRS = Object.freeze([
    ['max_chars', 'max_chars_source', manifest, 'manifest.json 顶层'],
    ['timeout_ms', 'timeout_ms_source', manifest, 'manifest.json 顶层'],
    ['ready_timeout_ms', 'ready_timeout_ms_source', manifest.runtime, 'runtime 段'],
  ])
  for (const [key, srcKey, obj, segment] of MEASURED_PAIRS) {
    // 这类数可以不写（留空合法），不校验；写了就必须同时写明出处
    if (!obj || !(key in obj)) continue
    const srcMeta = SECTIONS_BY_KEY[srcKey] || null
    const where = {
      section: srcKey, field: srcKey, sectionMeta: srcMeta, danger: DANGER.BLOCK,
    }
    if (!(srcKey in obj)) {
      push('error', 'ENGINE_MANIFEST_MISSING_SOURCE',
        `${segment}写了 ${key} 但没有 ${srcKey}：${key} 是跑过才知道的数，` +
        `写了就必须说明它怎么来的（${MEASURED_SOURCES.join(' / ')}），` +
        '否则半年后没人分得清这是量出来的还是拍出来的。' +
        '（如果还未测量，把这一行删掉即可，平台会用保守值。）', where)
    } else if (!MEASURED_SOURCES.includes(obj[srcKey])) {
      // 值非法也是硬错：不认识的出处值会被平台拒绝（不能默默当成量出来的数）
      push('error', 'ENGINE_MANIFEST_INVALID_VALUE',
        `${segment}的 ${srcKey} 写的是 ${JSON.stringify(obj[srcKey])}：` +
        `必须是 ${MEASURED_SOURCES.join(' / ')} 之一` +
        '（measured=本项目实测，upstream=上游文档写的，estimated=推算/经验拍）。' +
        '不认识的出处值不能默默当实测用：一个 estimated 被当成 measured 去信，' +
        '平台会提前放弃一个还在正常加载的引擎。', where)
    }
  }

  return out
}

function resolveFromObject (manifest) {
  const strip = (obj) => {
    const out = {}
    for (const [k, v] of Object.entries(obj)) {
      if (k.startsWith('_')) continue
      out[k] = v
    }
    return out
  }
  const stripped = strip(fromV011(manifest))
  const derived = deriveParameterViews(stripped)
  return derived
}

function summarize (diagnostics) {
  const errors = diagnostics.filter(d => d.level === 'error')
  const warns = diagnostics.filter(d => d.level === 'warn')
  const infos = diagnostics.filter(d => d.level === 'info')
  return {
    ok: errors.length === 0,
    errors: errors.length,
    warns: warns.length,
    infos: infos.length,
    headline: errors.length
      ? `${errors.length} 个错误，填不进去`
      : warns.length
        ? `平台校验过了，但有 ${warns.length} 处「填了可能没效果」`
        : infos.length
          ? `平台校验过了（${infos.length} 条提示）`
          : '平台校验通过（注意：这不代表能出声，也不代表映射是对的）',
  }
}

module.exports = { diagnose, summarize, locate, REPO_ROOT }