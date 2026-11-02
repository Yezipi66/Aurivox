'use strict'

// 把「平台的词」翻成「这台引擎的词」，然后拼成请求体。
// 三件事的唯一来源是 engines/<id>/manifest.json：maps（平台的词 → 这台引擎的键名，
// 没写的词 = 这台引擎没这个概念，不发）、payload_keys（cfg 透传白名单）、defaults
// （这台引擎的默认值，只填没人填过的键）。
// 本文件里不允许出现任何具体引擎的名字或私有键名（payload.node.test.js 有守卫盯着）。

// 平台词汇表：平台唯一认识的一组概念。加引擎不加词，加引擎只是给这些词换一个说法。
// 分成两组，因为它们的空值含义不同，这个区分决定行为一不一致：CORE 只要名片映射了
// 就一定发，哪怕值是空字符串；OPTIONAL 的 undefined / null / "" 一律不发。
const CORE_KEYS = ['text', 'text_lang', 'reference_audio', 'reference_text', 'reference_lang']
const OPTIONAL_KEYS = ['aux_reference_audio', 'speed', 'seed', 'media_type', 'streaming']
const CANONICAL_KEYS = [...CORE_KEYS, ...OPTIONAL_KEYS]

function payloadError(code, message, details = {}) {
  const error = new Error(message)
  error.code = code
  Object.assign(error, details)
  return error
}

// 可发送的判据：undefined / null / "" 不发。
// 注意 false 和 0 是要发的（布尔开关与随机种子都有意义），所以不能写成 `if (v)`。
function isSendable(v) {
  return v !== undefined && v !== null && v !== ''
}

// 「不指定」：语种这一格选中它时，那个键这一次根本不发。
// 空串不够表达这件事：CORE 那一组只跳 undefined，空串照发出去，而引擎把空串读成一个值。
// 所以「不发」需要一个读不成值的记号。写成大写：语种码在这个域里都是小写，而语种那一格
// 收用户自己打的值，大写的那一个词撞不上一个真取值，也不会在名片的取值范围里出现。
// 前端 web/src/lib/langOptions.js 里是同一个词的另一份：那一份要在浏览器构建里读，
// 这一份要在没有前端的合成链路里读，两处撞词由 languageField 的守卫钉住。
const NO_SET_LANG = 'NO_SET'

