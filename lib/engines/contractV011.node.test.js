'use strict'
// 三节投影必须保留通用宿主的全部调用能力：磁盘上写了、读盘后消失，宿主不会报错，
//   只会表现为某项能力静默失效。这里用一份覆盖全部新键的调用段做往返验证。

const test = require('node:test')
const assert = require('node:assert/strict')
const { toV011, fromV011 } = require('./contract')

const CALL = {
  kind: 'python',
  module: 'TTS_infer_pack.TTS',
  class: 'TTS',
  method: 'run',
  bind: { text: 'text', ref_audio: 'ref_audio_path', ref_text: 'prompt_text', output_path: 'output_path' },
  returns: 'generator',
  generator_item: 'tuple_sr_audio',
  pack_kwargs_as: 'inputs',
  text_prefix: 'You are a helpful assistant.<|endofprompt|>',
  seed: 'none',
  weight_setters: {
    gpt_model: { method: 'init_t2s_weights', arg: 'weights_path' },
    sovits_model: { method: 'init_vits_weights', arg: 'weights_path' },
  },
  preimport_env: { KMP_DUPLICATE_LIB_OK: 'TRUE' },
  preimport_modules: ['torch', 'torchaudio'],
  append_sys_path: ['{engine_dir}', '{engine_dir}/GPT_SoVITS'],
  param_aliases: { if_sr: 'super_sampling' },
  hooks: {
    before: { module: 'hook_mod', function: 'before', bind: { lang: 'prompt_lang' }, consumes: ['lang'] },
    after: { module: 'hook_mod', function: 'after' },
  },
  init_chain: [
    { as: 'cfg', module: 'TTS_infer_pack.TTS', class: 'TTS_Config', init_args: { configs: { custom: { version: 'v2' } } }, set_attrs: { t2s_weights_path: '{checkpoints}/s1.ckpt' } },
  ],
}

test('三节投影保留通用宿主的全部调用键，往返后一项不少', () => {
  const flat = {
    contract_version: 4,
    id: 'probe-engine',
    label: 'Probe',
    params: { load_time: [], call_time: ['gpt_model', 'sovits_model'] },
    call: CALL,
  }
  const disk = toV011(flat)
  assert.equal(disk.invocation.kind, 'python')
  for (const key of Object.keys(CALL)) {
    if (key === 'kind') continue
    assert.ok(Object.prototype.hasOwnProperty.call(disk.invocation.python, key),
      `三节名片漏掉了 call.${key}`)
  }
  const back = fromV011(disk)
  assert.deepEqual(back.call, CALL)
})
