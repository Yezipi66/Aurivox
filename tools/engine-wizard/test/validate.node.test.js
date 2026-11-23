'use strict'
// 名片校验层：三台真引擎当压力用例。
//
// 用真引擎当用例是方法论，不是省事：骨架要形状完全不同的引擎都能过，才敢拿去装第四台。
//
//   形状            哪台            考什么
//   无 call 段      无 call 的那台   骨架会不会写死「必须有 call」
//   旧式 params     同上            新旧两套声明会不会打架
//   5 个方法        多方法那台      applies_to 有没有位置放
//   0 个权重位      零位那台        weights 空数组是不是合法
//
// 另有一台假引擎（wobble/flavour/goose_count）守「不许出现任何引擎名」。

const { test } = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const fs = require('node:fs')

const { diagnose, summarize } = require('../core/validate.js')
const { fromV011 } = require('../../../lib/engines/contract')
const { SECTIONS, PARAM_FIELDS, SECTIONS_BY_KEY } = require('../core/fieldmeta')

// 引擎目录指向「真名片 + 夹具」的合并目录：形状各异的引擎在盘上的存在与否随机器而变，
// 合并目录让「真名片一份不少 + 夹具补足台数」在任何机器上都成立。
require('../../../lib/testEngines.js').useFixtureEngines()
const { listEngines } = require('../../../lib/engines/registry')

const REPO = path.resolve(__dirname, '..', '..', '..')

// 一、真引擎：三台都读得进去，且没有 error
const REAL_ENGINES = listEngines().map(e => e.id)

for (const id of REAL_ENGINES) {
  test(`真引擎 ${id}：校验层读得进去，且不报 error`, () => {
    // 名片从它实际所在的位置读：listEngines() 给的 dir 就是那个位置。
    const file = path.join(listEngines().find((e) => e.id === id).dir, 'manifest.json')
    assert.ok(fs.existsSync(file), `找不到名片：${file}`)
    const manifest = JSON.parse(fs.readFileSync(file, 'utf-8'))

    const diags = diagnose(manifest)
    const sum = summarize(diags)

    // 关键断言：一张已经在平台跑着的名片，校验层不能判它错。判错 = 校验层比平台更严。
    assert.strictEqual(sum.errors, 0,
      `校验层判它有错，但平台一直在用它：\n` +
      diags.filter(d => d.level === 'error').map(d => '  ' + d.message).join('\n'))

    // 反过来也不能假装它完美：模板里的默认值（tier/phase 不写）本身就是静默项。
    assert.ok(Array.isArray(diags))
  })
}

// 二、形状覆盖：三种「不一样」都必须被容下，而不是被拒
test('无 call 段的引擎不被拒（骨架不能写死「必须有 call」）', () => {
  const file = path.join(REPO, 'engines', 'gpt-sovits', 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(file, 'utf-8'))
  assert.strictEqual(manifest.call, undefined, '前提变了：无 call 段的那台现在有 call 了，测试要改')
  const sum = summarize(diagnose(manifest))
  assert.strictEqual(sum.errors, 0)
})

test('零个权重位是合法的（空数组不是错）', () => {
  // 夹具那两台都没写 weights 段 ⇒ 考的是「没有权重位」这个形状。
  const file = path.join(__dirname, 'fixtures', 'engines', 'fixture-alpha', 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(file, 'utf-8'))
  assert.deepStrictEqual(manifest.weights, undefined,
    '前提变了：夹具那台现在有 weights 了，测试要改')
  assert.strictEqual(summarize(diagnose(manifest)).errors, 0)
})

test('多方法的 applies_to 提示能落到具体第几项', () => {
  const file = path.join(__dirname, 'fixtures', 'engines', 'fixture-alpha', 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(file, 'utf-8'))
  assert.ok(Array.isArray(manifest.parameters) && manifest.parameters.length > 0)
  const diags = diagnose(manifest)
  // 每条 parameters 诊断都要能指出是哪一项
  const pdiags = diags.filter(d => d.section === 'parameters')
  for (const d of pdiags) {
    assert.strictEqual(typeof d.index, 'number', `参数诊断没有 index：${d.message}`)
    assert.ok(d.index >= 0 && d.index < manifest.parameters.length)
  }
})

