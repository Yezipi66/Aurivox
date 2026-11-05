// 汉字语种指定与读音校对：按位置覆盖语种，逐字预览读音，最后给出按语种分段的整体预览。
// 覆盖以位置为键而不以字为键：同一个汉字可能出现多次，每次的语种与读音可以不同。
// 读音全部由当前选中的那台引擎给出（/api/pron/preview 必带 engine_id），本文件不自己算。

import { useState, useEffect, useCallback, useRef } from 'react'
import { Select } from '../common/Select'
import { api } from '../../lib/api'
import { useT } from '../../lib/i18n'
import { inferAutoHanLanguages } from '../../lib/autoLanguage'
import { NO_SET_LANG } from '../../lib/langOptions'
import {
  HAN_RE,
  READING_UNIT,
  applyHanRange,
  assignmentAt,
  assignmentList,
  defaultOverrideChoice,
  groupAssignmentsByLang,
  hanLangFamily,
  hanPositions,
  normalizeAssignments,
  readingKey,
} from '../../lib/hanLanguage'
import { NO_ENGINE_MSG, langName } from './PronProofing'

// 汉字按位置指定语种与读音：框选汉字定语种，逐字校对读音，最后预览分段结果。
// 覆盖以「位置」为键而不是「字」为键：同一个汉字可能出现多次，每次的语种与读音可以不同。
// 读音由当前选中的那台引擎给出（/api/pron/preview 必带 engine_id），本文件不自己算。
//
// 上色按族走（hanLangFamily 把名片的写法折成族），发出去的写法原样不动：
// 同一件事的两种写法（zh 与 all_zh）必须是同一个颜色，否则用户会以为框选了两种不同的东西。
const HAN_VISUAL = {
  zh: { background: '#26735f', borderColor: '#62d4b2', borderRadius: 10, color: '#fff' },
  yue: { background: '#8a5b16', borderColor: '#f0b85a', borderRadius: 3, color: '#fff', clipPath: 'polygon(8px 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%,0 8px)' },
  ja: { background: '#365f9f', borderColor: '#8db8ff', borderRadius: 10, color: '#fff', boxShadow: 'inset 0 -3px 0 #b9d3ff' },
  en: { background: '#3d6ea8', borderColor: '#8fb8e8', borderRadius: 10, color: '#fff' },
  ko: { background: '#6c4a9c', borderColor: '#c3a2e8', borderRadius: 10, color: '#fff' },
}
// 族名之外一律用这一份：名片自造的写法、Auto 那一档都落在这里。
// 查不到颜色不等于没选中，所以这一份必须是看得见的一个底色，不能是透明。
const NEUTRAL_VISUAL = { background: '#4a5568', borderColor: '#9aa5b1', borderRadius: 10, color: '#fff' }
// 「不指定」是一个位置上的决定，不是一个语种，所以虚线：它说的是那一个键不发出去。
const NO_SET_VISUAL = { background: '#3c424b', borderColor: '#aab2bf', borderStyle: 'dashed', borderRadius: 10, color: '#fff' }

function visualOf(lang) {
  if (lang === NO_SET_LANG) return NO_SET_VISUAL
  return HAN_VISUAL[hanLangFamily(lang)] || NEUTRAL_VISUAL
}

const PENDING_VISUAL = { background: '#8d55c7', borderColor: '#d0a7ff', borderStyle: 'dashed', borderRadius: 10, color: '#fff' }

// 一个语种写法的显示名。名片给了 label 用名片那一个（那是这台引擎自己怎么称呼这一档），
// 「不指定」是平台的一档，走 langName 里那两句；剩下的也交给 langName（它按族查名字）。
function optionName(t, direction, value) {
  if (value === NO_SET_LANG) return t('No Set', '不指定')
  const hit = (direction?.choices || []).find(item => item && item.value === value)
  return hit?.label || langName(t, value)
}

