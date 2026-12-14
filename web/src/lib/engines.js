// 引擎列表、参数面板和状态徽章的前端数据层，界面内容全由 manifest.json 决定。
// 不写具体引擎名或参数名（有守卫测试）。纯函数，便于 `node --test` 在无 DOM 环境下测试。

// 必须带 .js 后缀：`node --test` 不能解析无后缀导入。
import { api } from './api.js'
import { defaultTargetLang, NO_SET_LANG } from './langOptions.js'
import { basename } from './pathText.js'

export const TIERS = ['common', 'advanced']

// 获取引擎列表。默认 probe=0，不逐台探活：探活要走网络，一台超时会拖住整个列表。
export function fetchEngines({ probe = false } = {}) {
  return api(`/api/engines?probe=${probe ? 1 : 0}`).then(r => {
    if (!r.ok) {
      return { ok: false, engines: [], errors: [], error: (r.data && r.data.error) || `HTTP ${r.status}` }
    }
    const d = r.data || {}
    return {
      ok: true,
      engines: Array.isArray(d.engines) ? d.engines : [],
      // 名片解析失败的引擎在 errors 里，界面必须显示，不能让它从列表中消失。
      errors: Array.isArray(d.errors) ? d.errors : [],
      notice: d.notice || null,
      error: null,
    }
  })
}

// 选择当前引擎：上次选的（仍存在时）→ 列表第一台 → null。不写死默认引擎 id。
export function pickEngine(engines, savedId) {
  const list = Array.isArray(engines) ? engines : []
  if (savedId) {
    const found = list.find(e => e && e.id === savedId)
    if (found) return found
  }
  return list.length ? list[0] : null
}

// 训练页仅在 supports_finetune === true 时显示，未加载时也隐藏。
export function showsTrainingTab(engine) {
  return !!(engine && engine.supports_finetune === true)
}

// 启动 / 停止只发请求并原样返回，不做可行性判断，也不吞掉错误。
export function startEngine (id, { weights, confirmed } = {}) {
  const body = {}
  if (weights) body.weights = weights
  // 后端用「有没有 confirmed 键」区分未表态和拒绝，所以只在显式传入时才带。
  if (confirmed !== undefined) body.confirmed = !!confirmed
  return api(`/api/engines/${encodeURIComponent(id)}/start`, { method: 'POST', body })
}

export function stopEngine (id) {
  return api(`/api/engines/${encodeURIComponent(id)}/stop`, { method: 'POST', body: {} })
}

// 名片 maps 是否映射了某个平台参数（文本、参考音频、语种等；引擎自有参数看 param_schema）。
// mapped_keys 缺失时返回 true：多显示一个控件无害，漏显示不易察觉。
export function hasMappedKey(engine, key) {
  if (!engine) return true
  const keys = engine.mapped_keys
  if (!Array.isArray(keys)) return true
  return keys.includes(key)
}

// 语言栏的取值范围：名片声明了就一律听名片的。
//   为什么这一只要单独有：界面原先只写死一串取值（all_zh / auto_zh_ja_yue / …），
//   那是其中一台引擎的私有写法。换一台把语种写成 zh / en / auto 的引擎，
//   下拉照样画、值照旧发出去，而引擎根本读不到那串。症状是「换了语种、声音没变、也不报错」。
//   ⇒ 下拉里能有什么，唯一来源是这台引擎自己声明的取值范围。
// 名片没声明取值范围时返回 null：调用方回落到平台那份表（GSV 现在就吃这条）。
// 把回落一起收掉是下一刀的事，那一刀要连 Fields / Compare / 自动语种判定一起动。
export function languageChoices (engine) {
  const choices = engine && engine.language && engine.language.choices
  return Array.isArray(choices) && choices.length ? choices : null
}

// 「不指定」由平台接在候选表里，位置紧跟 Auto。
//   为什么不等名片自己写：名片的取值范围说的是「这台引擎能吃哪几个语种写法」，
//   而这一档说的不是语种写法，是「语种那个键这次不发」。等每张名片抄一遍，
//   抄漏的那台就没有这一档，而界面上看不出差别。
//   为什么紧跟 Auto：这两项的区别只有「发不发那个键」一句话，隔开了就会被读成
//   两个相近的取值。名片那份表里往往第一个就是 Auto 那一档。
export function withNoSetChoice (choices) {
  const list = Array.isArray(choices) ? choices : []
  if (list.some((c) => c && c.value === NO_SET_LANG)) return list
  const item = { value: NO_SET_LANG, label: 'No Set' }
  const autoAt = list.findIndex((c) => c && String(c.value).startsWith('auto'))
  if (autoAt < 0) return [...list, item]
  return [...list.slice(0, autoAt + 1), item, ...list.slice(autoAt + 1)]
}

