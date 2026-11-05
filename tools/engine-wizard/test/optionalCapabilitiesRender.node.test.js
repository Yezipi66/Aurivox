'use strict'
// 「可选能力」这一段真的能渲染：白屏是最贵的一类坏法，构建通过也抓不住。
//
// 为什么要有这条：`wizardBuild` 只验模块图能不能打包，**认不出未定义的标识符**
//   （`readSlots is not defined` 是运行时才炸的），于是构建绿、页面白。
//   这里用 jsdom + 真 React 渲染一次，把这一整类「引用了没导入的东西」挡在提交之前。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const { resolveFromRoot, esbuild } = require('../../../lib/testDeps.js')

const EDITOR_DIR = path.join(__dirname, '..', 'editor')
const React = require(resolveFromRoot('react'))
const ReactDOMClient = require(resolveFromRoot('react-dom/client'))
const { JSDOM } = require(resolveFromRoot('jsdom'))
// 输入框要走 React 的合成事件：jsdom 里自己派发 input 事件进不了它的队列。
const { Simulate } = require(resolveFromRoot('react-dom/test-utils'))

// 纯函数模块是 ESM：用项目 Vite 依赖的同一个 esbuild 编成 CJS。
function loadEsm (file) {
  const esb = esbuild()
  const code = esb.transformSync(fs.readFileSync(file, 'utf8'),
    { loader: 'js', format: 'cjs', target: 'node18' }).code
  const mod = { exports: {} }
  // eslint-disable-next-line no-new-func
  new Function('exports', 'require', 'module', code)(
    mod.exports, () => { throw new Error(path.basename(file) + ' 不该有依赖') }, mod)
  return mod.exports
}

function loadJsx (file, stubMap) {
  const esb = esbuild()
  const code = esb.transformSync(fs.readFileSync(path.join(EDITOR_DIR, file), 'utf8'), {
    loader: 'jsx', format: 'cjs', target: 'node18',
  }).code
  const mod = { exports: {} }
  const stub = (id) => {
    for (const [k, v] of Object.entries(stubMap)) {
      if (id === k || id.endsWith(k)) return v
    }
    // 下拉换成了页面内的组件，这里只要能选值就够，交互细节由真组件那条测试守。
    if (id.endsWith('components/common/Select')) return require('./_selectStub.js')
    // 分段框是纯样式常量，渲染与它无关，给一份形状即可。
    if (id.endsWith('./boxStyle')) {
      return { BOX: { marginBottom: 6, padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 6 }, BOX_GAP: 8 }
    }
    throw new Error(file + ' 的依赖不该被求值：' + id)
  }
  // eslint-disable-next-line no-new-func
  new Function('exports', 'require', 'module', '__filename', '__dirname', code)(
    mod.exports, stub, mod, path.join(EDITOR_DIR, file), EDITOR_DIR)
  return mod.exports
}

const OptionalCapabilities = loadJsx('OptionalCapabilities.jsx', {
  react: React,
  'web/src/lib/i18n': { useT: () => ({ t: (en) => en }) },
  './weightSlots': loadEsm(path.join(EDITOR_DIR, 'weightSlots.js')),
  './seedField': loadEsm(path.join(EDITOR_DIR, 'seedField.js')),
  // 白名单那段也是纯函数，用真的：这组用例关心的正是它写出的名片长什么样。
  './callWhitelist': loadEsm(path.join(EDITOR_DIR, 'callWhitelist.js')),
}).default

// 整份文件只起一个页面：React 把事件与根容器绑在 document 上。
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost:5299/',
  pretendToBeVisual: true,
})
const define = (key, value) => {
  Object.defineProperty(global, key, { value, writable: true, configurable: true })
}
define('window', dom.window)
define('document', dom.window.document)
define('navigator', dom.window.navigator)
define('HTMLElement', dom.window.HTMLElement)
define('Element', dom.window.Element)
define('Node', dom.window.Node)
define('getComputedStyle', dom.window.getComputedStyle)
define('requestAnimationFrame', (cb) => setTimeout(() => cb(Date.now()), 0))
define('cancelAnimationFrame', (id) => clearTimeout(id))
const container = dom.window.document.getElementById('root')
const root = ReactDOMClient.createRoot(container)
const settle = () => new Promise((r) => setTimeout(r, 30))

