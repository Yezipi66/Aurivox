// 第 1 步的本地目录来源：直接使用 engines/<id>/ 里已有的适配器与依赖清单，
// 不克隆上游仓库。目录内容是否就绪由 install-state 的 prepare 判。
import React from 'react'
import { useT } from '../../../web/src/lib/i18n'
import Select from '../../../web/src/components/common/Select'
import { localDirState } from './prepareState'
import AdapterFilePicker from './AdapterFilePicker'

export default function PrepareLocal ({ state, facts, factsId, engineDirs, onChange, onNext, onReload, onDone }) {
  const { t } = useT()
  const id = (state && state.id) || ''
  const dirs = (engineDirs || []).filter((d) => d.id && !d.id.startsWith('_'))
  const status = localDirState({ facts, factsId, id })
  const pick = (value) => onChange({ id: value, url: '', repoUrl: '', cloneUrl: '' })

  return (
    <div className="wz-stack">
      <div className="field">
        <label className="field-label" htmlFor="wz-local-engine-id">
          {t('Engine directory', '引擎目录')}
        </label>
        <Select className="control" value={id} inputProps={{ id: 'wz-local-engine-id' }}
          onChange={(e) => pick(e.target.value)}>
          <option value="">{t('— pick a directory under engines/ —', '选择 engines/ 下的目录')}</option>
          {dirs.map((d) => (
            <option key={d.id} value={d.id}>
              {d.id}{d.manifestPresent ? '' : `（${t('no manifest yet', '尚无名片')}）`}
            </option>
          ))}
        </Select>
      </div>

      <p className="field-hint" style={{ margin: 0 }}>
        {t('For an engine with no upstream repository: place the local adapter (for example shim.py) and its requirements.txt under engines/<id>/ first. The platform uses that directory as it is and does not clone anything.',
          '适用于没有上游仓库的引擎：请先将本地适配器（例如 shim.py）与依赖清单 requirements.txt 放入 engines/<id>/。平台直接使用该目录中已有的文件，不执行克隆。')}
      </p>

      {id && (
        <AdapterFilePicker id={id} onDone={onDone || onReload} onChanged={onChange} />
      )}

      {status === 'no-id' && (
        <div className="msg msg-info">
          {t('Pick an engine directory under engines/, or create engines/<id>/ with the adapter files first.',
            '请选择 engines/ 下的引擎目录；若尚未创建，请先在 engines/<id>/ 放入适配器文件。')}
        </div>
      )}

      {status === 'checking' && (
        <div className="msg msg-info">{t('Checking the directory…', '正在检查目录…')}</div>
      )}

      {status === 'ready' && (
        <>
          <div className="msg msg-info">
            {t('Using the existing files in engines/' + id + '/. Nothing is downloaded or deleted.',
              '将使用 engines/' + id + '/ 中已有的内容。不下载，也不删除任何文件。')}
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn btn-primary btn-sm" type="button" onClick={onNext}>
              {t('Next', '下一步')}
            </button>
          </div>
        </>
      )}

      {status === 'not-ready' && (
        <>
          <div className="msg msg-warn">
            {t('engines/' + id + '/ does not exist or is empty. Put the adapter files and requirements.txt there, then check again.',
              'engines/' + id + '/ 不存在或为空。请将适配器文件与 requirements.txt 放入该目录，然后重新检查。')}
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn btn-sm" type="button" onClick={onReload}>
              {t('Check again', '重新检查')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
