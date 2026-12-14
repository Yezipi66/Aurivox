'use strict'

// hostProfile.js：交给通用宿主 lib/engines/host.py 的那份 JSON。
// 在 resolveEngineProfile() 的结果外面套一层，不改动它：call / params / output_formats
// 这几段只有 host.py 一个消费者，塞进 resolveEngineProfile 等于为 1 个消费者拓宽共用接口，
// 每加一个字段就多一分形状漂移的机会（漂移不报错，只表现为某个 400 静默消失）。

const { resolveEngineProfile } = require('./profile')
const { requireEngine } = require('./registry')
const nodePath = require('node:path')

// 名片不合法时抛的错。消息成对给：message 是中文，messageEn 是英文。
//   这一层是平台与接入者之间的契约校验，报错会一路带到界面上（第 5 步的宿主启动失败），
//   而界面可能正显示英文；只给中文的话，英文界面里会嵌一段中文，读的人不知道那是原文还是 bug。
//   `why` / `whyEn` 传的是接在场后面的说明，各自带不带句号都行：这里按语言各自收尾，
//   不假设对方给了标点（假设会拼出两个句号）。
function bad(id, field, why, whyEn) {
  const en = [`Engine ${id}:`, `manifest.json ${field}`]
  const zh = [`引擎 ${id} 的 manifest.json`, field]
  if (why) { zh.push(why); en.push(whyEn || why) }
  zh.push(`通用宿主据此确定引擎的调用方式，请在 engines/${id}/manifest.json 中补充。`)
  en.push('The shared host uses this to decide how the engine is invoked. '
    + `Add it in engines/${id}/manifest.json.`)
  const err = new Error(joinZh(zh))
  err.messageEn = en.join(' ')
  err.code = 'ENGINE_HOST_CONTRACT_INVALID'
  err.field = field
  return err
}

// 中文那几句拼起来时补一个空格：field 与说明之间原本靠一个空格隔开，
//   说明自带句号时也不会贴在一起。
function joinZh (parts) {
  return parts
    .map((s) => String(s == null ? '' : s).trim())
    .filter(Boolean)
    .join(' ')
}

// call：怎么调这台引擎的上游入口。`call.bind` 与名片的 `maps` 不是一回事：bind 管「平台的词
// → 上游入口的参数名」，两者在部分引擎上恰好同名只是巧合。
// `call.cwd` 也别跟 `runtime.cwd` 混：那个是启动器从哪儿 spawn，这个是调用时上游要待在哪。
// 流式产出每一块的形状。与 host.py 的 GENERATOR_ITEM_SHAPES 同一张表：
//   "dict"（默认）           {"tts_speech": ..., "sample_rate": ...}（CosyVoice 这一类）
//   "tuple_sr_audio"          (采样率, 音频) 二元组，没有名字（GPT-SoVITS 的 TTS.run()）
//   "attrs"                   对象，按属性路径取值（kokoro 的 KPipeline.Result.output.audio）
//                           这一种要写成对象：{"shape": "attrs", "audio": "output.audio",
//                           "sample_rate": 24000}。audio 是必填的点分路径，sample_rate
//                           可省、可写常量、也可写路径。
const GENERATOR_ITEM_SHAPES = Object.freeze(['dict', 'tuple_sr_audio', 'attrs'])
const CALL_KEYS = Object.freeze([
  'kind', 'module', 'class', 'init_args', 'method', 'bind', 'returns', 'seed',
  'cwd', 'argv', 'args', 'weights', 'pack_kwargs_as', 'generator_item', 'weight_setters',
  'preimport_env', 'preimport_modules',
  'append_sys_path', 'param_aliases', 'hooks', 'init_chain',
])

// 每种 kind 认得的键是各自一张表，不是一张大表：合成一张表，`kind: "cli"` 的名片里写着
// `module` 就没人吭声，写了不报错也不生效。
const CALL_KEYS_BY_KIND = Object.freeze({
  // generator_sample_rate 只给 python 那一支：cli 形态吐的是 stdout 上的字节流，采样率在
  // WAV 头里。methods / default_method 同理：cli 只有一个 argv 入口，切方法要另一套模板。
  // pack_kwargs_as / generator_item / weight_setters 同理只给 python：cli 没有「上游对象」，
  //   没有方法可打包调用、没有生成器、也没有可以热切换的常驻对象：每次请求都是一个新进程。
  // preimport_env / preimport_modules 同理：cli 每次请求起一个全新的子进程，不在宿主
  //   自己的进程里 import 任何引擎代码，这两项要解决的加载顺序问题在 cli 形态不存在。
  // append_sys_path / param_aliases / hooks / init_chain 同理只给 python：都是围着
  //   「宿主自己 import 并持有一个常驻上游对象」这件事转的能力，cli 形态没有这个对象。
  python: Object.freeze(['kind', 'module', 'class', 'init_args', 'method',
    'methods', 'default_method', 'ref_audio_optional_if', 'bind', 'returns', 'generator_sample_rate',
    'seed', 'cwd', 'weights', 'pack_kwargs_as', 'generator_item', 'weight_setters',
    'preimport_env', 'preimport_modules',
    'append_sys_path', 'param_aliases', 'hooks', 'init_chain',
    // 声明式文本前缀（call.text_prefix）：宿主在调用前拼到文本开头，两种 kind 都支持。
    'text_prefix']),
  cli: Object.freeze(['kind', 'argv', 'args', 'bind', 'returns', 'seed', 'cwd', 'weights', 'text_via',
    'text_prefix']),
})

const CALL_KINDS = Object.freeze(Object.keys(CALL_KEYS_BY_KIND))