// 按名片把一次调用拼成这台引擎的请求体。
// 叠加顺序（后面的盖前面的）：canonical（按 maps 换名）→ cfg 白名单透传 → 配方里这台
// 引擎的参数格子 → defaults（只填没人填过的键）。
// 第 3 步只扣 maps 的目标键（平台占用的键），不再按 payload_keys 筛，也不看键名对不对：
// /api/generate 的格子在合成服务里筛过，/v1 配方路径带来的格子没有，所以这里不替调用方
// 保证「拼错的键到不了」；漏网的键名写错了引擎自己会报错，那比瞎猜准。
// 第 4 步放在最后：defaults 的语义是「没人管的时候用它」，放最前就反了。
// 语种那一格选了「不指定」时，那个键在这四步里一个都不写，第 4 步也不回填。
function assembleEnginePayload({ profile, canonical = {}, cfg = {}, engineParams = {} }) {
  const maps = (profile && profile.maps) || {}
  const payloadKeys = (profile && profile.payload_keys) || []
  const defaults = (profile && profile.defaults) || {}

  // text 是唯一一个「没有它就没有这次调用」的词。名片不说它叫什么，请求体的第一个键
  // 就拼不出来：这时候报错比发一个引擎看不懂的东西过去有用得多。
  if (!maps.text) {
    throw payloadError('ENGINE_MANIFEST_INCOMPLETE',
      `引擎 ${(profile && profile.id) || '?'} 的 manifest.json 缺少 maps.text：` +
      '平台不知道「待合成文本」在该引擎中对应的键名。' +
      `请在 ${(profile && profile.dir) || 'engines/<id>'}/manifest.json 的 maps 段中补充该字段。`,
      { id: profile && profile.id, missing: 'maps.text' })
  }

  const payload = {}

  // 语种落点在这台引擎里叫什么，以及被「不指定」按住了哪些键。
  //   这一档只管这一个键：reference_lang / prompt_lang 跟着音色走，「不指定」说的不是它们。
  //   记号要一路带到第 4 步：defaults 的语义是「没人填过就用它」，而被按住的键正是
  //   「用户填了、填的是不发」，不记住它就等于把「不发」变成「发名片的默认语种」。
  const langTarget = maps.text_lang
  const withheld = new Set()
  // 四条写入路径共用同一个判断，少一条就有一条能把这个记号当成值发出去：
  // canonical、cfg 白名单透传、这台引擎的参数格子、defaults 回填。
  function isNoSet (target, v) {
    return v === NO_SET_LANG && target === langTarget
  }

  // 1) 平台的词 → 引擎的键名。名片没映射的词 = 这台引擎没这个概念，直接跳过。
  //    跳过不是「丢弃」：把 text_lang 发给一台没有语言概念的引擎，好一点的当场 400，
  //    差一点的静默忽略，后者正是要消灭的那类失败。
  for (const key of CORE_KEYS) {
    const target = maps[key]
    if (!target) continue
    const v = canonical[key]
    if (v === undefined) continue
    if (isNoSet(target, v)) { withheld.add(target); continue }
    // 声明式文本前缀（名片 call.text_prefix）：每次引擎调用前拼到文本开头，分段后
    //   每一段都会走到这里，所以每段都带。已带前缀的文本不重复拼；其余平台词不动。
    if (key === 'text' && profile.text_prefix && typeof v === 'string'
      && !v.startsWith(profile.text_prefix)) {
      payload[target] = profile.text_prefix + v
    } else {
      payload[target] = v
    }
  }
  for (const key of OPTIONAL_KEYS) {
    const target = maps[key]
    if (!target) continue
    const v = canonical[key]
    // isSendable 认不出这个记号：它非空，所以「不发」必须在它旁边单独判一次。
    if (isNoSet(target, v)) { withheld.add(target); continue }
    if (!isSendable(v)) continue
    payload[target] = v
  }

  // 2) cfg 白名单透传（引擎原生键名）
  //    名片把 text_lang 同时列进 payload_keys 时，这是第二条走到同一个键的路径：
  //    第 1 步不发的那一份会从这里再发出去，所以这里同样要按住。
  for (const key of payloadKeys) {
    const v = cfg[key]
    if (isNoSet(key, v)) { withheld.add(key); continue }
    if (!isSendable(v)) continue
    payload[key] = v
  }

  // 3) 配方中该引擎的参数格子。maps 的值是平台占用的键，格子不得覆盖它们：否则 meta
  //    记录平台值而引擎收到格子值，Rerun 无法复现。
  //    格子不看键名对不对，但「不指定」这个记号不是这台引擎的一个取值，所以它不在不看之列。
  //    两道守卫的顺序不能反：maps.text_lang 也在 ownedKeys 里，先按 ownedKeys 跳过就
  //    记不进 withheld，第 4 步会从 defaults 把语种键回填成名片的默认语种——把「不发」
  //    悄悄变成「发默认值」，正是上面那段注释要挡的那种失败。
  const ownedKeys = new Set(Object.values(maps))
  if (engineParams && typeof engineParams === 'object' && !Array.isArray(engineParams)) {
    for (const [k, v] of Object.entries(engineParams)) {
      if (v === undefined) continue
      if (isNoSet(k, v)) { withheld.add(k); continue }
      if (ownedKeys.has(k)) continue
      payload[k] = v
    }
  }

  // 4) 名片上的默认值，只填没人填过的
  for (const [k, v] of Object.entries(defaults)) {
    if (payload[k] === undefined && !withheld.has(k)) payload[k] = v
  }

  return payload
}

// 某个平台词在这台引擎那里叫什么。没这个概念时返回 ""。
// 给平台侧「拼完之后还要再动一下请求体」的地方用：它们一律问名片要键名。
function engineKey(profile, canonicalKey) {
  const maps = (profile && profile.maps) || {}
  return maps[canonicalKey] || ''
}

// 这个引擎原生键名允不允许从平台侧透传过去。不在白名单上就别发。
function acceptsKey(profile, engineNativeKey) {
  const keys = (profile && profile.payload_keys) || []
  return keys.includes(engineNativeKey)
}

module.exports = {
  assembleEnginePayload,
  engineKey,
  acceptsKey,
  NO_SET_LANG,
  CANONICAL_KEYS,
  CORE_KEYS,
  OPTIONAL_KEYS,
}