// React 18 的提交与 effect 都走调度器宏任务，固定墙钟的 settle 与它存在顺序竞速：
// 事件循环在计时器到期前停顿一次，断言就落在提交之前，全量并行时表现为偶发失败。
// act 在返回前把这些工作全部收尾，交互与断言之间不再有竞速窗口。
// IS_REACT_ACT_ENVIRONMENT 是 act 生效的开关。
global.IS_REACT_ACT_ENVIRONMENT = true
const act = React.act

// python 形态的名片：没有 argv，走 call.module / class / method。
// 全局播种只在这种形态下有意义，所以用它验那一支。
const pyManifest = () => ({
  contract_version: 2,
  id: '',
  label: 'Demo',
  call: { kind: 'python', module: 'demo', class: 'Up', method: 'infer',
    bind: { text: 'text', output_path: 'output_path' }, returns: 'file', seed: 'none' },
  weights: [],
  params: { load_time: [], call_time: [], schema: {} },
})

const cliManifest = (weights) => ({
  contract_version: 2,
  id: '',
  label: 'Demo',
  call: {
    kind: 'cli',
    argv: ['{engine_python}', '-m', 'demo.cli'],
    bind: { text: '--text', output_path: '--out' },
    seed: 'none',
  },
  weights,
  params: { load_time: [], call_time: [], schema: {} },
})

// 每个用例换一个 key 让组件重新挂载：槽位草稿是组件内部状态，
// 不重挂的话上一个用例的草稿会盖住这一份名片。
let mountSeq = 0
async function show (manifest) {
  mountSeq += 1
  await act(async () => {
    root.render(React.createElement(OptionalCapabilities, {
      key: 'm' + mountSeq, manifest, onChange: () => {},
    }))
  })
  await settle()
}

// 权重位的一行：行首是「第N权重位」标题，行内四格加两个按钮，靠内联 grid 排版。
//   判据用类名，不按「行里有 select」认：规格与出处那一类下拉也会满足这个形状。
const slotRows = () => [...container.querySelectorAll('.wz-weight-row')]

// 分段框：输出格式、辅助参考音频、语种、读音、多权重位各一个，标识是 BOX 那份圆角边框。
const boxes = () => [...container.querySelectorAll('div')]
  .filter((el) => /border-radius:\s*6px/.test(el.getAttribute('style') || ''))

const buttonsOf = (root) => [...root.querySelectorAll('button')].map((b) => b.textContent.trim())

const clickIn = async (re, scope) => {
  const btn = [...(scope || container).querySelectorAll('button')]
    .find((b) => re.test(b.textContent.trim()))
  assert.ok(btn, '找不到按钮：' + re)
  await act(async () => { btn.click() })
  await settle()
}

const mount = async (key, manifest, holder) => {
  await act(async () => {
    root.render(React.createElement(OptionalCapabilities, {
      key,
      manifest,
      onChange: (arg) => { holder.m = typeof arg === 'function' ? arg(holder.m) : arg },
    }))
  })
  await settle()
}

test('单权重引擎也默认摆出第 2 权重位：空行不进名片，减号变灰', async () => {
  const holder = { m: cliManifest([]) }
  await mount('draft-only', holder.m, holder)
  assert.equal(slotRows().length, 1, '默认就摆一位：使用者不必先点一次加号')
  assert.ok(/第2权重位|Weight slot 2/.test(container.textContent),
    '第 1 位在必填区，本区从第 2 位起')
  assert.deepStrictEqual(buttonsOf(slotRows()[0]), ['+', '−'], '加在上、减在下')
  assert.equal(slotRows()[0].querySelectorAll('button')[1].disabled, true,
    '只剩这一位时减号要变灰：再减连行都没有了')
  assert.deepStrictEqual(holder.m.weights || [],
    [], '位名留空的行等于没声明：名片里不该写下这一位')
})

test('点加号长一位、点减号收回；空行始终不进名片', async () => {
  const holder = { m: cliManifest([]) }
  await mount('draft-lines', holder.m, holder)

  await clickIn(/^\+$/, slotRows()[0])
  assert.equal(slotRows().length, 2, '加号要能长出新的一位')
  assert.ok(slotRows().every((row) => row.querySelectorAll('button')[1].disabled === false),
    '两位以上时每一行都能减')

  await clickIn(/^−$/, slotRows()[1])
  assert.equal(slotRows().length, 1, '减号要能把它收回，误点加号不会越积越多')
  assert.equal(holder.m.weights, undefined, '一行都没填位名，名片里不该出现 weights')
})