// bind 槽位。`text` 是唯一无条件必填的（没有文本就没有 TTS），ref_audio / output_path 按条件必填，
// ref_text（参考音频里念的那句话）可选：没绑时宿主收下请求里的参考文本，不交给上游。
// 槽位表两种 kind 共用，槽位里写的东西不同：python 写上游方法的参数名，cli 写命令行开关。
// 与 host.py 的 BIND_SLOTS 同一张表。
// phonemes：整段音素串的槽位。调用方自己给读音时，这一趟不发文本
//   （见 host.py 的 synthesize）。没声明的引擎收不了这个请求，平台侧先拦。
const BIND_SLOTS = Object.freeze(['text', 'phonemes', 'ref_audio', 'ref_text', 'output_path'])

// cli 形态：一个参数怎么变成命令行上的几个词。这张表是穷举的，没有「其余情况看着办」的分支：
// 看着办等于替名片作者猜，猜错不报错，只是那个参数没生效。
// text_via 只给 cli 那一支：声明文本从标准输入进，而不是从 bind.text 的开关进。
//   value             --flag <值>                     （不写 style 时的默认）
//   boolean           值为真才出现 `--flag`，假就整个不出现
//   boolean_optional  真 ⇒ `--flag`；假 ⇒ `--no-flag`  （argparse 的
//                     BooleanOptionalAction，"不传" 和 "传 false" 是两件事）
//   join              数组用 `join` 串成一个词：`--flag 0,0,1`
//   repeat            数组变成多次：`--flag a --flag b`
const ARG_STYLES = Object.freeze([
  'value', 'boolean', 'boolean_optional', 'join', 'repeat',
])
const ARG_ENTRY_KEYS = Object.freeze([
  'flag', 'style', 'join', 'role', 'device_format', 'label', 'label_en',
])
// role 是参数的平台语义：声明「这一格由平台的哪个控件喂」。
//   device        走哪块卡做推理，下发前换算成引擎认的写法
//   audio_ref     由平台的音频选择器喂路径，选中什么就透传什么
//   output_format 由平台的输出格式下拉喂容器名，选中什么就透传什么
// 平台不解释上游给这个开关起的语义名（情绪音频、辅助音色参考都是同一类）。
// 没写 role 的参数照旧，平台不碰它的值。
// label / label_en 是界面上的名字，只在 role 非 device 时有意义。
const ARG_ROLES = Object.freeze(['device', 'audio_ref', 'output_format'])
// 引擎认哪种设备写法。两种都见过：
//   torch  类型字符串：cuda / cuda:1 / cpu / mps / xpu
//   index  编号整数：0 / 1
// 不写时按 torch 处理，它是主流写法。
const DEVICE_FORMATS = Object.freeze(['torch', 'index'])

// kind="cli"：命令本身。占位符由 host.py 展开，这里只管形状。
function parseArgv(call, id) {
  const argv = call.argv
  if (!Array.isArray(argv) || !argv.length) {
    throw bad(id, 'call.argv', 'kind="cli" 要一个非空数组，形如 ["{engine_python}", "-m", "xxx.cli", "synth"]')
  }
  for (const w of argv) {
    if (typeof w !== 'string' || !w.length) {
      throw bad(id, 'call.argv', '里面有不是非空字符串的项')
    }
  }
}

// kind="cli"：引擎私有参数 → 命令行开关的形状表。不写 = 这台引擎除了 bind
// 那几个槽位之外没有别的开关（合法）。
function parseArgs(call, id) {
  const args = call.args
  if (args === undefined) return
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw bad(id, 'call.args', '写了就得是一个对象：参数名 → { flag, style, join }')
  }
  for (const [name, entry] of Object.entries(args)) {
    const at = `call.args.${name}`
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw bad(id, at, '得是一个对象，形如 { "flag": "--speed" }')
    }
    for (const k of Object.keys(entry)) {
      if (!ARG_ENTRY_KEYS.includes(k)) {
        throw bad(id, `${at}.${k}`, `不是认得的键（认得的有：${ARG_ENTRY_KEYS.join(', ')}）`)
      }
    }
    if (typeof entry.flag !== 'string' || !entry.flag.startsWith('-')) {
      throw bad(id, `${at}.flag`, '缺了或者不是一个命令行开关（要以 - 开头）')
    }
    const style = entry.style === undefined ? 'value' : entry.style
    if (!ARG_STYLES.includes(style)) {
      throw bad(id, `${at}.style`,
        `写的是 ${JSON.stringify(entry.style)}，只能是：${ARG_STYLES.join(' / ')}`)
    }
    // join 是 style="join" 专属。写在别的 style 下 = 作者以为它生效了。
    if (entry.join !== undefined) {
      if (style !== 'join') {
        throw bad(id, `${at}.join`, `只在 style="join" 下有意义，这里的 style 是 "${style}"`)
      }
      if (typeof entry.join !== 'string' || !entry.join.length) {
        throw bad(id, `${at}.join`, '得是一个非空字符串（如 ","）')
      }
    }
    // boolean_optional 会自造 `--no-xxx`。开关不是长开关就造不出来，与其运行期拼出
    // 一个上游不认识的词，不如现在喊。
    if (style === 'boolean_optional' && !entry.flag.startsWith('--')) {
      throw bad(id, `${at}.flag`,
        `style="boolean_optional" 要靠 "--no-" 前缀造出否定式，所以开关必须是长开关（-- 开头），现在是 "${entry.flag}"`)
    }
    // role 决定平台怎么对待这一格：写了 device，就由平台按「运行设备」处理。
    if (entry.role !== undefined && !ARG_ROLES.includes(entry.role)) {
      throw bad(id, `${at}.role`,
        `写的是 ${JSON.stringify(entry.role)}，只能是：${ARG_ROLES.join(' / ')}`)
    }
    // device_format 只在 role="device" 下有意义。写在别处，作者会以为它生效了。
    if (entry.device_format !== undefined) {
      if (entry.role !== 'device') {
        throw bad(id, `${at}.device_format`,
          '只在 role="device" 下有意义，这一项没有声明 role="device"')
      }
      if (!DEVICE_FORMATS.includes(entry.device_format)) {
        throw bad(id, `${at}.device_format`,
          `写的是 ${JSON.stringify(entry.device_format)}，只能是：${DEVICE_FORMATS.join(' / ')}`)
      }
    }
  }
}