function previewReading(data, lang) {
  const tokens = Array.isArray(data?.tokens) ? data.tokens : []
  if (lang === 'zh' || lang === 'yue') {
    const token = tokens.find(t => (t.unit === 'char' || t.chars) && Array.isArray(t.chars) && t.chars.length)
    const c = token?.chars?.[0]
    return { reading: c?.reading || '', candidates: Array.isArray(c?.candidates) ? c.candidates : [] }
  }
  const token = tokens.find(t => t.unit === 'word' && (t.reading || (Array.isArray(t.readings) && t.readings.length)))
  return {
    reading: token?.reading || (Array.isArray(token?.readings) ? token.readings.join(' ') : ''),
    candidates: Array.isArray(token?.candidates) ? token.candidates : [],
  }
}

// 校对被显式指定过的汉字：调 /api/pron/preview 取回读音，写进按位置索引的
// han_readings 负载。自动判定的汉字不在这里出现。
function HanReadingReview({ text, direction, assignments, readings, setReadings, engineId }) {
  const { t } = useT()
  const selected = assignmentList(assignments, text)
  // engineId 进签名：换一台引擎就是换一套 g2p，这一批建议读音必须重新问。
  // 把它从签名里移除，换引擎后界面会一直显示上一台引擎给的读音。
  const selectionSignature = selected.map(item => `${readingKey(item)}=${item.lang}`).join('|') + `#${engineId || ''}`
  const [suggestions, setSuggestions] = useState({})

  useEffect(() => {
    let cancelled = false
    const activeKeys = new Set(selected.map(readingKey))
    if (!selected.length) {
      setSuggestions({})
      if (typeof setReadings === 'function') setReadings(prev => {
        const next = { ...(prev || {}) }
        for (const key of Object.keys(next)) if (key.startsWith('@')) delete next[key]
        return next
      })
      return () => { cancelled = true }
    }

    // 丢掉已取消选中的位置的读音；仍被选中的位置保留人工填写的值。
    if (typeof setReadings === 'function') setReadings(prev => {
      const next = { ...(prev || {}) }
      for (const key of Object.keys(next)) {
        if (key.startsWith('@') && !activeKeys.has(key)) delete next[key]
      }
      return next
    })

    setSuggestions(prev => Object.fromEntries(selected.map(item => [
      readingKey(item), { ...(prev[readingKey(item)] || {}), loading: true, error: null },
    ])))

    Promise.all(selected.map(async item => {
      const key = readingKey(item)
      try {
        // engine_id 必传：缺了不发。engineId 已经进了依赖签名，选上引擎之后
        // 这一批会自己重来。
        // 停在「不指定」的位置没有语种可问：这一档说的就是不发那个键，而候选读音按语种给。
        // 这里不替它猜一个语种去问，只留下面那一格手动填写。
        if (item.lang === NO_SET_LANG) return [key, {
          reading: '', candidates: [], loading: false,
          error: t('This position sends no language, so no reading preview is available.', '这一档不带语种，无法给出候选读音，请手动填写。'),
        }]
        if (!engineId) return [key, { reading: '', candidates: [], loading: false, error: NO_ENGINE_MSG(t) }]
        // 问读音用族名，不用名片的语种写法：这一条走的是平台的读音接口，
        // 它按「pinyin / jyutping / kana」这一套记法分档，与发给引擎的语种键不是同一件事。
        // 把写法原样递过去，换一台写法不同的引擎就问不到任何候选读音（不报错，只是空）。
        const family = hanLangFamily(item.lang)
        const r = await api('/api/pron/preview', {
          method: 'POST',
          body: { text: item.char, lang: family, engine_id: engineId },
        })
        if (!r.ok) throw new Error(r.data?.error || `Preview failed (${r.status})`)
        const value = previewReading(r.data, family)
        return [key, { ...value, loading: false, error: null }]
      } catch (e) {
        return [key, { reading: '', candidates: [], loading: false, error: e.message }]
      }
    })).then(rows => {
      if (cancelled) return
      setSuggestions(prev => ({ ...prev, ...Object.fromEntries(rows) }))
    }).catch(err => console.error("[HanReadingReview] 预览请求失败:", err))

    return () => { cancelled = true }
  }, [selectionSignature])

  const setReading = (item, value) => {
    if (typeof setReadings !== 'function') return
    const key = readingKey(item)
    setReadings(prev => {
      const next = { ...(prev || {}) }
      const v = String(value ?? '').trim()
      if (v) next[key] = v
      else delete next[key]
      return next
    })
  }

  // 分组跟着候选表走，而不是平台那三个族名：名片的写法落在族名之外时（all_yue 这一类），
  // 按族名排的那一组会让这一组从校对区整个消失，用户看得见高亮的字却看不见它的读音格。
  const groups = groupAssignmentsByLang(selected, direction?.choices)

  if (!groups.length) {
    return (
      <div className="field-hint" style={{ marginTop: 'var(--sp-10)', padding: 'var(--sp-8)', border: '1px dashed var(--border)', borderRadius: 6 }}>
        {t('No Han character positions selected. Select and drag characters above to review their readings here.', '尚未选择汉字位置。请先在上方选择并拖拽汉字，然后在这里校对这些位置的读音。')}
      </div>
    )
  }

  return (
    <div style={{ marginTop: 'var(--sp-10)', borderTop: '1px solid var(--border)', paddingTop: 'var(--sp-10)' }}>
      <div style={{ fontSize: 'var(--fs-12)', fontWeight: 600, marginBottom: 'var(--sp-6)' }}>
        {t('Selected Han readings', '已选汉字读音校对')}
      </div>
      <div className="field-hint" style={{ marginBottom: 'var(--sp-8)' }}>
        {t('Only explicitly selected positions appear here. Characters left on automatic inference stay unlit and are reviewed below.', '这里只显示用户明确框选的位置。保持自动判定的汉字不会高亮显示，继续在下方“读音校对”中处理。')}
      </div>
      {groups.map(group => {
        const family = hanLangFamily(group.lang)
        const unit = READING_UNIT[family]
        return (
          <fieldset key={group.lang} style={{ margin: '0 0 8px', padding: '8px 10px', border: `1px solid ${visualOf(group.lang).borderColor}`, borderRadius: 8 }}>
            <legend style={{ padding: '0 6px', color: visualOf(group.lang).borderColor, fontSize: 'var(--fs-11)' }}>
              {optionName(t, direction, group.lang)} · {group.items.length}
            </legend>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 'var(--sp-6)' }}>
              {group.items.map(item => {
                const key = readingKey(item)
                const suggestion = suggestions[key] || {}
                const manual = Object.prototype.hasOwnProperty.call(readings || {}, key)
                const value = manual ? readings[key] : (suggestion.reading || '')
                return (
                  <div key={key} style={{ display: 'grid', gridTemplateColumns: '32px 1fr', gap: 'var(--sp-6)', alignItems: 'center', padding: '4px 6px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--surface)' }}>
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: 17 }}>{item.char}</div>
                      <div style={{ fontSize: 'var(--fs-11)', color: 'var(--muted)' }}>@{item.index}</div>
                    </div>
                    <div style={{ minWidth: 0 }}>
                      {suggestion.candidates?.length > 1 && (
                        <Select
                          className="control"
                          value={value}
                          onChange={e => setReading(item, e.target.value)}
                          style={{ height: 23, fontSize: 'var(--fs-11)', padding: '0 3px', width: '100%', marginBottom: 3 }}
                          title={t('Choose a suggested reading', '选择候选读音')}
                        >
                          {!suggestion.candidates.includes(value) && value && <option value={value}>{value}</option>}
                          {suggestion.candidates.map(candidate => <option key={candidate} value={candidate}>{candidate}</option>)}
                        </Select>
                      )}
                      <input
                        className="control"
                        value={value}
                        onChange={e => setReading(item, e.target.value)}
                        placeholder={unit?.placeholder || t('reading', '读音')}
                        spellCheck={false}
                        style={{ height: 24, fontSize: 'var(--fs-11)', padding: '0 6px', width: '100%', boxSizing: 'border-box', color: manual ? 'var(--accent)' : 'var(--text)' }}
                        title={suggestion.error || `${unit?.label || 'reading'} · ${item.char}`}
                      />
                      {suggestion.loading && <div style={{ fontSize: 'var(--fs-11)', color: 'var(--muted)', marginTop: 'var(--sp-2)' }}>{t('Previewing…', '预览中…')}</div>}
                      {suggestion.error && <div style={{ fontSize: 'var(--fs-11)', color: 'var(--warning)', marginTop: 'var(--sp-2)' }}>{t('Preview unavailable; enter it manually.', '预览不可用；请手动输入。')}</div>}
                    </div>
                  </div>
                )
              })}
            </div>
          </fieldset>
        )
      })}
    </div>
  )
}