test('多权重位共用一个框：两位两行，行内五格', async () => {
  await show(cliManifest([
    { name: 'gpt', label: 'GPT', param: 'gpt_model', applies_at: 'call' },
    { name: 'sovits', label: 'SoVITS', param: 'sovits_model', applies_at: 'call' },
  ]))
  // i18n 桩给的是英文那一份（t(en, zh) 只回 en），所以按英文文案断言。
  assert.ok(/Weight slot 2/.test(container.textContent) && /Weight slot 3/.test(container.textContent),
    '两位的标题分别写第 2 / 第 3 权重位（第 1 位在必填区）')
  const rows = slotRows()
  assert.equal(rows.length, 2, '两位两行')
  const weightBox = boxes().find((b) => /Weight slot 2/.test(b.textContent))
  assert.ok(weightBox, '多权重位要有自己的框')
  for (const row of rows) {
    assert.equal(row.querySelectorAll('input').length, 3, '一行三个输入框')
    assert.equal(row.querySelectorAll('select').length, 2, '一行两个下拉：生效时机与形态')
    assert.ok(weightBox.contains(row), '两位要收在同一个框里')
  }
})

test('五个框的顺序：输出格式 → 辅助参考音频 → 语种 → 读音 → 多权重位，都排在第一行之后', async () => {
  await show(cliManifest([]))
  const list = boxes()
  assert.equal(list.length, 5, '五段各占一个框')
  assert.ok(/Output format switch|输出格式开关/.test(list[0].textContent),
    '输出格式紧跟第一行')
  assert.ok(/Auxiliary reference audio|辅助参考音频/.test(list[1].textContent))
  assert.ok(/Language parameter|语种参数名/.test(list[2].textContent),
    '语种排在辅助参考音频之后')
  assert.ok(/Pronunciation delivery|读音投递/.test(list[3].textContent),
    '读音排在语种之后')
  assert.ok(/Weight slot 2|第2权重位/.test(list[4].textContent), '权重位排在最后')
  assert.ok(/Reference text|参考文本/.test(list[0].parentElement.textContent),
    '五个框都在参考文本与 seed 那一行之后')
})

test('第一行只剩参考文本与 seed，两格各占一半，运行设备不在本区', async () => {
  await show(cliManifest([]))
  const row = container.querySelector('.form-grid')
  assert.ok(row, '第一行要用 form-grid')
  assert.match(row.getAttribute('style'), /repeat\(2,\s*minmax\(0,\s*1fr\)\)/,
    '两列等宽：参考文本与 seed 一人一半')
  const cells = [...row.children].filter((el) => /(^|\s)field(\s|$)/.test(el.className || ''))
  assert.equal(cells.length, 2, '第一行只有两格')
  assert.ok(/Reference text|参考文本/.test(cells[0].textContent))
  assert.ok(/seed/.test(cells[1].textContent))
  assert.ok(!container.querySelector('input[placeholder="--device"]'),
    '运行设备已挪到引擎配置区，不在可选能力区')
})

test('没填的框整块弱化：输出格式与辅助参考音频空着带 wz-unset，声明过就摘掉', async () => {
  await show(cliManifest([]))
  let list = boxes()
  assert.ok(/wz-unset/.test(list[0].className), '输出格式开关空着＝不支持输出格式')
  assert.ok(/wz-unset/.test(list[1].className), '辅助参考音频空着＝不接受辅助参考音频')

  const m = cliManifest([])
  m.call.args = {
    format: { flag: '--format', role: 'output_format' },
    audio_ref: { flag: '--emotion-audio', role: 'audio_ref' },
  }
  await show(m)
  list = boxes()
  assert.ok(!/wz-unset/.test(list[0].className), '声明过就不该再弱化')
  assert.ok(!/wz-unset/.test(list[1].className), '声明过就不该再弱化')
})

