// 第 2 步的环境依赖树；包安装走本步的「本次安装额外加入的包」。
import React from 'react'
import { useT } from '../../../web/src/lib/i18n'
import { BOX } from './boxStyle'
import DependencyTree from './DependencyTree'

export default function EnvPackagesPanel ({ id, active = true }) {
  const { t } = useT()
  const [open, setOpen] = React.useState(true)
  const [rows, setRows] = React.useState([])
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState(null)
  const [notice, setNotice] = React.useState(null)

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

  return (
    <div className="section">
      <div className="section-hdr">
        <h2>{t('Dependency tree', '依赖树')}</h2>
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
        </div>
      )}
    </div>
  )
}
