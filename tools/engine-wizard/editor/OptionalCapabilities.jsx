// 第 4 步「可选能力」区：声明合成时的能力从 CLI 的哪个开关进去。
//   参考文本、seed、输出格式、辅助参考音频、多权重位、语种、读音都在这里填开关名，填了才有对应控件。
//   具体取值是运行时的东西（选哪种格式、选哪份权重），名片不承载，平台负责把值填进这些开关。
//   本区只编辑名字与标签，平台不解释上游语义。
//
// 版面：参考文本与 seed 各占第一行一半；输出格式、辅助参考音频、语种、读音、多权重位各占一个框。
//   运行设备是启动期设置，已挪到「引擎配置」区（DeviceField.jsx），不在本区。
//   顺序按使用顺序：先参考文本与 seed 这两个单格，再输出与输入，
//   接着是按请求换的语种与读音，最后是合成时能换的几份权重。
//   各段排成框是为了让「这几格属于同一件事」由边框表达，不靠行距暗示。
import React from 'react'
import { useT } from '../../../web/src/lib/i18n'
import { readSlots, writeSlots, emptySlot } from './weightSlots'
import { seedArgText, withSeedSwitch } from './seedField'
import { withCallKey } from './callWhitelist'
import Select from '../../../web/src/components/common/Select'
import { BOX } from './boxStyle'

const APPLIES = ['call', 'launch']


// 投递方式与记法两排词照 lib/engines/profile/pron.js 抄一份镜像：
//   editor/ 由 vite 打包，引不进那份服务端 CommonJS 模块；
//   optionalCapabilitiesWiring.node.test.js 把两边逐字比一遍，防两份各漂各的。
const DELIVERY_MODES = ['overrides', 'inline', 'phonemes']
const NOTATIONS = ['pinyin', 'jyutping', 'kana', 'romaji', 'hangul', 'arpabet', 'ipa', 'xsampa']

const MODE_LABELS = {
  overrides: ['Out-of-band parameter', '带外参数'],
  inline: ['Inline in text', '文本内联'],
  phonemes: ['Phoneme input', '音素输入'],
}

// 语种格一次写齐投递链上的四处：language.param 必须逐字等于 maps.text_lang（名片加载时校验），
//   语言栏的值只会按 maps.text_lang 发出去，不在白名单里的键宿主直接 400，
//   CLI 形态下白名单里却没有 call.args 形状的键，宿主拼命令线时当场 raise。
//   只写一处的那份名片要么当场无效、要么值半路丢失，所以这一格的落点是一个函数写完的。
function declareLang (cur, name) {
  const out = { ...cur }
  out.maps = { ...(cur.maps || {}), text_lang: name }
  out.language = { ...(cur.language || {}), param: name }
  // 白名单这一处只替旧形状代笔：新版 parameters[] 与旧字段 params 不能并存（平台校验
  //   「参数只能声明一次」），用了 parameters[] 的名片里那个键要在参数面板那一栏声明。
  if (!Array.isArray(cur.parameters)) {
    const p = { ...(cur.params || {}) }
    const ct = Array.isArray(p.call_time) ? p.call_time : []
    if (!ct.includes(name)) p.call_time = [...ct, name]
    out.params = p
  }
  // 开关形状只在 CLI 形态需要：python 形态按同名 kwargs 塞进去，用不上 call.args。
  //   已有那一项时保留原形状不覆盖；不替名片作者猜开关名，留空由「开关」那一格补。
  if (cur.call && cur.call.kind === 'cli') {
    const args = { ...(cur.call.args || {}) }
    if (!args[name]) args[name] = { style: 'value' }
    out.call = { ...cur.call, args }
  }
  return out
}

// 语种参数名清空＝这一格不声明：落点、白名单、开关位一次收走，
//   留下「取值范围还在、落点没了」的半张名片比不留更坏。
function dropLang (cur) {
  const gone = ((cur.maps && cur.maps.text_lang) || (cur.language && cur.language.param) || '').trim()
  const out = { ...cur }
  delete out.language
  if (cur.maps) {
    const maps = { ...cur.maps }
    delete maps.text_lang
    if (Object.keys(maps).length) out.maps = maps
    else delete out.maps
  }
  const p = { ...(out.params || {}) }
  if (gone && Array.isArray(p.call_time)) {
    const kept = p.call_time.filter((k) => k !== gone)
    if (kept.length) p.call_time = kept
    else delete p.call_time
    out.params = p
  }
  if (gone && cur.call && cur.call.args && cur.call.args[gone]) {
    const args = { ...cur.call.args }
    delete args[gone]
    out.call = { ...cur.call, args }
  }
  return out
}

