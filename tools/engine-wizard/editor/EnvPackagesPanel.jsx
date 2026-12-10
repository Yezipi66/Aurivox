// 第 2/3 步共用的环境包面板：列出已安装的包与依赖关系，按需补装一个包。
import React from 'react'
import { useT } from '../../../web/src/lib/i18n'
import { BOX, BOX_GAP } from './boxStyle'

function keyOf (name) {
  return String(name || '').toLowerCase().replace(/[-_.]+/g, '-')
}

export default function EnvPackagesPanel ({ id, active = true, compact = false }) {
  const { t } = useT()
  const [open, setOpen] = React.useState(false)
  const [rows, setRows] = React.useState([])
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState(null)
  const [filter, setFilter] = React.useState('')
  const [expanded, setExpanded] = React.useState(() => new Set())
  const [name, setName] = React.useState('')
  const [version, setVersion] = React.useState('')
  const [installing, setInstalling] = React.useState(false)
  const [installResult, setInstallResult] = React.useState(null)

  const load = React.useCallback(async () => {
    if (!id) return
    setLoading(true); setError(null)
    try {
      const r = await fetch(`/wizard/env/packages?id=${encodeURIComponent(id)}`)
      const j = await r.json().catch(() => null)
      if (!j || !j.ok) { setError((j && (j.errorZh || j.error)) || t('Unable to read environment packages.', '无法读取环境包。')); return }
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

  const toggle = (k) => setExpanded((cur) => {
    const next = new Set(cur)
    if (next.has(k)) next.delete(k)
    else next.add(k)
    return next
  })

  const q = filter.trim().toLowerCase()
  const visible = rows.filter((p) => !q || String(p.name).toLowerCase().includes(q)
    || (p.dependencies || []).some((d) => String(d.name).toLowerCase().includes(q)))
  const topLevel = rows.filter((p) => !(p.required_by || []).length).length

  return (
    <div className="section">
      <div className="section-hdr">
        <h2>{compact ? t('Install a package', '补装依赖包') : t('Environment packages', '环境包')}</h2>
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
              <p className="field-hint" style={{ marginTop: 0 }}>
                {t(`Installed ${rows.length} packages, including ${topLevel} top-level packages.`,
                  `已安装 ${rows.length} 个包，其中 ${topLevel} 个为顶层包。`)}
              </p>
              <div className="field" style={{ margin: 0 }}>
                <label className="field-label">{t('Filter', '筛选')}</label>
                <input className="control" type="text" value={filter}
                  placeholder={t('Package name or dependency name', '包名或依赖名')}
                  aria-label={t('Filter packages', '筛选包')}
                  onChange={(e) => setFilter(e.target.value)} />
              </div>
              {loading && <p className="field-hint">{t('Reading the environment.', '正在读取环境。')}</p>}
              {error && <div className="msg msg-danger">{error}</div>}
              <div className="pf-chips" style={{ marginTop: 'var(--sp-8)' }}>
                {visible.map((p) => {
                  const k = keyOf(p.name)
                  const isOpen = expanded.has(k)
                  const deps = p.dependencies || []
                  const used = p.required_by || []
                  return (
                    <div key={k} className="pkg-row" style={{ flexBasis: '100%' }}>
                      <button type="button" className="btn btn-sm"
                        onClick={() => toggle(k)}
                        aria-expanded={isOpen}>
                        {isOpen ? t('Collapse', '收起') : t('Expand', '展开')}
                      </button>
                      <span className="pf-chip"><code>{p.name} {p.version}</code></span>
                      <span className="field-hint" style={{ marginTop: 0 }}>
                        {used.length
                          ? t(`Required by ${used.length} packages`, `被 ${used.length} 个包依赖`)
                          : t('Top-level package', '顶层包')}
                      </span>
                      {isOpen && (
                        <div style={{ marginTop: 'var(--sp-6)' }}>
                          {deps.length
                            ? deps.map((d, i) => (
                              <div key={`${k}-dep-${i}`} className="pf-row">
                                <span className="pf-key">{d.name}</span>
                                <span className="pf-val">{d.constraint || t('No constraint', '无版本约束')}</span>
                                <span className="field-hint" style={{ marginTop: 0 }}>
                                  {d.installed_version
                                    ? `${t('Installed', '已安装')} ${d.installed_version}`
                                    : t('Not installed', '未安装')}
                                </span>
                              </div>
                            ))
                            : <p className="field-hint" style={{ marginTop: 0 }}>
                              {t('No declared dependencies.', '未声明依赖。')}
                            </p>}
                          {used.length > 0 && (
                            <div className="pf-row">
                              <span className="pf-key">{t('Required by', '被依赖')}</span>
                              <span className="pf-val">{used.join('、')}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
                {!visible.length && !loading && (
                  <p className="field-hint" style={{ marginTop: 0 }}>
                    {t('No package matches the filter.', '没有符合条件的包。')}
                  </p>
                )}
              </div>
            </div>
          )}
          {id && (
            <div style={{ ...BOX, marginTop: BOX_GAP }}>
              <div className="field" style={{ margin: 0 }}>
                <label className="field-label">{t('Install a package', '补装依赖包')}</label>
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
