'use strict'

// 语言落点的自动探测：把两条现成通道（引擎自己 venv 里的反射 + 上游 argparse 的 AST 抽取）
// 合起来回答四个问题：
//   这台引擎有没有「语种」这个落点？叫什么？在加载期还是调用期？
//   它的取值范围能不能自动拿到？
//
// 为什么必须两条通道一起读，而不是只读 CLI：名片驱动的 CLI 解析器和包内真正的推理
//   入口可以不是同一个函数，于是「有没有语种」有三种形状：
//     两边都没有            真的没有，不报。
//     CLI 没有、反射有       只读 CLI 会把「有」判成「没有」；换到那个入口就用得上。
//     反射有、名片入口用不到  只读反射会把「没有」判成「有」，host.py 一个 flag 也拼不出来。
//   三种形状各有一份夹具（test/ 下的 json），逐字数据在夹具里，本文件只留判据。
//   所以两条都要读，而且要说清读到的是哪一个入口。
//
// 本文件不写名片、不发请求、不起引擎：只把已经抓回来的事实合起来判一次。
// 判不出来的（比如取值范围只藏在源码的 if 里）一律 needs_human=true，
// 让向导里那一次点击去收尾，而不是平台猜一个值域填进去。猜错的语种不会报错，
// 只会让声音悄悄不对，那是这一格里最贵的一种错。
//
// phase 这一项决定人确认之后写名片的哪一段，两边不重叠：
//   'call' ⇒ manifest 的 language 段（param / choices / default），值随每次请求发出去。
//   'load' ⇒ 把参数名列进 params.load_time，这一段不写。
//            语种在那种引擎上是「改了要重启」的格子，投递走 engine_load_params →
//            launchPlan.load_params → 宿主构造期那条平台已经接好的路；
//            language 段收了 load 就等于声明了一件平台做不到的事。
// 所以这里只回答「测到了什么」，「名片该写成什么样」由上面这条分流决定，
// 两处都写在纸面上，向导里那一次点击才有得确认。

const { candidatesFor } = require('./paramsFromReflect.js')

// 平台词 text_lang 才算语言落点；reference_lang（参考音频的语言）是另一格，
// 它跟着音色走，不该开语言栏。
const PLATFORM_LANGUAGE_KEY = 'text_lang'

// 命中判定复用 paramsFromReflect 的规则表（candidatesFor），不在这里再写一份正则：
// 两处各判一次，迟早会对同一个参数说出两种话。规则表里 text_lang 那一档是
// /^(text_?)?lang(uage)?$|_lang$|^lang_/，最高分候选是 text_lang 才算命中。
function isLanguageName (name) {
  const ranked = candidatesFor(name)
  if (!ranked.length) return false
  return ranked[0].platform_key === PLATFORM_LANGUAGE_KEY
}

// 名片 call.args 里声明过的 flag（CLI 型真正会拼出去的那些），归一成比较用的形状。
function declaredFlags (callArgs) {
  const out = new Set()
  for (const value of Object.values(callArgs || {})) {
    const flag = value && value.flag
    if (typeof flag === 'string') out.add(flag.replace(/^-+/, '').replace(/-/g, '_').toLowerCase())
  }
  return out
}

function flagDests (cliHelp) {
  const out = []
  for (const f of (cliHelp && cliHelp.flags) || []) {
    if (!f || !isLanguageName(f.dest)) continue
    out.push({
      dest: f.dest,
      flag: f.is_option ? (f.flags || []).join(' ') : (f.flags || [])[0],
      flags: f.flags || [],
      required: f.required === true,
      choices: Array.isArray(f.choices) && f.choices.length ? f.choices : null,
      default: f.default === undefined ? null : f.default,
      source_file: f.source_file,
      subcommand: f.subcommand || null,
      help: f.help || null,
    })
  }
  return out
}