/**
 * call.args 里列了、但永远不会出现在命令行上的参数。
 *
 * 界面上能填，填了没效果，而且不报错。它拼得出一次尝试，所以平台不拒收：
 *   这里只给出清单，合成时由 platform_warnings 点名（见 synthesisService）。
 * 一个参数要真的上命令行，得占下面任一条：
 *   · 名字在 params.call_time / params.load_time 里（请求时可以给它一个值）
 *   · 它的开关已经写在 call.argv 里（启动参数写死）
 *   · 它的开关被 bind 的某个槽位引用（文本 / 参考音频 / 参考文本 / 输出落点）
 *   · 它带 role（由平台的控件喂值：参考音频、运行设备、输出格式）。
 *     这一类不进 call_time，因为它的值来自平台的词而不是界面旋钮；
 *     宿主按 role 在请求里把开关展开，所以它确实会上命令行。
 * 四条都不占就是死参数。多写一个死参数不影响运行，但它会让使用者以为这项可调。
 *
 * @returns {string[]} 死参数名，按 call.args 里的顺序；没有就是空数组。
 */
function deadArgsOf (call, params) {
  const args = call && call.args
  if (!args || typeof args !== 'object') return []
  const callTime = new Set((params && params.call_time) || [])
  const loadTime = new Set((params && params.load_time) || [])
  const argvWords = new Set((call.argv || []).map(String))
  const bound = new Set(Object.values(call.bind || {}).filter(Boolean).map(String))
  const dead = []
  for (const [name, entry] of Object.entries(args)) {
    if (callTime.has(name) || loadTime.has(name)) continue
    if (entry && entry.role) continue
    if (entry && argvWords.has(entry.flag)) continue
    if (entry && bound.has(entry.flag)) continue
    dead.push(name)
  }
  return dead
}

// 权重有没有交到引擎手里。
//
// 名片写了 runtime.checkpoints（权重放在哪），不等于引擎会去那里读：
//   python 形态要在 call.init_args 里有一项写成 "{checkpoints}" 或 "{checkpoints}/文件名"，
//   cli 形态要在 call.argv 里有一个词带 {checkpoints}。
// 两处都没有时症状不是报错：进程照起、请求照收，读的是上游自己的默认路径
//   （常常是联网去拉，或者干脆是另一份模型）。它拼得出一次尝试，所以平台不拦：
//   合成时由 platform_warnings 说出，向导第 4 步按同一判据给提示。
// 引擎确实自己找权重（写死在源码里、或从工作目录的相对路径读），写 call.weights = "self" 声明一下。
// 名片没写 runtime.checkpoints ⇒ 没有可交的权重，不要求。
//
// 返回 null 表示没问题；否则返回 { field, why }。向导的检查器调同一个函数，不另写一份判据。
//   field = 'call.weights' 是值写错了（只能是 "self"），parseCall 对这一种当场拒收。
const CHECKPOINTS_TOKEN = '{checkpoints}'
// 落点由调用方给（本次覆盖 / 第 3 步快照）；没给时退回名片写的 runtime.checkpoints。
//   两处都没有 = 平台不知道权重在哪 ⇒ 不拦，交给第 5 步如实暴露。
function weightsProblem(manifest, checkpoints) {
  const call = (manifest && manifest.call && typeof manifest.call === 'object') ? manifest.call : null
  if (!call) return null
  if (call.weights !== undefined) {
    if (call.weights === 'self') return null
    return { field: 'call.weights', why: `写的是 ${JSON.stringify(call.weights)}，只能是 "self"（引擎自己找权重）；要把权重传给引擎就别写这一项` }
  }
  const rt = (manifest && manifest.runtime) || {}
  const where = typeof checkpoints === 'string' && checkpoints.trim()
    ? checkpoints
    : (typeof rt.checkpoints === 'string' ? rt.checkpoints.trim() : '')
  if (!where) return null
  const has = (v) => typeof v === 'string' && v.includes(CHECKPOINTS_TOKEN)
  const kind = call.kind || 'python'
  if (kind === 'cli') {
    if ((Array.isArray(call.argv) ? call.argv : []).some(has)) return null
    return { field: 'call.argv',
      why: '没有一个词带 {checkpoints}：引擎不知道权重在哪。把权重参数写成 "--某开关", "{checkpoints}"；引擎自己找权重就写 call.weights = "self"' }
  }
  const init = (call.init_args && typeof call.init_args === 'object') ? call.init_args : {}
  if (Object.values(init).some(has)) return null
  return { field: 'call.init_args',
    why: '没有一项是 {checkpoints}：引擎不知道权重在哪。在 init_args 里把权重参数写成 "{checkpoints}"（或 "{checkpoints}/文件名"）；引擎自己找权重就写 call.weights = "self"' }
}

// orphanedWeightSetters：call.weight_setters 里声明了、但对应参数不在 params.call_time
//   里的那些名字。宿主永远收不到这个值，setter 永远不会被调用，热切换能力悄悄失效，
//   但推理本身不受影响（host.py 收不到就直接跳过，不切、不报错）。与 weightsProblem /
//   deadArgsOf 同一个套路：只给清单，不拒收，合成时由 platform_warnings 说出。
function orphanedWeightSetters(call, params) {
  const setters = call && call.weight_setters
  if (!setters || typeof setters !== 'object' || Array.isArray(setters)) return []
  const callTime = new Set((params && params.call_time) || [])
  return Object.keys(setters).filter((name) => !callTime.has(name))
}