function HanLangPicker({ text, direction, forced, setForced, readings, setReadings, onDragState, engineId }) {
  const { t } = useT()
  const positions = hanPositions(text)
  const map = normalizeAssignments(forced, direction, text)
  // 目标语种写法的初值来自候选表（名片声明的那一排），不是界面自己那三个族名。
  // 初值不取第一个：名片的第一个往往是 Auto 那一档，那样用户还没动手就先给整段框了一个自动判定。
  const [target, setTarget] = useState(() => defaultOverrideChoice(direction))
  const [drag, setDrag] = useState([])
  const ref = useRef([])
  const pointerId = useRef(null)

  // 换一台引擎（或名片改了取值范围）之后，上一台的那个写法可能根本不在这一排里。
  // 停在选不中的那一个上，框出来的位置会带着一个引擎不读的写法去投递，而界面没有任何一处显示这件事。
  useEffect(() => {
    if (direction && !direction.choices.some(item => item && item.value === target)) {
      setTarget(defaultOverrideChoice(direction))
    }
  }, [direction?.base, direction?.choices, target])

  // 有色方块只表示「这里有手动指定」。自动判定刻意不着色。
  // 手势是整段切换：整段都已经是 target 就清掉整段，否则把 target 加到整段上。
  // 这样重叠选择是叠加的：「这是一段」再选「一段测试」得到「这是一段测试」。
  const finish = useCallback(() => {
    if (!ref.current.length || !direction) return
    const touched = ref.current.slice()
    const { map: next, cleared: allSameTarget } = applyHanRange(map, touched, target)
    const clearReading = new Set()

    for (const pos of touched) {
      const current = assignmentAt(map, pos)
      if (allSameTarget || current !== target) clearReading.add(readingKey(pos))
    }

    setForced(assignmentList(next, text))
    if (typeof setReadings === 'function' && clearReading.size) {
      setReadings(prev => {
        const out = { ...(prev || {}) }
        for (const key of clearReading) delete out[key]
        return out
      })
    }
    ref.current = []
    pointerId.current = null
    setDrag([])
    onDragState?.(false)
  }, [direction, map, onDragState, setForced, setReadings, target, text])

  const extendTo = useCallback((pos) => {
    if (!pos || !ref.current.length) return
    const anchor = ref.current[0].index
    const lo = Math.min(anchor, pos.index)
    const hi = Math.max(anchor, pos.index)
    const range = positions.filter(item => item.index >= lo && item.index <= hi)
    ref.current = range
    setDrag(range)
  }, [positions])

  const extendFromPoint = useCallback((event) => {
    if (pointerId.current == null || event.pointerId !== pointerId.current) return
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('[data-han-index]')
    if (!hit) return
    extendTo(positions.find(item => item.index === Number(hit.getAttribute('data-han-index'))))
  }, [extendTo, positions])

  useEffect(() => {
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    window.addEventListener('pointermove', extendFromPoint)
    window.addEventListener('blur', finish)
    return () => {
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      window.removeEventListener('pointermove', extendFromPoint)
      window.removeEventListener('blur', finish)
    }
  }, [extendFromPoint, finish])

  if (!direction) {
    // 这里不开这一栏，而要说清为什么不开：名片没有声明语种落点时，
    // 画出一栏点了没用的东西比画出一栏缺了的更坏，前者不报错、后者一眼看得见。
    return <div className="field-hint">{t('The selected engine has no language slot, so per-position language selection is not offered here.', '所选引擎没有可投递语种的落点，此处不提供框选。')}</div>
  }

  const overriddenCount = Object.keys(map).filter(k => /^\d+$/.test(k)).length
  return (
    <div>
      <div style={{ display: 'flex', gap: 'var(--sp-8)', alignItems: 'center', flexWrap: 'wrap', marginBottom: 'var(--sp-8)' }}>
        <span className="field-hint">
          {t('Pick a language writing from the list, then drag across Han characters. The list comes from what the selected engine declares, so the written form is sent as it is. A range with mixed or unselected positions is set to that writing as a whole; a range already fully in that writing is cleared back to automatic inference.', '先在列表里选一档语种写法，再拖拽框选汉字。列表来自所选引擎声明的取值范围，选中的写法按原样投递。包含未选中或其他写法的范围会整体设为该写法；已经全部是该写法的范围会清除覆盖并回退自动判定。')}
        </span>
        <Select className="control" value={target} onChange={e => setTarget(e.target.value)} style={{ height: 28, width: 190 }}>
          {direction.choices.map(item => <option key={item.value} value={item.value}>{optionName(t, direction, item.value)}</option>)}
        </Select>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--sp-6)', userSelect: 'none' }}>
        {positions.map(pos => {
          const explicit = assignmentAt(map, pos)
          const pending = drag.some(x => x.index === pos.index)
          const visual = pending ? PENDING_VISUAL : (explicit ? visualOf(explicit) : null)
          const setName = optionName(t, direction, explicit)
          return (
            <button
              key={pos.index}
              type="button"
              className="btn btn-sm"
              data-han-index={pos.index}
              onPointerDown={e => {
                e.preventDefault()
                pointerId.current = e.pointerId
                e.currentTarget.setPointerCapture?.(e.pointerId)
                ref.current = [pos]
                setDrag([pos])
                onDragState?.(true)
              }}
              onPointerEnter={() => {
                if (pointerId.current != null) extendTo(pos)
              }}
              title={explicit
                ? (explicit === NO_SET_LANG
                  ? t(`Manually set to ${setName}: this run sends no language key at all. Select ${setName} again to clear it.`, `已手动设为「${setName}」：这一段不发语种那个键。再次选择「${setName}」可清除。`)
                  : t(`Manually set to ${setName}, sent as the writing the engine declares (${explicit}). Select ${setName} again to clear it.`, `已手动设为 ${setName}，按名片声明的写法原样投递（${explicit}）。再次选择 ${setName} 可清除。`))
                : t('Automatic/fallback inference (not manually overridden).', '自动/回退判定（未手动覆盖）。')}
              style={{ minWidth: 38, fontSize: 'var(--fs-16)', background: visual?.background || 'var(--surface)', border: `2px ${visual?.borderStyle || 'solid'} ${visual?.borderColor || 'var(--border)'}`, color: visual?.color || 'var(--text)', borderRadius: visual?.borderRadius, boxShadow: visual?.boxShadow, clipPath: visual?.clipPath }}
            >
              {/* 方块上的短标记按族取：名片的两种写法（zh 与 all_zh）说的是同一件事，
                  原样印出来会是 ALL_YUE 这种十来个字母的一串，而完整写法在悬停里。
                  「不指定」走的不是族那条路：它压根没有语种名，落到族上会印出内部哨兵词。 */}
              {explicit && <span style={{ fontSize: 'var(--fs-11)', marginRight: 3 }}>{segmentName(t, explicit)}</span>}{pos.char}
            </button>
          )
        })}
      </div>
      <div style={{ marginTop: 'var(--sp-8)', fontSize: 'var(--fs-11)', color: overriddenCount ? 'var(--accent)' : 'var(--muted)' }}>
        {t(`${overriddenCount} position(s) manually overridden`, `${overriddenCount} 个位置已手动覆盖`)}
      </div>
      <HanReadingReview text={text} direction={direction} assignments={map} readings={readings || {}} setReadings={setReadings} engineId={engineId} />
    </div>
  )
}