function reflectParams (reflect) {
  const out = []
  for (const phase of ['call', 'load']) {
    for (const p of (reflect && reflect[phase]) || []) {
      if (!p || !isLanguageName(p.name)) continue
      out.push({
        name: p.name,
        phase,
        required: p.required === true,
        default: p.default === undefined ? null : p.default,
        kind: (p.kind && p.kind.kind) || null,
      })
    }
  }
  return out
}

/**
 * @param {object} [input.reflect]  reflect_params.py 在引擎自己 venv 里的返回值
 * @param {object} [input.cliHelp]  collectCliHelp 的返回值
 * @param {object} [input.callArgs] 名片的 call.args（CLI 型真正会拼出去的 flag 表）
 * @param {string} [input.kind]     名片的 call.kind（cli / python / http）
 * @returns {object} 语言落点的探测结论，见文件头四个问题
 */
function probeLanguage (input = {}) {
  const kind = input.kind || null
  const reflected = reflectParams(input.reflect)
  const flags = flagDests(input.cliHelp)
  const declared = declaredFlags(input.callArgs)

  // CLI 通道的两个分层：名片真的会拼出去的 flag，与只是引擎源码里存在的 flag。
  // 后者不能当落点用：host.py 只拼 call.args 里声明过的那些。
  const wired = flags.filter(f => declared.has(String(f.dest).toLowerCase()))
  const unwired = flags.filter(f => !declared.has(String(f.dest).toLowerCase()))

  const valuesFromFlags = wired.length ? wired[0].choices
    : (flags.length ? flags[0].choices : null)
  // 取值范围只能来自 argparse 的字面 choices。反射那一侧拿到的是签名，
  // Python 里没有 choices 这个东西（值域写在函数体的 if 里），所以反射通道永远给不出值域。
  const values = valuesFromFlags

  let param = null
  let phase = null
  let required = false
  if (wired.length) {
    param = wired[0].dest
    phase = 'call' // 每请求起一次进程，flag 只在调用期生效
    required = wired[0].required
  } else if (reflected.length) {
    // 先 call 后 load：调用期能换语种，不必重启进程；这一条决定界面要不要提示重启。
    param = reflected[0].name
    phase = reflected[0].phase
    required = reflected[0].required
  }

  const evidence = []
  if (wired.length) {
    evidence.push({
      kind: 'cli_flag_declared',
      detail: `名片 call.args 里的 ${wired[0].flag}（来自 ${wired[0].source_file}）`,
    })
  }
  for (const f of unwired.slice(0, 5)) {
    evidence.push({
      kind: 'cli_flag_not_declared',
      detail: `${f.flags.join('|')} 在上游 ${f.source_file} 里存在，但名片 call.args 没声明，拼不出去`,
    })
  }
  for (const p of reflected.slice(0, 5)) {
    evidence.push({
      kind: 'reflect_param',
      detail: `${p.name}（${p.phase} 期，${p.required ? '必填' : '选填'}）由反射在引擎自己的解释器里读出`,
    })
  }

  const found = param !== null
  // needs_human 的三种成因，逐条列清楚，让向导里那一次点击知道自己在确认什么：
  const needs_human = found && (
    !values // 值域没自动拿到
    || (!wired.length && reflected.length > 1) // 多个候选，落到哪一个由名片作者定
    || (wired.length && reflected.length && wired[0].dest !== reflected[0].name) // 两通道名字不一致
  )

  return {
    ok: true,
    call_kind: kind,
    found,
    param,
    phase,
    required,
    values,
    values_source: values ? 'argparse_choices' : null,
    in_declared_entry: wired.length > 0,
    engine_has_otherwise: reflected.length > 0 || unwired.length > 0,
    candidates: { cli: flags.map(f => f.dest), reflect: reflected.map(p => p.name) },
    needs_human,
    evidence,
  }
}

module.exports = {
  probeLanguage,
  isLanguageName,
  PLATFORM_LANGUAGE_KEY,
}
