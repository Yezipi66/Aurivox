//  语言落点的自动探测：langProbe.js
//
// 「想想能不能自动找到这个参数」这句要求的答案取决于盘上引擎实际长什么样，所以三条
// 正/负样本各取自引擎自己 .venv 里的 python 跑 reflect_params.py 与 collectCliHelp 的
// 输出；原始输出太大，节选留在同名 json 里，每份文件的 _note 写了完整条数与节选理由。
//
// 这一组用例钉住的不是「会不会匹配 lang 这个词」（那只是一条正则），而是三件更贵的事：
//   1) 「引擎里有」和「名片用得到」是两件事。那对 reflect/cli 夹具里，必填的 lang 长在
//      包内真正的推理入口上，而名片 call.args 驱动的是另一个 CLI 文件，那边一个语言的
//      参数都没有。探测报告如果只看源码，就会说「这台有语种」，host.py 却一个 flag 都拼不出去。
//   2) 只看一条通道必然误判。反射说「有」而 CLI 说「没有」的那台，是真的有。
//   3) 取值范围只在 argparse 的字面 choices 里给得出；反射给不出，
//      所以拿不到值域时必须 needs_human，不许拿默认值当值域。

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { probeLanguage, isLanguageName } from '../core/langProbe.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const fixture = (name) => JSON.parse(readFileSync(path.join(HERE, name), 'utf8'))

const INDEXTTS_CLI = fixture('cli_indextts2_5.json')
const INDEXTTS_REFLECT = fixture('reflect_indextts2_5.json')
const SPARK_CLI = fixture('cli_spark_tts.json')
const FISH_CLI = fixture('cli_fish_audio.json')

// 上面那对夹具所属引擎的名片 call.args，逐字来自它自己的名片文件
const INDEXTTS_CALL_ARGS = {
  model_dir: { flag: '--model-dir', style: 'value' },
  text: { flag: '--text', style: 'value' },
  voice: { flag: '--voice', style: 'value' },
  output_path: { flag: '--output', style: 'value' },
  device: { flag: '--device', style: 'value' },
}

test('indextts2.5 实测：反射找得到 lang，但名片驱动的入口拼不出去', () => {
  const r = probeLanguage({
    reflect: INDEXTTS_REFLECT,
    cliHelp: INDEXTTS_CLI,
    callArgs: INDEXTTS_CALL_ARGS,
    kind: 'cli',
  })
  assert.equal(r.found, true, '反射在 IndexTTS2.infer 里读到了 lang')
  assert.equal(r.param, 'lang')
  assert.equal(r.phase, 'call', '调用期：换语种不必重启进程')
  assert.equal(r.required, true)
  // 关键的一条：那条 --lang 来自 infer_v2_5.py 的 __main__，不在 call.args 里。
  assert.equal(r.in_declared_entry, false, '名片 call.args 没有声明语言 flag，这个落点当前用不到')
  assert.equal(r.engine_has_otherwise, true, '但引擎本身有，换入口就有了')
  assert.equal(r.needs_human, true, '落点没接到入口上 + 值域没拿到，必须让人确认')
  const text = r.evidence.map(e => e.detail).join('\n')
  assert.match(text, /call\.args 没声明/, '证据要说清「拼不出去」，不能只说「找到了」')
  assert.equal(r.values, null, 'choices 是非字面量时不给值域')
})

test('indextts2.5 实测：只看 CLI 通道会把「有语种」判成「没有」', () => {
  const r = probeLanguage({ cliHelp: INDEXTTS_CLI, callArgs: INDEXTTS_CALL_ARGS, kind: 'cli' })
  assert.equal(r.found, false, '名片驱动的 indextts/cli.py 里确实一个语言的参数都没有')
  const withReflect = probeLanguage({ reflect: INDEXTTS_REFLECT, cliHelp: INDEXTTS_CLI, callArgs: INDEXTTS_CALL_ARGS, kind: 'cli' })
  assert.equal(withReflect.found, true)
  assert.notEqual(r.param, withReflect.param, '两条通道的结论不同，正是必须一起读的理由')
})

test('spark-tts 与 fish-audio 实测：两个通道都没有语种落点，就不报有', () => {
  for (const cliHelp of [SPARK_CLI, FISH_CLI]) {
    const r = probeLanguage({ cliHelp, kind: 'cli' })
    assert.equal(r.found, false)
    assert.equal(r.param, null)
    assert.equal(r.engine_has_otherwise, false)
    assert.equal(r.needs_human, false, '没有落点不是待办，不存在需要人确认的东西')
  }
})

test('flag 声明了字面 choices：取值范围自动拿到，且不再要求人工确认', () => {
  // 形状取自市面常见写法（choices 是字面量列表），用来验值域那一条分支。
  const reflect = { call: [{ name: 'language', phase: 'call', required: false, default: 'auto' }] }
  const cliHelp = {
    flags: [{
      dest: 'language', flags: ['--language'], is_option: true, required: false,
      default: 'auto', choices: ['auto', 'zh', 'en', 'ja'], source_file: 'cli.py',
    }],
  }
  const r = probeLanguage({ reflect, cliHelp, callArgs: { language: { flag: '--language' } }, kind: 'cli' })
  assert.equal(r.found, true)
  assert.equal(r.param, 'language')
  assert.equal(r.in_declared_entry, true)
  assert.deepEqual(r.values, ['auto', 'zh', 'en', 'ja'])
  assert.equal(r.values_source, 'argparse_choices')
  assert.equal(r.needs_human, false, '两通道同名、落点在入口上、值域是字面量，没什么要人点的')
})

test('只有构造期命中时相位是 load：换语种要重启进程', () => {
  const r = probeLanguage({ reflect: { load: [{ name: 'lang_code', phase: 'load', required: false, default: 'z' }] }, kind: 'python' })
  assert.equal(r.found, true)
  assert.equal(r.param, 'lang_code')
  assert.equal(r.phase, 'load')
})

test('调用期优先于加载期：同名两处都有时取能当场换语种的那个', () => {
  const r = probeLanguage({
    reflect: {
      load: [{ name: 'lang', phase: 'load', required: false, default: 'zh' }],
      call: [{ name: 'lang', phase: 'call', required: true, default: null }],
    },
    kind: 'python',
  })
  assert.equal(r.phase, 'call')
  assert.equal(r.required, true)
})

test('参考音频的语言不算语言栏的落点，它是另一格', () => {
  for (const name of ['prompt_language', 'ref_lang', 'reference_lang', 'src_language']) {
    assert.equal(isLanguageName(name), false, `${name} 应归 reference_lang，不该开语言栏`)
  }
  for (const name of ['lang', 'language', 'text_lang', 'lang_code', 'target_lang', 'synthesis_lang']) {
    assert.equal(isLanguageName(name), true, `${name} 是语种落点`)
  }
})

test('没有任何通道时不报错，只说探测不到', () => {
  const r = probeLanguage({})
  assert.equal(r.ok, true)
  assert.equal(r.found, false)
  assert.equal(r.needs_human, false)
})