function charLang(ch, direction, assignments, index, inferredHan) {
  // 手动指定只对汉字有意义。这里查的是字符本身而不是位置：位置可能因文本被编辑而错位，
  // 落到假名或拉丁字母上的汉字语种指定没有意义。引擎那侧同样按这条规则丢弃
  // （引擎源码 TextPreprocessor.py 的 _apply_lang_overrides）。
  const positional = HAN_RE.test(ch) ? assignments?.[index] : undefined
  if (positional) return positional
  if (/[\uac00-\ud7a3]/.test(ch)) return 'ko'
  if (/[A-Za-z]/.test(ch)) return 'en'
  if (/[\u3040-\u30ff]/.test(ch)) return 'ja'
  // 没框住的汉字按语言栏那一档取值，不跟随前一段的语种：
  //   Auto 那一档   取 inferAutoHanLanguages 给的那一个（引擎 Auto 判据的镜像，见 web/src/lib/autoLanguage.js）
  //   钉成具体写法  整段就是那一档，族取 direction.base（all_ja 读 ja、all_zh 读 zh、all_ko 的汉字仍走 zh）
  //   停在「不指定」 与钉档同一取值，音色那一族：这一档的显示本次不动
  // 为什么没有「继承前一个语种」这一条：投递只带框住的位置（buildLangOverrides 产出的 @N 键），
  // 后端 lib/server/langRuns.js 的 buildLangRuns 只按那些位置折段，没框的位置不发逐段语种，
  // 那一段的整体语种就是语言栏那一个值。语言栏是 all_ja、正文是纯汉字时引擎收到的就是 all_ja，
  // 预览从前一段的族起画，两侧说的不是一回事。
  if (HAN_RE.test(ch)) return direction?.autoMode ? (inferredHan?.[index] || direction.base || 'zh') : (direction?.base || 'zh')
  return null
}

