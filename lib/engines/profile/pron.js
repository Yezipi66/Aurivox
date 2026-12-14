'use strict'

// 名片的 pron 段：这台引擎「读音」这一格的投递方式、记法与内联模板。
//
// 这一格要解决的是一整类「界面给了入口、引擎收不到」的错：读音校对面板早就存在，
// 但它假设每台引擎都收 GPT-SoVITS 那种带外覆盖（pron_overrides）。换一台只认文本里
// 内联标记的引擎，面板照样能填、值照样发，引擎读到的是没被改过的原文。
//
// 市面上引擎收读音的形状不止一种，本段把三种收进一个词表（投递方式）：
//   overrides  带外参数：读音跟着请求走一份单独的键，原文不动。GPT-SoVITS 走的是这一条。
//   inline     文本内联：原文照发，读音按名片给的模板拼进文本里。
//   phonemes   音素输入：发出去的文本就是读音本身，被改过的那些字不再作为汉字发过去。
//              这一条改变引擎读的东西：选错时引擎不报错而念错，所以它必须由名片声明，
//              不能由界面自己决定。
//
// 三种方式在前端是同一套输入（选中一段 → 给一个读法 → 挑一种记法），差别只在出口，
// 所以这一格说的事实也只有出口需要的那三件：能吃哪一种、读音用什么记法、内联怎么拼。
//
// 这一段不装引擎的值表。记法用平台自己的词（NOTATIONS），候选读音逐字来自引擎自己的
// 预览接口（lib/routes/pron.js），平台不代拼、不校验拼得对不对：
// 「平台是搬运工，不是翻译」。契约键的职责是把界面那一格开开、把选不了的筛掉。
//
// 纪律同 profile.js：这里不许出现任何具体引擎的名字或私有取值。

const { profileError, plainObject } = require('./fields')

const PRON_KEYS = Object.freeze(['modes', 'notation', 'inline_template'])

// 投递方式。这三个值是平台的词，不是任何一台引擎的参数名。
const DELIVERY_MODES = Object.freeze(['overrides', 'inline', 'phonemes'])

// 记法。同样是平台的词：界面用它决定「读法」那一栏给不给音标准、给不给拼音加声调。
// 引擎实际收到的串由它自己的预览给，平台不做记法之间的翻译。
const NOTATIONS = Object.freeze([
  'pinyin', 'jyutping', 'kana', 'romaji', 'hangul', 'arpabet', 'ipa', 'xsampa',
])

// 内联模板认的占位符。只有这两个：{word} 是原文里那一段，{reading} 是用户给的读法。
const PLACEHOLDERS = Object.freeze(['word', 'reading'])