// 语言栏开不开：名片声明了语种落点才开。
// 后端已经把「language 段」和「老名片只有 maps.text_lang」合成同一个 language 交出来，
// 所以这里只判这一个键。language 这个键本身不在（后端比前端旧）时退回 mapped_keys，
// 免得一次前后端版本错位把语言栏整个吃掉：漏一个控件比多一个控件难发现。
export function hasLanguageBar (engine) {
  if (!engine) return true
  if (engine.language === undefined) return hasMappedKey(engine, 'text_lang')
  return !!engine.language
}

// 语种下拉的初值。原来的写法是「初值 = 微调源语言对应的选项」，那一句只在
// 取值范围就是那六个值的时候成立。名片声明了自己的取值范围之后，按音色推出来的那个值
// 可能根本不在范围里：画出来是一个选不中的空框，发出去是一个引擎不认的串，两处都不报错。
// 所以顺序是：音色推出来的值（在范围里才算）→ 名片声明的默认值 → 名片声明的第一个取值。
// 名片没声明取值范围时原样退回音色推的值，行为与这一格出现之前一致。
// 初值也不许自己走到「不指定」那一档：那一档说的是「这个键这次不发」，是要用户自己说出口
// 的决定，不是能替用户选好的默认值。落点漏发一次是不出声，而初值挑中它等于每次进这一格都漏发。
// 这一档本不在名片那份表里（平台后接的），这里挡的是 default 或第一个取值被写成那个词的情况。
export function initialTextLang (engine, voiceLang) {
  const byVoice = defaultTargetLang(voiceLang)
  const declared = languageChoices(engine)
  if (!declared) return byVoice
  const sendable = declared.filter(c => c && c.value !== NO_SET_LANG)
  if (byVoice !== NO_SET_LANG && sendable.some(c => c.value === byVoice)) return byVoice
  const d = engine.language.default
  if (d !== undefined && d !== null && d !== NO_SET_LANG) return d
  // 那份表里没有可发的取值时退回音色推的值，与「名片没声明取值范围」那条路径同一个落点。
  return sendable.length ? sendable[0].value : byVoice
}

// 语言栏的候选 = 名片声明的取值范围在前，用户在这台引擎上自己打过的附在后面。
// 为什么要把打过的也列进候选：预设少的引擎上，用户打过一次下次还得重打一遍。
// 去重按取值，先出现的赢：名片声明过的值不该因为有人打过一次就掉到列表末尾，
// 那样同一格上「名片说的」和「本地记的」谁说了算就说不清了。
// 自定义项的显示名就是它自己：打出去的是什么、发出去的就是什么，界面不替引擎改名。
// base 由调用方给（名片没声明取值范围时那是平台那份表），这一格不掺回落判断。
export function mergeLangCandidates (base, customs) {
  const out = []
  const seen = new Set()
  const push = (value, label) => {
    const v = typeof value === 'string' ? value.trim() : value
    if (typeof v !== 'string' || !v || seen.has(v)) return
    seen.add(v)
    out.push({ value: v, label: typeof label === 'string' && label ? label : v })
  }
  for (const c of Array.isArray(base) ? base : []) {
    if (c && typeof c === 'object') push(c.value, c.label)
    else push(c)
  }
  for (const v of Array.isArray(customs) ? customs : []) push(v)
  return out
}

// 语言栏当前值的一句话说明，三态。这里只交判据的词，句子由调用方拼：
//   null          当前值就在名片声明的取值范围里，不用多说
//   'custom'      名片声明了取值范围，而当前值是打进去的
//   'undeclared'  这台引擎根本没声明取值范围（老名片只有 maps，或探测没拿到值域）
// 后两态都要在界面上说出来，而不是静默发出去：语种这一格平台不校验、不翻译，
// 值认不认由引擎自己决定，而引擎拒绝往往要等到推理那一刻。
export function languageBarNote (engine, value) {
  const declared = languageChoices(engine)
  const v = String(value === null || value === undefined ? '' : value).trim()
  // 「不指定」先挡掉：它不是发给引擎的一个值，而是「这个键这次不发」，
  // 引擎认不认这一档没有意义，名片声明没声明取值范围都不改变这一件事。
  // 少了这一句，老名片那台会把它报成 undeclared、声明了值域那台会报成 custom，
  // 两处都在向用户暗示「这是一个语种」。
  if (v === NO_SET_LANG) return null
  if (!declared) return 'undeclared'
  if (!v) return null
  return declared.some(c => c && c.value === v) ? null : 'custom'
}