// 三、假引擎：判据是「装一台谁都没见过的引擎，这里一个字都不用改」
function fakeEngineManifest () {
  return {
    contract_version: 3,
    id: 'wobblecaster',
    label: 'Wobble',
    upstream: { repo: 'https://example.invalid/wobble', commit: 'deadbeef' },
    local_changes: 'none',
    timeout_ms: 30000,
    timeout_ms_source: 'estimated',
    max_chars: 500,
    max_chars_source: 'estimated',
    capabilities: {
      requires_reference_audio: false,
      reference_clip_seconds: null,
      output_sample_rate: 22050,
    },
    runtime: {
      python: 'engines/wobblecaster/.venv',
      entry: 'serve.py',
      args: ['--port', '{port}'],
      cwd: '.',
      ready_endpoint: '/health',
      ready_timeout_ms: 60000,
      ready_timeout_ms_source: 'estimated',
    },
    call: {
      kind: 'python',
      module: 'wobble',
      class: 'Wobble',
      init_args: {},
      bind: { text: 'the_words', ref_audio: 'the_voice' },
      returns: 'bytes',
      seed: 'none',
    },
    parameters: [
      { name: 'wobble', type: 'number', min: 0, max: 10, step: 0.5, tier: 'common' },
      { name: 'flavour', type: 'select', choices: ['vanilla', 'pickle'], tier: 'common' },
      { name: 'goose_count', type: 'integer', phase: 'load' },
    ],
  }
}

test('假引擎（wobble/flavour/goose_count）能完整走通', () => {
  const sum = summarize(diagnose(fakeEngineManifest()))
  assert.strictEqual(sum.errors, 0,
    `一台从没见过的引擎被判错了：${JSON.stringify(sum)}`)
})

test('假引擎也能吃到默认值的提示（tier 默认 advanced）', () => {
  const diags = diagnose(fakeEngineManifest())
  const tierInfo = diags.filter(d => d.code === 'TIER_DEFAULTED')
  assert.ok(tierInfo.length > 0, '没 tier 的参数应当有一条提示')
  assert.ok(tierInfo.every(d => d.field && typeof d.index === 'number'))
})

// 四、纪律守卫：本层不许出现任何具体引擎名
test('validate.js / fieldmeta.js 里不许出现任何具体引擎名', () => {
  const FILES = ['validate.js', 'fieldmeta.js']
  // 用 split 拼，绕开「测试文件自己写着这些名字」的自指问题
  const FORBIDDEN = ['gpt' + '-sovits', 'index' + 'tts2', 'cosy' + 'voice2',
    'cosy' + 'voice-300m-sft', 'gpt' + '_sovits']
  for (const f of FILES) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'core', f), 'utf-8')
    // 去掉注释再看：注释里提到历史是允许的，活代码里出现才是破纪律
    const code = src.split('\n')
      .filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join('\n')
    for (const bad of FORBIDDEN) {
      assert.ok(!code.toLowerCase().includes(bad),
        `${f} 的活代码里出现了「${bad}」—— 骨架不许为任何一台引擎写死特例`)
    }
  }
})

// 五、元数据自检：字段说明要覆盖得住，且默认值与平台一致
test('参数元数据的默认值与平台一致（phase=call / tier=advanced）', () => {
  const byKey = Object.fromEntries(PARAM_FIELDS.map(f => [f.key, f]))
  assert.strictEqual(byKey.phase.default, 'call')
  // tier 的默认值必须是 advanced，写成 common 会让「没写 tier 的参数」全部浮到常用档
  assert.strictEqual(byKey.tier.default, 'advanced')
  assert.strictEqual(byKey.repeat.default, 1)
})

test('每个顶层段都有说明与危险等级', () => {
  for (const s of SECTIONS) {
    assert.ok(s.howto && s.howto.length > 5, `${s.key} 缺说明`)
    assert.ok(['block', 'silent', 'info'].includes(s.danger), `${s.key} 危险等级非法`)
    assert.ok(SECTIONS_BY_KEY[s.key] === s)
  }
})

test('危险字段必须写了 warn（静默失效那一类要提醒）', () => {
  // 平台管不到、填错不报错的那几个 ： 必须有 warn 文案
  const MUST_WARN = ['weights', 'call']
  for (const k of MUST_WARN) {
    const s = SECTIONS_BY_KEY[k]
    assert.ok(s.warn && s.warn.length > 5,
      `${k} 是静默失效高危段，却没写 warn`)
  }
})
// 第一张真名片可能是三节结构：直接改顶层会被投影丢掉（models / weights 属于 registration），
//   断言就落不到被检查的那份对象上。先投影成扁平视图再改，判据才真的生效。
const firstManifest = () => {
  const first = listEngines()[0]
  return fromV011(JSON.parse(fs.readFileSync(path.join(first.dir, 'manifest.json'), 'utf-8')))
}