export default function OptionalCapabilities ({ manifest, onChange }) {
  const { t } = useT()
  const m = manifest || {}
  const call = m.call || {}
  const audio = Object.entries(call.args || {}).filter(([, e]) => e && e.role === 'audio_ref')
  const weights = Array.isArray(m.weights) ? m.weights : []
  const formats = Array.isArray(m.output_formats) ? m.output_formats : []
  // 语种：maps 先取的形状是读法口径，language 段缺失时这一格显示的是旧写法 maps.text_lang。
  const langSec = m.language || null
  const langNameNow = (m.maps && m.maps.text_lang) || (langSec && langSec.param) || ''
  const langChoiceItems = Array.isArray(langSec && langSec.choices) ? langSec.choices : []
  const choiceValues = langChoiceItems.map((c) => String(c && typeof c === 'object' ? c.value : c))
  const langDefaultNow = langSec && langSec.default != null ? String(langSec.default) : ''
  const langFlagNow = (langNameNow && call.args && call.args[langNameNow]
    && call.args[langNameNow].flag) || ''
  // 读音：modes 里有什么，前端就开什么入口；pron 段缺失时记法那一块不画，
  //   免得先加记法行交出一份没有 modes 的名片（平台对空段当场抛）。
  const pronSec = m.pron || null
  const pronModes = Array.isArray(pronSec && pronSec.modes) ? pronSec.modes : []
  // 重要但非必填：默认展开，想收起点标题即可。
  const [open, setOpen] = React.useState(true)

  // 全部走函数式更新：同一次提交里别的区也在改名片，用快照整份写回会互相盖掉。
  const patch = (fn) => onChange((cur) => fn(cur || {}))

  const setAudio = (name, key, value) => patch((cur) => {
    const c = cur.call || {}
    const args = { ...(c.args || {}) }
    const v = String(value == null ? '' : value).trim()
    // 开关名清空（含只敲了空格）＝这一项不声明：参数、白名单一起收走，
    //   前端那一格随之消失，命令上也不会多一个空白词。
    if (key === 'flag' && !v) {
      delete args[name]
      return withCallKey({ ...cur, call: { ...c, args } }, name, false)
    }
    const old = args[name] || {}
    const next = { ...old, [key]: key === 'flag' ? v : value }
    if (key === 'label' && !String(value).trim()) delete next.label
    if (key === 'label_en' && !String(value).trim()) delete next.label_en
    args[name] = next
    return { ...cur, call: { ...c, args } }
  })

  // 辅助参考音频：手填开关名 = 开放这项能力（与引擎配置区的运行设备格同一口径：填开关名即声明）。
  //   名片里没有这类项时，这一格直接给一个空行，填上开关名就补上它的声明，
  //   并同时进白名单（host 只认白名单里的键，不写进去界面选了也不发）。
  const addAudio = (flag) => patch((cur) => {
    const name = 'audio_ref'
    const given = String(flag == null ? '' : flag).trim()
    if (!given) return cur
    const c = cur.call || {}
    const args = { ...(c.args || {}) }
    const next = { ...(args[name] || {}), flag: given,
      style: (args[name] && args[name].style) || 'value', role: 'audio_ref' }
    args[name] = next
    return withCallKey({ ...cur, call: { ...c, args } }, name, true, 'file')
  })

  const dropAudio = (name) => patch((cur) => {
    const c = cur.call || {}
    const args = { ...(c.args || {}) }
    delete args[name]
    return withCallKey({ ...cur, call: { ...c, args } }, name, false)
  })

  const setFormats = (list) => patch((cur) => ({ ...cur, output_formats: list.length ? list : undefined }))
  // 输出格式开关：空格＝这项能力不声明。参数、白名单、允许值一起收走，
  //   否则会留下「允许值还在、开关没了」的半张名片。
  const setFormatFlag = (name, value) => patch((cur) => {
    const c = cur.call || {}
    const args = { ...(c.args || {}) }
    const v = String(value == null ? '' : value).trim()
    if (!v) {
      delete args[name]
      const out = withCallKey({ ...cur, call: { ...c, args } }, name, false)
      delete out.output_formats
      return out
    }
    args[name] = { ...(args[name] || {}), flag: v,
      style: (args[name] && args[name].style) || 'value',
      role: (args[name] && args[name].role) || 'output_format' }
    return withCallKey({ ...cur, call: { ...c, args } }, name, true, 'text')
  })

  // 语种参数名是真源：非空时整包落点交给 declareLang 一次写齐，清空时整包收走。
  const setLangParam = (value) => patch((cur) => {
    const name = String(value == null ? '' : value).trim()
    if (!name) return dropLang(cur)
    return declareLang(cur, name)
  })
  // 开关形状只归这一格：参数名那格建的项只带 style，flag 留在这里补。
  //   留空＝这个参数没声明该变成哪个开关，宿主拼命令线时当场 raise（是响的，不是静默）。
  const setLangFlag = (value) => patch((cur) => {
    const name = String((cur.maps && cur.maps.text_lang) || (cur.language && cur.language.param) || '').trim()
    if (!name) return cur
    const c = cur.call || {}
    const args = { ...(c.args || {}) }
    const v = String(value == null ? '' : value).trim()
    const entry = { ...(args[name] || { style: 'value' }) }
    if (v) entry.flag = v
    else delete entry.flag
    args[name] = entry
    return { ...cur, call: { ...c, args } }
  })
  const setLangChoices = (text) => patch((cur) => {
    const sec = { ...(cur.language || {}) }
    const name = String(sec.param || (cur.maps && cur.maps.text_lang) || '').trim()
    if (!name) return cur
    sec.param = name
    // 旧值上已经写好的界面词（label）是名片作者定下的，重写取值范围只换值的集合，不冲掉它们。
    const old = Array.isArray(sec.choices) ? sec.choices : []
    const labels = {}
    for (const c of old) {
      if (c && typeof c === 'object' && c.label != null) labels[String(c.value)] = c.label
    }
    const vals = String(text == null ? '' : text).split(',').map((x) => x.trim()).filter(Boolean)
    if (vals.length) {
      sec.choices = vals.map((v) => (labels[v] !== undefined ? { value: v, label: labels[v] } : v))
      // 名片校验对「default 不在 choices 里」是当场抛的：这一格给不出那个值就别留它。
      if (sec.default != null && !vals.includes(String(sec.default))) delete sec.default
    } else {
      // 清空＝不声明值域：平台不编列表，前端沿用那份回落（这一档含义见 languages.js 文件头）。
      delete sec.choices
      delete sec.default
    }
    return { ...cur, language: sec }
  })
  const setLangDefault = (value) => patch((cur) => {
    const sec = { ...(cur.language || {}) }
    const name = String(sec.param || (cur.maps && cur.maps.text_lang) || '').trim()
    if (!name) return cur
    sec.param = name
    const v = String(value == null ? '' : value).trim()
    if (v) sec.default = v
    else delete sec.default
    return { ...cur, language: sec }
  })

  // 投递方式：modes 按平台词表那一排定序，不按点击顺序（名片是机器读的，diff 要稳定）。
  //   inline 与 inline_template 是双向耦合：勾 inline 长出模板格，取消时把模板收走，
  //   留着「没出口会用」的模板名片当场抛。三个全取消＝这台引擎收不了读音，
  //   pron 整段删掉（「不写 = 校对那一栏不开」是 pron.js 文件头自己说的口径）。
  const setPronMode = (mode, on) => patch((cur) => {
    const next = { ...(cur.pron || {}) }
    const now = Array.isArray(next.modes) ? next.modes : []
    const picked = new Set(on ? [...now, mode] : now.filter((x) => x !== mode))
    const modes = DELIVERY_MODES.filter((x) => picked.has(x))
    const out = { ...cur }
    if (!modes.length) { delete out.pron; return out }
    next.modes = modes
    if (!picked.has('inline')) delete next.inline_template
    out.pron = next
    return out
  })
  const setInlineTemplate = (value) => patch((cur) => {
    const next = { ...(cur.pron || {}) }
    const v = String(value == null ? '' : value).trim()
    // 留空不落进名片：勾了 inline 却没模板是「半声明」，靠 wz-unset 与提示说话，
    //   平台不替引擎编标记语法。
    if (v) next.inline_template = v
    else delete next.inline_template
    return { ...cur, pron: next }
  })
  // 记法行的草稿与权重位同理：界面上可以有一行还没起名，名片里不存空桶；
  //   桶名改成空串的那一行不落进名片，全部行删空时把 notation 这个键也删掉
  //   （「一行都不写」与「没写 notation」是同一件事：平台不筛）。
  const notationSig = JSON.stringify((m.pron && m.pron.notation) || null)
  const rowsFromManifest = () => Object.entries((m.pron && m.pron.notation) || {})
    .map(([bucket, n]) => ({ bucket, notation: n }))
  const [notationRows, setNotationRows] = React.useState(rowsFromManifest)
  const lastNotationWritten = React.useRef(notationSig)
  React.useEffect(() => {
    if (notationSig === lastNotationWritten.current) return
    lastNotationWritten.current = notationSig
    setNotationRows(rowsFromManifest())
  }, [notationSig])
  const writeNotation = (rows) => {
    setNotationRows(rows)
    patch((cur) => {
      const next = { ...(cur.pron || {}) }
      const obj = {}
      for (const r of rows) {
        const k = String((r && r.bucket) || '').trim()
        if (k && r && r.notation) obj[k] = r.notation
      }
      if (Object.keys(obj).length) next.notation = obj
      else delete next.notation
      const out = { ...cur, pron: next }
      lastNotationWritten.current = JSON.stringify(next.notation || null)
      return out
    })
  }
  // 权重位只有一个写入口：weights 与它需要的接线一起写。
  // 接线包括 param_keys（词汇表，不在表上的键名片装不上）、payload_keys（请求体透传）、
  // params.call_time（宿主白名单）、call.args（命令行形态的开关形状）。
  // 少任何一处的症状都是「下拉能选、引擎没收到」，而且三处都不报错。
  // 权重位的草稿：界面上可以有还没起名的行，而名片里不存空位（位名就是磁盘目录名）。
  //   名片被别处改动（JSON 视图、撤销、换引擎）时重新取一次草稿；自己写出去的那一次不覆盖，
  //   否则刚加出来、还没有位名的那一行会被冲掉。
  const weightSig = JSON.stringify(m.weights || null)
  // 本区默认摆出第 2 权重位：多权重是合成页第二个下拉的来源，先给出这一行，
  //   界面直接摆出这一行，使用者无需一次加号操作即可发现这项能力。
  //   空行不写进名片（位名是磁盘目录名，没有名字就没有这一位），整行按未声明弱化，
  //   因此摆出这一行不等于替这台引擎声明了第二位。
  const withDraft = (rows) => (rows.length ? rows : [emptySlot()])
  const [slotRows, setSlotRows] = React.useState(() => withDraft(readSlots(m)))
  const lastWritten = React.useRef(weightSig)
  React.useEffect(() => {
    if (weightSig === lastWritten.current) return
    lastWritten.current = weightSig
    setSlotRows(withDraft(readSlots(m)))
  }, [weightSig])
  // 权重位只有一个写入口：weights 与它需要的接线一起写。
  // 接线包括 param_keys（词汇表，不在表上的键名片装不上）、payload_keys（请求体透传）、
  // params.call_time（宿主白名单）、call.args（命令行形态的开关形状）。
  // 少任何一处的症状都是「下拉能选、引擎没收到」，而且三处都不报错。
  const setWeights = (list) => {
    setSlotRows(list)
    patch((cur) => {
      const out = writeSlots(cur, list)
      lastWritten.current = JSON.stringify(out.weights || null)
      return out
    })
  }

  // ---- seed ----
  // 种子不是实参，是这台引擎「能不能复现」的声明。契约要求每张名片显式写出三态之一，
  //   留空会让名片缺一项必填，保存与启动都会被拒。
  //   这一格只有一个输入框：填开关名＝引擎自己收；留空＝不可复现（落盘仍是 "none"，
  //   不是删掉这一项）。全局播种（mode:"global"）没有对应界面，只能到 JSON 视图里写。
  const seedArg = seedArgText(call)
  const setSeed = (value) => patch((cur) => ({ ...cur, call: withSeedSwitch(cur.call, value) }))
  // 名片里还没有 seed 时补一条「不可复现」，堵住那个必然的失败。已声明的不覆盖。
  React.useEffect(() => {
    if (!m.call || call.seed !== undefined) return
    onChange((cur) => {
      const c = cur && cur.call
      if (!c || c.seed !== undefined) return cur
      return { ...cur, call: { ...c, seed: 'none' } }
    })
  }, [m.id, call.seed])

  const box = (key, unset, children) => (
    <div key={key} style={{ ...BOX, marginTop: 6 }} className={unset ? 'wz-unset' : undefined}>
      {children}
    </div>
  )

  return (
    <React.Fragment>
      <div
        className="wz-subhead"
        role="button"
        tabIndex={0}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((v) => !v) }
        }}
        style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
        title={t('Important, but optional. Fill in a switch to enable the matching front-end control.',
          '重要但非必填。填了开关才有对应的前端控件。')}
      >
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        {t('Optional capabilities', '可选能力')}
        <span className="field-hint" style={{ marginLeft: 'auto' }}>
          {t('important, but optional', '重要但非必填')}
        </span>
      </div>

      {open && (
      <div>
        <div className="field-hint" style={{ marginBottom: 8 }}>
          {t('A control appears only when its switch is filled in. Values left blank are shown in grey.',
            '填了才有对应的前端控件；留空的项以灰色显示。')}
        </div>

        {/* 第一行只剩参考文本与 seed：两格各占一半，不写死列数以外的宽度。
            运行设备是启动期设置，已挪到下面的「引擎配置」区。 */}
        <div className="form-grid"
          style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
          {(() => {
            const bindNow = (m.call && m.call.bind) || {}
            return (
              <div className={`field${bindNow.ref_text ? '' : ' wz-unset'}`}>
                <label className="field-label" style={{ margin: 0 }}>{t('Reference text', '参考文本')}</label>
                <input className="control"
                  value={bindNow.ref_text || ''}
                  onChange={(e) => {
                    const v = e.target.value
                    onChange((cur) => {
                      const cm = cur || {}
                      const c = cm.call || {}
                      const nextBind = { ...(c.bind || {}) }
                      if (!String(v).trim()) delete nextBind.ref_text
                      else nextBind.ref_text = String(v).trim()
                      return { ...cm, call: { ...c, bind: nextBind } }
                    })
                  }} />
              </div>
            )
          })()}
          {/* seed：与参考文本平分第一行。填开关名＝引擎自己收，
              留空＝不可复现（名片里仍是显式的 "none"）。 */}
          <div className={`field${seedArg ? '' : ' wz-unset'}`}>
            <label className="field-label" style={{ margin: 0, textTransform: 'none' }}
              title={t('The switch that receives the seed. Leave it blank if the engine cannot be made reproducible: the manifest then declares "none", which the host accepts explicitly.',
                '接收种子的开关。引擎无法复现时留空：名片里会写成显式的 "none"，宿主按「拒收 seed」处理。')}>
              seed
            </label>
            <input className="control"
              value={seedArg}
              placeholder="--seed"
              onChange={(e) => setSeed(e.target.value)} />
          </div>
        </div>

        {/* 文本前缀：引擎要求每次调用的文本带固定前缀（<|endofprompt|> 一类约定）时在
            这里声明；平台在每次调用前把它拼到文本开头，客户端发裸文本即可。
            留空＝不声明，名片里不写这一项。 */}
        <div className={`field${call.text_prefix ? '' : ' wz-unset'}`}>
          <label className="field-label"
            title={t('Declare it when the engine expects the text to start with a fixed token (e.g. <|endofprompt|>). The platform prepends it to the text before each engine call; clients send plain text.',
              '引擎要求文本以固定标记开头（如 <|endofprompt|>）时在这里声明；平台在每次调用前把它拼到文本开头，客户端发裸文本即可。')}>
            {t('Text prefix', '文本前缀')}
          </label>
          <input className="control"
            value={call.text_prefix || ''}
            placeholder="<|endofprompt|>"
            onChange={(e) => {
              const v = e.target.value
              onChange((cur) => {
                const cm = cur || {}
                const c = { ...(cm.call || {}) }
                // 清空（含只敲了空格）＝这一项不声明：整键从名片上收走。
                if (!String(v).trim()) delete c.text_prefix
                else c.text_prefix = v
                return { ...cm, call: c }
              })
            }} />
        </div>

        {/* 输出格式：主格填「参数从哪个开关进去」，允许值只是这台引擎认哪几种容器，
            由扫描该开关的 choices 自动带出，也可以手改。两者都不是运行时的取值。
            这一段常驻显示：开关名空着时整块弱化，表示这台引擎不声明输出格式，
            前端也就没有格式下拉。 */}
        {(() => {
          const decl = Object.entries(call.args || {}).find(([, e]) => e && e.role === 'output_format')
          const [name, entry] = decl || ['format', null]
          const flag = (entry && entry.flag) || ''
          return box('format', !flag, (
            <div className="form-grid" style={{ marginBottom: 0 }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label className="field-label"
                  title={t('The switch that receives the selected format. The format itself is chosen on the synthesis page.',
                    '接收所选格式的开关；具体选哪种格式在合成页完成。')}>
                  {t('Output format switch', '输出格式开关')}
                </label>
                <input className="control" value={flag} placeholder="--format"
                  onChange={(ev) => setFormatFlag(name, ev.target.value)} />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label className="field-label"
                  title={t('Which containers this engine can emit. Used for the front-end options and the host format check.',
                    '这台引擎能出哪几种容器，供前端下拉选项与宿主格式校验使用。')}>
                  {t('Allowed values', '允许值')}
                </label>
                <input className="control" value={formats.join(', ')} placeholder="wav, mp3"
                  onChange={(ev) => setFormats(ev.target.value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean))} />
              </div>
            </div>
          ))
        })()}

        {/* 辅助参考音频：每条一行，开关名与标签都可改。前端那个选择器本来就是多选，
            名片里没有这类项时，这一格直接给一个空行填开关名（与引擎配置区的运行设备格同一口径：填开关名即声明）。
            这里不区分单选/多选：选中的路径一律按数组下发，由名片里的开关样式决定怎么展开
            （value 跟着一个开关、repeat 每个值一个开关）。只收单个值的上游拿到多个会自己报错，
            stderr 原样带回，使用者据此知道该选几个。 */}
        {box('audio', !audio.length, (audio.length ? audio : [['audio_ref', null]]).map(([name, e], i) => {
          const ee = e || { flag: '' }
          return (
          <div key={name}
            style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'nowrap',
              marginTop: i ? 8 : 0, paddingTop: i ? 8 : 0,
              borderTop: i ? '1px solid var(--border)' : 'none' }}>
            <div className="field" style={{ flex: '1 1 0', minWidth: 0, marginBottom: 0 }}>
              <label className="field-label">{t('Auxiliary reference audio', '辅助参考音频')}</label>
              <input className="control" value={ee.flag || ''}
                placeholder="--emotion-audio"
                title={t('The switch that receives the selected audio paths. The picker allows several; the manifest decides how they are expanded.',
                  '接收所选音频路径的开关。选择器支持多选；怎么展开由名片里的开关样式决定。')}
                onChange={(ev) => {
                  const v = ev.target.value
                  if (audio.length === 0) addAudio(v)
                  else setAudio(name, 'flag', v)
                }} />
            </div>
            <div className="field" style={{ flex: '1 1 0', minWidth: 0, marginBottom: 0 }}>
              <label className="field-label">{t('Label', '显示名')}</label>
              <input className="control" value={ee.label || ''}
                placeholder={name}
                onChange={(ev) => setAudio(name, 'label', ev.target.value)} />
            </div>
            {e && (
              <button type="button" className="btn btn-sm" style={{ marginBottom: 0 }}
                onClick={() => dropAudio(name)}>{t('Remove', '移除')}</button>
            )}
          </div>
          )
        }))}

        {/* 语种：这台引擎按请求可换的语种从哪个键进去、认哪几个值。
            参数名那一格永远可填，与运行设备、辅助参考音频同一口径：名片没声明时给一个空行，
            填上参数名才补上落点、白名单与开关项（见 declareLang）。
            平台不替这台引擎断定它那个键到底叫什么：这一格空着就是没声明。
            开进程那一刻才吃进去的语种不走这一格：把参数名声明成启动时载入的参数，
            参数面板那一栏已经是它的写入口。 */}
        {box('lang', !langNameNow, (
          <React.Fragment>
            <div className="form-grid" style={{ marginBottom: 0 }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label className="field-label"
                  title={t('Which key of this engine the per-request language goes through. Fill it in and the language column opens.',
                    '这台引擎按请求可换的语种从哪个键进去；填了它，语言栏那一格才开。')}>
                  {t('Language parameter', '语种参数名')}
                </label>
                <input className="control" value={langNameNow} placeholder="text_lang"
                  onChange={(e) => setLangParam(e.target.value)} />
              </div>
              {/* 开关这一格只在 CLI 形态出现：python 形态的语种值按同名 kwargs 塞进去，用不上开关。 */}
              {call.kind === 'cli' && (
                <div className={`field${langFlagNow ? '' : ' wz-unset'}`} style={{ marginBottom: 0 }}>
                  <label className="field-label"
                    title={t('The CLI switch carrying the language value. Empty is loud, not silent: the host raises when it builds the command line and this parameter has no switch.',
                      '把语种值带上命令线的开关。留空不是静默无效：宿主拼命令线时会当场报错，说这个参数没声明该变成哪个开关。')}>
                    {t('Switch', '开关')}
                  </label>
                  <input className="control" value={langFlagNow} placeholder="--language"
                    onChange={(e) => setLangFlag(e.target.value)} />
                </div>
              )}
            </div>
            {/* 取值范围与默认值是挂在某个落点上的：没有参数名时出现它们等于开一个写不进名片的格子，
                所以这两格仍只在参数名非空时出现。 */}
            {langNameNow !== '' && (
              <div className="form-grid" style={{ marginTop: 8, marginBottom: 0 }}>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label className="field-label"
                    title={t('Which language values this engine takes, comma separated. Empty means the platform has no range for it.',
                      '这台引擎认哪几个语种值，逗号分隔；清空＝平台不知道值域。')}>
                    {t('Value range', '取值范围')}
                  </label>
                  <input className="control" value={choiceValues.join(', ')} placeholder="zh, en"
                    onChange={(e) => setLangChoices(e.target.value)} />
                </div>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label className="field-label"
                    title={t('The value used before the front-end picks one. Only values listed in the range can be chosen.',
                      '界面还没选时用它；只有取值范围里列出的值能选。')}>
                    {t('Default', '默认值')}
                  </label>
                  <select className="control"
                    value={choiceValues.includes(langDefaultNow) ? langDefaultNow : ''}
                    onChange={(e) => setLangDefault(e.target.value)}>
                    <option value="">{t('(not filled)', '（不填）')}</option>
                    {choiceValues.map((v) => <option key={'langdef-' + v} value={v}>{v}</option>)}
                  </select>
                </div>
              </div>
            )}
            {langNameNow !== '' && (
              <div className="field-hint" style={{ marginTop: 4 }}>
                {t('A language fixed when the process starts is not declared here: list that parameter as a load-time one in the parameters panel.',
                  '开进程那一刻才吃进去的语种不走这一格：在参数面板把它声明成「启动时载入」的参数。')}
              </div>
            )}
            {/* 新版名片的参数白名单只从 parameters[] 派生，而它不与旧字段 params 并存：
                这一格替它写 params 会交出整份无效的名片，所以这里只说去哪一栏补。 */}
            {langNameNow !== '' && Array.isArray(m.parameters) && (
              <div className="field-hint" style={{ marginTop: 4 }}>
                {t('This manifest lists parameters in the new shape, so the whitelist is not written here: declare this key in the parameters panel as a call-time one, or the host rejects the request as an unknown parameter.',
                  `这张名片用的是新版参数表，白名单不在这里写：要到参数面板把 ${langNameNow} 声明成「调用时换」的参数，否则宿主会把带它的请求当未知参数拒掉。`)}
              </div>
            )}
          </React.Fragment>
        ))}

        {/* 读音：这台引擎收读音的投递方式、记法与内联模板。
            三个投递方式永远可勾，与语种那一格同一口径：名片没声明时给三个空勾，
            勾中第一个才长出 pron 段，全取消时整段收回（见 setPronMode）。
            平台不替这台引擎断定它收哪一种投递：三个都不勾就是收不了读音。
            音素输入改变引擎读的东西：选错不报错而念错，所以它不许由界面自己决定。 */}
        {box('pron', !pronModes.length, (
          <React.Fragment>
            <div className="field-label" style={{ margin: '0 0 6px' }}
              title={t('Only delivery modes declared here get an entry. Phoneme input changes what the engine reads: a wrong pick is not an error, it is a wrong reading.',
                '只有名片声明过的投递方式才长出入口。音素输入改变引擎读的东西：选错不报错，是念错。')}>
              {t('Pronunciation delivery', '读音投递')}
            </div>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              {DELIVERY_MODES.map((mode) => (
                <label key={mode} className="field"
                  style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 0 }}>
                  <input type="checkbox" checked={pronModes.includes(mode)}
                    onChange={(e) => setPronMode(mode, e.target.checked)} />
                  {MODE_LABELS[mode] ? t(MODE_LABELS[mode][0], MODE_LABELS[mode][1]) : mode}
                </label>
              ))}
            </div>
            {pronModes.includes('inline') && (
              <div className={`field${pronSec.inline_template ? '' : ' wz-unset'}`}
                style={{ marginTop: 8, marginBottom: 0 }}>
                <label className="field-label"
                  title={t('The template must contain both {word} and {reading}: missing either one is a silent wrong output.',
                    '模板必须同时含 {word} 与 {reading} 两个占位符：少一个是静默的错。')}>
                  {t('Inline template', '内联模板')}
                </label>
                <input className="control" value={pronSec.inline_template || ''}
                  placeholder={'"{word}[{reading}]"'}
                  onChange={(e) => setInlineTemplate(e.target.value)} />
              </div>
            )}
            {/* 记法：每个语言桶一行；一行都不写＝平台不筛，界面把它认识的记法全给出去。
                没有桶名的一行不进名片，与「位名是磁盘目录名」同一道理。
                记法那一块仍按 pronSec 挡：pron.modes 是这一段唯一必填的键，
                名片里没有 pron 段时先让人加记法行，勾出 modes 之前交出的是一份没有 modes 的名片，平台当场抛。 */}
            {pronSec && (
              <div style={{ marginTop: 10 }}>
                <div className="field-label" style={{ margin: '0 0 6px' }}
                  title={t('Which notation each language bucket reads in. No row means the platform does not filter.',
                    '每种语言桶用什么记法给读法；一行都不写＝平台不筛。')}>
                  {t('Notation', '记法')}
                </div>
                {notationRows.map((row, i) => (
                  <div key={'notation-' + i}
                    style={{ display: 'flex', gap: 8, alignItems: 'flex-end', marginTop: 6 }}>
                    <div className="field" style={{ flex: '1 1 0', minWidth: 0, marginBottom: 0 }}>
                      <label className="field-label">{t('Language bucket', '语言桶')}</label>
                      <input className="control" value={row.bucket || ''} placeholder="zh"
                        onChange={(e) => writeNotation(
                          notationRows.map((r, j) => (j === i ? { ...r, bucket: e.target.value } : r)))} />
                    </div>
                    <div className="field" style={{ flex: '1 1 0', minWidth: 0, marginBottom: 0 }}>
                      <label className="field-label">{t('Reading notation', '记法')}</label>
                      <select className="control"
                        value={NOTATIONS.includes(row.notation) ? row.notation : ''}
                        onChange={(e) => writeNotation(
                          notationRows.map((r, j) => (j === i ? { ...r, notation: e.target.value } : r)))}>
                        <option value="">{t('(pick one)', '（选一个）')}</option>
                        {NOTATIONS.map((n) => <option key={'notation-opt-' + n} value={n}>{n}</option>)}
                      </select>
                    </div>
                    <button type="button" className="btn btn-sm"
                      title={t('Remove this notation row', '去掉这一行记法')}
                      onClick={() => writeNotation(notationRows.filter((_, j) => j !== i))}>−
                    </button>
                  </div>
                ))}
                <button type="button" className="btn btn-sm" style={{ marginTop: 6 }}
                  title={t('Add a notation row', '加一行记法')}
                  onClick={() => writeNotation([...notationRows, { bucket: '', notation: '' }])}>+
                </button>
              </div>
            )}
          </React.Fragment>
        ))}

        {/* 多权重位：一个框装下所有位，框里一位一行：行首标题「第N权重位」，
            行内四个参数并排（权重位名/显示名/参数名/生效时机），行尾一个小「＋」加下一位，
            可以一直加到无数位。位与位之间用一条细线分开，仍属于同一个框。
            它决定合成页长几个模型下拉。
            编号从 2 起：第 1 位是必填字段的「模型权重」那一格，它声明权重从哪个参数进来、
            值落在第 3 步的下载落点，开进程时载入，平台只送得进一份（{checkpoints}）。
            那一格在必填区，不在这区；这里管的是合成时还能按位换的那几份，所以从第 2 位起。
            位名进磁盘路径（assets/<音色>/models/<引擎 id>/<位名>/），也是合成页那个下拉的名字；
            参数名是这一份权重从哪个开关进命令行；生效时机是「换它要不要重开进程」。
            清空位名就等于去掉这一位：位名是磁盘目录名，没有名字的一行不进名片。 */}
        {(() => {
          const shown = slotRows
          const lineStyle = { display: 'grid', gap: 8, alignItems: 'end',
            gridTemplateColumns: 'minmax(0, 1.1fr) minmax(0, 1.1fr) minmax(0, 1.1fr) 96px 104px auto' }
          const cellLabel = { margin: 0 }
          const setCell = (k, key, v) => setWeights(
            shown.map((r, j) => (j === k ? { ...r, [key]: v } : r)))
          // 参数名那一格是行里唯一的真源：写 param，开关形状由 writeSlots 按名片形态补。
          const setParamCell = (k, v) => setWeights(
            shown.map((r, j) => (j === k ? { ...r, param: v, flag: '' } : r)))
          return (
            <div style={{ ...BOX, marginTop: 6 }}>
              {shown.map((row, i) => (
                <div key={'slot-' + i}
                  className={'wz-weight-row' + (row.name ? '' : ' wz-unset')}
                  style={{ marginTop: i ? 8 : 0, paddingTop: i ? 8 : 0,
                    borderTop: i ? '1px solid var(--border)' : 'none' }}>
                  <div className="field-label" style={{ margin: '0 0 6px', fontWeight: 600 }}>
                    {t(`Weight slot ${i + 2}`, `第${i + 2}权重位`)}
                  </div>
                  <div style={lineStyle}>
                    <div>
                      <label className="field-label" style={cellLabel}
                        title={t('Goes into the disk path: assets/<voice>/models/<engine id>/<slot name>/',
                          '进磁盘路径：assets/<音色>/models/<引擎 id>/<位名>/')}>
                        {t('Slot name', '权重位名')}
                      </label>
                      <input className="control" value={row.name || ''}
                        onChange={(ev) => setCell(i, 'name', ev.target.value)} />
                    </div>
                    <div>
                      <label className="field-label" style={cellLabel}>{t('Label', '显示名')}</label>
                      <input className="control" value={row.label || ''}
                        placeholder={t('the slot name', '用位名')}
                        onChange={(ev) => setCell(i, 'label', ev.target.value)} />
                    </div>
                    <div>
                      <label className="field-label" style={cellLabel}>{t('Parameter', '参数名')}</label>
                      <input className="control" value={row.flag || row.param || ''}
                        placeholder={t('empty: not switchable at run time', '留空：运行时不可换')}
                        onChange={(ev) => setParamCell(i, ev.target.value)} />
                    </div>
                    <div>
                      <label className="field-label" style={cellLabel}>{t('Applies at', '生效时机')}</label>
                      <Select className="control" value={row.applies_at || 'call'}
                        onChange={(ev) => setCell(i, 'applies_at', ev.target.value)}>
                        <option value="call">{t('on each call', '调用时换')}</option>
                        <option value="launch">{t('at startup', '启动时载入')}</option>
                      </Select>
                    </div>
                    <div>
                      <label className="field-label" style={cellLabel}
                        title={t('Whether this slot holds a model folder or a single weights file. It only filters the candidates shown on the synthesis page.',
                          '这一位装的是一个模型目录还是一份权重文件。只影响合成页列出的候选，不影响下发。')}>
                        {t('Contents', '形态')}
                      </label>
                      <Select className="control" value={row.kind || ''}
                        onChange={(ev) => setCell(i, 'kind', ev.target.value)}>
                        <option value="">{t('either', '不限')}</option>
                        <option value="dir">{t('folder', '目录')}</option>
                        <option value="file">{t('file', '文件')}</option>
                      </Select>
                    </div>
                    {/* 加在上、减在下。位名留空的行本来就会被忽略（位名是磁盘目录名），
                        但加号误点一次就多一行，所以减号得留着收回来。
                        只剩这一位时减号变灰：再减连行都没有了，要它不生效就把位名清空。 */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <button type="button" className="btn btn-sm"
                        title={t('Add another weight slot', '再加一位')}
                        onClick={() => setWeights([...shown, emptySlot()])}>
                        +
                      </button>
                      <button type="button" className="btn btn-sm"
                        disabled={shown.length <= 1}
                        title={shown.length <= 1
                          ? t('The only slot stays: clear its name to drop it', '只剩这一位；清空位名就等于不要它')
                          : t('Remove this weight slot', '去掉这一位')}
                        onClick={() => setWeights(shown.filter((_, j) => j !== i))}>
                        −
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )
        })()}

      </div>
      )}
    </React.Fragment>
  )
}
