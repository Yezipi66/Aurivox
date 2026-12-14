'use strict'
// 可选能力的接线守卫：填了开关 → 前端长控件 → 请求带值 → 引擎参数 → host 展开。
// 断在任意一环，症状都是「界面有这一格、填了没效果」，且不报错。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..', '..', '..')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')

test('引擎列表把可选能力送到前端：没填就不吐输出格式', () => {
  const src = read('lib/routes/engines.js')
  assert.ok(/declared_inputs: declared/.test(src), '引擎列表要下发可选能力名单')
  assert.ok(/declaredInputs\(manifest && manifest\.call\)/.test(src),
    '名单从名片 call.args 派生，不从别处猜')
  assert.ok(/output_formats: Array\.isArray\(manifest && manifest\.output_formats\)/.test(src),
    '输出格式没填时连字段都不吐')
})

test('合成服务把选中音频并进引擎参数，且只认名片写过的名字', () => {
  const src = read('lib/services/synthesisService.js')
  assert.ok(/req\.body && req\.body\.audio_inputs/.test(src), '要接住界面的 audio_inputs')
  assert.ok(/resolveAudioArgs\(manifest && manifest\.call, picked\)/.test(src),
    '只认名片写过的参数名')
  assert.ok(/cfg\.engine_params = \{ \.\.\.\(cfg\.engine_params \|\| \{\}\), \.\.\.out \}/.test(src),
    '要并进 cfg.engine_params，host 才收得到')
  assert.ok(/pathResolver\.resolveManagedRef/.test(src), '相对路径要转成绝对路径')
})

test('合成页只在名片写过长控件与发字段', () => {
  const gen = read('web/src/components/generate/GenerateTab.jsx')
  const panel = read('web/src/components/generate/AdvancedParamsPanel.jsx')
  assert.ok(/declared_inputs \|\| \[\]\)/.test(gen), '名单来自引擎对象')
  assert.ok(/audio_inputs: Object\.keys\(audioValues\)/.test(gen), '有选中才发请求字段')
  assert.ok(/\(audioInputs \|\| \[\]\)\.map/.test(panel), '按名单逐项长控件')
  assert.ok(/\(outputFormats \|\| \[\]\)\.length > 0/.test(panel), '写了输出格式才长下拉')
})

test('向导可选能力区：音频空行可直接填开关名，不再区分单选/多选', () => {
  const src = read('tools/engine-wizard/editor/OptionalCapabilities.jsx')
  // 名片没有音频项时本区直接给一个空行填开关（与引擎配置区的运行设备格同一口径），
  //   填了就写 role=audio_ref 并进白名单，host 才收得到。
  //   写白名单那一步在 callWhitelist.js（新老名片两种写法不同），这里只验它被调用了。
  assert.ok(/addAudio/.test(src), '音频空行填开关要直接开能力')
  assert.ok(/role: 'audio_ref'/.test(src), '新声明的音频项要带角色')
  const addFn = /const addAudio = \([\s\S]*?\n  \}\)/.exec(src)
  assert.ok(addFn, '找不到 addAudio 的函数体')
  assert.ok(/withCallKey\([\s\S]*?name, true, 'file'\)/.test(addFn[0]),
    '否则 host 会静默丢掉请求里带的值')
  // Picker 一律是多选列表，不再区分单选/多选：9886 那边整段按多选数组处理。
  assert.ok(!/t\('Multiple', '多选'\)/.test(src), '音频区不再有单选/多选下拉')
  assert.ok(!/Add audio input|Add weight slot/.test(src), '音频与权重都不再逐行加')
  assert.ok(/setWeights/.test(src) && /setFormats/.test(src), '多权重位与输出格式都能编辑')
})