// 分段预览的边框色。先按写法本身查（en、ko、「不指定」这些写法与族名同形），
// 再按族查（名片写 all_yue 时和平台写 yue 必须是同一条边框），最后落中性色。
// 少这一层折行，换一台用 all_ 前缀写法的引擎就会把每一段都画成同一种灰边，
// 而这一栏存在的理由正是看得见语种边界在哪。
const SEG_COLORS = { zh: '#3fb98f', yue: '#3fb98f', ja: '#e0a26a', en: '#6fa8dc', ko: '#c08bd6', [NO_SET_LANG]: '#8b98a9' }

function segColor(lang) {
  return SEG_COLORS[lang] || SEG_COLORS[hanLangFamily(lang)] || NEUTRAL_VISUAL.borderColor
}

// 「不指定」不是一个语种名，图例上不许印出那个大写哨兵词，它走界面那两句。
function segmentName(t, lang) {
  return lang === NO_SET_LANG ? t('No Set', '不指定') : hanLangFamily(lang).toUpperCase()
}

// 「这一段会发什么」那句话，在「不指定」那一档要换一个说法：这一栏的悬停存在的理由
// 是把真正发给引擎的那一个写法摊开给人看，而那一档发的不是写法，是「那个键根本不发」。
// 把哨兵词印成语种写法，等于告诉用户有一个叫 NO_SET 的语种会发出去。
function runTooltip(t, lang) {
  if (lang === NO_SET_LANG) return t('This run sends no language key at all', '这一段不发语种那个键')
  return t(`Sent as: ${lang}`, `这一段的语种写法：${lang}`)
}

