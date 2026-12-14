// Broker 页的「换模型」面板：这台引擎的名片声明几个模型位，就画几栏。
// 引擎身份来自配方自己记的 engine_id，位与参数名都来自名片，前端不写死引擎名与位名。
// 每一栏的候选是这台引擎在这个位上跨全部角色的模型，加上底模（底模那一组排在最前）；
// 参考音频不在这里选，配方的 role 就是它的身份，这个面板不改它。
// 边界：只按位名整表替换配方的 weights，模型文件本身的合法性与归属由服务端判定。

import { useState, useEffect, useMemo } from 'react'
import { Select } from '../common/Select'
import { api } from '../../lib/api'
import { FsFilePicker } from '../common/Dialogs'
import { useT } from '../../lib/i18n'
import { recipeWeightFields, recipeWeightsOf } from '../../lib/recipes'
import { slotsOf, candidatesForSlot, flattenGroups, itemLabel, modelNotesFor } from '../../lib/modelPickers.pure.js'

// 权重文件的扩展名，不写死成 .ckpt / .pth（那是某台引擎的形状）。
// 一台别的引擎的权重可能是 .safetensors / .onnx / .pt / .bin，
// 过滤太窄的后果是：自定义路径那一栏的「浏览」看不到文件，
// 而界面上没有任何一句话解释为什么。
const WEIGHT_EXTS = ['.ckpt', '.pt', '.pth', '.bin', '.safetensors', '.onnx', '.bin']