// 读音的三种投递方式，词与顺序都跟后端 lib/engines/profile/pron.js 的 DELIVERY_MODES 对齐。
// 界面只认这三个词：名片声明哪一种，这一格就长哪一种，平台不替引擎猜。
export const PRON_MODES = ['overrides', 'inline', 'phonemes']

export const PRON_MODE_LABEL = {
  overrides: ['带外参数', 'Out-of-band'],
  inline: ['文本内联', 'Inline'],
  phonemes: ['音素输入', 'Phonemes'],
}

// 平台记法词 -> 面板里那句「这一格填什么」。词表来自名片 pron.notation，
// 不是界面自己按语言编的：界面按语言写死的那份回落表正是这一格要换掉的旧做法。
export const NOTATION_LABEL = {
  pinyin: 'pinyin',
  jyutping: 'jyutping',
  kana: 'kana',
  romaji: 'romaji',
  hangul: 'Hangul reading',
  arpabet: 'ARPABET (space-separated)',
  ipa: 'IPA',
  xsampa: 'X-SAMPA',
}

// 这台引擎收哪几种投递方式。原样保留名片写的顺序（第一个就是这一格的默认值）。
//   pron 键不在（后端比前端旧）⇒ 退回 ['overrides']：那是这一格出现之前唯一走得通的路，
//     一次前后端版本错位不该把读音校对整个吃掉。
//   pron 是 null（后端答得出「这台没有落点」）⇒ 空排：调用方据此不开这一格，并说明理由。
export function pronModes (engine) {
  if (!engine) return ['overrides']
  if (engine.pron === undefined) return ['overrides']
  const modes = engine.pron && engine.pron.modes
  return Array.isArray(modes) ? modes.filter(m => PRON_MODES.includes(m)) : []
}

// 投递方式这一格开不开：名片声明了至少一种投递方式才开。
// 和语言栏同一个判据：没落点也画一个下拉，选完发出去就没了、声音照旧，
// 那是这一格里最贵的一种错。
export function hasPronBar (engine) {
  return pronModes(engine).length > 0
}

// 初值：记住的那个值还在这一排里才用。换引擎之后上一台的方式很可能不在新引擎的声明里，
// 那不能当成「新引擎也收这种」，回落到名片声明的第一个。
export function initialPronMode (engine, saved) {
  const modes = pronModes(engine)
  if (!modes.length) return undefined
  if (saved && modes.includes(saved)) return saved
  return modes[0]
}

// 读音用什么记法：名片按语言声明的那个词。没声明返回 null，调用方保留自己的回落。
export function pronNotation (engine, lang) {
  const table = engine && engine.pron && engine.pron.notation
  if (!table || typeof table !== 'object') return null
  const word = table[lang]
  if (!word) return null
  return NOTATION_LABEL[word] || word
}

export function fieldsForTier(engine, tier) {
  const schema = (engine && Array.isArray(engine.param_schema)) ? engine.param_schema : []
  // 未写 tier 归入 advanced，与后端 profile.js 一致；缓存数据可能未经后端规整。
  return schema.filter(f => f && (f.tier === 'common' ? 'common' : 'advanced') === tier)
}

// param_schema 为空但 param_keys 非空时提示补写 schema，避免空面板被误解为没有参数。
export function schemaGap(engine) {
  if (!engine) return null
  const schema = Array.isArray(engine.param_schema) ? engine.param_schema : []
  if (schema.length) return null
  const keys = Array.isArray(engine.param_keys) ? engine.param_keys : []
  if (!keys.length) return null
  return {
    engine_id: engine.id,
    param_key_count: keys.length,
    message:
      `engines/${engine.id}/manifest.json 未声明 params.schema，` +
      `因此此处无法显示参数配置项。该引擎实际接受 ${keys.length} 个参数` +
      `（manifest.json 的 param_keys 中有列出）；补充 params.schema 后即可在此处显示。`,
  }
}