test('输出格式与权重位都常驻显示，区尾不再有「添加」按钮', async () => {
  await show(cliManifest([]))
  const names = buttonsOf(container)
  assert.ok(!names.some((x) => /添加输出格式|Add output formats/.test(x)),
    '输出格式默认就在，不需要一个添加按钮')
  assert.ok(!names.some((x) => /加一位权重位|Add a weight slot/.test(x)),
    '默认已摆出一位，同一动作不再两处入口')
})

test('空格等于没填：辅助音频的开关名只敲空格，名片里不留键', async () => {
  const holder = { m: cliManifest([]) }
  await act(async () => {
    root.render(React.createElement(OptionalCapabilities, {
      key: 'blank-flag',
      manifest: holder.m,
      onChange: (arg) => { holder.m = typeof arg === 'function' ? arg(holder.m) : arg },
    }))
  })
  await settle()

  const audio = [...container.querySelectorAll('input')]
    .find((i) => i.placeholder === '--emotion-audio')
  assert.ok(audio, '辅助参考音频那一格要在')
  await act(async () => { Simulate.change(audio, { target: { value: '  ' } }) })
  await settle()
  assert.ok(!holder.m.call.args || !holder.m.call.args.audio_ref,
    '只敲空格不算声明辅助参考音频')
})

test('没声明的格弱化显示：空着的参考文本带 wz-unset', async () => {
  await show(cliManifest([]))
  const ref = [...container.querySelectorAll('div')]
    .find((d) => /wz-unset/.test(d.className || '') && /参考文本|Reference text/.test(d.textContent || ''))
  assert.ok(ref, '参考文本空着时也要弱化')
})

// 可复现性那一格要能改：它写的是 call.seed，宿主只在三种写法里挑一种执行。
// seed 那一格：与参考文本平分第一行，只留一个输入框（填开关名＝引擎自己收）。
// 留空在别的格是「不声明」，在这一格不行：名片缺 call.seed 会被存盘与启动拒掉，
// 所以留空落盘是显式的 "none"。
async function seedHarness (initial, sink) {
  function Harness () {
    const [m, setM] = React.useState(initial)
    sink.m = m
    return React.createElement(OptionalCapabilities, { manifest: m, onChange: setM })
  }
  mountSeq += 1
  await act(async () => {
    root.render(React.createElement(Harness, { key: 'seed' + mountSeq }))
  })
}

// seed 那一格：标签文字就是 seed，按标签找，不靠位置猜。
const seedField = () => [...container.querySelectorAll('.field')]
  .find((el) => {
    const label = el.querySelector('.field-label')
    return label && label.textContent.trim() === 'seed'
  })
const seedInput = () => seedField().querySelector('input')
const typeSeed = async (value) => {
  const el = seedInput()
  el.value = value
  await act(async () => { Simulate.change(el, { target: el }) })
  await settle()
}

test('seed 与参考文本平分第一行，排在参考文本之后', async () => {
  const sink = {}
  await seedHarness(cliManifest([]), sink)
  await settle()
  const row = seedField().parentElement
  assert.ok(/Reference text|参考文本/.test(row.textContent), 'seed 与参考文本同一行')
  assert.ok(!/Runtime device|运行设备/.test(row.textContent), '运行设备已挪到引擎配置区')
  const labels = [...row.querySelectorAll('.field-label')].map((el) => el.textContent.trim())
  assert.deepStrictEqual(labels, ['Reference text', 'seed'],
    '这一行只有两格：参考文本、seed')
  assert.ok(/grid/.test(row.className) || /grid/.test(row.getAttribute('style') || ''))
})

test('填开关名 ⇒ 写 {arg:键} 并补出 call.args；留空 ⇒ 显式 "none" 且那条 args 收走', async () => {
  const sink = {}
  await seedHarness(cliManifest([]), sink)
  await settle()
  assert.equal(seedInput().value, '', '没声明时输入框是空的')

  await typeSeed('--seed')
  assert.deepStrictEqual(sink.m.call.seed, { arg: 'seed' },
    'cli 的种子参数名是 call.args 的键，不是开关本身')
  assert.deepStrictEqual(sink.m.call.args.seed, { flag: '--seed', style: 'value' },
    '同时补出 args 形状：宿主要靠它把种子拼成 --seed 42')
  assert.equal(seedInput().value, '--seed', '回显的是开关本身')

  await typeSeed('')
  assert.strictEqual(sink.m.call.seed, 'none',
    '留空要落盘成显式的 none：删掉这一项会让名片缺必填')
  assert.strictEqual(sink.m.call.args && sink.m.call.args.seed, undefined,
    '那条只为种子补出的 args 一起收走')
})

