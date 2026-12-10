// 第 2/3 步的环境依赖树；第 3 步额外提供补装一个包的入口。
import React from 'react'
import { useT } from '../../../web/src/lib/i18n'
import { BOX, BOX_GAP } from './boxStyle'
import DependencyTree from './DependencyTree'

export default function EnvPackagesPanel ({ id, active = true, compact = false, showInstall = false }) {
  const { t } = useT()
  const [open, setOpen] = React.useState(true)
  const [rows, setRows] = React.useState([])
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState(null)
  const [notice, setNotice] = React.useState(null)
  const [name, setName] = React.useState('')
  const [version, setVersion] = React.useState('')
  const [installing, setInstalling] = React.useState(false)
  const [installResult, setInstallResult] = React.useState(null)

  const load = React.useCallback(async () => {
    if (!id) return
    setLoading(true); setError(null); setNotice(null)
    try {
      const r = await fetch(`/wizard/env/packages?id=${encodeURIComponent(id)}`)
      const j = await r.json().catch(() => null)
      if (!j || !j.ok) {
        if (j && j.code === 'NO_ENV') {
          setRows([])
          setNotice(t('The environment is not installed yet. Its dependency tree appears after this step completes.',
            '环境尚未安装。完成本步后，这里会显示依赖树。'))
          return
        }
        setError((j && (j.errorZh || j.error)) || t('Unable to read environment packages.', '无法读取环境包。'))
        return
      }
      setRows(Array.isArray(j.packages) ? j.packages : [])
    } catch (e) { setError(e.message) } finally { setLoading(false) }
  }, [id, t])

  React.useEffect(() => {
    if (open && active) load()
  }, [open, active, load])

  const install = async () => {
    if (!id || !name.trim() || installing) return
    setInstalling(true); setError(null); setInstallResult(null)
    try {
      const r = await fetch('/wizard/env/install-package', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, name: name.trim(), version: version.trim() }),
      })
      const j = await r.json().catch(() => null)
      if (!j || !j.ok) {
        setError((j && (j.errorZh || j.error)) || t('The install did not complete.', '安装未完成。'))
        return
      }
      setInstallResult(j)
      setName(''); setVersion('')
      await load()
    } catch (e) { setError(e.message) } finally { setInstalling(false) }
  }

  return (
    <div className="section">
      <div className="section-hdr">
        <h2>{compact ? t('Dependency tree and install', '依赖树与补装') : t('Dependency tree', '依赖树')}</h2>
        <button type="button" className="btn btn-sm"
          onClick={() => setOpen((v) => !v)}
          disabled={!id}>
          {open ? t('Collapse', '收起') : t('Expand', '展开')}
        </button>
      </div>
      {open && (
        <div className="section-body">
          {!id && (
            <div className="msg msg-info">{t('Select an engine first.', '请先选择一台引擎。')}</div>
          )}
          {id && (
            <div style={{ ...BOX, marginTop: 0 }}>
              {loading && <p className="field-hint" style={{ marginTop: 0 }}>{t('Reading the environment.', '正在读取环境。')}</p>}
              {notice && <div className="msg msg-info" style={{ marginTop: 0 }}>{notice}</div>}
              {error && <div className="msg msg-danger">{error}</div>}
              <DependencyTree packages={rows} />
            </div>
          )}
          {id && showInstall && !notice && (
            <div style={{ ...BOX, marginTop: BOX_GAP }}>
              <div className="field" style={{ margin: 0 }}>
                <label className="field-label">{t('Install an extra package', '补装依赖包')}</label>
                <div className="pkg-row" style={{ display: 'flex', gap: 'var(--sp-6)' }}>
                  <input className="control" type="text" value={name}
                    placeholder={t('Package name', '包名')}
                    aria-label={t('Package name to install', '要安装的包名')}
                    disabled={installing}
                    onChange={(e) => setName(e.target.value)} />
                  <input className="control" type="text" value={version}
                    placeholder={t('Version (optional)', '版本（选填）')}
                    aria-label={t('Package version to install', '要安装的包版本')}
                    disabled={installing}
                    onChange={(e) => setVersion(e.target.value)} />
                  <button type="button" className="btn btn-sm btn-primary"
                    disabled={installing || !name.trim()}
                    onClick={install}>
                    {installing ? t('Installing', '安装中') : t('Install', '安装')}
                  </button>
                </div>
                <p className="field-hint" style={{ marginTop: 'var(--sp-6)' }}>
                  {t('Installed into this engine\u2019s own environment with uv. A version may be exact or a clause such as >=1.2,<2.',
                    '用 uv 安装到这台引擎自己的环境。版本可写精确值，也可写 >=1.2,<2 这样的范围。')}
                </p>
              </div>
              {installResult && (
                <div className="msg msg-info" style={{ marginTop: 'var(--sp-8)' }}>
                  {t(`Installed ${installResult.spec}.`, `已安装 ${installResult.spec}。`)}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
