// 配方与合成页之间的搬运。这个文件唯一的规矩：不认识任何一个引擎参数的名字。
// 引擎参数整袋搬运、原样交给界面，由界面按当前引擎的 manifest 过滤。
// 权重同理：位名与参数名的对照在 modelPickers.pure.js 里按名片算，这里只搬运结果。
import { weightsToSend, launchWeightsToSend } from './modelPickers.pure.js'

export function recipePath(value) {
  if (!value) return ''
  if (typeof value === 'string') return value
  if (value.base === 'asset' && value.path) return `assets/${String(value.path).replace(/^assets\//, '')}`
  if (value.base === 'external' && value.path) return value.path
  return ''
}

// 平台自己要读的那几个键：它们不是任何一台引擎的参数，所以先从袋子里移除，避免搬两遍。
const PLATFORM_OWNED = new Set([
  'aux_ref_audio_paths',
  'pron_overrides',
  'lang_overrides',
  'han_readings',
])

// 取出这张配方里、属于某台引擎的那一袋参数。两个来源合并，engine_params 优先：
// recipe.params（v3 老配方全在这里，是底）与 recipe.engine_params[id]（v4 每台引擎自己
// 的格子）。找不到对应格子时依次退到「配方自己记的引擎」和 "_unassigned"（后端在引擎
// 未知时用的占位格，见 recipeStore 的兜底），不猜、不填默认值。
export function recipeParamBag(recipe, engineId = '') {
  const boxes = (recipe && typeof recipe.engine_params === 'object' && recipe.engine_params) || {}
  const box =
    (engineId && boxes[engineId]) ||
    (recipe && recipe.engine_id && boxes[recipe.engine_id]) ||
    boxes._unassigned ||
    {}
  return { ...((recipe && recipe.params) || {}), ...box }
}

// 读回这张配方每个位钉住的权重，按位名索引，值一律解析成路径字符串。
// 存量配方只有那两个字段，按名片的位序落到前两位；这是读旧数据，不是兼容开关。
export function recipeWeightsOf(recipe, slots) {
  const list = slots || []
  const out = {}
  const table = recipe && recipe.weights
  const named = !!table && typeof table === 'object' && !Array.isArray(table) && Object.keys(table).length > 0
  if (named) {
    for (const s of list) {
      if (!s || !s.name) continue
      const p = recipePath(table[s.name])
      if (p) out[s.name] = p
    }
    return out
  }
  const legacy = [recipe && recipe.gpt_ckpt, recipe && recipe.sovits_pth]
  for (let i = 0; i < list.length && i < legacy.length; i++) {
    const s = list[i]
    if (!s || !s.name) continue
    const p = recipePath(legacy[i])
    if (p) out[s.name] = p
  }
  return out
}

// 存进配方时要送的权重字段。键是位名，空值的位不写。
// weights 键总是出现（整表替换，与 engine_params 同规矩）。
export function recipeWeightFields(slots, selection) {
  const weights = {}
  for (const s of (slots || [])) {
    if (!s || !s.name) continue
    const v = selection && selection[s.name]
    if (v == null || v === '') continue
    weights[s.name] = v
  }
  return { weights }
}

// 「保存为配方」的预览里，权重那几行该显示什么：按名片的位序，只列钉住了的位。
// 空位不占行：显示成「无」等于对用户说「你没有模型」，而这一位只是没有指定。
export function recipeWeightPreview(d, slots) {
  const rows = []
  const table = (d && d.weights) || {}
  for (const s of (slots || [])) {
    if (!s || !s.name) continue
    const v = table[s.name]
    if (v) rows.push({ key: s.name, label: s.label || s.name, path: v })
  }
  return { rows }
}

// 配方 → 合成页的一份「重新载入」参数。engineId 传空也能用（退到配方自己记的那台），
// 只是拿不到跨引擎的格子。slots 是这台引擎名片上的模型位，必传。
export function recipeToGenerateParams(recipe, currentText = '', engineId = '', slots) {
  // 位表漏传时每一位的权重都认不回来，而且不报错：界面看着正常，声音回到默认模型。
  if (!Array.isArray(slots)) {
    throw new TypeError('recipeToGenerateParams: the engine manifest weight slots are required as the 4th argument')
  }
  const bag = recipeParamBag(recipe, engineId)

  // ① 引擎自己的参数：整袋倒过去，一个名字都不认。
  const out = {}
  for (const [k, v] of Object.entries(bag)) {
    if (PLATFORM_OWNED.has(k)) continue
    out[k] = v
  }

  // ② 老配方的兼容：v3 把语速存成平台通用的 speed，而界面上那一格叫什么由引擎的
  //    manifest 说了算。新存的配方里已经是引擎自己的键名了，所以这一条只对没有
  //    engine_params 格子的老配方生效，且只在袋子里真有 speed 时才动。
  if (out.speed !== undefined && out.speed_factor === undefined) {
    out.speed_factor = out.speed
  }

  // ③ 平台自己的那几样，形状要整（路径要解析、缺省要给空容器）。
  const sel = recipeWeightsOf(recipe, slots)
  Object.assign(out, {
    voice: (recipe && recipe.role) || '',
    text: currentText,
    ref_audio: recipePath(recipe && recipe.reference_audio),
    reference_text: (recipe && recipe.reference_text) || '',
    text_lang: (recipe && recipe.language) || '',
    // 每个位按名片说的参数名发；没有参数名的位走平台那个键，
    // 合成页的 weightsFromParams 两处都读，少一处那一位的选择就回不来。
    ...weightsToSend(slots, sel),
    launch_weights: launchWeightsToSend(slots, sel),
    aux_ref_audio_paths: (bag.aux_ref_audio_paths || []).map(recipePath).filter(Boolean),
    pron_overrides: bag.pron_overrides || {},
    lang_overrides: bag.lang_overrides || {},
    han_readings: bag.han_readings || {},
  })

  return out
}
