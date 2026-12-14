'use strict'
// 第 4 步的表单形状：必填区三个槽位一行 + 引擎目录与启动脚本一行，
// 参考文本的声明（ref_text）不在这区：它与 seed 平分第一行，收在
// 「可选能力」区（OptionalCapabilities.jsx）里；运行设备在「引擎配置」区。
//
// 守的形状：
//   ① 必填区只有 5 格：三个输入槽位一行（text / ref_audio / output_path），
//      引擎目录与启动脚本一行。平台其余的键缺了有默认（lib/engines/profile.js 的 DEFAULTS），
//      不许再摆进必填区让人猜。
//   ② 两行都用 auto-fit 网格，中栏被拖窄时折成单列，不写死列数。
//   ③ 「高级」折叠区与它的全量嵌套编辑器（NestedSections）不在了；
//      可选项在「可选参数」区里：合成参数 + 可选能力 + 引擎配置，引擎配置默认一行不显示。
//
// 判据落在源码声明上（不渲染 JSX）。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const EDITOR = path.join(__dirname, '..', 'editor')
const src = fs.readFileSync(path.join(EDITOR, 'RequiredFields.jsx'), 'utf8')
const form = fs.readFileSync(path.join(EDITOR, 'ManifestForm.jsx'), 'utf8')
const optional = fs.readFileSync(path.join(EDITOR, 'OptionalConfig.jsx'), 'utf8')
const capabilities = fs.readFileSync(path.join(EDITOR, 'OptionalCapabilities.jsx'), 'utf8')
const css = fs.readFileSync(path.join(EDITOR, 'editor.css'), 'utf8')

function stripComments (text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
}

// optionalKeys.js 是 ESM 纯数据文件：用项目 Vite 依赖的同一个 esbuild 编译成 CJS 取导出。
function loadOptionalKeys () {
  const esbuild = require('../../../lib/testDeps.js').esbuild()
  assert.ok(esbuild, '拿不到 esbuild，没法读 optionalKeys.js')
  const file = path.join(EDITOR, 'optionalKeys.js')
  const code = esbuild.transformSync(fs.readFileSync(file, 'utf8'), { loader: 'js', format: 'cjs', target: 'node18' }).code
  const mod = { exports: {} }
  // eslint-disable-next-line no-new-func
  new Function('exports', 'require', 'module', code)(mod.exports, () => { throw new Error('optionalKeys.js 不该有依赖') }, mod)
  return mod.exports
}

function badgeCodes (text) {
  return [...text.matchAll(/code="([^"]+)"/g)].map((m) => m[1])
}

