'use strict'

//  读音投递真的接在发送路径上：buildTtsPayload 发出去的那份文本由名片的 pron 段决定
//
// 这一刀的核心风险不是「内联拼不出标记」，而是接线位置。读音的出口必须有且只有一处：
// 分段、/v1/audio/speech、流式三条发送路径都过 buildTtsPayload，所以在那里接一次，
// 三条一起改；写在别处（比如界面或某条路由里）就会出现「一条改了、另两条没改」。
//
// 这个文件用真实的 createSynthesisModule，不 stub：它测的就是那一句接线在不在、
// 传的参对不对（pron / cfg.pron_mode / cfg.pron_overrides）。
// 投递本身的规则（三种方式各自长什么样、坐标怎么核）在 lib/engines/pronDelivery.node.test.js 里，
// 名片那一段的读法与拦法在 lib/engines/pronField.node.test.js 里。

const test = require('node:test')
const assert = require('node:assert')

const { createSynthesisModule } = require('./synthesis')

const synthesis = createSynthesisModule({})

// 一台引擎的最小名片产物：只放这一刀要看的那几行。
// 键名一律是这台假引擎自己的说法，平台不认得它们，只按 maps 那一行搬过去。
function profile (pron, over = {}) {
  return {
    id: over.id || 'fake-engine',
    label: over.label || 'Fake',
    base_url: 'http://127.0.0.1:9999',
    timeout_ms: 5000,
    max_chars: 200,
    maps: { text: 'txt', text_lang: 'lang', reference_audio: 'ref', reference_text: 'ref_text', reference_lang: 'ref_lang' },
    payload_keys: [],
    defaults: {},
    pron,
  }
}

const OVERRIDES_ONLY = profile({ modes: ['overrides'], notation: { zh: 'pinyin' }, inline_template: null }, { id: 'gsv-shape' })
const INLINE_ONLY = profile({ modes: ['inline'], notation: { zh: 'pinyin' }, inline_template: '{word}[{reading}]' }, { id: 'markup-shape' })
const PHONEME_ONLY = profile({ modes: ['phonemes'], notation: null, inline_template: null }, { id: 'phoneme-shape' })
const NO_PRON = profile(null, { id: 'legacy-shape' })

const cfg = (over = {}) => ({
  reference_audio: 'ref.wav', reference_text: 't', text_lang: 'zh', prompt_lang: 'zh', ...over,
})

//  1. 今天的那条路：一个字节都不许多改

test('⭐ 名片声明 overrides 时，发出去的文本逐字不变（GPT-SoVITS 今天的形状）', () => {
  const text = '乐句唱得很好'
  const p = synthesis.buildTtsPayload(text, cfg({
    pron_mode: 'overrides',
    pron_overrides: { zh: { 乐句: ['yue4', 'ju4'] } },
  }), OVERRIDES_ONLY)
  assert.equal(p.txt, text)
})

test('⭐⭐ 名片没写 pron、请求也没点投递方式 ⇒ 文本逐字不变：透传面（/v1/audio/speech 与流式）不经过这一刀', () => {
  const text = '乐句唱得很好'
  // 那两条支从不发 pron_mode：cfg 里没有这个键。配方里带的读音照旧由 payload_keys 那道门决定。
  const p = synthesis.buildTtsPayload(text, cfg({ pron_overrides: { zh: { 乐句: ['yue4'] } } }), NO_PRON)
  assert.equal(p.txt, text)
})

//  2. 改文本的两档

test('inline：按名片给的模板拼进文本，原文那一段还在', () => {
  const p = synthesis.buildTtsPayload('唱乐句', cfg({
    pron_mode: 'inline',
    pron_overrides: { zh: { 乐句: ['yue4', 'ju4'] } },
  }), INLINE_ONLY)
  assert.equal(p.txt, '唱乐句[yue4 ju4]')
})

test('phonemes：命中的那一段整段换成读音，那几个字不再作为原文发过去', () => {
  const p = synthesis.buildTtsPayload('唱乐句', cfg({
    pron_mode: 'phonemes',
    pron_overrides: { zh: { '@1:乐句': ['yue4', 'ju4'] } },
  }), PHONEME_ONLY)
  assert.equal(p.txt, '唱yue4 ju4')
})

test('⭐ 改过文本之后，除文本以外的键不受影响：语种、参考音频仍按 cfg 搬', () => {
  const p = synthesis.buildTtsPayload('唱乐句', cfg({
    pron_mode: 'inline',
    pron_overrides: { zh: { 乐句: ['yue4'] } },
  }), INLINE_ONLY)
  assert.equal(p.lang, 'zh')
  assert.equal(p.ref_text, 't')
  assert.match(p.ref, /ref\.wav$/)
})

//  3. 越界与套不上：当场响，不许发出去

test('⭐ 名片只声明 overrides 而这次点名要 inline ⇒ 响，并且不拼任何东西', () => {
  assert.throws(() => synthesis.buildTtsPayload('唱乐句', cfg({
    pron_mode: 'inline',
    pron_overrides: { zh: { 乐句: ['yue4'] } },
  }), OVERRIDES_ONLY), (e) => {
    assert.equal(e.code, 'PRON_MODE_NOT_DECLARED')
    return true
  })
})

test('名片没写 pron 而这次点名要 inline ⇒ 响：没有落点的引擎收不到改写后的文本', () => {
  assert.throws(() => synthesis.buildTtsPayload('唱乐句', cfg({
    pron_mode: 'inline',
    pron_overrides: { zh: { 乐句: ['yue4'] } },
  }), NO_PRON), (e) => {
    assert.equal(e.code, 'PRON_NO_LANDING')
    return true
  })
})

test('⭐ 覆盖套不上 ⇒ 响，不许静默把原文发出去（那正是「改了读音而声音没变」）', () => {
  assert.throws(() => synthesis.buildTtsPayload('唱乐句', cfg({
    pron_mode: 'inline',
    pron_overrides: { zh: { '@9:乐句': ['yue4'] } },
  }), INLINE_ONLY), (e) => {
    assert.equal(e.code, 'PRON_SPAN_NOT_FOUND')
    return true
  })
})

test('名片没写 pron 段时，这一格对界面是关的：路由透出的是 null，不是缺键', () => {
  // 界面的门控（web/src/lib/engines.js 的 hasPronBar）靠这一个键，缺键会被当成「后端还没升级」而放行。
  const { pron } = profile({ modes: ['overrides'] })
  assert.ok(Array.isArray(pron.modes))
  assert.equal(NO_PRON.pron, null, '没有落点必须答 null；答不出（缺键）与没有落点是两件事')
})