test('名片缺 seed 时自动补「不可复现」；已声明的不被覆盖', async () => {
  const missing = cliManifest([])
  delete missing.call.seed
  const a = {}
  await seedHarness(missing, a)
  await settle()
  assert.strictEqual(a.m.call.seed, 'none')

  const declared = cliManifest([])
  declared.call.seed = { arg: 'seed' }
  declared.call.args = { seed: { flag: '--seed', style: 'value' } }
  const b = {}
  await seedHarness(declared, b)
  await settle()
  assert.deepStrictEqual(b.m.call.seed, { arg: 'seed' }, '原样保留')
  assert.equal(seedInput().value, '--seed', '回显已有声明')
})

test('python 形态：填参数名只写 call.seed，不建 args 表', async () => {
  const sink = {}
  await seedHarness(pyManifest(), sink)
  await settle()
  await typeSeed('seed')
  assert.deepStrictEqual(sink.m.call.seed, { arg: 'seed' })
  assert.strictEqual(sink.m.call.args, undefined, 'python 形态没有命令行，也就没有 args')
})

// 语种与读音两格：永远可填、已声明的值、双向耦合与整段收走。
//   假名片一律自造（speech_lang / l1 / Label one 这类），不借任何一台真引擎的名字与取值。
const declaredManifest = () => {
  const m = cliManifest([])
  m.maps = { text: 'text', text_lang: 'speech_lang' }
  m.language = { param: 'speech_lang', choices: [{ value: 'l1', label: 'Label one' }, 'l2'], default: 'l1' }
  m.params.call_time = ['speech_lang']
  m.call.args = { speech_lang: { flag: '-L', style: 'value' } }
  m.pron = {
    modes: ['overrides', 'inline'],
    inline_template: '{word}#{reading}',
    notation: { zh: 'pinyin' },
  }
  return m
}

// 真编辑页在名片变更后会把新 props 再渲染一次；这里的 holder 也要补这一步，
//   否则勾选项的 DOM 停在点击那一刻的旧状态，控件是否收起要说的是渲染结果而不是名片。
const holderMount = async (manifest, key) => {
  const holder = { m: manifest }
  const mount = () => {
    root.render(React.createElement(OptionalCapabilities, {
      key,
      manifest: holder.m,
      onChange: (arg) => { holder.m = typeof arg === 'function' ? arg(holder.m) : arg },
    }))
    return settle()
  }
  await mount()
  return { holder, mount }
}

test('语种格永远可填：空名片给一个空的参数名行，敲进去才把三处接齐', async () => {
  const { holder } = await holderMount(cliManifest([]), 'fill-lang')
  const nameInput = [...container.querySelectorAll('input')]
    .find((i) => i.placeholder === 'text_lang')
  assert.ok(nameInput, '空名片也要有语种参数名那一格：这一格永远可填')
  assert.strictEqual(nameInput.value, '',
    '没声明时空着显示，placeholder 只是提示、不算 value')
  Simulate.change(nameInput, { target: { value: 'speech_lang' } })
  await settle()
  assert.strictEqual(holder.m.maps.text_lang, 'speech_lang',
    '缺 maps.text_lang 时语言栏的值根本发不出去')
  assert.strictEqual(holder.m.language.param, 'speech_lang',
    'language.param 不与 maps.text_lang 逐字相同的话，名片加载当场抛')
  assert.ok(holder.m.params.call_time.includes('speech_lang'),
    '不在 call_time 白名单里的键，请求带过去被宿主 400')
})

