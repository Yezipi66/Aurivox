'use strict'

// 名片的 language 段：这台引擎「语种」这一格的落点与取值范围。
// 平台认识的只有一个概念（语种），这一格说的全是这台引擎的事实：它那个参数叫什么、能吃哪几个值。
//
// 为什么要单独一格，而不是让前端继续猜：
//   前端原先写死六个值（auto_zh_ja_yue / all_zh / …），那是某一台引擎的 mode 串，
//   不是平台的词汇。换一台把语种叫 --language、取值是 zh/en/auto 的引擎，
//   那一栏会照样画出来、照样发出去，而引擎根本读不到它。这就是「值在宿主里被
//   交集丢掉，一声不响」那一类错。
//   ⇒ 那一栏的候选来自这台引擎自己声明的取值范围；同一个控件还能打字，打了什么就照原样
//     发什么，平台不校验、不翻译。这一段没写时那一栏给不出这台引擎的范围，
//     前端当时用的是平台那份共用表：那是回落，不是声明。
//
// 这一格为什么没有「相位」这个键：语种什么时候吃进去，名片早就有地方说了。
//   一次调用能换的 ⇒ 走 maps.text_lang，就是这一段。
//   开进程那一刻才吃进去的 ⇒ 把那个参数名列进 params.load_time，它会成为一个「改了要重启」的
//     格子，取值范围写在 params.schema 那一格里；投递走平台已经接好的 engine_load_params →
//     launchPlan.load_params → 宿主构造期那条路（host.py 对 load_time 的键在请求体里是直接 400 的）。
//   为同一件事在两段里各立一个词，界面就要写两套判断，而名片作者必须猜哪一处说了算。
//   探测器（tools/engine-wizard/core/langProbe.js）报的 phase 就是这条分流：
//   call ⇒ 写这一段；load ⇒ 写 params.load_time，这一段不要。
//
// 纪律同 profile.js：这里不许出现任何具体引擎的名字或取值。

const { profileError, plainObject, normalizeChoices } = require('./fields')

// 这一段认识的键。写了别的 ⇒ 当场抛，别静吃掉：静默吃掉的表现是「我明明声明了，界面怎么不开」。
const LANGUAGE_KEYS = Object.freeze(['param', 'choices', 'default'])

function parseLanguages(manifest, value, maps) {
  // 没写这一格 = 这台引擎不声明按请求可换的语种落点：语言栏不开。
  // 这一格只管界面，管不到请求体：语种键发不发由 maps.text_lang 说了算（映射了就照发，
  // 值由合成链路给；没映射才不发）。这一段只说「语言栏选出来的值落到哪个键上」。
  // 这是「缺省即不存在」，不是待补的洞：市面上一大半零样本引擎根本没有语种参数。
  if (value === undefined || value === null) return null
  const raw = plainObject(manifest, 'language', value)

  for (const k of Object.keys(raw)) {
    if (LANGUAGE_KEYS.includes(k)) continue
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 的 manifest.json 里 language 段没有 ${k} 这个键` +
      `（这一段认识的只有：${LANGUAGE_KEYS.join(' / ')}）。` +
      (k === 'phase'
        ? '「什么时候吃进去」不在这里说：一次调用能换的语种走 maps.text_lang，' +
          '开进程才吃进去的语种把参数名写进 params.load_time（它会成为一个改了要重启的格子）。'
        : '拼错的键不会生效，平台不为它兜底。'),
      { id: manifest.id, key: `language.${k}`, value: raw[k] })
  }

  const param = raw.param
  if (typeof param !== 'string' || !param.trim()) {
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 的 manifest.json 里 language.param 必须是这台引擎的键名（非空字符串），` +
      `现在写的是 ${JSON.stringify(param)}。` +
      '没有语种这个概念就别写 language 这一段（不写 = 语言栏不开）。',
      { id: manifest.id, key: 'language.param', value: param })
  }

  // 落点必须真的发得出去。语言栏选出来的值走的是平台词 text_lang，名片把它翻成哪个键，
  // 这一格就得写哪个键：两处说的不是同一个键时症状不是报错，而是下拉照画、值照发，
  // 发到一个引擎不读的地方（maps 里压根没映射时更安静，拼请求体直接跳过那个词）。
  // 探测器测出的正是这两种情况，所以这道校验不是防手滑，是收探测器的结论。
  const mapped = maps && maps.text_lang
  if (mapped !== param.trim()) {
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 的 language.param 写的是 ${JSON.stringify(param.trim())}，` +
      `但 maps.text_lang ${mapped ? `写的是 ${JSON.stringify(mapped)}` : '没映射'}：` +
      '语言栏选出来的值只会按 maps.text_lang 发出去，两处不一致时那一格就是假的。' +
      '要么把 language.param 改成 maps.text_lang 的那个键名，要么在 maps 里补上 text_lang。',
      { id: manifest.id, key: 'language.param', value: param, mapped: mapped || null })
  }

  // 取值范围是可选的，两种缺省含义不同，不能混成一个：
  //   不写 choices = 探测没拿到值域（Python 签名里没有 choices 这个概念，只有 argparse 的字面 choices 拿得到）。
  //                平台不编列表，前端这格暂时沿用平台那份表。
  //   写了就必须是非空的一排。
  let choices = null
  if (raw.choices !== undefined && raw.choices !== null) {
    choices = normalizeChoices(manifest, 'language.choices', raw.choices)
    if (raw.default !== undefined && raw.default !== null) {
      const values = choices.map(c => c.value)
      if (!values.includes(raw.default)) {
        throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
          `引擎 ${manifest.id} 的 language.default 是 ${JSON.stringify(raw.default)}，` +
          `但它不在 language.choices 里（现有：${values.join(', ')}）：界面会显示一个选不中的值。`,
          { id: manifest.id, key: 'language.default', value: raw.default })
      }
    }
  }

  return {
    param: param.trim(),
    choices,
    default: raw.default === undefined ? null : raw.default,
  }
}

// maps.text_lang 是请求体时代的写法：平台词 text_lang 翻成这台引擎的键名。
// 名片没写 language 段时仍然认它，免得把已经接好的引擎一起下线。但认的时候
// 当场说清「这是旧写法」，别让两段长期并存。
function languageFromMaps(maps) {
  const target = maps && maps.text_lang
  if (!target) return null
  return { param: target, choices: null, default: null, via: 'maps' }
}

module.exports = { parseLanguages, languageFromMaps, LANGUAGE_KEYS }
