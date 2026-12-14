// 扫描发现了、但没有进入参数池的条目：把名字与原因摆出来，需要人工定类型的可一键加入。
import React from 'react'
import { useT } from '../../../web/src/lib/i18n'

export default function ExcludedParams ({ items, isUsed, onAdd }) {
  const { t } = useT()
  const [open, setOpen] = React.useState(false)
  const list = Array.isArray(items) ? items : []
  if (!list.length) return null
  const addable = list.filter((x) => x && x.needs_human && !(isUsed && isUsed(x)))
  if (!addable.length && !open) {
    return (
      <div className="wz-param-count" style={{ marginTop: 8 }}>
        {t(`Not added (${list.length})`, `未加入参数表（${list.length} 个）`)}
        <button type="button" className="btn btn-sm" style={{ marginLeft: 8 }}
          onClick={() => setOpen(true)}>
          {t('Show reasons', '查看原因')}
        </button>
      </div>
    )
  }
  return (
    <div style={{ marginTop: 8 }}>
      <div className="wz-param-count">
        {t(`Not added (${list.length})`, `未加入参数表（${list.length} 个）`)}
        <button type="button" className="btn btn-sm" style={{ marginLeft: 8 }}
          onClick={() => setOpen((v) => !v)}>
          {open ? t('Collapse', '收起') : t('Show reasons', '查看原因')}
        </button>
      </div>
      {open && (
        <div className="wz-param-list">
          {list.map((x, i) => {
            const used = isUsed && isUsed(x)
            return (
              <div className="wz-param-item" key={`${x.name}-${x.phase}-${i}`}>
                <div className="wz-param-top">
                  <code className="wz-param-name">{x.name}</code>
                  {x.needs_human && (
                    <span className="badge badge-warn">{t('Needs review', '需人工确认')}</span>
                  )}
                  {used && <span className="badge badge-ok">{t('Added', '已加入')}</span>}
                </div>
                <div className="wz-param-help">{x.reason}</div>
                {x.needs_human && !used && (
                  <button type="button" className="btn btn-sm" style={{ marginTop: 6 }}
                    onClick={() => onAdd && onAdd(x)}>
                    {t('Add as a parameter', '加入参数表')}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