function parseCall(manifest, id, checkpoints) {
  const call = manifest.call
  if (!call || typeof call !== 'object') {
    throw bad(id, 'call', '整段都没有')
  }

  // 键表按 kind 取，所以先定 kind。
  const kind = call.kind || 'python'
  if (!CALL_KINDS.includes(kind)) {
    throw bad(id, 'call.kind',
      `写的是 "${kind}"，通用宿主认得的是：${CALL_KINDS.map((k) => `"${k}"`).join(' / ')}`)
  }
  const allowed = CALL_KEYS_BY_KIND[kind]
  for (const k of Object.keys(call)) {
    if (!allowed.includes(k)) {
      throw bad(id, `call.${k}`,
        `在 kind="${kind}" 下不是认得的键（这种形态认得的有：${allowed.join(', ')}）`)
    }
  }

  if (kind === 'python') {
    // 一个引擎可以有多个推理入口，单数字段 call.method 表达不了。两条路互斥：
    //   call.methods：多方法，须配 call.default_method
    //   call.method：单方法
    const multi = call.methods && typeof call.methods === 'object'
    const names = multi ? Object.keys(call.methods) : []
    if (multi) {
      if (!names.length) {
        throw bad(id, 'call.methods', '写了个空对象：不如不写（不写就是单方法）')
      }
      // 两条都写 = 两个权威 = 名片自己跟自己矛盾。必须报错，不许「挑一个」。
      if (call.method) {
        throw bad(id, 'call.method',
          `和 call.methods 同时写了（${names.join(', ')}）：哪一个是权威？`
          + '留一个：多方法用 call.methods + call.default_method，'
          + '单方法用 call.method')
      }
      const def = call.default_method
      if (!def) {
        throw bad(id, 'call.default_method',
          `call.methods 有 ${names.length} 个方法（${names.join(', ')}）但没写默认走哪个`
          + '：不许「取第一个」：那会随名片编辑顺序而漂移')
      }
      if (!names.includes(def)) {
        throw bad(id, 'call.default_method',
          `= ${JSON.stringify(def)}，不在 call.methods 里（现有：${names.join(', ')}）`)
      }
      for (const n of names) {
        const mc = call.methods[n]
        if (!mc || typeof mc !== 'object') {
          throw bad(id, `call.methods.${n}`, '得是个对象')
        }
        if (mc.method !== undefined &&
            (typeof mc.method !== 'string' || !mc.method.trim())) {
          throw bad(id, `call.methods.${n}.method`, '写了就得是非空字符串')
        }
        if (mc.bind !== undefined) {
          if (typeof mc.bind !== 'object' || mc.bind === null) {
            throw bad(id, `call.methods.${n}.bind`, '得是个对象')
          }
          for (const bk of Object.keys(mc.bind)) {
            if (!BIND_SLOTS.includes(bk)) {
              throw bad(id, `call.methods.${n}.bind.${bk}`,
                `不是认得的槽位（认得的有：${BIND_SLOTS.join(', ')}）`)
            }
          }
        }
        for (const flag of ['requires_text', 'requires_ref_audio']) {
          if (mc[flag] !== undefined && typeof mc[flag] !== 'boolean') {
            throw bad(id, `call.methods.${n}.${flag}`, '写 true / false，别写别的')
          }
        }
        if (mc.call_time !== undefined &&
            !Array.isArray(mc.call_time)) {
          throw bad(id, `call.methods.${n}.call_time`,
            '得是一个参数名字符串数组（这个方法认哪些调用期参数）')
        }
      }
    } else {
      for (const k of ['module', 'class', 'method']) {
        if (!call[k] || typeof call[k] !== 'string') {
          throw bad(id, `call.${k}`, '缺了或者不是字符串')
        }
      }
    }
    for (const k of ['module', 'class']) {
      if (!call[k] || typeof call[k] !== 'string') {
        throw bad(id, `call.${k}`, '缺了或者不是字符串')
      }
    }
  } else {
    parseArgv(call, id)
    parseArgs(call, id)
  }

  // cwd 可以不写（不写＝不 chdir）；写了就得是条非空路径。在这里拦，是为了让「名片写错」
  // 在注册时就喊，而不是等宿主起来 chdir 到一个奇怪的地方再报一个看不出根因的错。
  if (call.cwd !== undefined &&
      (typeof call.cwd !== 'string' || !call.cwd.trim())) {
    throw bad(id, 'call.cwd', '写了就得是一条非空路径（不写＝宿主不 chdir）')
  }

  const bind = call.bind
  if (!bind || typeof bind !== 'object') throw bad(id, 'call.bind', '整段都没有')
  for (const k of Object.keys(bind)) {
    if (!BIND_SLOTS.includes(k)) {
      throw bad(id, `call.bind.${k}`, `不是认得的槽位（认得的有：${BIND_SLOTS.join(', ')}）`)
    }
    if (typeof bind[k] !== 'string' || !bind[k].trim()) {
      throw bad(id, `call.bind.${k}`, '得是一个非空字符串')
    }
    // cli 形态下槽位里写的是命令行开关。不以 - 开头的十有八九是把 python 形态的
    // 参数名抄了过来：那会变成一个孤零零的位置参数。
    if (kind === 'cli' && !bind[k].startsWith('-')) {
      throw bad(id, `call.bind.${k}`,
        `写的是 "${bind[k]}"：kind="cli" 下这里要的是命令行开关（如 "--text"），` +
        '不是上游方法的参数名')
    }
  }
  // text 可以不绑：有的引擎不读正文（vc 这类转换已有音频的方法），
  //   它也没有对应的 capability 开关可以表达「不需要文本」，所以缺了不算错。
  //   要文本的那些由宿主按「绑没绑 text」自己判（host.py 的 requires_text）。

  // argv 里的槽位占位符：位置参数没有开关名，只能按位置给值（host.py 的 argv_slot_names）。
  //   同一个槽位两处都声明会把它发两遍，所以在这里就拦下来，不等合成时才报。
  const PATH_PLACEHOLDERS = ['engine_python', 'checkpoints', 'engine_dir', 'root']
  const argvSlots = new Set()
  for (const word of (Array.isArray(call.argv) ? call.argv : [])) {
    for (const m of String(word).matchAll(/\{([a-z_]+)\}/g)) {
      const name = m[1]
      if (BIND_SLOTS.includes(name)) argvSlots.add(name)
      else if (!PATH_PLACEHOLDERS.includes(name)) {
        throw bad(id, 'call.argv',
          `占位符 {${name}} 不认识（认得的只有：${[...PATH_PLACEHOLDERS, ...BIND_SLOTS].map((n) => '{' + n + '}').join(', ')}）`)
      }
    }
  }
  for (const slot of argvSlots) {
    if (bind[slot]) {
      throw bad(id, `call.bind.${slot}`,
        `同一个槽位声明了两次：call.argv 里写了 {${slot}}，这里又给了开关名 "${bind[slot]}"。` +
        '一个槽位只能有一个去处，否则一次合成会把它发两遍')
    }
  }

  const returns = call.returns || 'file'
  // 第三种 "generator"：流式合成的推理方法 yield 一块块音频，不是一次性返回。
  if (returns !== 'file' && returns !== 'bytes' && returns !== 'generator' && returns !== 'dir') {
    throw bad(id, 'call.returns',
      `写的是 "${returns}"，只能是 "file" / "bytes" / "generator" / "dir"`)
  }
  // generator 形态的采样率可以不写：宿主依次取每块自带的、这一项、引擎对象自述的、
  //   capabilities.output_sample_rate，都没有时按兜底值写出并标明来源（host.py _collect_generator）。
  //   写了就得是正整数赫兹：写成别的是写错，不是「没写」。
  if (call.generator_sample_rate !== undefined &&
      !(Number.isInteger(call.generator_sample_rate) && call.generator_sample_rate > 0)) {
    throw bad(id, 'call.generator_sample_rate',
      `写的是 ${JSON.stringify(call.generator_sample_rate)}：要写就写正整数赫兹（如 24000），不确定就别写`,
      `is ${JSON.stringify(call.generator_sample_rate)}: write a positive integer in Hz (such as 24000), or leave it out when unsure`)
  }
  // 每一块的形状，只在 returns="generator" 时有意义；没写就是宿主原生认的 dict 形状。
  //   见 GENERATOR_ITEM_SHAPES 顶部注释与 host.py 的同名表：两边必须是同一张表，
  //   新加一种形状要两边一起改，不是先在一边多认一种。
  if (call.generator_item !== undefined) {
    // 两种写法：字符串（dict / tuple_sr_audio）或对象（attrs 这类要带参数的形状）。
    //   对象只在它对「形状名」有解释时才合法：写个 {"shape": "dict"} 没有额外信息，
    //   却让人以为 dict 也有参数，所以只放行 attrs。
    const spec = call.generator_item
    const specShape = typeof spec === 'string' ? spec : (spec && typeof spec === 'object' && !Array.isArray(spec) ? spec.shape : undefined)
    if (!GENERATOR_ITEM_SHAPES.includes(specShape)) {
      throw bad(id, 'call.generator_item',
        `写的是 ${JSON.stringify(spec)}，只能是：${GENERATOR_ITEM_SHAPES.map((s) => `"${s}"`).join(' / ')}` +
        '（新增的两种要写成对象时，必须带 "shape"）',
        `is ${JSON.stringify(spec)}, must name one of: ${GENERATOR_ITEM_SHAPES.map((s) => `"${s}"`).join(' / ')}`)
    }
    if (typeof spec === 'string' && specShape === 'attrs') {
      throw bad(id, 'call.generator_item',
        '形状 "attrs" 要带参数（audio 路径），必须写成对象：' +
        '{"shape": "attrs", "audio": "output.audio"}。只写字符串，宿主不知道音频在哪个属性上。')
    }
    if (typeof spec === 'object') {
      if (specShape !== 'attrs') {
        throw bad(id, 'call.generator_item',
          `形状 "${specShape}" 不接受对象写法：它没有参数。直接写字符串 "${specShape}"。`)
      }
      if (typeof spec.audio !== 'string' || !spec.audio.trim()) {
        throw bad(id, 'call.generator_item.audio',
          '形状 "attrs" 必须写 audio（点分属性路径，如 "output.audio"）：' +
          '宿主就是靠它从一块产出里取音频的，猜不出来。')
      }
      if (spec.sample_rate !== undefined && typeof spec.sample_rate !== 'number' && typeof spec.sample_rate !== 'string') {
        throw bad(id, 'call.generator_item.sample_rate',
          '只接受数字（赫兹）或点分路径，其余会让采样率要么取不到、要么被当成路径去取属性。')
      }
    }
  }
  // 上游推理方法不是逐个参数接收，是收一个打包好的 dict（GPT-SoVITS 的
  //   run(self, inputs: dict) 就是这样）。写了就把宿主本来要展开传的那些 kwargs
  //   整个塞进这一个参数名；不是另一份参数表，是同一份东西换个交付方式。
  if (call.pack_kwargs_as !== undefined &&
      (typeof call.pack_kwargs_as !== 'string' || !call.pack_kwargs_as.trim())) {
    throw bad(id, 'call.pack_kwargs_as', '写了就得是一个非空字符串（上游那个参数的名字）')
  }
  // 权重热切换：某个调用期参数（如 gpt_model）不是推理方法自己的参数，
  //   是「先调一下这个方法，再推理」的指令。这里只校验形状写对没写对；
  //   参数名是否真的在 params.call_time 里（写了却到不了宿主，setter 永远不会被调用）
  //   拼得出一次尝试：host.py 收不到这个值时只是直接跳过，不切、不报错，推理照常进行，
  //   热切换这一项能力悄悄失效而已。不在这里拒收，由 orphanedWeightSetters()
  //   只给清单，合成时 platform_warnings 说出（与 weightsProblem/deadArgsOf 同一个套路）。
  if (call.weight_setters !== undefined) {
    if (!call.weight_setters || typeof call.weight_setters !== 'object' || Array.isArray(call.weight_setters)) {
      throw bad(id, 'call.weight_setters', '写了就得是一个对象：调用期参数名 → { method, arg }')
    }
    for (const [pname, setter] of Object.entries(call.weight_setters)) {
      const at = `call.weight_setters.${pname}`
      if (!setter || typeof setter !== 'object' || Array.isArray(setter)) {
        throw bad(id, at, '得是一个对象，形如 { "method": "init_t2s_weights", "arg": "weights_path" }')
      }
      for (const k of ['method', 'arg']) {
        if (typeof setter[k] !== 'string' || !setter[k].trim()) {
          throw bad(id, `${at}.${k}`, '缺了或者不是非空字符串')
        }
      }
    }
  }
  // 原生库对加载顺序敏感的引擎：import 前要设哪些环境变量、按什么顺序预 import
  //   哪些模块。类型写错（不是对象/数组、条目不是字符串）是「拼出来必错」：
  //   os.environ.setdefault 收到非字符串会抛 TypeError，__import__ 收到非字符串
  //   同样抛 TypeError，没有一次能跑通，与 call.cwd 同一类判据。
  if (call.preimport_env !== undefined) {
    if (!call.preimport_env || typeof call.preimport_env !== 'object' || Array.isArray(call.preimport_env)) {
      throw bad(id, 'call.preimport_env', '写了就得是一个对象：环境变量名 → 值')
    }
    for (const [key, val] of Object.entries(call.preimport_env)) {
      if (typeof val !== 'string' || !val) {
        throw bad(id, `call.preimport_env.${key}`, '值必须是非空字符串')
      }
    }
  }
  if (call.preimport_modules !== undefined) {
    if (!Array.isArray(call.preimport_modules)) {
      throw bad(id, 'call.preimport_modules', '写了就得是一个字符串数组（import 的先后顺序就是数组顺序）')
    }
    for (const m of call.preimport_modules) {
      if (typeof m !== 'string' || !m.trim()) {
        throw bad(id, 'call.preimport_modules', '里面有不是非空字符串的项')
      }
    }
  }
  // call.append_sys_path：import 引擎自己的模块之前，把这些目录追加进 sys.path
  //   末尾（不是像 runtime.verify.sys_path 那样插到最前面）。字符串数组，元素
  //   可以带 {checkpoints}/{engine_dir} 这类占位符，host.py 自己展开。
  if (call.append_sys_path !== undefined) {
    if (!Array.isArray(call.append_sys_path)) {
      throw bad(id, 'call.append_sys_path', '写了就得是一个字符串数组')
    }
    for (const p of call.append_sys_path) {
      if (typeof p !== 'string' || !p.trim()) {
        throw bad(id, 'call.append_sys_path', '里面有不是非空字符串的项')
      }
    }
  }
  // call.param_aliases：调用期参数名的改名表，旧名字（规范名/配方名）->
  //   上游真正认的参数名。与 maps（界面词汇 -> 调用期参数名，在 Node 侧完成）
  //   是另一层：到了这里 kwargs 已经是调用期参数，这一步只解决「同一个调用期
  //   参数在上游代码里换了名字」这种情况。
  if (call.param_aliases !== undefined) {
    if (!call.param_aliases || typeof call.param_aliases !== 'object' || Array.isArray(call.param_aliases)) {
      throw bad(id, 'call.param_aliases', '写了就得是一个对象：旧参数名 -> 新参数名')
    }
    for (const [oldName, newName] of Object.entries(call.param_aliases)) {
      if (typeof newName !== 'string' || !newName.trim()) {
        throw bad(id, `call.param_aliases.${oldName}`, '值必须是非空字符串')
      }
    }
  }
  // call.hooks：调用前后各执行一次的副作用通道（设置/清理全局状态这类，根本
  //   不是上游推理方法的参数，字段描述不了「这是数据」，只能描述「这是一个
  //   动作」）。before / after 各自可选，形如
  //   { module, function, bind: {钩子参数名: 调用期参数名}, consumes: [...] }
  //   （consumes 只对 before 有意义：钩子读完这些调用期参数后把它们从 kwargs
  //   摘掉，不让它们混进最终发给上游的参数里）。
  if (call.hooks !== undefined) {
    if (!call.hooks || typeof call.hooks !== 'object' || Array.isArray(call.hooks)) {
      throw bad(id, 'call.hooks', '写了就得是一个对象：{ before, after } 任选其一或两者都写')
    }
    const hookPhases = ['before', 'after']
    for (const k of Object.keys(call.hooks)) {
      if (!hookPhases.includes(k)) {
        throw bad(id, `call.hooks.${k}`, `只认 before / after，不认 ${k}`)
      }
    }
    for (const phase of hookPhases) {
      const hook = call.hooks[phase]
      if (hook === undefined) continue
      const at = `call.hooks.${phase}`
      if (!hook || typeof hook !== 'object' || Array.isArray(hook)) {
        throw bad(id, at, '得是一个对象：{ module, function, bind, consumes }')
      }
      for (const k of ['module', 'function']) {
        if (typeof hook[k] !== 'string' || !hook[k].trim()) {
          throw bad(id, `${at}.${k}`, '缺了或者不是非空字符串')
        }
      }
      if (hook.bind !== undefined) {
        if (!hook.bind || typeof hook.bind !== 'object' || Array.isArray(hook.bind)) {
          throw bad(id, `${at}.bind`, '得是一个对象：钩子参数名 -> 调用期参数名')
        }
        for (const [hookArg, callTimeName] of Object.entries(hook.bind)) {
          if (typeof callTimeName !== 'string' || !callTimeName.trim()) {
            throw bad(id, `${at}.bind.${hookArg}`, '值必须是非空字符串')
          }
        }
      }
      if (hook.consumes !== undefined) {
        if (phase !== 'before') {
          throw bad(id, `${at}.consumes`, 'consumes 只在 before 下有意义，after 不认')
        }
        if (!Array.isArray(hook.consumes)) {
          throw bad(id, `${at}.consumes`, '写了就得是一个字符串数组')
        }
        for (const name of hook.consumes) {
          if (typeof name !== 'string' || !name.trim()) {
            throw bad(id, `${at}.consumes`, '里面有不是非空字符串的项')
          }
        }
      }
    }
  }
  // call.init_chain：在最终 klass(**init_args) 之前，先按顺序构造几个中间
  //   对象。每一步：{ as, module, class, init_args, set_attrs }。as 是这一步
  //   产物的别名，最终 call.init_args 里写 "$别名"（整串匹配，不是占位符
  //   展开）引用它。
  if (call.init_chain !== undefined) {
    if (!Array.isArray(call.init_chain)) {
      throw bad(id, 'call.init_chain', '写了就得是一个数组')
    }
    const seenAliases = new Set()
    call.init_chain.forEach((step, i) => {
      const at = `call.init_chain[${i}]`
      if (!step || typeof step !== 'object' || Array.isArray(step)) {
        throw bad(id, at, '得是一个对象：{ as, module, class, init_args, set_attrs }')
      }
      for (const k of ['as', 'module', 'class']) {
        if (typeof step[k] !== 'string' || !step[k].trim()) {
          throw bad(id, `${at}.${k}`, '缺了或者不是非空字符串')
        }
      }
      if (seenAliases.has(step.as)) {
        throw bad(id, `${at}.as`, `别名 "${step.as}" 跟前面某一步重了，每一步的别名必须唯一`)
      }
      seenAliases.add(step.as)
      if (step.init_args !== undefined
          && (!step.init_args || typeof step.init_args !== 'object' || Array.isArray(step.init_args))) {
        throw bad(id, `${at}.init_args`, '写了就得是一个对象')
      }
      if (step.set_attrs !== undefined
          && (!step.set_attrs || typeof step.set_attrs !== 'object' || Array.isArray(step.set_attrs))) {
        throw bad(id, `${at}.set_attrs`, '写了就得是一个对象')
      }
    })
  }
  // returns=file ⇒ 宿主要开一个临时文件塞给上游，它必须知道那个参数叫什么。
  // returns=dir 同理，只是给的是临时目录：两种都要把这个槽位绑上。
  //   写成 argv 里的 {output_path} 也算给了去处：位置参数没有开关名可绑。
  if ((returns === 'file' || returns === 'dir') && !bind.output_path && !argvSlots.has('output_path')) {
    throw bad(id, 'call.bind.output_path',
      `缺了：call.returns = "${returns}" 时宿主` +
      (returns === 'file' ? '要把临时文件路径递给上游' : '要把临时目录递给上游') +
      '；写进 call.bind，或在 call.argv 里写成 {output_path}')
  }

  // 参考音频：名片声明了 requires_reference_audio 而没绑槽位时，平台不再拦：
  //   尝试照常发生，引擎说什么由它的输出透明带回；平台自己知道「本次没带参考音频」
  //   这件事，在合成响应的 platform_warnings 里如实说（见 synthesisService）。

  // 权重：call.weights 写了 "self" 以外的值是写错，当场拒收；名片写了落点却没交给引擎
  //   拼得出一次尝试，不拒收，合成时由 platform_warnings 说出。
  const wp = weightsProblem(manifest, checkpoints)
  if (wp && wp.field === 'call.weights') throw bad(id, 'call.weights', wp.why)

  // call.seed 没写不再是拒收理由：宿主按 "none" 处理并打告警行（host.py SeedPlan），
  //   可复现性声明是增强，不是门槛。

  return JSON.parse(JSON.stringify(call))
}

  // params：加载期 / 调用期两套白名单，独立于 `payload_keys`，二者不可互相顶替：那会让
  // 「加载期参数出现在调用里」和「不认识的参数」两道 400 判错。区别是生命周期，不是风格：
  //   load_time  构造引擎对象时用，改它要重启进程
  //   call_time  每次推理都可以不一样