// 面板初值，取各字段的 default。注意它不同于名片的 defaults.<键>。
export function initialParamValues(engine) {
  const out = {}
  for (const f of (engine && Array.isArray(engine.param_schema) ? engine.param_schema : [])) {
    if (f && f.name !== undefined && f.default !== undefined) out[f.name] = f.default
  }
  return out
}

// 六种参数样式，须与后端 lib/engines/paramTypes.js 保持一致，否则后端接受的字段前端无法渲染。
export const PARAM_TYPES = ['text', 'number', 'select', 'boolean', 'file', 'vector']

// 旧类型名（integer、enum、path 等）归一为五种之一，兼容旧 schema 和第三方名片。
export function canonicalType(t) {
  switch (t) {
    case 'integer': case 'int': case 'float': case 'number': return 'number'
    case 'enum': case 'select': return 'select'
    case 'path': case 'file': return 'file'
    case 'string': case 'str': case 'text': return 'text'
    case 'bool': case 'boolean': return 'boolean'
    default: return typeof t === 'string' ? t : 'text'
  }
}

export function repeatOf(field) {
  const n = field && field.repeat
  return Number.isInteger(n) && n > 1 ? n : 1
}

export function wantsArray(field) {
  return repeatOf(field) > 1 || (field && field.multi === true)
}

// 把界面输入转为字段类型。失败时返回 default，不返回 0，以免清空输入框被当成设为 0。
export function coerceParamValue(field, raw) {
  if (!field) return raw
  const fallback = field.default

  // 数组字段逐项转换；任一项失败或长度不符，整体退回 default。
  if (wantsArray(field)) {
    if (!Array.isArray(raw)) return fallback
    const n = repeatOf(field)
    if (n > 1 && raw.length !== n) return fallback
    const scalar = { ...field, repeat: 1, multi: false }
    const out = raw.map(v => coerceScalarValue(scalar, v))
    return out.some(v => v === undefined) ? fallback : out
  }
  return coerceScalarValue(field, raw)
}

function coerceScalarValue(field, raw) {
  const fallback = field.default
  switch (canonicalType(field.type)) {
    case 'number': {
      // 整数字段用 parseInt，避免把 7.5 发给只接受整数的引擎。
      const n = (field.int === true || field.type === 'integer' || field.type === 'int')
        ? parseInt(raw, 10)
        : parseFloat(raw)
      return Number.isFinite(n) ? n : fallback
    }
    case 'boolean':
      return raw === true || raw === 'true'
    case 'select': {
      // 选项来自运行时扫盘（source）或允许自定义（allow_custom）时不校验候选。
      if (field.source || field.allow_custom === true) {
        return raw === null || raw === undefined ? fallback : raw
      }
      const choices = Array.isArray(field.choices) ? field.choices : []
      return choices.some(c => (c && typeof c === 'object' ? c.value : c) === raw) ? raw : fallback
    }
    case 'file': {
      // 空值表示用户清空，不退回 default；paramsToSend 会跳过空路径。
      if (raw === '' || raw === null || raw === undefined) return ''
      // 字符串路径和配方中的 { base, path } 对象都原样保留，由 pathResolver 解析。
      if (typeof raw === 'string' || typeof raw === 'object') return raw
      return String(raw)
    }
    case 'text':
    case 'vector':
      return raw === null || raw === undefined ? fallback : String(raw)
    default:
      return raw
  }
}

// 是否为文件路径字段。从平台库中选择是 select + source，不是 file。
export function isPathField(field) {
  return !!(field && canonicalType(field.type) === 'file')
}

export function selectSourceOf(field) {
  if (!field || canonicalType(field.type) !== 'select') return null
  return typeof field.source === 'string' && field.source ? field.source : null
}

// only_when 引用的键不存在时照常显示，以免名片拼错键名导致字段消失。
export function isFieldVisible(field, values) {
  const cond = field && field.only_when
  if (!cond || typeof cond !== 'object') return true
  const v = values || {}
  for (const [key, want] of Object.entries(cond)) {
    if (!Object.prototype.hasOwnProperty.call(v, key)) continue // fail-open
    if (v[key] !== want) return false
  }
  return true
}

export function pathFields(engine) {
  const schema = (engine && Array.isArray(engine.param_schema)) ? engine.param_schema : []
  return schema.filter(isPathField)
}