test('可选能力填的是开关名：名片不承载运行时的取值', () => {
  const src = read('tools/engine-wizard/editor/OptionalCapabilities.jsx')
  const dev = read('tools/engine-wizard/editor/DeviceField.jsx')
  assert.ok(!/readFlagValue|writeFlagValue|call\.argv/.test(src),
    '可选能力不把运行时的值写进名片 argv')
  assert.ok(/placeholder="--device"/.test(dev), '运行设备格填的是开关，放在引擎配置区')
  assert.ok(/placeholder="--format"/.test(src), '输出格式格填的是开关')
  assert.ok(/role: \(args\[name\] && args\[name\]\.role\) \|\| 'output_format'/.test(src),
    '格式开关要带角色：填了开关名就补上 role，前端才长格式下拉')
  const fmtFn = /const setFormatFlag = \([\s\S]*?\n  \}\)/.exec(src)
  assert.ok(fmtFn, '找不到 setFormatFlag 的函数体')
  assert.ok(/withCallKey\([\s\S]*?name, true, 'text'\)/.test(fmtFn[0]),
    '声明开关要同时进白名单（callWhitelist），host 才收得到')
})

test('输出格式透传：前端按声明发值，服务端并进引擎参数，宿主按白名单展开', () => {
  const gen = read('web/src/components/generate/GenerateTab.jsx')
  const svc = read('lib/services/synthesisService.js')
  const prof = read('lib/engines/hostProfile.js')
  const decl = read('lib/engines/declaredInputs.js')
  const scan = read('tools/engine-wizard/editor/scanAutofill.js')
  assert.ok(/x\.role === 'output_format'/.test(gen), '下拉只在声明了格式开关时长出来')
  assert.ok(/format_input: formatDecl/.test(gen), '选中的格式按声明的参数名发')
  assert.ok(/resolveFormatArg\(/.test(svc) && /cfg\.engine_params/.test(svc), '服务端并进引擎参数')
  assert.ok(/'output_format'/.test(prof), '角色白名单收 output_format')
  assert.ok(/formatInput/.test(decl) && /resolveFormatArg/.test(decl), '名单与透传同一真源')
  assert.ok(/format_arg/.test(scan), '嗅探要带出格式开关，并把名字写进 call_time')
})

test('七类可选能力收在同一区，区标题统一且默认展开；运行设备在引擎配置区', () => {
  const src = read('tools/engine-wizard/editor/OptionalCapabilities.jsx')
  const opt = read('tools/engine-wizard/editor/OptionalConfig.jsx')
  const dev = read('tools/engine-wizard/editor/DeviceField.jsx')
  assert.ok(/t\('Optional capabilities', '可选能力'\)/.test(src), '区标题用统一名字')
  assert.ok(!/平台声明|Platform declarations/.test(src), '区里不再出现旧名字')
  assert.ok(/React\.useState\(true\)/.test(src), '重要但非必填，默认展开')
  for (const [re, what] of [
    [/Reference text/, '参考文本'],
    [/Auxiliary reference audio/, '辅助参考音频'],
    [/Slot name/, '权重位'],
    [/Output format switch/, '输出格式'],
    [/Language parameter/, '语种'],
    [/Pronunciation delivery/, '读音'],
  ]) assert.ok(re.test(src), `${what}要收进同一区`)
  assert.ok(!/Add audio input|Add weight slot/.test(src),
    '音频与权重都直接横排，不再逐行加')
  assert.ok(!/t\('Multiple', '多选'\)/.test(src),
    '音频区不再有单选/多选下拉，picker 一律是选列表')
  assert.ok(/<OptionalCapabilities\b/.test(opt), '可选能力挂在可选参数区')
  assert.ok(/<DeviceField\b/.test(opt), '运行设备挂在引擎配置区，不散落在可选能力里')
  assert.ok(!/t\('Runtime device'/.test(src), '可选能力区不再摆运行设备那一格')
  assert.ok(/Runtime device/.test(dev), '运行设备那一格在 DeviceField.jsx')
})

test('语种格把 maps.text_lang 与 language.param 写在同一次落点里', () => {
  const src = read('tools/engine-wizard/editor/OptionalCapabilities.jsx')
  // declareLang 是语种落点的唯一写入口：两处必须一起出现。
  const start = src.indexOf('function declareLang')
  assert.ok(start >= 0, '语种落点要有唯一写入口')
  const body = src.slice(start, src.indexOf('\n}\n', start))
  assert.ok(/text_lang: name/.test(body) && /param: name/.test(body),
    'language.param 与 maps.text_lang 分在两次写里，中间任何一次保存都可能交出两处不一致的名片：名片加载时当场抛')
  assert.ok(/p\.call_time = \[\.\.\.ct, name\]/.test(body),
    'CORE_KEYS 不含 text_lang：不在 call_time 白名单里的键，请求带过去被宿主 400')
  assert.ok(!/role: 'text_lang'/.test(src),
    '合法 role 只有 device / audio_ref / output_format 三个，写了别的 hostProfile 当场抛；语种的值由平台按 maps 喂，不是前端某个控件喂的')
  assert.ok(/cur\.call\.kind === 'cli'/.test(body) && /if \(!args\[name\]\)/.test(body),
    '开关项只在 CLI 形态需要，且已有形状不许被覆盖')
})

test('语种格不替新版名片写 params：那份白名单只从 parameters[] 派生', () => {
  const src = read('tools/engine-wizard/editor/OptionalCapabilities.jsx')
  const start = src.indexOf('function declareLang')
  const body = src.slice(start, src.indexOf('\n}\n', start))
  // 平台校验「参数只能声明一次」：新版 parameters[] 与旧字段 params 并存 ⇒ 整份名片无效。
  //   新版名片的 call_time 是从 parameters[].phase 派生的，这一格再写一遍就是自相矛盾。
  const gate = body.indexOf('!Array.isArray(cur.parameters)')
  assert.ok(gate >= 0,
    '用了新版参数表的名片被语种格补一个 params，平台会抛「同时写了新版 parameters 和旧字段 params」：白名单这一处要按名片形状分岔')
  const write = body.indexOf('p.call_time = [...ct, name]')
  assert.ok(write >= 0 && gate < write,
    '门要挡在写 params 之前：写在后面等于没挡')
  assert.ok(/Array\.isArray\(m\.parameters\)/.test(src),
    '界面要认出名片用的是哪一版参数表：不写白名单时得说清那一格去哪一栏补，否则值到不了引擎')
})

test('语种开关那一格只在 CLI 形态出现：python 形态用不上 call.args', () => {
  const src = read('tools/engine-wizard/editor/OptionalCapabilities.jsx')
  assert.ok(/\{call\.kind === 'cli' && \(/.test(src),
    '按 call.kind 判形再渲染：python 形态画一个没人填的开关格，名片里就真会多出没人用的 call.args 项')
  assert.ok(/placeholder="--language"/.test(src), '开关格给的是提示不是值：没声明就是没声明')
})

test('读音格守住 inline 与模板的双向耦合，三个投递方式全取消时 pron 整段收走', () => {
  const src = read('tools/engine-wizard/editor/OptionalCapabilities.jsx')
  assert.ok(/!picked\.has\('inline'\)\) delete next\.inline_template/.test(src),
    'modes 里没有 inline 却留着模板，名片校验抛「这段模板没有出口会用」')
  assert.ok(/\{pronModes\.includes\('inline'\) && \(/.test(src),
    '勾了 inline 才长出模板那一格：inline 必填模板，格子里要看得见它欠着')
  assert.ok(/if \(!modes\.length\) \{ delete out\.pron; return out \}/.test(src),
    '写了 pron 却没有 modes 是名片校验当场抛的空段：这台引擎收不了读音就别写这一段')
  assert.ok(/DELIVERY_MODES\.filter\(\(x\) => picked\.has\(x\)\)/.test(src),
    'modes 按平台词表定序而不是点击顺序：名片是机器读的，点击顺序会让同一份声明写出两种排法')
})

// 词表镜像守卫：editor/ 是 vite 打包的浏览器侧代码，引不进 lib/engines/profile/pron.js
//   那份服务端 CommonJS 模块，所以向导本地抄了一排词。抄来的那份必须与契约逐字相等，
//   两边各漂各的症状是界面勾得出一个引擎不收的投递方式，全是静默的错。
function wordList (src, name) {
  const m = new RegExp(`const ${name} = (?:Object\\.freeze\\()?\\[([^\\]]*)\\]`).exec(src)
  assert.ok(m, `两份源码里找不到 ${name} 的词表`)
  return (m[1].match(/'[^']*'/g) || []).map((s) => s.slice(1, -1))
}

test('向导这一区不许与 pron 契约各写一份词表', () => {
  const jsx = read('tools/engine-wizard/editor/OptionalCapabilities.jsx')
  const contract = read('lib/engines/profile/pron.js')
  for (const name of ['DELIVERY_MODES', 'NOTATIONS']) {
    assert.deepStrictEqual(wordList(jsx, name), wordList(contract, name),
      `${name} 向导这份与契约那份不一致（成员与顺序都要逐字相等）：界面画出的入口与名片认的词各走各的`)
  }
})

test('语种格永远可填：参数名那一格不再被「没声明就不渲染」的整体门挡住', () => {
  const src = read('tools/engine-wizard/editor/OptionalCapabilities.jsx')
  // 参数名那一格是永远渲染的空行：名片没声明时靠 wz-unset + placeholder 说话，
  //   不再被一个把它一起挡掉的整体门藏起来（平台不替这台引擎断定它那个键叫什么）。
  const paramField = src.indexOf("t('Language parameter'")
  const firstGate = src.indexOf("langNameNow !== '' && (")
  assert.ok(paramField >= 0, '参数名那一格要一直在')
  assert.ok(firstGate > paramField,
    '把参数名那一格一起挡住的整体门要拆掉：否则空名片连填都没处填，靠猜的起点按钮又会长回来')
  // 值域与默认值是挂在某个落点上的：参数名没填前出现它们等于开一个写不进名片的格子。
  assert.ok(firstGate >= 0 && firstGate < src.indexOf("t('Value range'"),
    '取值范围/默认值仍按参数名非空才出现')
})

test('读音三个勾永远渲染，记法那一块仍按 pronSec 挡', () => {
  const src = read('tools/engine-wizard/editor/OptionalCapabilities.jsx')
  const pronGate = src.indexOf('{pronSec && (')
  // 三个投递方式不再有按 pronSec 挡的整体门：名片没声明时也要能勾出第一个。
  assert.ok(pronGate > src.indexOf('DELIVERY_MODES.map('),
    '三个 checkbox 不许再被 pronSec 挡：勾第一个才时长出 pron 段，这是 setPronMode 的口径')
  // 记法那一块要留着按 pronSec 挡：pron.modes 是这一段唯一必填的键，
  //   没有 pron 段时先让人加记法行，会交出一份没有 modes 的名片，平台当场抛。
  assert.ok(pronGate >= 0 && pronGate < src.indexOf("t('Notation'"),
    '记法那一块仍要按 pronSec 挡：没 modes 的 pron 段名片校验当场抛')
})

test('七类都不靠起点按钮：语种与读音不猜，输出格式与权重位常驻空行', () => {
  const src = read('tools/engine-wizard/editor/OptionalCapabilities.jsx')
  assert.ok(!/\{!langSec && \(/.test(src),
    '语种起点按钮要废掉：它替这台引擎断定键叫 text_lang，是平台猜的')
  assert.ok(!/\{!pronSec && \(/.test(src),
    '读音起点按钮要废掉：它替这台引擎断定收带外那一种投递，也是平台猜的')
  assert.ok(!/\+ \{t\('Language', '语种'\)\}/.test(src), '不再有「+ 语种」按钮')
  assert.ok(!/\+ \{t\('Pronunciation', '读音'\)\}/.test(src), '不再有「+ 读音」按钮')
  // 输出格式与权重位改成常驻空行之后，区尾那两个「添加」一并撤掉：
  //   同一个动作两处入口，人会在区尾点一次、再到框里点一次。
  assert.ok(!/Add output formats|Add a weight slot/.test(src),
    '输出格式与权重位都默认摆出空行，区尾不再另给起点')
  assert.ok(/box\('format', !flag,/.test(src),
    '输出格式那一框常驻：开关空着时整块弱化，不是整块不画，否则空名片连填都没处填')
  assert.ok(/const withDraft = \(/.test(src) && /withDraft\(readSlots\(m\)\)/.test(src),
    '权重位默认摆出一行空位：没有起点按钮也要能填出第一位')
})