function parseParams(manifest, id) {
  const params = manifest.params || {}
  if (typeof params !== 'object') throw bad(id, 'params', '不是一个对象')

  const out = {}
  for (const slot of ['load_time', 'call_time']) {
    const v = params[slot]
    // 缺省按空数组处理：没有可调参数的引擎是合法状态（cli 引擎常常一个旋钮都没有）。
    //   平台保存名片时只在「没有 parameters 字段」时补 params，而 parameters 写成
    //   空数组同样合法 ⇒ 缺省必须容忍，否则那种名片永远过不了这道解析。
    //   「不是数组」「里面有不是字符串的项」仍然拒收：那是真写错了。
    if (v === undefined) { out[slot] = []; continue }
    if (!Array.isArray(v)) throw bad(id, `params.${slot}`, '不是数组')
    for (const k of v) {
      if (typeof k !== 'string' || !k) {
        throw bad(id, `params.${slot}`, '里面有不是字符串的项')
      }
    }
    out[slot] = v.slice()
  }

  // 同一个名字不能既是加载期又是调用期：那样两道 400 会互相打架，
  // 而且没人说得清改了它到底要不要重启。
  const both = out.load_time.filter((k) => out.call_time.includes(k))
  if (both.length) {
    throw bad(id, 'params', `这些名字同时出现在 load_time 和 call_time 里：${both.join(', ')}`)
  }

  if (params.schema !== undefined) out.schema = params.schema
  return out
}