// 请求体 engine_params：只含 schema 中存在、当前可见、用户改过的字段，默认值由后端或引擎补。
// 空路径不发，否则引擎会尝试打开空路径。
export function paramsToSend(engine, values, touched) {
  const schema = (engine && Array.isArray(engine.param_schema)) ? engine.param_schema : []
  const seen = touched instanceof Set ? touched : new Set(Array.isArray(touched) ? touched : [])
  const out = {}
  for (const f of schema) {
    if (!f || f.name === undefined) continue
    const has = values && Object.prototype.hasOwnProperty.call(values, f.name)
    if (!has) continue
    // 隐藏字段的值保留在界面中，但不发送。
    if (!isFieldVisible(f, values)) continue
    if (isPathField(f) && (values[f.name] === '' || values[f.name] == null)) continue
    if (seen.has(f.name)) out[f.name] = values[f.name]
  }
  return out
}

// 按字段 phase 把 paramsToSend 的结果分成调用参数（call）和启动参数（load）。
export function paramsByPhase(engine, values, touched) {
  const explicit = paramsToSend(engine, values, touched)
  const schema = (engine && Array.isArray(engine.param_schema)) ? engine.param_schema : []
  const byName = new Map(schema.filter(Boolean).map(field => [field.name, field]))
  const call = {}
  const load = {}
  for (const [name, value] of Object.entries(explicit)) {
    const target = byName.get(name)?.phase === 'load' ? load : call
    target[name] = value
  }
  return { call, load }
}

export function textOf(node, lang, fallback = '') {
  if (node == null) return fallback
  if (typeof node === 'string') return node
  return node[lang] || node.en || fallback
}

export function fieldLabel(field, lang) {
  return textOf(field && field.label, lang, (field && field.name) || '')
}

export function fieldHelp(field, lang) {
  return textOf(field && field.help, lang, '')
}

// 底模徽章：判断在后端 checkpoints.js 完成，这里只转成文字。无 checkpoints 段时返回 null。
export function checkpointBadge(engine, lang = 'zh') {
  const c = engine && engine.checkpoints
  if (!c) return null

  const zh = lang !== 'en'
  const lines = []

  if (!c.declared) {
    // 名片未声明底模目录时显示「?」，不能显示成缺失。
    return {
      tone: 'unknown',
      label: zh ? '底模？' : 'weights ?',
      title: c.reason || (zh ? '该引擎的清单未声明底模目录' : 'manifest does not declare a checkpoints dir'),
    }
  }

  lines.push((zh ? '底模目录：' : 'Checkpoints: ') + c.abs_path)
  // 来源说明只认两种：环境变量顶掉时点名变量；来自下载记录时说明一句。
  //   名片声明的路径不再额外说明（路径本身就是名片写的）；其它值也不编话。
  if (typeof c.path_source === 'string' && c.path_source.startsWith('env:')) {
    lines.push((zh ? '（来自环境变量 ' : '(from env ') + c.path_source.slice(4) + '）')
  } else if (c.path_source === 'snapshot') {
    lines.push(zh ? '（来自下载记录）' : '(from the download record)')
  }
  if (c.reason) lines.push(c.reason)
  if (c.ready !== true && c.hint) lines.push('', c.hint)
  if (c.ready !== true && c.source) {
    if (c.source.license_gate) {
      lines.push('', zh
        ? '⚠ 需先在模型主页接受许可才能下载（否则会返回 401/403，表现为网络故障）'
        : '⚠ Accept the license on the model page first (otherwise 401/403)')
    }
    if (c.source.url) lines.push((zh ? '模型主页：' : 'Model page: ') + c.source.url)
    if (Array.isArray(c.source.command)) {
      lines.push(zh
        ? `取回命令（在 ${c.source.cwd} 下执行）：`
        : `Fetch (run in ${c.source.cwd}):`)
      lines.push(c.source.command.join(' '))
    }
  }

  if (c.ready === true) {
    return { tone: 'ok', label: zh ? '底模就绪' : 'weights ok', title: lines.join('\n') }
  }
  if (c.ready === false) {
    const n = Array.isArray(c.missing) ? c.missing.length : 0
    // 灯面回答的是「能不能用」，所以只写「缺底模」。
    // 缺几项、缺哪几个说的是严重程度和去哪儿补，不改变答案，也不改变动作，进悬停。
    if (n > 0) {
      lines.push('', (zh ? `缺 ${n} 项：` : `Missing ${n}: `)
        + c.missing.join(zh ? '、' : ', '))
    }
    return {
      tone: 'bad',
      label: zh ? '缺底模' : 'no weights',
      title: lines.join('\n'),
    }
  }
  return { tone: 'unknown', label: zh ? '底模？' : 'weights ?', title: lines.join('\n') }
}