function parsePron(manifest, value) {
  // 没写这一格 = 这台引擎没有读音落点。校对面板那一栏不开，并且要说出为什么不开：
  // 「不声明」和「声明了但不支持」在界面上必须是两件事，否则用户以为是自己没填对。
  if (value === undefined || value === null) return null
  const raw = plainObject(manifest, 'pron', value)

  for (const k of Object.keys(raw)) {
    if (PRON_KEYS.includes(k)) continue
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 的 manifest.json 里 pron 段没有 ${k} 这个键` +
      `（这一段认识的只有：${PRON_KEYS.join(' / ')}）。` +
      '读音用什么参数名进引擎，那是 parameters / call.args 里的一行，不在这里重复声明。',
      { id: manifest.id, key: `pron.${k}`, value: raw[k] })
  }

  // modes 是本段唯一必填的键：它回答「这一格开成什么形状」。
  // 允许一排（一台引擎既能带外又能内联是真的），但空排要抛：空排的意思是
  // 「声明了读音段而不支持任何一种投递」，那是把「不写」写成另一种写法。
  const modes = raw.modes
  if (modes !== undefined && modes !== null && !Array.isArray(modes)) {
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 的 pron.modes 必须是一排投递方式（${DELIVERY_MODES.join(' / ')}），` +
      `现在写的是 ${JSON.stringify(modes)}。`,
      { id: manifest.id, key: 'pron.modes', value: modes })
  }
  if (!Array.isArray(modes) || modes.length === 0) {
    throw profileError('ENGINE_MANIFEST_INCOMPLETE',
      `引擎 ${manifest.id} 写了 pron 段却没写 modes（要是一排非空的投递方式：${DELIVERY_MODES.join(' / ')}）。` +
      '这台引擎收不了读音就别写 pron 这一段：不写 = 校对那一栏不开，并说明为什么。',
      { id: manifest.id, key: 'pron.modes', value: modes })
  }
  for (const m of modes) {
    if (!DELIVERY_MODES.includes(m)) {
      throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
        `引擎 ${manifest.id} 的 pron.modes 里有 ${JSON.stringify(m)}，平台认识的投递方式只有 ${DELIVERY_MODES.join(' / ')}。` +
        '（服务端词典 / SSML 这类是云服务的形状，不在引擎契约里。）',
        { id: manifest.id, key: 'pron.modes', value: modes })
    }
  }
  const dupes = modes.filter((m, i) => modes.indexOf(m) !== i)
  if (dupes.length) {
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 的 pron.modes 里有重复的 ${dupes.join(' / ')}：界面会画出两个一样的入口。`,
      { id: manifest.id, key: 'pron.modes', value: modes })
  }

  // 内联模板：声明了 inline 就必须给，平台不发明语法。
  // 反向也拦：给了模板却没声明 inline，等于名片自己说漏了一件事（那段模板没人用）。
  const template = raw.inline_template
  if (modes.includes('inline')) {
    if (typeof template !== 'string' || !template.trim()) {
      throw profileError('ENGINE_MANIFEST_INCOMPLETE',
        `引擎 ${manifest.id} 的 pron.modes 里有 inline，但没写 inline_template：` +
        '平台不替引擎编一种标记语法（编出来的那个只有一台引擎认得，那就是把 GSV 的错重犯一遍）。' +
        '照这台引擎文档写一个模板，例如 "{word}[{reading}]"；它不认内联就把 inline 从 modes 里去掉。',
        { id: manifest.id, key: 'pron.inline_template', value: template })
    }
    for (const p of PLACEHOLDERS) {
      if (!template.includes(`{${p}}`)) {
        throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
          `引擎 ${manifest.id} 的 pron.inline_template 是 ${JSON.stringify(template)}，` +
          `里面没有 {${p}}：拼出来的文本要么丢了原文那段、要么丢了用户给的读法，两种都是静默的错。` +
          `模板认识的占位符只有：{${PLACEHOLDERS.join('} / {')}}。`,
          { id: manifest.id, key: 'pron.inline_template', value: template })
      }
    }
  } else if (template !== undefined && template !== null) {
    throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
      `引擎 ${manifest.id} 写了 pron.inline_template，但 pron.modes（${modes.join(' / ')}）里没有 inline：` +
      '这段模板没有出口会用。要么把 inline 加进 modes，要么删掉 inline_template。',
      { id: manifest.id, key: 'pron.inline_template', value: template })
  }

  // 记法是可选的，两种缺省含义不同：
  //   不写 = 平台不知道这台引擎认哪几种记法 ⇒ 界面不筛，全给它认识的记法做入口，
  //          选错了由引擎自己报（探测这一步将来由向导补，不在这里瞎猜）。
  //   写了 = 每个键是校对面板的语言桶（zh / yue / ja / en / ko …），值必须是平台的记法词。
  let notation = null
  if (raw.notation !== undefined && raw.notation !== null) {
    notation = plainObject(manifest, 'pron.notation', raw.notation)
    for (const [lang, n] of Object.entries(notation)) {
      if (!NOTATIONS.includes(n)) {
        throw profileError('ENGINE_MANIFEST_INVALID_VALUE',
          `引擎 ${manifest.id} 的 pron.notation.${lang} 是 ${JSON.stringify(n)}，` +
          `平台认识的记法只有：${NOTATIONS.join(' / ')}。` +
          '这里填的是平台的词，不是引擎文档里的那个名字：界面靠它决定「读法」那一栏给哪种输入，' +
          '真正发给引擎的串逐字来自引擎自己的预览，平台不做记法翻译。',
          { id: manifest.id, key: `pron.notation.${lang}`, value: n })
      }
    }
  }

  return { modes, notation, inline_template: template === undefined ? null : template }
}

module.exports = { parsePron, PRON_KEYS, DELIVERY_MODES, NOTATIONS }