// output_formats：「要 mp3」那条 400 的判据。不写 = 只出 wav：宿主本来就只会把字节
// 原样送回，转码是平台上层的事。
function parseOutputFormats(manifest, id) {
  const raw = manifest.output_formats
  if (raw === undefined || raw === null) return ['wav']
  if (!Array.isArray(raw) || !raw.length) {
    throw bad(id, 'output_formats', '要么别写（默认 ["wav"]），要么写一个非空数组')
  }
  return raw.map((f) => String(f).toLowerCase())
}

/**
 * @param {object} [opts]
 * @param {string} [opts.checkpointsOverride]  这一次要用哪一份模型（绝对路径）。
 * @param {object} [opts.slotPaths]  逐位送进去的那一份路径（位名 → 路径，绝对），
 *   由启动计划算出（launchPlan.js 的 slot_paths）。
 *
 * 覆盖必须落在这份 profile_json 的 `runtime.checkpoints` 上：宿主填 `init_args` 里的
 * `{checkpoints}` 时读的是这份文件，不看启动命令行。
 * 写绝对路径：宿主侧 join 到绝对路径会直接采用它，相对路径要多一个「项目根在哪」的假设。
 * 每一位的路径落在 `runtime.slot_paths` 上，同一条理由；磁盘规则由启动计划那侧算，
 * 宿主不重算：同一个事实两处写，迟早不一致。
 */