// 进程徽章。三种「未运行」分开显示：process 为 null（不管理，不显示）、
// running 为 false（正常待命，灰色）、online 但非本平台启动（外部进程）。
// 启动中要明确提示，载入模型可能需要几十秒到几分钟。
export function processBadge (engine, lang = 'zh') {
  if (!engine) return null
  const p = engine.process
  // null / undefined 表示不管理，不是未运行。
  if (p === null || p === undefined) return null

  const zh = lang !== 'en'
  const lines = []

  if (p.running !== true) {
    if (engine.online === true) {
      return {
        tone: 'unknown',
        label: zh ? '外部进程' : 'external',
        launchKey: null,
        title: zh
          ? '该引擎正在运行，但并非由本平台启动（通常是在另一个终端中手动启动）。\n' +
            '⇒ 不会去停它，更换模型时也不会重新启动它。'
          : 'Engine is up but was not started by this app; it will not be stopped or relaunched here.',
      }
    }
    return {
      tone: 'idle',
      label: zh ? '待命' : 'idle',
      launchKey: null,
      title: zh
        ? '当前未在运行：这是正常状态。\n' +
          '⇒ 下次使用时会自动启动；启动时需要等待模型载入内存。'
        : 'Not running — this is normal. It will start automatically on first use.',
    }
  }

  if (p.pid) lines.push((zh ? '进程号：' : 'PID: ') + p.pid)
  if (p.launch_key) {
    // 显示进程当前载入的模型，便于核对选择是否生效。
    lines.push((zh ? '现在装的是：' : 'Loaded: ') + p.launch_key)
  }

  if (p.phase && p.phase !== 'ready') {
    lines.push('', zh
      ? '正在将模型载入内存，此过程可能需要数十秒至数分钟。\n不要重复点击：重复点击只会排队等待，耗时更长。'
      : 'Loading the model into memory; this can take a while. No need to click again.')
    return {
      tone: 'busy',
      label: zh ? '启动中…' : 'starting…',
      title: lines.join('\n'),
      // 单独返回 launchKey，供 engineBadge 显示。
      launchKey: p.launch_key || null,
    }
  }

  if (p.busy === true) {
    lines.push('', zh ? '正在合成。' : 'Synthesising.')
    return {
      tone: 'busy', label: zh ? '合成中' : 'busy', title: lines.join('\n'),
      launchKey: p.launch_key || null,
    }
  }

  return {
    tone: 'ok', label: zh ? '运行中' : 'running', title: lines.join('\n'),
    launchKey: p.launch_key || null,
  }
}

// 把轮询到的 process 合并进现有列表。无变化时返回原数组和原元素，避免 useEffect 每轮重跑；
// 名片和参数不随轮询更新，以免覆盖正在编辑的面板。
export function mergeProcessState (engines, fresh) {
  if (!Array.isArray(engines) || !Array.isArray(fresh)) return engines
  const byId = new Map()
  for (const f of fresh) if (f && f.id) byId.set(f.id, f)

  let changed = false
  const next = engines.map((e) => {
    if (!e || !e.id || !byId.has(e.id)) return e
    const p = byId.get(e.id).process
    // 按内容比较：服务端每次返回新对象，引用比较永远不等。
    if (JSON.stringify(p ?? null) === JSON.stringify(e.process ?? null)) return e
    changed = true
    return Object.assign({}, e, { process: p ?? null })
  })
  return changed ? next : engines
}

