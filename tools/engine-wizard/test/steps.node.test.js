'use strict'
// editor/steps.js 的测试：五步的顺序、依赖、并发关系与完成判据。
// 核心判据是顺序本身：克隆那一步必须在写名片之前，
// 因为克隆时 engines/<id>/ 必须是空目录。顺序一旦调换，测试必须红。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

// editor/ 是 .jsx 与 .js 混编的目录，node --test 直接跑不了其中的 JSX。
// 这里只测不依赖 JSX 的部分，并且用「真跑一遍 steps.js」的方式加载（见下面的加载器）。
const STEPS_PATH = path.join(__dirname, '..', 'editor', 'steps.js')

// steps.js 是 ESM 导出，用 node 的 ESM 加载器读；这里用动态 import 包装成 CJS
let mod
test('加载 steps.js', async () => {
  mod = await import('file:///' + STEPS_PATH.replace(/\\/g, '/'))
  assert.ok(mod.STEPS, '⛔ 导不出 STEPS')
})

// 顺序：这份测试存在的第一理由
test('prepare 必须在 manifest 之前（目录空的硬约束）', () => {
  const { STEPS } = mod
  const prep = STEPS.find((s) => s.key === 'prepare')
  const manifest = STEPS.find((s) => s.key === 'manifest')
  assert.ok(prep && manifest, '⛔ prepare / manifest 步骤不见了')
  assert.ok(prep.n < manifest.n,
    `⛔ prepare(n=${prep.n}) 必须排在 manifest(n=${manifest.n}) 之前 —— `
    + '不然克隆时目录已经非空了')
})

test('prepare 那一步内部仍然声明 requiresEmptyDir（合并不许丢硬约束）', () => {
  const prep = mod.STEPS.find((s) => s.key === 'prepare')
  assert.strictEqual(prep.requiresEmptyDir, true,
    '⛔ prepare 丢了 requiresEmptyDir —— 把 1/2/3 合成一步，'
    + '但「目录必须是空的」这条硬约束不能跟着合并掉')
  // 并且要记下内部三小步：界面上要能分开显示
  assert.deepStrictEqual(prep.phases, ['resolve', 'probe', 'clone'],
    '⛔ prepare 没声明 phases —— 探测（只读）与克隆（写盘）必须能分开显示')
})

test('prepare 内部顺序：探测必须在克隆之前（只读优先）', () => {
  const prep = mod.STEPS.find((s) => s.key === 'prepare')
  const i = prep.phases.indexOf('probe')
  const c = prep.phases.indexOf('clone')
  assert.ok(i >= 0 && c >= 0 && i < c,
    '⛔ 探测必须在克隆之前 —— 探测只读，克隆会把目录写非空')
})

test('五步：1/2/3 合成一步，第 6 步已删', () => {
  assert.deepStrictEqual(mod.STEPS.map((s) => s.key),
    ['prepare', 'env', 'models', 'manifest', 'verify'])
  // 不许再引用 ready 这一步
  assert.ok(!mod.STEPS.some((s) => s.key === 'ready'))
})

test('五个步骤名：中文位是中文、英文位是英文', () => {
  // 规则：中文位是中文，英文位是英文，各说各话。
  // t() 在英文界面取 label[0]，两半都写中文的话英文界面显示的还是中文。
  for (const s of mod.STEPS) {
    assert.ok(/[\u4e00-\u9fa5]/.test(s.label[1]),
      `${s.key} 的中文标签不是中文：${s.label[1]}`)
    assert.ok(/[A-Za-z]/.test(s.label[0]),
      `${s.key} 的英文标签没有英文（切英文界面会显示中文）：${s.label[0]}`)
    // 中文位不许夹半截英文（「Weights 权重」式拼接）
    assert.ok(!/[A-Za-z]{3,}/.test(s.label[1]),
      `${s.key} 的中文标签夹了英文单词：${s.label[1]}`)
  }
  // 半截英文（Label 里带中文又有长英文单词）也不许
  for (const s of mod.STEPS) {
    assert.ok(!/[A-Za-z]{3,}/.test(s.label[1]),
      `${s.key} 的中文标签里混了英文：${s.label[1]}`)
  }
})

test('名字说「要做什么」而不是只给名词', () => {
  for (const s of mod.STEPS) {
    assert.ok(s.does && s.does[0] && s.does[1],
      `${s.key} 缺 does（界面要说清这一步做什么）`)
  }
  const models = mod.STEPS.find((s) => s.key === 'models')
  // 断言钉实质：必须说清平台代为下载，不许断言某几个字。
  assert.ok(/勾选后点(击)?「下载」即可|平台执行下载|代为下载/i.test(models.does[1]),
    `第 3 步的说明必须说清「平台代为下载」：${models.does[1]}`)
})

