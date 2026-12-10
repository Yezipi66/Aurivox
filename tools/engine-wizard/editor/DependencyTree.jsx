// 已安装包的依赖树：根是顶层包，展开一层看直接依赖，再展开继续向下。
import React from 'react'
import { useT } from '../../../web/src/lib/i18n'

function norm (name) {
  return String(name || '').toLowerCase().replace(/[-_.]+/g, '-')
}

function childDeps (pkg, byKey) {
  const seen = new Set()
  const out = []
  for (const d of (pkg && pkg.dependencies) || []) {
    const key = norm(d.name)
    if (!key || seen.has(key)) continue
    const hit = byKey.get(key)
    // 只画已安装的包：上游声明里的可选依赖（extras）不属于当前环境，
    //   画成“未安装”的叶子会让树看起来比实际大一倍。
    if (!hit) continue
    seen.add(key)
    out.push(hit)
  }
  return out.sort((a, b) => String(a.name).localeCompare(String(b.name)))
}

function TreeNode ({ pkg, byKey, expanded, toggle, ancestors }) {
  const { t } = useT()
  const deps = childDeps(pkg, byKey)
  const hasDeps = deps.length > 0
  const isOpen = expanded.has(pkg.key)
  const cycle = ancestors.has(pkg.key)
  const nextAncestors = new Set(ancestors)
  nextAncestors.add(pkg.key)
  return (
    <div>
      <div role={hasDeps ? 'button' : undefined}
        tabIndex={hasDeps ? 0 : undefined}
        aria-expanded={hasDeps ? isOpen : undefined}
        className="pf-row"
        style={{ cursor: hasDeps ? 'pointer' : 'default', padding: '2px 0' }}
        onClick={hasDeps ? () => toggle(pkg.key) : undefined}
        onKeyDown={hasDeps
          ? (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(pkg.key) }
          }
          : undefined}>
        <span aria-hidden="true" style={{ width: 12, color: 'var(--muted)', flex: '0 0 12px' }}>
          {hasDeps ? (isOpen ? '▾' : '▸') : '·'}
        </span>
        <code style={{ flex: '0 0 auto' }}>{pkg.name}</code>
        <span className="field-hint" style={{ marginTop: 0 }}>{pkg.version || t('Not installed', '未安装')}</span>
        {hasDeps && (
          <span className="field-hint" style={{ marginTop: 0 }}>
            {isOpen
              ? t(`Collapse (${deps.length} direct)`, `收起（${deps.length} 个直接依赖）`)
              : t(`${deps.length} direct`, `${deps.length} 个直接依赖`)}
          </span>
        )}
        {cycle && <span className="badge badge-warn">{t('Cycle', '循环依赖')}</span>}
      </div>
      {hasDeps && isOpen && !cycle && (
        <div style={{ marginLeft: 5, paddingLeft: 11, borderLeft: '1px solid var(--border)' }}>
          {deps.map((d) => (
            <TreeNode key={`${pkg.key}-${d.key}`} pkg={d} byKey={byKey}
              expanded={expanded} toggle={toggle} ancestors={nextAncestors} />
          ))}
        </div>
      )}
    </div>
  )
}

export default function DependencyTree ({ packages }) {
  const { t } = useT()
  const rows = Array.isArray(packages) ? packages : []
  const byKey = new Map(rows.map((p) => [p.key || norm(p.name), p]))
  const roots = rows.filter((p) => !(p.required_by || []).length)
  const rootsToShow = roots.length ? roots : rows.slice(0, 1)
  const [expanded, setExpanded] = React.useState(() => new Set(rootsToShow.map((p) => p.key)))
  React.useEffect(() => {
    setExpanded(new Set(rootsToShow.map((p) => p.key)))
  }, [rows])
  const toggle = (key) => setExpanded((cur) => {
    const next = new Set(cur)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })
  if (!rows.length) return null
  return (
    <div>
      <p className="field-hint" style={{ marginTop: 0 }}>
        {t(`${rows.length} packages, ${rootsToShow.length} root package${rootsToShow.length === 1 ? '' : 's'}. Click a package to expand its direct dependencies.`,
          `共 ${rows.length} 个包，${rootsToShow.length} 个顶层包。点击包名展开直接依赖，再点一次收起。`)}
      </p>
      <div style={{ maxHeight: 420, overflow: 'auto', paddingRight: 4 }}>
        {rootsToShow.map((p) => (
          <TreeNode key={p.key} pkg={p} byKey={byKey}
            expanded={expanded} toggle={toggle} ancestors={new Set()} />
        ))}
      </div>
    </div>
  )
}