function slotCodes (text) {
  const m = /const SLOT_LABELS = \{([\s\S]*?)\n  \}/.exec(text)
  if (!m) return []
  return [...m[1].matchAll(/(\w+):\s*\{/g)].map((k) => k[1])
}

test('必填区恰好 5 格：三个槽位 + 引擎目录 + 启动脚本（参考文本与音素串不在本区）', () => {
  const live = stripComments(src)
  assert.deepStrictEqual(slotCodes(live), ['text', 'phonemes', 'ref_audio', 'ref_text', 'output_path'],
    '标签表要覆盖平台的五个槽位（fallback 清单逐字等于 BIND_SLOTS）')
  assert.ok(/key !== 'ref_text' && key !== 'phonemes'/.test(live),
    '参考文本与音素串都是可选槽位，必填区渲染时要滤掉')
  assert.deepStrictEqual(badgeCodes(live).sort(), ['runtime.entry', 'runtime.python'])
})

test('平台有默认的键不许回到必填区', () => {
  const live = stripComments(src)
  for (const k of ['timeout_ms', 'max_chars', 'ready_timeout_ms', 'ready_endpoint',
    'requires_reference_audio', 'output_sample_rate', 'reference_clip_seconds']) {
    assert.ok(!live.includes(k), `必填区里又出现了「${k}」：它缺了平台有默认，不该让人填`)
  }
})

test('必填区两行，都用 auto-fit 网格', () => {
  const live = stripComments(src)
  const rows = live.match(/className="form-grid wz-required-row"/g) || []
  assert.strictEqual(rows.length, 2, `必填区应当是两行，现在 ${rows.length} 行`)
  const rule = /\.form-grid\.wz-required-row\s*\{([^}]*)\}/.exec(css)
  assert.ok(rule, 'editor.css 里没有 .form-grid.wz-required-row')
  assert.ok(/repeat\(auto-fit,\s*minmax\(/.test(rule[1]), '必填行要用 auto-fit，中栏拖窄时才折得成单列')
})

test('填参数名的格子统一走可打字的下拉，不再有第二套「输入框 + 候选」', () => {
  const live = stripComments(src)
  assert.ok(!/datalist/.test(live),
    '必填区又出现了原生 datalist：候选输入要统一交给 components/common/Select 的 editable 一档')
  assert.ok(!/<input[\s\S]{0,300}?\blist=/.test(live),
    '还有 <input list=…>：候选要由下拉的菜单给出，不另起一种写法')
  const editable = (live.match(/<Select\s+editable/g) || []).length
  assert.ok(editable >= 2,
    `槽位与权重参数名两处都该是「可打字的下拉」，现在只有 ${editable} 处`)
})

test('每格是「中文人话 + 键名徽标」', () => {
  const live = stripComments(src)
  assert.ok(/badge badge-accent/.test(live))
  const cells = [...live.matchAll(/<Cell label=\{t\('[^']+', '([^']+)'\)\} code="([^"]+)"/g)]
  assert.strictEqual(cells.length, 2, '引擎目录与启动脚本两格要是「人话 + 徽标」')
  for (const [, zh, code] of cells) assert.notStrictEqual(zh, code)
})

test('「高级」折叠区与全量嵌套编辑器不在了', () => {
  const live = stripComments(form)
  assert.ok(!/expert-block|Advanced|高级/.test(live), 'ManifestForm 里还留着「高级」')
  assert.ok(!fs.existsSync(path.join(EDITOR, 'NestedSections.jsx')), 'NestedSections.jsx 应当删掉，不留空壳')
  assert.ok(/<OptionalConfig\b/.test(live), '引擎配置没有挂进可选参数区')
})

test('引擎配置的清单覆盖平台有默认的那几项，且每项写明不填时平台怎么办', () => {
  const { OPTIONAL_KEYS } = loadOptionalKeys()
  const paths = OPTIONAL_KEYS.map((k) => k.path)
  for (const k of ['timeout_ms', 'max_chars', 'runtime.ready_timeout_ms', 'runtime.ready_endpoint',
    'capabilities.requires_reference_audio',
    'capabilities.reference_clip_seconds']) {
    assert.ok(paths.includes(k), `引擎配置里少了「${k}」：缺了它就没地方改`)
  }
  assert.ok(!paths.includes('capabilities.output_sample_rate'),
    '输出采样率只是声明、平台不读，不该摆进引擎配置；引擎能调采样率就拖进合成参数')
  for (const k of OPTIONAL_KEYS) assert.ok(k.fallbackZh && k.fallbackEn, `「${k.path}」没写不填时平台怎么办`)
  // 风向变了：原来只列写了值的项，现在全量列出（用户要求一上来就能看到全貌）。
  //   保「不多留空项」的担子转到「清空即移除」上：清空走 removeItem，值与出处一起删。
  assert.ok(/removeItem\(/.test(optional),
    '清空即移除：清空的值要走 removeItem，把值与出处一起删掉')
})

test('引擎配置的增删：加一项带上出处，删一项连出处一起删，删空的段不留', () => {
  const { OPTIONAL_KEYS, addItem, removeItem, rowVisible } = loadOptionalKeys()
  const item = OPTIONAL_KEYS.find((k) => k.path === 'runtime.ready_timeout_ms')
  const base = { id: 'x', runtime: { python: 'p', entry: '../../lib/engines/host.py' } }
  assert.ok(!rowVisible(base, item), '没写的项默认不显示')
  const added = addItem(base, item)
  assert.strictEqual(added.runtime.ready_timeout_ms, 240000)
  assert.strictEqual(added.runtime.ready_timeout_ms_source, 'estimated', '写了数就得写出处')
  assert.ok(rowVisible(added, item))
  const removed = removeItem(added, item)
  assert.deepStrictEqual(removed, base, '删掉后应当回到原样（出处也删）')
  const clip = OPTIONAL_KEYS.find((k) => k.path === 'capabilities.reference_clip_seconds')
  assert.deepStrictEqual(removeItem(addItem(base, clip), clip), base, '删空的 capabilities 段不该留成 {}')
  const ep = OPTIONAL_KEYS.find((k) => k.path === 'runtime.ready_endpoint')
  assert.ok(rowVisible({ runtime: { entry: 'serve.py' } }, ep), '自带服务脚本时就绪端点平台答不出，要显示')
})

test('加时长区间时起始值是不限制，不许写死某台引擎的范围', () => {
  const { OPTIONAL_KEYS, addItem } = loadOptionalKeys()
  const clip = OPTIONAL_KEYS.find((k) => k.path === 'capabilities.reference_clip_seconds')
  const added = addItem({ id: 'x' }, clip)
  assert.strictEqual(added.capabilities.reference_clip_seconds, null,
    '加一项就写一个时长范围，等于替这台引擎凭空造了一条约束；缺着时平台不检查，填了才拦')
})

test('引擎配置：平台默认答了、表单里也没写的项挂「平台默认」，读的是 profile.defaulted', () => {
  const { platformDefaultedRows } = loadOptionalKeys()
  const defaulted = ['timeout_ms', 'max_chars', 'runtime.ready_timeout_ms', 'runtime.ready_endpoint']
  const rows = platformDefaultedRows({ id: 'x', max_chars: 40, max_chars_source: 'measured' }, defaulted)
  assert.deepStrictEqual(rows.map((r) => r.path),
    ['timeout_ms', 'runtime.ready_timeout_ms', 'runtime.ready_endpoint'],
    '表单里写了的 max_chars 不能再算平台默认')
  assert.deepStrictEqual(platformDefaultedRows({}, null), [], '读不到 profile 就不标')
  assert.ok(/platformDefaultedRows\(/.test(optional) && /\/wizard\/profile\//.test(optional),
    'OptionalConfig 要读平台的 profile.defaulted，不在界面里自己推')
  assert.ok(optional.includes("{t('default', '默认')}"), '行尾徽标文案是「默认」，指常量兜底，不是推导结论')
})

test('引擎配置：本机测得的项另列「本机测得」，不混进「平台默认」', () => {
  const { platformDefaultedRows, localMeasuredRows } = loadOptionalKeys()
  // 平台解析的结果：timeout_ms 本机测过，ready 名片没写也没测过，max_chars 名片写了。
  const sources = { timeout_ms: 'local', 'runtime.ready_timeout_ms': 'default', max_chars: 'manifest' }
  const defaulted = ['runtime.ready_timeout_ms']
  assert.deepStrictEqual(localMeasuredRows(sources).map((r) => r.path), ['timeout_ms'])
  assert.deepStrictEqual(platformDefaultedRows({ id: 'x' }, defaulted).map((r) => r.path), ['runtime.ready_timeout_ms'],
    '本机测得的 timeout_ms 不能再挂「平台默认」')
  assert.deepStrictEqual(localMeasuredRows(null), [])
  assert.ok(/localMeasuredRows\(/.test(optional) && optional.includes('value_sources'),
    'OptionalConfig 要读平台的 profile.value_sources')
})

test('第 5 步进度文案：阶段四种，已用时间 mm:ss', () => {
  const esbuild = require('../../../lib/testDeps.js').esbuild()
  const code = esbuild.transformSync(fs.readFileSync(path.join(EDITOR, 'measureProgress.js'), 'utf8'),
    { loader: 'js', format: 'cjs', target: 'node18' }).code
  const mod = { exports: {} }
  // eslint-disable-next-line no-new-func
  new Function('exports', 'require', 'module', code)(mod.exports, () => { throw new Error('不该有依赖') }, mod)
  const P = mod.exports
  const t = (en, zh) => zh
  assert.deepStrictEqual(['starting', 'synth', 'done', 'failed'].map((s) => P.measureStageLabel(s, t)),
    ['引擎启动中', '合成中', '已完成', '失败'])
  assert.equal(P.formatElapsed(65000), '01:05')
  assert.equal(P.formatElapsed(3725000), '1:02:05')
  assert.equal(P.measureRunning({ state: 'running' }), true)
  assert.equal(P.measureRunning({ state: 'done' }), false)
  assert.equal(P.measureRunning(null), false)
})

test('参考文本在可选能力区第一行，与 seed 各占一半；运行设备在引擎配置区', () => {
  const cap = stripComments(fs.readFileSync(
    path.join(__dirname, '..', 'editor', 'OptionalCapabilities.jsx'), 'utf8'))
  const opt = stripComments(fs.readFileSync(
    path.join(__dirname, '..', 'editor', 'OptionalConfig.jsx'), 'utf8'))
  assert.ok(/bindNow\.ref_text/.test(cap), '可选能力区要有参考文本的声明格（读 bind.ref_text）')
  // 存的是 trim 后的开关名：名片里带前后空格的开关在命令行上会变成一个怪词。
  assert.ok(/nextBind\.ref_text = String\(v\)\.trim\(\)/.test(cap),
    '填写即写进 call.bind.ref_text（去掉前后空白）')
  assert.ok(/delete nextBind\.ref_text/.test(cap), '清空即从 bind 里删掉')
  const grid = cap.indexOf('form-grid')
  const refField = cap.indexOf('bindNow.ref_text')
  assert.ok(grid >= 0 && refField > grid, '参考文本要在第一行那个 form-grid 里')
  assert.ok(/repeat\(2,\s*minmax\(0,\s*1fr\)\)/.test(cap),
    '第一行两列等宽：参考文本与 seed 一人一半')
  assert.ok(/<DeviceField\b/.test(opt), '运行设备挂在引擎配置区')
  assert.ok(!/t\('Runtime device'/.test(cap), '运行设备不在可选能力区')
  assert.ok(/t\('Optional capabilities', '可选能力'\)/.test(cap),
    '参考文本与 seed 收在可选能力区，不散在别处')
})

test('可选能力区默认展开，引擎配置默认收起', () => {
  const cap = stripComments(capabilities)
  const opt = stripComments(optional)
  assert.ok(/React\.useState\(true\)/.test(cap), '可选能力重要但非必填，默认展开')
  assert.ok(/React\.useState\(false\)/.test(opt), '引擎配置多数保持默认，默认收起')
})

test('参考文本没绑不是校验错误', () => {
  const { diagnose } = require('../core/validate.js')
  const m = {
    contract_version: 2, id: 'x', label: 'x',
    runtime: { python: 'engines/x/.venv', entry: '../../lib/engines/host.py' },
    call: { kind: 'cli', argv: ['{engine_python}', '-m', 'm'], bind: { text: '--text', ref_audio: '--ref', output_path: '--out' }, seed: 'none' },
  }
  const all = diagnose(m)
  assert.ok(!all.some((d) => /ref_text/.test(String(d.field || '') + String(d.message || ''))),
    '没绑参考文本不该出现在诊断里：' + JSON.stringify(all))
})