// Broker 页的「换模型」：一位一栏，栏数与栏标题都由名片决定。
// 每栏都留一条「自定义路径」的路（跨角色、项目目录之外都走它），
// 所以一个候选都没有的位照样有栏：空栏而没有出口，用户就无路可走。
export function RecipeModelRebind({ recipe, engine, assets, onSaved }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const slots = useMemo(() => slotsOf(engine), [engine])
  const groupsBySlot = useMemo(() => {
    const out = {}
    for (const s of slots) out[s.name] = candidatesForSlot(assets, engine?.id, s.name)
    return out
  }, [slots, assets, engine])
  // 后端对这个角色 × 这台引擎有没有话要说（放错了一层、目录名不是权重位名等等）。
  // 整句由后端生成，前端不判断也不拼话。
  const modelNotes = useMemo(
    () => modelNotesFor(assets, engine?.id, recipe.role),
    [assets, engine, recipe.role])

  const [sel, setSel] = useState(() => recipeWeightsOf(recipe, slots))
  // 用户明确要求「这一位我自己打路径」。只存这个意愿，值在不在候选里是算出来的。
  const [custom, setCustom] = useState({})
  // 共享的那个文件选择器此刻在给哪一位挑文件，null 表示没开。
  const [pickSlot, setPickSlot] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [msg, setMsg] = useState(null)
  // 选中的模型在项目目录之外时，服务端以 code:"external" 拒绝。
  // 这里显示醒目警告，并要求用户再明确确认一次，
  // 才带 allow_external_models:true 重发。
  const [extConfirm, setExtConfirm] = useState(null) // extConfirm 的形状：{ field } 或 null。

  // 打开面板时按位读回配方钉住的权重。名片后到（引擎列表是异步取的）时要再读一次，
  // 否则会拿着一张空选择去存，把配方钉的权重清掉。
  // 进依赖的是位名签名而不是位表数组：引擎列表每几秒轮询一次，进程状态一变就换一批
  // 新对象，拿数组本身当依赖会在用户改到一半时把选择重置回配方里的旧值。
  const slotKey = slots.map(s => s.name).join('|')
  useEffect(() => {
    if (!open) return
    setSel(recipeWeightsOf(recipe, slots))
    setCustom({})
    setPickSlot(null)
    setError(null); setMsg(null); setExtConfirm(null)
  }, [open, slotKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (allowExternal) => {
    setBusy(true); setError(null); setMsg(null)
    try {
      const body = recipeWeightFields(slots, sel)
      if (allowExternal) body.allow_external_models = true
      const r = await api(`/api/recipes/${encodeURIComponent(recipe.role)}/${encodeURIComponent(recipe.name)}`, {
        method: 'PUT', body,
      })
      if (!r.ok) {
        if (r.data && r.data.code === 'external') {
          // 停下来请用户明确确认，而不是直接失败。
          setExtConfirm({ field: r.data.field || 'model' })
          return
        }
        throw new Error((r.data && r.data.error) || `Server error ${r.status}`)
      }
      setExtConfirm(null)
      setMsg('Models updated'); onSaved && onSaved(r.data.recipe)
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }

  if (!open) {
    return <button className="btn btn-sm btn-ghost" onClick={() => setOpen(true)}>{t('Change models', '更换模型')}</button>
  }

  // 列不出模型位的三种原因，各说一句人话并给出各自的恢复办法。
  // 静默的空面板与「这台引擎真的没有位」在界面上长得一模一样，是最难查的一种坏法。
  const blocked = !recipe.engine_id
    ? t('This recipe does not record which engine it belongs to, so its model slots cannot be listed. Load it on the Generate page, pick an engine, and save it again.',
        '这张配方没有记下它属于哪台引擎，因此列不出模型位。请在生成页载入它、选好引擎后重新保存一次。')
    : !engine
      ? t(`This recipe belongs to engine '${recipe.engine_id}', which is not in the installed engine list (uninstalled, or its manifest failed to parse). Its model slots cannot be listed.`,
          `这张配方属于引擎「${recipe.engine_id}」，它不在已装引擎列表里（已卸载，或名片解析失败），因此列不出模型位。`)
      : slots.length === 0
        ? t("This engine's manifest declares no model slots, so there is nothing to pin.",
            '这台引擎的名片没有声明模型位，没有可钉住的权重。')
        : null

  // 自定义路径模式：用户明确切过去，或者钉住的值不在候选清单里。
  // 后半句是算出来的而不是存下来的：候选清单异步到达时它自己会变对。
  const isCustom = (name) => {
    if (custom[name]) return true
    const v = sel[name]
    return !!v && !flattenGroups(groupsBySlot[name] || []).some(it => it && it.path === v)
  }

  return (
    <div className="rebind">
      {blocked && <div className="msg msg-warn">{blocked}</div>}
      {/* 一位一栏，栏数由名片决定：写死两栏会把第三个位静默丢掉，
          而界面上看起来只是「这台引擎只有两个模型」。
          候选跨全部角色加底模，所以不需要先选角色；每栏都留自定义路径这条出口。 */}
      {!blocked && (
      <div className="rebind-row" style={{ display: 'flex', gap: 'var(--sp-8)', flexWrap: 'wrap', alignItems: 'flex-start' }}>
        {slots.map(s => {
          const groups = groupsBySlot[s.name] || []
          const value = sel[s.name] || ''
          const inCustom = isCustom(s.name)
          return (
            <div className="field" style={{ flex: '1 1 260px', minWidth: 200 }} key={s.name}>
              <label className="field-label">{s.label || s.name}</label>
              <Select className="control"
                value={inCustom ? '__custom__' : value}
                title={inCustom ? value : ''}
                onChange={e => {
                  const v = e.target.value
                  if (v === '__custom__') { setCustom(c => ({ ...c, [s.name]: true })); return }
                  setCustom(c => ({ ...c, [s.name]: false }))
                  setSel(prev => ({ ...prev, [s.name]: v }))
                }}>
                <option value="">{t('(not pinned)', '这一位不指定')}</option>
                {groups.map(g => (
                  <optgroup key={g.voiceId} label={g.displayName}>
                    {g.items.map(c => (
                      <option key={c.path} value={c.path}>{itemLabel(c)}</option>
                    ))}
                  </optgroup>
                ))}
                <option value="__custom__">{t('— custom path… —', '— 自定义路径… —')}</option>
              </Select>
              {inCustom && (
                <div style={{ display: 'flex', gap: 'var(--sp-4)', marginTop: 'var(--sp-4)' }}>
                  <input className="control" value={value}
                    onChange={e => setSel(prev => ({ ...prev, [s.name]: e.target.value }))}
                    placeholder="assets/<voice>/models/<engine>/<slot>/…" />
                  <button className="btn btn-sm" title={t('Browse for a model file', '浏览模型文件')}
                    onClick={() => setPickSlot(s.name)}>📁</button>
                </div>
              )}
            </div>
          )
        })}
      </div>
      )}
      {modelNotes.map((n, i) => (
        <div className="field-hint" key={`${n.engine}-${n.code}-${i}`}
             style={{ marginTop: 'var(--sp-4)', color: 'var(--warning)' }}>
          {n.text}
        </div>
      ))}
      {error && <div className="msg msg-error">{error}</div>}
      {msg && <div className="msg msg-success">{msg}</div>}
      {extConfirm && (
        <div className="msg msg-warn">
          <strong>⚠️ {t('This model file is outside the project (not under assets/).', '该模型文件不在项目内（不在 assets/ 目录下）。')}</strong>
          <div style={{ marginTop: 'var(--sp-6)' }}>
            {t(<>It will be pinned as an <strong>absolute path</strong>. Consequences:</>,
               <>它将以<strong>绝对路径</strong>方式固定。这会带来以下后果：</>)}
            <ul style={{ margin: '4px 0 0 18px' }}>
              <li>{t(<>The original file <strong>must not be moved or renamed</strong> — otherwise every request using this recipe will fail.</>,
                     <>原始文件<strong>不能被移动或重命名</strong>：否则每个使用该 recipe 的请求都会失败。</>)}</li>
              <li>{t(<>The path is tied to <strong>this machine</strong>; the recipe is no longer self-contained.</>,
                     <>该路径与<strong>本机</strong>绑定；此 recipe 不再是自包含的。</>)}</li>
              <li>{t('To distribute it, these model files must also be shipped to the other machine (as with the voice assets).',
                     '若要分发，必须把这些模型文件一并拷贝到目标机器（与音色资源一样）。')}</li>
            </ul>
          </div>
          <div style={{ marginTop: 'var(--sp-8)', display: 'flex', gap: 'var(--sp-8)' }}>
            <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => save(true)}>
              {busy ? t('Saving…', '保存中…') : t('Understood — pin absolute path', '已了解风险：固定为绝对路径')}
            </button>
            <button className="btn btn-sm" disabled={busy} onClick={() => setExtConfirm(null)}>{t('Cancel', '取消')}</button>
          </div>
        </div>
      )}
      <p className="field-hint">{t(
        <>ⓘ Saving rebinds this recipe's model. Every future API call to voice "{recipe.id}" on this endpoint will use the new checkpoint/model; requests already in flight are unaffected.</>,
        <>ⓘ 保存后将重新绑定该 recipe 的模型。此后对该 endpoint 上音色 “{recipe.id}” 的每次 API 调用都会使用新的 checkpoint/模型；已在处理中的请求不受影响。</>)}</p>
      <div style={{ display: 'flex', gap: 'var(--sp-8)' }}>
        <button className="btn btn-sm btn-primary" disabled={busy || !!extConfirm || !!blocked} onClick={() => save(false)}>{busy ? t('Saving…', '保存中…') : t('Save models', '保存模型')}</button>
        <button className="btn btn-sm" disabled={busy} onClick={() => setOpen(false)}>{t('Close', '关闭')}</button>
      </div>
      <FsFilePicker open={pickSlot !== null} exts={WEIGHT_EXTS} title={t('Select a model file', '选择模型文件')}
        onPick={(p) => { if (pickSlot !== null) setSel(prev => ({ ...prev, [pickSlot]: p })) }}
        onClose={() => setPickSlot(null)} />
    </div>
  )
}