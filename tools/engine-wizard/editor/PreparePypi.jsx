// 第 1 步的 PyPI-only 来源：写入 engines/<id>/requirements.txt，不克隆仓库。
// 依赖声明是这一段的输入；适配器与调用形态仍由后续步骤声明。
import React from 'react'
import { useT } from '../../../web/src/lib/i18n'
import { localDirState } from './prepareState'
import { postJson } from './postJson'
import AdapterFilePicker from './AdapterFilePicker'

function guessName (spec) {
  const m = String(spec || '').trim().match(/^([A-Za-z0-9][A-Za-z0-9._-]*)/)
  return m ? m[1] : ''
}

export default function PreparePypi ({ state, facts, factsId, onChange, onDone, onNext, onReload }) {
  const { t } = useT()
  const [spec, setSpec] = React.useState((state && state.pypiSpec) || '')
  const [idInput, setIdInput] = React.useState((state && state.id) || '')
  const [busy, setBusy] = React.useState(false)
  const [result, setResult] = React.useState(null)
  const id = idInput.trim() || guessName(spec)
  const status = localDirState({ facts, factsId, id })
  const ready = status === 'ready'

  const prepare = async () => {
    const value = spec.trim()
    const target = idInput.trim() || guessName(value)
    if (!value || !target) {
      setResult({ ok: false, errorZh: '请填写依赖声明与目录名。' })
      return
    }
    setBusy(true)
    setResult(null)
    try {
      const j = await postJson('/wizard/pypi-source', {
        id: target, spec: value, execute: true,
      })
      setResult(j)
      if (j.ok) {
        onChange({ id: target, sourceKind: 'pypi', pypiSpec: value,
          url: '', repoUrl: '', cloneUrl: '' })
        if (onDone) onDone(target)
      }
    } finally { setBusy(false) }
  }

  return (
    <div className="wz-stack">
      <div className="form-grid">
        <div className="field">
          <label className="field-label" htmlFor="wz-pypi-spec">
            {t('PyPI requirement', 'PyPI 依赖声明')}
          </label>
          <input id="wz-pypi-spec" className="control" type="text" value={spec}
            placeholder="package-name==1.2.3"
            onChange={(e) => { setSpec(e.target.value); setResult(null) }} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="wz-pypi-id">
            {t('Folder name', '目录名')}
          </label>
          <input id="wz-pypi-id" className="control" type="text" value={idInput}
            placeholder={guessName(spec) || 'auto'}
            onChange={(e) => { setIdInput(e.target.value); setResult(null) }} />
        </div>
      </div>

      <p className="field-hint" style={{ margin: 0 }}>
        {t('The requirement line is written to engines/<id>/requirements.txt for step 2. '
          + 'No repository is cloned. The adapter and call shape are declared in later steps.',
        '依赖声明将写入 engines/<id>/requirements.txt，供第 2 步安装。'
          + '此来源不克隆仓库，适配器与调用形态在后续步骤声明。')}
      </p>

      <AdapterFilePicker id={id} onDone={onDone} onChanged={onChange} />

      {result && !result.ok && (
        <div className="msg msg-danger">{result.errorZh || result.error}</div>
      )}

      {result && result.ok && !ready && (
        <div className="msg msg-info">
          {t('Requirement file prepared at ', '依赖清单已准备：')}
          <code>{result.requirementsPath}</code>
        </div>
      )}

      {status === 'no-id' && (
        <div className="msg msg-info">
          {t('Enter a PyPI requirement and a folder name.', '请填写 PyPI 依赖声明与目录名。')}
        </div>
      )}

      {status === 'checking' && (
        <div className="msg msg-info">{t('Checking the directory…', '正在检查目录…')}</div>
      )}

      {status === 'not-ready' && (
        <div className="msg msg-warn">
          {t('engines/' + id + '/ is not ready yet. Check the directory again after preparation.',
            'engines/' + id + '/ 尚未就绪。准备完成后请重新检查。')}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        {status === 'not-ready' && (
          <button className="btn btn-sm" type="button" onClick={onReload}>
            {t('Check again', '重新检查')}
          </button>
        )}
        {!ready && (
          <button className="btn btn-primary btn-sm" type="button"
            disabled={busy || !spec.trim() || !id}
            onClick={prepare}>
            {busy
              ? t('Preparing…', '正在准备…')
              : t('Prepare requirement', '准备依赖清单')}
          </button>
        )}
        {ready && (
          <button className="btn btn-primary btn-sm" type="button" onClick={onNext}>
            {t('Next', '下一步')}
          </button>
        )}
      </div>
    </div>
  )
}