// 顶栏引擎徽章，只显示最需要处理的一项：底模缺失（红，唯一的红色）> 启动中 > 合成中
// > 运行中 > 待命（灰，按需启动下未运行是正常的）。悬停里放底模那一段与正在载入的模型。
//
// 灯面上只写状态，不写引擎名。名字在多台引擎时已经在下拉选择器里，
// 拼成「名字 · 状态」之后这枚灯变成一句话：名字来自名片，可能长到三十几个字，
// 一拼就把顶栏撑爆，而读起来还像两个并列的结论。名字进悬停第一行，任何状态下都查得到。
export function engineBadge (engine, health, lang = 'zh') {
  if (!engine) return null

  const zh = lang !== 'en'
  const name = engine.label || engine.id || (zh ? '引擎' : 'engine')
  const ck = checkpointBadge(engine, lang)
  const pr = processBadge(engine, lang)

  // 底模那一段整段收进悬停，不再只挑出目录那一行：
  // 缺几项、缺哪几个、名片写的取回命令都在里面，灯面省下的字一个都不能丢在这儿。
  const ckText = ck && ck.title ? String(ck.title).trim() : ''
  const launching = pr && pr.launchKey
  const body = (() => {
    const head = ckText || (zh ? '该引擎的名片未声明底模目录' : 'manifest does not declare a checkpoints dir')
    return launching
      ? [head, '', (zh ? `正在装：${pr.launchKey}` : `Loading: ${pr.launchKey}`)].join('\n')
      : head
  })()
  // 名字单独占第一行：灯面越短，这个位置越需要能一眼确认「说的是哪台」。
  const title = `${name}\n${body}`

  if (ck && ck.tone === 'bad') {
    return { tone: 'bad', label: ck.label, title }
  }

  if (pr) {
    return { tone: pr.tone, label: pr.label, title }
  }

  // 本机不管理进程时，平台不知道引擎状态，显示中性灰色，不显示离线或红灯。
  // 灯面上仍要有字，但只能写我们知道的那件事：这台的进程不归平台管。
  return {
    tone: 'idle',
    label: zh ? '不管理进程' : 'unmanaged',
    title,
  }
}


// 内存占用徽章：数据由后端 occupancy.js 计算，这里只负责显示。
// 占用值是历史峰值；null 表示从未测量，不能显示成 0（0 意味着不占内存）。

// 格式化 MB 数；未知或非正数显示「?」。
export function fmtMemMb (mb) {
  if (mb === null || mb === undefined || !Number.isFinite(Number(mb))) return '?'
  const n = Number(mb)
  if (n <= 0) return '?'
  if (n >= 1024) return `${(n / 1024).toFixed(1)} GB`
  return `${Math.round(n)} MB`
}

// 整机占用徽章。occ 为 { engines, summary, headline }，缺失或结构不符时返回 null。
export function occupancyBadge (occ, lang = 'zh') {
  if (!occ || typeof occ !== 'object') return null
  const zh = lang !== 'en'

  // 后端读取失败时显示「无法读取」，不能显示成没有占用。
  if (typeof occ.error === 'string' && occ.error) {
    return {
      tone: 'unknown',
      label: zh ? '占用：无法读取' : 'usage: unknown',
      detail: [occ.error],
      title: (zh ? '无法读取占用情况' : 'cannot read usage') + '\n\n' + occ.error,
    }
  }

  // 键名须与后端 occupancyReport() 一致（summary.free_mb 等）。
  const sum = occ.summary
  if (!Array.isArray(occ.engines) || !sum || typeof sum !== 'object') return null

  const detail = []
  detail.push(zh
    ? `已安装 ${sum.installed} 台引擎`
    : `${sum.installed} engine(s) installed`)
  detail.push(zh
    ? (sum.running ? `${sum.running} 台运行中` : '当前无引擎在运行（按需启动）')
    : (sum.running ? `${sum.running} running` : 'none running (start on demand)'))
  if (sum.resident_peak_mb > 0) {
    detail.push(zh
      ? `运行中引擎的峰值合计约 ${fmtMemMb(sum.resident_peak_mb)}`
      : `running peak ~${fmtMemMb(sum.resident_peak_mb)}`)
  }
  // 未测量的引擎风险最高，排在剩余内存之前。
  if (sum.unknown_count > 0) {
    detail.push(zh
      ? `⚠ ${sum.unknown_count} 台从未测量过占用`
      : `⚠ ${sum.unknown_count} never measured`)
  }
  if (Number.isFinite(sum.free_mb) && Number.isFinite(sum.total_mb)) {
    detail.push(zh
      ? `系统剩余 ${fmtMemMb(sum.free_mb)} / 共 ${fmtMemMb(sum.total_mb)}`
      : `free ${fmtMemMb(sum.free_mb)} / ${fmtMemMb(sum.total_mb)}`)
  }

  const label = zh
    ? `占用：${sum.running} 台运行中`
    : `usage: ${sum.running} running`

  // 优先使用后端生成的 headline，避免前后端措辞不一致。
  const title = (occ.headline || (zh ? '平台当前占用情况' : 'what the platform is using'))
    + '\n\n' + detail.join('\n')

  return {
    // 未测量的提示只放 detail，不升级 tone。
    tone: sum.running ? 'ok' : 'idle',
    label,
    detail,
    title,
  }
}