function buildHostProfile(id, env = process.env, opts = {}) {
  // opts.enginesDir / opts.localRoot 原样交给 resolveEngineProfile：引擎在哪个 engines/ 目录、
  //   本机记录在哪个根，由起引擎的那一方说了算（见 spawnEngine.js）。
  const where = { enginesDir: opts && opts.enginesDir, localRoot: opts && opts.localRoot }
  const profile = resolveEngineProfile(id, env, where)
  const manifest = requireEngine(id, { enginesDir: where.enginesDir })
  const parsedParams = parseParams(manifest, id)
  // 权重绑定校验只问「名片声明了落点却没交给引擎」；落点的运行期取值（记录>声明>约定）
  //   由 launchPlan / 宿主交接层注入，不在这里参与校验：约定兜底不该把没声明的名片拦下。
  const rtDeclared = (profile && profile.runtime && typeof profile.runtime.checkpoints === 'string')
    ? profile.runtime.checkpoints.trim() : null
  const call = parseCall(manifest, id, (opts && opts.checkpoints) || rtDeclared)
  const requestedLoad = opts && opts.loadParams
  if (requestedLoad !== undefined && (!requestedLoad || typeof requestedLoad !== 'object' || Array.isArray(requestedLoad))) {
    throw bad(id, 'load_params', '必须是对象')
  }
  const loadParams = requestedLoad || {}
  // 运行设备也走这条启动参数通道：名片里它可能还列在 params.call_time（旧格式名片
  //   就是这么写的），但设备是进程启动时定下来的，不能在每次请求里换。这里按
  //   call.args 上的 role 把它认出来，允许它作为 loadParams 进来，名片一张都不用改。
  const deviceNames = Object.entries(call.args || {})
    .filter(([, e]) => e && e.role === 'device')
    .map(([name]) => name)
  const loadAllowed = new Set([...parsedParams.load_time, ...deviceNames])
  const unknownLoad = Object.keys(loadParams).filter((name) => !loadAllowed.has(name))
  if (unknownLoad.length) {
    throw bad(id, 'load_params', `既不是 load_time 参数，也不是名片声明的运行设备：${unknownLoad.join(', ')}`)
  }
  if (Object.keys(loadParams).length) {
    call.init_args = Object.assign({}, call.init_args || {}, loadParams)
  }
  const out = Object.assign({}, profile, {
    call,
    params: parsedParams,
    output_formats: parseOutputFormats(manifest, id),
  })
  // 落点注入：profile_json 的 runtime.checkpoints 恒有确定值（记录 > 名片遗留 > 约定），
  //   宿主填 init_args / argv 里的 {checkpoints} 只认这份文件。名片声明了就用声明的
  //   （同一链序下值一致）；没声明时注入约定兜底，解耦后的名片不再断粮。
  const ckptLib = require('./checkpoints')
  const ckptAppDir = where.enginesDir
    ? nodePath.dirname(where.enginesDir)
    : require('../paths').APP_DIR
  const ckptLoc = ckptLib.resolveWeightsLocation(
    ckptAppDir, profile.id, ckptLib.declaredCheckpointsOf(manifest))
  if (ckptLoc) {
    out.runtime = Object.assign({}, out.runtime, { checkpoints: ckptLoc.path })
  }
  const over = opts && opts.checkpointsOverride
  if (over) {
    // 不改 profile.runtime 本体：那是解析结果，可能被别人共享着。
    out.runtime = Object.assign({}, out.runtime, { checkpoints: String(over) })
  }
  const slotPaths = opts && opts.slotPaths
  if (slotPaths && Object.keys(slotPaths).length) {
    out.runtime = Object.assign({}, out.runtime, { slot_paths: slotPaths })
  }
  return out
}

/**
 * 把这份 JSON 写到 spawn 之前它该在的地方。写只有这一处：两边各写一遍，就会有两条启动路径
 * 读到不同的内容。
 *
 * 解析失败要原样抛出去：报错是点名的（哪个引擎、哪个字段、为什么），包一层「写文件失败」
 * 会把唯一有用的那句话盖掉。
 */
function writeHostProfileTo(id, dest, opts) {
  const fs = require('node:fs')
  const path = require('node:path')
  const profile = buildHostProfile(id, process.env, opts || {})
  const text = JSON.stringify(profile, null, 2) + '\n'
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, text, 'utf8')
  return Buffer.byteLength(text)
}

module.exports = {
  buildHostProfile, writeHostProfileTo,
  weightsProblem, deadArgsOf, orphanedWeightSetters, CHECKPOINTS_TOKEN,
  CALL_KEYS, BIND_SLOTS, CALL_KINDS, CALL_KEYS_BY_KIND, ARG_STYLES, GENERATOR_ITEM_SHAPES,
  // 单独导出是为了让「消息成对、标点不重」能被直接测到。
  hostContractError: bad,
}