// 自己没有说法的那些位置按哪一族：取语言栏那一档的族（那一段线上发的就是那一个值），
// 停在「不指定」时那一档的族是音色那一族，与上面 charLang 给没框住的汉字那一个取值同一个，
// 两处不同源的现形是同一份线上只发一段、界面上却按两种族画出两个框。
// 引擎连语种落点都没有时 direction 为 null，这时整篇没有任何说法，落回中文那一族。
function unlabeledFamily(direction) {
  return direction?.base || 'zh'
}

// 可并走的那一类字符：空白、标点与那四个音符记号，都要发不出声。
// 这一条与后端折族那一层的判据同源（lib/server/langRuns.js 的 SILENT_RUN_RE 里那个成员集），
// 那边按整族判一次、这里按单个位置判，所以两份必须认同一批字符：
// 数字不在内（要念出来，并进邻族等于替它换了读法），字母、假名与汉字同理，那些自己就有说法。
const SILENT_CHAR_RE = /[\s\p{P}\u2669-\u266C]/u

function HanFinalPreview({ text, direction, forced }) {
  const { t } = useT(); const assignments = normalizeAssignments(forced, direction, text); const groups=[]
  const inferredHan=direction?.autoMode?inferAutoHanLanguages(text,direction.base,assignments):{}
  // 归属只问「这个位置自己有没有说法」（见 charLang：框住的取那个写法本身、汉字按语言栏那一档、
  // 假名与拉丁与谚文按脚本），没有说法的那些分两条补：
  //   语言栏钉成具体档而这个位置要发音（数字）  取语言栏那一档：线上它就在没框的那一段里，带的是语言栏那个写法
  //   其余（标点与空白，以及 Auto 时的一切）    跟着左邻那一段；开头没有左邻就跟右邻；整篇都没有说法才落到那一档
  // 这三条与后端折族是同一判据（lib/server/langRuns.js：整族都是可并字符的那些族并掉，
  // 并给前一族，前面没有族时并给后一族）。少这一层对齐，正文以引号起头而第一个字又框过语种时，
  // 界面上会多出一个与它线上那一段不同族的框，而那一栏存在的理由正是看得见语种边界在哪。
  const chars=Array.from(String(text||''))
  const family=unlabeledFamily(direction)
  let left=null
  const filled=chars.map((ch,index)=>{const own=charLang(ch,direction,assignments,index,inferredHan);if(own!=null){left=own;return own}if(!direction?.autoMode&&!SILENT_CHAR_RE.test(ch))return family;return left})
  const fallback=filled.find(v=>v!=null) ?? family
  filled.map(v=>v ?? fallback).forEach((lang,index)=>{const last=groups[groups.length-1];if(last&&last.lang===lang)last.text+=chars[index];else groups.push({lang,text:chars[index]})})
  return <div style={{borderTop:'1px solid var(--border)',paddingTop:'var(--sp-12)'}}><div style={{fontSize: 'var(--fs-13)',fontWeight:600,marginBottom:'var(--sp-10)'}}>{t('Final preview','最终预览')}</div><div style={{display:'flex',flexWrap:'wrap',gap:'var(--sp-12)'}}>{groups.map((g,i)=><fieldset key={i} title={runTooltip(t, g.lang)} style={{margin:0,padding:'8px 12px',border:`2px solid ${segColor(g.lang)}`,borderRadius:10}}><legend>{segmentName(t, g.lang)}</legend><span style={{whiteSpace:'pre-wrap'}}>{g.text}</span></fieldset>)}</div></div>
}

export { HanReadingReview, HanLangPicker, HanFinalPreview }
