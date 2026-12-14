// 扫描到的参数列表与分组筛选。
import React from 'react'
import { useT } from '../../../web/src/lib/i18n'
import ParamPool from './ParamPool'
import ExcludedParams from './ExcludedParams'
import { groupLabel } from './groupLabel'
import Select from '../../../web/src/components/common/Select'

// 左栏：扫描到的参数。扫描按钮在中栏身份条上；引擎身份也跟着 Manifest 放在中栏顶部，
// 左栏只放外部输入。
//
// 扫描不覆盖已有内容：扫描到的参数进池子，池子只是可拖的源，往中栏落点拖才会改 Manifest；
// 已有 Manifest 的引擎扫完之后，里面原有的 call.args 保持原样。
//
// 视觉外壳用项目的 .section（.section-hdr + .section-body），不自造栏头。

/**
 * 左栏：分组选择 + 参数池。
 *
 * @param {Array} params 扫描到的参数（已收窄、已按分组过滤）
 * @param {object|null} selected 当前选中的参数
 * @param {Function} [used] 判一个参数是否已经拖进某个格
 * @param {Function} onSelect 选中参数回调
 * @param {Function} onDragStart 拖拽开始回调
 * @param {Array} groups 扫到的分组
 * @param {string} group 当前分组
 * @param {Function} onGroupChange 切分组回调
 * @param {{basis:string, outside:number, shown:number, total:number}} scope
 *   收窄依据与数量：basis 为 entry / dir / all，outside 是被收窄掉的数量
 * @param {boolean} listAll 当前是否列出全部参数
 * @param {Function} onListAll 切换是否列出全部参数
 * @param {boolean} busy 扫描中
 * @param {string|null} err 扫描错误
 * @param {Array} excluded 扫描发现但未进入参数池的条目
 * @param {Function} isExcludedUsed 判一个未采纳条目是否已加入参数表
 * @param {Function} onAddExcluded 把需要人工确认的条目加入参数表
 * @param {React.ReactNode} children 额外内容（收起按钮等）
 */
export default function EngineScanZone ({
  params, selected, used, onSelect, onDragStart,
  groups, group, onGroupChange, scope, listAll, onListAll, busy, err,
  excluded, isExcludedUsed, onAddExcluded, children,
}) {
  const { t } = useT()
  const narrowed = scope && scope.basis !== 'all' && scope.outside > 0

  return (
    <div className="section">
      <div className="section-hdr">
        <h2>{t('Scanned parameters', '扫描到的参数')}</h2>
        {children}
      </div>
      <div className="section-body">
        {/* 扫描按钮在中栏身份条上（和选引擎、读取、保存是同一串动作），
            这里只留分组切换与扫描结果。 */}
        {/* 分组是上游子命令名：命令行上要敲的就是这几个字，所以原名不能改写，
            只在括号里加一层中文注（`synth（合成语音）`）。表里没有的名字原样显示。 */}
        {groups && groups.length > 1 && (
          <div className="field">
            <label className="field-label"
              title={t('Grouping comes from the upstream sub-commands. The names are kept as they are in the code.',
                '分组来自上游的子命令，名字按代码里的原样保留。')}>
              {t('Group', '分组')}
            </label>
            <Select className="control" value={group}
              disabled={busy}
              onChange={(e) => onGroupChange && onGroupChange(e.target.value)}>
              <option value="">{t('— all groups —', '全部分组')}</option>
              {groups.map((g) => (
                <option key={g} value={g}>{groupLabel(g)}</option>
              ))}
            </Select>
            <div className="field-hint">
              {t('The name before the brackets is the sub-command as it is typed on the command line; the note in brackets is ours.',
                '括号前是命令行上要敲的子命令原名，括号里是平台加的中文注。')}
            </div>
          </div>
        )}

        {/* 收窄的依据要写在数量旁边，不能只悄悄少列：
            使用者看到池子里只有十几个参数时，得知道其余那些去哪了、怎么拿回来。 */}
        {narrowed && (
          <div className="field-hint" style={{ marginBottom: 8 }}>
            {listAll
              ? t(`Listing all ${scope.total} scanned parameters, ${scope.outside} of which are outside the inference entry.`,
                `已列出全部 ${scope.total} 个扫描到的参数，其中 ${scope.outside} 个不在推理入口内。`)
              : t(`Listing the ${scope.shown} parameters ${scope.basis === 'dir' ? 'under the inference entry directory' : 'of the inference entry file'}; ${scope.outside} others are outside it.`,
                `只列出${scope.basis === 'dir' ? '推理入口所在的目录内' : '推理入口文件内'}的 ${scope.shown} 个参数，另有 ${scope.outside} 个不在入口内。`)}
            <button type="button" className="btn btn-sm" style={{ marginLeft: 8 }}
              onClick={() => onListAll && onListAll(!listAll)}>
              {listAll ? t('List entry only', '只列入口') : t('List all', '列出全部')}
            </button>
          </div>
        )}

        {err && <div className="msg msg-danger">{err}</div>}

        <ParamPool params={params} selected={selected} used={used}
          onSelect={onSelect} onDragStart={onDragStart} />
        <ExcludedParams items={excluded} isUsed={isExcludedUsed} onAdd={onAddExcluded} />
      </div>
    </div>
  )
}