// 单台引擎占用徽章，优先级：上次启动失败 > 运行中 > 未运行但有峰值 > 未测量。
export function engineUsageBadge (eng, occ, lang = 'zh') {
  if (!eng || !occ || typeof occ !== 'object') return null
  const zh = lang !== 'en'
  const list = Array.isArray(occ.engines) ? occ.engines : []
  const row = list.find((e) => e && e.id === eng.id)
  if (!row) return null
  const name = eng.label || eng.id || (zh ? '引擎' : 'engine')

  if (row.last_attempt_unfinished) {
    return {
      tone: 'bad',
      label: zh ? `${name} · 上次启动失败` : `${name} · last attempt failed`,
      // last_attempt_unfinished 只表示「未正常退出」，后端没有记录退出原因，
      // 因此 title 只陈述事实并给出操作建议，不归因于内存。
      title: (zh
        ? '上一次启动该引擎未成功。\n重新启动前，请先停止其他若干台引擎。'
        : 'The last start of this engine did not succeed.\nStop a few other engines before retrying.'),
    }
  }

  if (row.running && row.peak_mb !== null && row.peak_mb !== undefined) {
    return {
      tone: 'busy',
      label: zh ? `${name} · 峰值 ${fmtMemMb(row.peak_mb)}` : `${name} · peak ${fmtMemMb(row.peak_mb)}`,
      title: (zh
        ? `运行中。历史峰值为 ${fmtMemMb(row.peak_mb)}。`
        : `running. peaked at ${fmtMemMb(row.peak_mb)}.`),
    }
  }
  if (row.running) {
    return {
      tone: 'busy',
      label: zh ? `${name} · 运行中（未测量占用）` : `${name} · running (usage unmeasured)`,
      title: zh
        ? '运行中，但其内存占用量尚未测量：该数值只能通过实际启动测得。'
        : 'running, but its memory use has never been measured.',
    }
  }
  if (row.peak_mb !== null && row.peak_mb !== undefined) {
    return {
      tone: 'idle',
      label: zh ? `${name} · 峰值 ${fmtMemMb(row.peak_mb)}` : `${name} · peak ${fmtMemMb(row.peak_mb)}`,
      title: zh
        ? `未在运行。启动后预计占用约 ${fmtMemMb(row.peak_mb)}（上次测量的峰值）。`
        : `not running. last measured peak ${fmtMemMb(row.peak_mb)}.`,
    }
  }
  return {
    tone: 'unknown',
    label: zh ? `${name} · 占用未测量` : `${name} · usage unmeasured`,
    title: zh
      ? '该引擎的内存占用量尚未测量：该数值只能通过实际启动测得。\n（若显示为 0 会被误读为「不占用内存」，这是不准确的。）'
      : 'never measured. A 0 here would falsely mean "uses no memory".',
  }
}

// 后端替用户接过来上次的值时，界面上要说清是哪几格、接成了多少。
// 名字一律走名片上的 label（fieldLabel 管中英文与缺字回落）：用户在格子上看到的本来就是它，
// 引擎的私有键名摆在界面上指不清是哪一格。整句在这里拼：分隔符跟界面语言走，
// 而 JSX 组件在这个仓库里没有单测环境，可测的部分都留在纯函数里。
export function carriedOverSummary(carried, engine, lang) {
  const entries = (carried && typeof carried === 'object') ? Object.entries(carried) : []
  if (entries.length === 0) return ''
  const schema = (engine && Array.isArray(engine.param_schema)) ? engine.param_schema : []
  const parts = entries.map(([name, value]) => {
    const field = schema.find(f => f && f.name === name)
    return `${fieldLabel(field, lang) || name} = ${carriedValueShown(field, value)}`
  })
  return lang !== 'en'
    ? `已沿用上次的参数：${parts.join('、')}`
    : `Reused the values from your last successful run: ${parts.join(', ')}`
}

// 一个接过来的值怎么显示：路径只留文件名（整条本机路径印在提示里没有可读性，只有噪声），
// 一排格子收成 [a, b]，其余按字面。
function carriedValueShown(field, value) {
  if (Array.isArray(value)) return `[${value.map(v => carriedValueShown(field, v)).join(', ')}]`
  if (isPathField(field)) {
    const p = typeof value === 'string' ? value : (value && value.path)
    return p ? basename(p) : String(value)
  }
  if (value && typeof value === 'object') return JSON.stringify(value)
  return String(value)
}