test('models 与 manifest 必须是并发的那一对', () => {
  const models = mod.STEPS.find((s) => s.key === 'models')
  const manifest = mod.STEPS.find((s) => s.key === 'manifest')
  assert.strictEqual(models.parallelWith, 'manifest')
  assert.strictEqual(manifest.parallelWith, 'models')
})

test('除 models↔manifest 外，其余不许声明并发', () => {
  for (const s of mod.STEPS) {
    if (s.key === 'models' || s.key === 'manifest') continue
    assert.ok(!s.parallelWith,
      `⛔ ${s.key} 声明了并发 —— Owner 只定了 models/manifest 那一对`)
  }
})


// env 那一步：数据来自探测结果，不依赖名片
test('env 步骤不依赖 manifest', () => {
  const env = mod.STEPS.find((s) => s.key === 'env')
  assert.ok(!env.requiresManifestField,
    '⛔ env 步骤不该依赖 manifest —— 数据来自 probe，不来自名片')
})

test('env 步骤只需要引擎目录存在就能开始', () => {
  const { stepStatus, canStart } = mod
  const s = { id: 'x', url: 'https://github.com/a/b', cloneUrl: 'u', manifest: {} }
  const st = stepStatus(s).find((x) => x.step === 'env')
  assert.strictEqual(st.ok, true, '⛔ env 步骤只需要 id，不该被 manifest 拦住')
  const c = canStart('env', s)
  assert.strictEqual(c.ok, true)
})

// 下一步是哪一步
test('currentStep 看的是「做完没」，不是「有值没」', () => {
  const { currentStep } = mod
  assert.strictEqual(currentStep({}), 'prepare')
  // prepare 要真克隆了才算做完
  assert.strictEqual(currentStep({ prepare: true }), 'env')
  assert.strictEqual(currentStep({ prepare: true, env: true }), 'models')
})

test('stepDone：prepare 解析成功但没克隆 ⇒ 不算做完', () => {
  const { stepDone } = mod
  assert.strictEqual(stepDone('prepare', {}), false)
  assert.strictEqual(stepDone('prepare', { id: 'x', probed: true }), false,
    '⛔ 只解析+探测就当克隆做完了 —— 那个目录还是空的')
  assert.strictEqual(stepDone('prepare', { prepare: true }), true)
})

test('stepDone：models 的 done 来自后端三态结论', () => {
  const { stepDone } = mod
  assert.strictEqual(stepDone('models', {}), false)
  // 后端在「齐了」与「缺了」两种下都给 done=true，「说不出来」才给 false。
  //   这里只判那个结论，不自己再判一次盘上有几个文件。
  assert.strictEqual(stepDone('models', { models: true }), true)
  assert.strictEqual(stepDone('models', { models: false }), false,
    '⛔ 后端说没查出来（ready=null）时不该亮勾 —— 那是要人补名片的信号')
})

test('全做完 ⇒ currentStep 返回 null（没有下一步）', () => {
  const { currentStep } = mod
  // 全部做完时没有下一步，返回 null：流程条没有空节点可找。
  assert.strictEqual(currentStep({ prepare: true, env: true, models: true,
    manifest: true, verify: true }), null)
})

// 这一条钉住前端判据与后端产出的对应关系：installState 的 steps_done 有哪五个键，
// stepDone 就必须认哪五个键。改一个名字，五个步骤一起失灵。
test('stepDone 认的键与 installState 的 steps_done 逐字相同', () => {
  const { stepDone, STEPS } = mod
  const installStateSrc = fs.readFileSync(
    path.join(__dirname, '..', 'core', 'installState.js'), 'utf-8')
  const keys = STEPS.map((s) => s.key)
  const missing = keys.filter((k) => !installStateSrc.includes(`${k}: {`))
  assert.deepStrictEqual(missing, [],
    `⛔ installState 的 steps 里找不到这些键：${missing.join(', ')}`)
  for (const k of keys) {
    assert.strictEqual(stepDone(k, { [k]: true }), true,
      `⛔ stepDone('${k}', {${k}: true}) 该是 true —— 键名对不上后端`)
    assert.strictEqual(stepDone(k, {}), false,
      `⛔ stepDone('${k}', {}) 该是 false`)
  }
})

// lanes：并发只发生在该并发的地方
test('起点只有一条线（models/manifest 在同一格里，并发）', () => {
  const l = mod.lanes({})
  assert.strictEqual(l.length, 1, '⛔ 起点只该有一条线')
  assert.ok(l[0].includes('models+manifest'),
    `⛔ 并发的那一对没在同一格：${JSON.stringify(l[0])}`)
})