// 新版参数表的名片：白名单从 parameters[].phase 派生，与旧字段 params 不能并存
//   （lib/engines/parameterDeclaration.js 的「参数只能声明一次」），
//   所以语种格在这里只写落点，剩下那一处指路给参数面板。
test('新版参数表的名片：语种格不补 params，改为说清去哪一栏补', async () => {
  const m = cliManifest([])
  delete m.params
  m.parameters = [{ name: 'speed', type: 'number' }]
  const { holder, mount } = await holderMount(m, 'new-shape-lang')
  const nameInput = [...container.querySelectorAll('input')]
    .find((i) => i.placeholder === 'text_lang')
  Simulate.change(nameInput, { target: { value: 'speech_lang' } })
  await settle()
  assert.strictEqual(holder.m.maps.text_lang, 'speech_lang', '落点照写：投递链的头一环与名片形状无关')
  assert.strictEqual(holder.m.language.param, 'speech_lang')
  assert.strictEqual(holder.m.params, undefined,
    '语种格补出一个 params，平台抛「同时写了新版 parameters 和旧字段 params」，整份名片装不上')
  await mount()
  assert.ok(/whitelist is not written here/.test(container.textContent),
    '这一格不写白名单，就得说清那个键去哪一栏声明：不写它，宿主把带值的请求当未知参数拒掉')
})

test('读音格永远可填：空名片三个勾都在且都不勾、名片里没有 pron 段；勾一个才长出 modes', async () => {
  const { holder } = await holderMount(cliManifest([]), 'fill-pron')

  const modeBoxes = [...container.querySelectorAll('input[type="checkbox"]')]
  assert.strictEqual(modeBoxes.length, 3, '三个投递方式永远渲染，不再按 pronSec 挡')
  assert.ok(modeBoxes.every((b) => !b.checked), '空名片时三个都不勾')
  assert.strictEqual(holder.m.pron, undefined, '没勾之前名片里根本没有 pron 段')
  modeBoxes[0].click()
  await settle()
  assert.deepStrictEqual(holder.m.pron.modes, ['overrides'],
    '勾中第一个才长出 pron 段：起点不再由平台替这台引擎猜投递方式')
})

test('空名片时记法那一块不出现：先加记法行会交出没有 modes 的 pron 段', async () => {
  await show(cliManifest([]))
  assert.ok(!/[Nn]otation/.test(container.textContent),
    '记法那一块仍按 pronSec 挡：没 pron 段时先让人加记法行，' +
    '交出的是一份没有 modes 的名片，平台当场抛')
})

test('已声明的语种与读音：格子里是名片的值，不是提示', async () => {
  await show(declaredManifest())
  const vals = [...container.querySelectorAll('input')].map((i) => i.value)
  assert.ok(vals.includes('speech_lang'), '语种参数名显示名片里的落点')
  assert.ok(vals.includes('-L'), '开关显示 call.args 里声明过的形状')
  assert.ok(vals.includes('l1, l2'), '取值范围显示 choices 里的 value')
  assert.ok(vals.includes('{word}#{reading}'), '内联模板显示名片里的模板')
  assert.ok(vals.includes('zh'), '记法行显示名片里的语言桶')
  const sels = [...container.querySelectorAll('select')].map((s) => s.value)
  assert.ok(sels.includes('l1'), '默认值选中名片声明的那一项')
  assert.ok(sels.includes('pinyin'), '记法下拉选中名片声明的那一种')
  const names = [...container.querySelectorAll('button')].map((b) => b.textContent.trim())
  assert.ok(!names.some((x) => /\+\s*Language\b/.test(x)), '声明过语种就不再摆起点')
  assert.ok(!names.some((x) => /\+\s*Pronunciation\b/.test(x)), '声明过读音就不再摆起点')
})

test('语种格清空参数名：落点、language 段、白名单、开关项一次收走', async () => {
  const { holder } = await holderMount(declaredManifest(), 'drop-lang')
  const nameInput = [...container.querySelectorAll('input')]
    .find((i) => i.value === 'speech_lang')
  assert.ok(nameInput, '找不到语种参数名那一格')
  Simulate.change(nameInput, { target: { value: '  ' } })
  await settle()
  assert.strictEqual(holder.m.language, undefined, '只敲空格不算声明：language 段要收走')
  assert.strictEqual(holder.m.maps.text_lang, undefined, 'maps.text_lang 残留会让下一份名片凭空多一个键')
  assert.ok(!holder.m.params.call_time || !holder.m.params.call_time.includes('speech_lang'),
    '白名单里的孤儿键要跟着摘掉：摘空时连 call_time 这个键也删')
  assert.strictEqual(holder.m.call.args.speech_lang, undefined, '开关项也要收走，不留半张名片')
})