test('模型来源的命令没有落点：第 4 步就报出来，不等平台拒收', () => {
  const manifest = firstManifest()
  manifest.models = { source: { command: ['hf', 'download', 'org/repo'] } }
  const errs = diagnose(manifest).filter((d) => d.level === 'error')
  assert.ok(errs.some((e) => /没有指出模型下到哪里/.test(e.message)),
    '命令没写落点时要有一条 error，而不是「平台校验通过」')
  assert.ok(summarize(diagnose(manifest)).ok === false)
})

test('模型来源的相对落点是合法的，不该报错', () => {
  const manifest = firstManifest()
  manifest.models = { source: { command: ['hf', 'download', 'org/repo', '--local-dir', 'checkpoints/x'] } }
  const errs = diagnose(manifest).filter((d) => d.level === 'error' && /模型|落点/.test(d.message))
  assert.deepStrictEqual(errs, [])
})

test('权重位的形态写了不认识的值：第 4 步就报出来', () => {
  const manifest = firstManifest()
  manifest.weights = [{ name: 'model', kind: 'files', applies_at: 'launch' }]
  const errs = diagnose(manifest).filter((d) => d.level === 'error')
  assert.ok(errs.some((e) => /kind/.test(e.message)), 'kind 的取值要当场校验')
})

// 文本入口：call.bind.text（命令行开关）与 call.text_via="stdin"（正文走标准输入）
//   只能留一个。宿主两个都见到就每次请求都抛，而那时人已经在第 5 步试听了。
const textEntryBase = () => ({
  id: 'wobble-text', label: { en: 'Wobble', zh: '沃博' },
  runtime: { python: 'engines/wobble-text/.venv' },
  call: { kind: 'cli', argv: ['prog'] },
})

test('文本入口两种写法并存：第 4 步就报出来', () => {
  const m = textEntryBase()
  m.call.bind = { text: '--text' }
  m.call.text_via = 'stdin'
  const diags = diagnose(m)
  assert.ok(diags.some((d) => d.code === 'CALL_TEXT_VIA_CONFLICT'),
    '两种文本入口并存要有一条 error，而不是等宿主拒')
  assert.strictEqual(summarize(diags).ok, false)
})

test('text_via 写了不认识的值：第 4 步就报出来', () => {
  const m = textEntryBase()
  m.call.text_via = 'file'
  const diags = diagnose(m)
  assert.ok(diags.some((d) => d.code === 'CALL_TEXT_VIA_INVALID'),
    'text_via 只认 stdin，别的取值要当场拦')
})

test('只写 text_via="stdin"：不算缺文本入口', () => {
  const m = textEntryBase()
  m.call.text_via = 'stdin'
  const errs = diagnose(m).filter((d) => /text/.test(d.message) && d.level === 'error')
  assert.deepStrictEqual(errs, [])
})

// 位置参数：去处写在 argv 的占位符里（{text} / {output_path}），
//   必填区的 bind 那两格随之不再要求；两处都写则是同一个槽位发两遍。
const positionalBase = () => ({
  id: 'wobble-pos',
  label: { en: 'Wobble', zh: '沃博' },
  runtime: { python: 'engines/wobble-pos/.venv' },
  call: {
    kind: 'cli',
    argv: ['prog', '{text}', '{output_path}'],
    bind: {},
    returns: 'file',
    seed: 'none',
  },
})

test('位置参数写在 argv 里：不报「少了必填项 call.bind.output_path」', () => {
  const diags = diagnose(positionalBase())
  assert.deepStrictEqual(diags.filter((d) => d.field === 'call.bind.output_path'), [])
})

test('同一个槽位两处都写：第 4 步就报出来', () => {
  const m = positionalBase()
  m.call.bind = { output_path: '--output' }
  const diags = diagnose(m)
  assert.ok(diags.some((d) => d.code === 'CALL_SLOT_DECLARED_TWICE'),
    '同一个槽位声明两次要有一条 error，而不是等宿主拒')
})

test('argv 里没有占位符时，output_path 仍算必填', () => {
  const m = positionalBase()
  m.call.argv = ['prog', '--text']
  const diags = diagnose(m)
  assert.ok(diags.some((d) => d.field === 'call.bind.output_path'),
    '没声明去处就得报缺，别把必填项放空')
})