test('prepare 在那条线之前（目录空是克隆的前提）', () => {
  const l = mod.lanes({})
  assert.ok(l[0].indexOf('prepare') < l[0].indexOf('models+manifest'),
    '⛔ prepare 必须排在 models/manifest 前面 —— 名片没写时目录才是空的')
})

test('models 完成之后 ⇒ 剩下的是各自一条线', () => {
  const l = mod.lanes({ models: true })
  assert.ok(!JSON.stringify(l).includes('models+manifest'),
    '⛔ models 做完了还合成一条线')
  assert.ok(l[0].includes('manifest'), 'manifest 还该在')
})

// 这一条钉住被测文件：它不写任何具体引擎名，名字一律来自名片。
// 逃生口：五步互相上锁这件事已经拆掉。
// 锁的判据曾是「第 1 步完成」，而完成状态由真实产物判（GET /wizard/install-state），
//   它与界面上看到的不一致时（界面显示已克隆、后端判未克隆）人会被卡在第 1 步，
//   且无从自救。逃生口改成顶部的引擎下拉：对哪台引擎操作由使用者自己挑。
const EDITOR_DIR = path.join(__dirname, '..', 'editor')

test('流程条不许再按「第 1 步完成」上锁', () => {
  const src = fs.readFileSync(path.join(EDITOR_DIR, 'Pipeline.jsx'), 'utf8')
  assert.ok(!/unlockedSteps/.test(src),
    'Pipeline 又在按 done.prepare 上锁：完成状态判错时会把人卡在第 1 步')
  assert.ok(!/disabled-step/.test(src),
    'Pipeline 还在渲染禁用态步骤：五步应当一律可点')
})

test('App 必须给出引擎下拉（每一步的逃生口）', () => {
  const src = fs.readFileSync(path.join(EDITOR_DIR, 'App.jsx'), 'utf8')
  const hatch = fs.readFileSync(path.join(EDITOR_DIR, 'EngineEscapeHatch.jsx'), 'utf8')
  assert.ok(/useEngineDirs/.test(src), 'App 没接入 engines/ 目录列表')
  // 逃生口组件才是下拉本体：App 渲染它，组件里有可切换引擎的下拉。
  //   下拉一律走项目统一的那一套（components/common/Select），不用原生 <select>：
  //   原生选项列表是系统级弹窗，样式与层级都不归页面管。
  assert.ok(/<EngineEscapeHatch/.test(src),
    'App 没渲染逃生口：换引擎只能靠重新克隆')
  assert.ok(/components\/common\/Select/.test(hatch),
    '逃生口的下拉没用统一组件：又冒出一个原生 <select> 或自造控件')
  assert.ok(/<Select[\s\S]{0,400}?onChange/.test(hatch),
    '逃生口里没有可切换引擎的下拉：换引擎只能靠重新克隆')
})

// 这一条钉住被测文件：它不写任何具体引擎名，名字一律来自名片。
test('steps.js 活代码里不许出现任何具体引擎名', () => {
  const FORBIDDEN = ['gpt' + '-sovits', 'index' + 'tts2', 'cosy' + 'voice',
    'vox' + 'cpm']
  const src = fs.readFileSync(STEPS_PATH, 'utf-8')
  const code = src.split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  for (const bad of FORBIDDEN) {
    assert.ok(!code.toLowerCase().includes(bad), `出现了「${bad}」`)
  }
})

// 第 2 步失败后怎么办：开工前的提示（riskNotice）与运行中/取消后的提示
//   （StepDeps.jsx）必须说同一件事：平台自己重建不完整的环境，不要人手动删目录。
//   这两处若各说各话（一处说自动续传重建，另一处说「请删除引擎目录后重新执行」），
//   人看完两句话会不知道听哪句。
test('第 2 步的风险提示不许再说「手动删除引擎目录」', () => {
  const { riskNotice } = mod
  const notice = riskNotice('env', (en, zh) => zh, {})
  assert.ok(notice && notice.text, '没取到第 2 步的风险提示')
  assert.ok(!/请删除引擎目录后重新执行/.test(notice.text),
    `又写回了「手动删除」的说法，与运行时的自动重建矛盾：${notice.text}`)
  assert.match(notice.text, /自动重建|自己.*重建/,
    `开工前的提示要和运行时一致，说清是平台自动重建：${notice.text}`)
})

test('riskNotice 与 StepDeps.jsx 运行时的说法不自相矛盾', () => {
  const stepDepsSrc = fs.readFileSync(path.join(EDITOR_DIR, 'StepDeps.jsx'), 'utf8')
  assert.ok(!/请删除引擎目录后重新执行/.test(stepDepsSrc),
    'StepDeps.jsx 里也不该出现这句「手动删除」的旧说法')
})
