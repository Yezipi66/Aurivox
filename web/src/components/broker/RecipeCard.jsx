// Broker 页的一张配方卡片：展示配方自身的键（参考音频、语言、参数、来源），
// 并给出可直接复制的调用示例、语言内联保存与删除入口。
// 引擎身份是配方自己记的 engine_id，名片从上层传下来的已装引擎列表里取；
// 模型位与参数顺序都按名片渲染，取不到名片时只渲染配方里真有的键。
// 边界：只改配方顶层字段，权重文件由 RecipeModelRebind 负责。

import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { Select } from '../common/Select'
import { api } from '../../lib/api'
import { FsFilePicker } from '../common/Dialogs'
import { basename } from '../../lib/pathText'
import { TARGET_LANG_OPTIONS } from '../../lib/langOptions'
import { usePreviewMode } from '../../lib/previewMode'
import { useT } from '../../lib/i18n'
import { usePersistentState } from '../../usePersistentState'
import { BrokerApiNoteCard, BrokerApiNotePill } from '../common/Fields'
import { modelCountsByEngine, paramsSummaryOf, slotsOf } from '../../lib/modelPickers.pure.js'
import { recipeParamBag, recipeWeightsOf } from '../../lib/recipes'
import { RecipeModelRebind } from './RecipeModelRebind'