test('取消勾选 inline：模板格收走，名片里的 inline_template 一起消失', async () => {
  const { holder, mount } = await holderMount(declaredManifest(), 'uncheck-inline')
  const modeBoxes = [...container.querySelectorAll('input[type="checkbox"]')]
  assert.strictEqual(modeBoxes.length, 3, '投递方式一排三个勾，逐字来自契约词表')
  assert.strictEqual(modeBoxes[1].checked, true, 'inline 按名片显示为勾选')
  modeBoxes[1].click()
  await settle()
  assert.deepStrictEqual(holder.m.pron.modes, ['overrides'])
  assert.strictEqual(holder.m.pron.inline_template, undefined,
    'modes 里没有 inline 却留着模板，名片校验抛「这段模板没有出口会用」')
  await mount()
  assert.ok(![...container.querySelectorAll('input')]
    .some((i) => i.placeholder === '"{word}[{reading}]"'), '模板那一格随之收起，不再占版面')

  const after = [...container.querySelectorAll('input[type="checkbox"]')]
  after[1].click()
  await settle()
  await mount()
  assert.deepStrictEqual(holder.m.pron.modes, ['overrides', 'inline'],
    '重新勾选后 modes 仍按平台词表定序')
  const fresh = [...container.querySelectorAll('input')]
    .find((i) => i.placeholder === '"{word}[{reading}]"')
  assert.ok(fresh && fresh.value === '', '模板收走后重新勾上给的是空提示，不是上一次的残值')
})

test('三个投递方式全取消：名片里的 pron 整段收走，三个勾都在但不画记法', async () => {
  const { holder, mount } = await holderMount(declaredManifest(), 'drop-pron')
  // 一次收一个勾：交完名片要重新渲染，界面与名片两处都对齐了才能取下一次的目标。
  for (let guard = 0; guard < 5; guard += 1) {
    const on = [...container.querySelectorAll('input[type="checkbox"]')].find((b) => b.checked)
    if (!on) break
    on.click()
    await settle()
    await mount()
  }
  assert.strictEqual(holder.m.pron, undefined,
    '写了 pron 却没有 modes 是名片校验当场抛的空段：收不了读音就别写这一段')
  assert.strictEqual(container.querySelectorAll('input[type="checkbox"]').length, 3,
    '三个勾永远渲染：回到未声明态只是都不勾，不再靠一个起点按钮')
  assert.ok([...container.querySelectorAll('input[type="checkbox"]')].every((b) => !b.checked),
    '全取消后三个都不勾')
  assert.ok(!/[Nn]otation/.test(container.textContent),
    'pron 段收回未声明态后，记法那一块也不再画')
})

test('记法行：全部删空时 notation 键收走，桶名空着的行不进名片', async () => {
  const { holder } = await holderMount(declaredManifest(), 'notation-rows')
  const rowMinus = [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === '−')
  assert.ok(rowMinus, '记法行行尾要有减号')
  rowMinus.click()
  await settle()
  assert.strictEqual(holder.m.pron.notation, undefined,
    '「一行记法都没有」与「没写 notation」是同一件事：平台不筛')

  const add = [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === '+')
  assert.ok(add, '删空之后要留一个加行起点')
  add.click()
  await settle()
  assert.strictEqual(holder.m.pron.notation, undefined, '只有「+」没有内容：空行不落进名片')
})

test('语种与读音各占一个框：空着整块弱化，声明过就摘掉', async () => {
  await show(cliManifest([]))
  let list = boxes()
  assert.ok(/wz-unset/.test(list[2].className), '语种参数名空着＝这台引擎不声明按请求换的语种')
  assert.ok(/wz-unset/.test(list[3].className), '三个投递方式都不勾＝这台引擎收不了读音')

  await show(declaredManifest())
  list = boxes()
  assert.ok(!/wz-unset/.test(list[2].className), '声明过就不该再弱化')
  assert.ok(!/wz-unset/.test(list[3].className), '声明过就不该再弱化')
  assert.ok(list[2].querySelector('input[placeholder="text_lang"]'),
    '语种参数名那一格收在语种自己的框里')
  assert.equal(list[3].querySelectorAll('input[type="checkbox"]').length, 3,
    '三个投递方式收在读音那一个框里')
})