export function RecipeCard({ recipe, endpoint, engines, assets, onChanged }) {
  const { t } = useT()
  // 这张配方属于哪台引擎，由配方自己说；名片在已装引擎列表里找。
  // 找不到就是 null（引擎已卸载，或名片解析失败），此时不编一个引擎出来。
  const engine = (engines || []).find(e => e && e.id === recipe.engine_id) || null
  const slots = useMemo(() => slotsOf(engine), [engine])
  const weights = useMemo(() => recipeWeightsOf(recipe, slots), [recipe, slots])
  // 参数摘要：按这台引擎名片上的 param_schema 顺序渲染引擎自己那一格，
  //   键名一个都不写死。名片取不到时 paramsSummaryOf 退到「配方里有什么就显示什么」。
  const { short: paramSummary, full: paramSummaryFull } =
    useMemo(() => paramsSummaryOf(recipeParamBag(recipe, engine?.id || ''), engine), [recipe, engine])
  const [copied, setCopied] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [busy, setBusy] = useState(false)
  // 7.3: Example call is collapsed and single-line by default. Windows PS/CMD handle `\\` line
  // continuations poorly, so a single line (no continuations) is easiest to copy; expand for full multi-line.
  const [cmdOpen, setCmdOpen] = useState(false)
  // Whole recipe card is collapsed by default; header toggles it open.
  const [open, setOpen] = useState(false)
  // i18n-neutral sample line (follows the UI language) instead of a hardcoded Japanese greeting.
  const sampleInput = t('Hello! This is a sample line.', '你好，这是一段示例文本。')
  // Optional `language` (Aurivox extension) shown reflecting THIS recipe's own
  // pinned language (or "auto" when it pins none) so the copied command is
  // explicit and reproducible. It's optional — drop it to let the server resolve
  // from the recipe. Priority: request language > recipe.language > asset > auto.
  const reqLang = recipe.language || 'auto'
  const cmd = `curl -X POST ${endpoint} \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer $API_KEY" \\
  -d '{"model":"tts-1","voice":"${recipe.id}","input":"${sampleInput}","language":"${reqLang}"}' \\
  --output out.wav`
  const cmdOneLine = cmd.replace(/\\\s*\n\s*/g, ' ')

  const copy = () => {
    // Copy the currently displayed form: single line when collapsed (Windows-friendly), full multi-line when expanded.
    try { navigator.clipboard.writeText(cmdOpen ? cmd : cmdOneLine); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch (_) {}
  }
  const del = async () => {
    setBusy(true)
    try {
      const r = await api(`/api/recipes/${encodeURIComponent(recipe.role)}/${encodeURIComponent(recipe.name)}`, { method: 'DELETE' })
      if (r.ok) onChanged && onChanged()
    } finally { setBusy(false); setConfirmDel(false) }
  }

  // Inline edit of the recipe's pinned target-text language (decides how shared
  // Han characters are read). Blank = "follow the asset" (then auto at replay).
  const [langBusy, setLangBusy] = useState(false)
  const [langMsg, setLangMsg] = useState(null)
  const saveLang = async (v) => {
    setLangBusy(true); setLangMsg(null)
    try {
      const r = await api(`/api/recipes/${encodeURIComponent(recipe.role)}/${encodeURIComponent(recipe.name)}`,
        { method: 'PUT', body: { language: v } })
      if (r.ok) { setLangMsg(t('Saved', '已保存')); onChanged && onChanged() }
      else setLangMsg((r.data && r.data.error) || t('Save failed', '保存失败'))
    } catch (e) { setLangMsg(e.message) } finally {
      setLangBusy(false); setTimeout(() => setLangMsg(null), 1500)
    }
  }

  return (
    <div className="recipe-card">
      <div className="rc-hdr">
        <div className="rc-title" onClick={() => setOpen(o => !o)} style={{ cursor: 'pointer', userSelect: 'none' }}
          title={open ? t('Collapse', '收起') : t('Expand', '展开')}>
          <span style={{ marginRight: 'var(--sp-6)', fontSize: 'var(--fs-11)', color: 'var(--muted)' }}>{open ? '▼' : '▶'}</span>
          <span className="rc-display">{recipe.display_name}</span>
          <code className="rc-id">{recipe.id}</code>
        </div>
        <div className="rc-actions">
          {/* Deleting from a collapsed card opens it so the confirm prompt (inside the body) is visible. */}
          <button className="btn btn-sm btn-danger" onClick={() => { setOpen(true); setConfirmDel(true) }} disabled={busy}>Delete</button>
        </div>
      </div>
      {open && (
      <div className="rc-body">
        <div className="rc-grid">
          <div><span className="rc-k">{t('Reference', '参考音频')}</span><span className="rc-v" title={recipe.reference_audio}>{basename(recipe.reference_audio)}</span></div>
          <div>
            <span className="rc-k">{t('Language', '语言')}</span>
            <span className="rc-v" style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--sp-6)' }}>
              <Select className="control" style={{ height: 30, fontSize: 'var(--fs-12)', minWidth: 220 }}
                value={recipe.language || ''} disabled={langBusy}
                onChange={e => saveLang(e.target.value)}>
                <option value="">{t('(follow asset → auto)', '（跟随资产 → 自动）')}</option>
                {TARGET_LANG_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
              {langMsg && <span style={{ fontSize: 'var(--fs-11)', color: 'var(--muted)' }}>{langMsg}</span>}
            </span>
          </div>
          {/* 模型位一行一个，位名与标签都来自这台引擎的名片。
              名片取不到（引擎未装）或它没声明模型位时一行都不画：
              编出「模型位 1 / 2」等于告诉用户这台引擎的形状是那两个格子。 */}
          {slots.map(s => {
            const p = weights[s.name] || ''
            return (
              <div key={s.name}><span className="rc-k">{s.label || s.name}</span>
                <span className="rc-v" title={p}>{p ? basename(p) : t('(none)', '（无）')}</span></div>
            )
          })}
          {/* 一位都列不出来时留一行说明。存量配方多数没记 engine_id，一行都不画
              等于把「这张配方钉了哪份权重」从卡片上抹掉，而卡片是默认视图，
              用户不会先去点开更换模型。具体原因与恢复办法在那个面板里说。 */}
          {slots.length === 0 && (
            <div><span className="rc-k">{t('Model', '模型')}</span>
              <span className="rc-v">{t('Model slots cannot be listed. Open "Change models" for the reason.',
                '列不出模型位，原因见「更换模型」。')}</span></div>
          )}
          {/* 参数按当前引擎名片上的 param_schema 渲染：有什么显示什么，
              一个都没有就老实说「没有参数」。
              不写死键名的话，一台别的引擎的配方在 Broker 里显示的是
              「top_k undefined · temp undefined · speed undefined」，
              而这个配方明明带着 prompt_text / spk_id，参数就在那儿，
              只是这一页不认识它们的键名。
              前端不猜哪几个参数值得显示（那又是一个写死的清单）。 */}
          <div><span className="rc-k">{t('Params', '参数')}</span><span className="rc-v" title={paramSummaryFull}>
            {paramSummary || t('(none)', '（无）')}
          </span></div>
          <div><span className="rc-k">{t('Source', '来源')}</span><span className="rc-v">{recipe.meta?.source || '—'}{recipe.meta?.notes ? ` · ${recipe.meta.notes}` : ''}</span></div>
        </div>
        <div className="rc-cmd">
          <div className="rc-cmd-hdr">
            <span onClick={() => setCmdOpen(o => !o)} style={{ cursor: 'pointer', userSelect: 'none' }}
              title={cmdOpen ? t('Collapse', '收起') : t('Expand full multi-line command', '展开完整的多行命令')}>
              <span style={{ marginRight: 'var(--sp-6)', fontSize: 'var(--fs-11)', color: 'var(--muted)' }}>{cmdOpen ? '▼' : '▶'}</span>
              {t('Example call (OpenAI-compatible)', '调用示例（兼容 OpenAI）')}
            </span>
            <button className="btn btn-sm btn-ghost" onClick={copy}>{copied ? t('Copied', '已复制') : t('Copy command', '复制命令')}</button>
          </div>
          {cmdOpen
            ? <pre className="rc-cmd-body">{cmd}</pre>
            : <pre className="rc-cmd-body" title="Click the title to expand" style={{ whiteSpace: 'pre', overflowX: 'auto' }}>{cmdOneLine}</pre>}
        </div>
        <RecipeModelRebind recipe={recipe} engine={engine} assets={assets} onSaved={() => onChanged && onChanged()} />
        {confirmDel && (
          // 红色：删除不可撤回。
          <div className="msg msg-danger">
            {t(<>Delete recipe <strong>{recipe.id}</strong>? This cannot be undone.</>,
               <>确定删除 recipe <strong>{recipe.id}</strong>？此操作无法撤销。</>)}
            <div style={{ marginTop: 'var(--sp-6)', display: 'flex', gap: 'var(--sp-8)' }}>
              <button className="btn btn-sm btn-danger" disabled={busy} onClick={del}>{t('Delete', '删除')}</button>
              <button className="btn btn-sm" disabled={busy} onClick={() => setConfirmDel(false)}>{t('Cancel', '取消')}</button>
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  )
}