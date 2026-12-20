// 第 1 步收纳引擎侧适配器源码：文件写入 engines/<id>/，随引擎目录搬运。
// 这里只收源码，不推断模块名、类名或调用参数；那些声明留在第 4 步。
import React from 'react'
import { useT } from '../../../web/src/lib/i18n'
import { postJson } from './postJson'

export default function AdapterFilePicker ({ id, onDone, onChanged }) {
  const { t } = useT()
  const [file, setFile] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  const [result, setResult] = React.useState(null)

  const store = async () => {
    if (!file) {
      setResult({ ok: false, errorZh: '请先选择适配器源码文件。' })
      return
    }
    setBusy(true)
    setResult(null)
    try {
      const content = await file.text()
      const j = await postJson('/wizard/adapter-source', {
        id, fileName: file.name, content, execute: true,
      })
      setResult(j)
      if (j.ok) {
        if (onChanged) onChanged({ adapterFile: j.fileName })
        if (onDone) onDone(id)
      }
    } finally { setBusy(false) }
  }

  return (
    <div className="wz-stack">
      <div className="field">
        <label className="field-label" htmlFor="wz-adapter-file">
          {t('Adapter source', '适配器源码')}
        </label>
        <input id="wz-adapter-file" className="control" type="file" accept=".py"
          onChange={(e) => { setFile(e.target.files && e.target.files[0]); setResult(null) }} />
      </div>

      <p className="field-hint" style={{ margin: 0 }}>
        {t('The selected Python file is stored in the engine directory. The module and call shape are declared in step 4.',
          '所选 Python 文件将保存到引擎目录。模块名与调用形态在第 4 步声明。')}
      </p>

      {result && !result.ok && (
        <div className="msg msg-danger">{result.errorZh || result.error}</div>
      )}

      {result && result.ok && (
        <div className="msg msg-info">
          {t('Adapter source stored at ', '适配器源码已保存：')}
          <code>{result.path}</code>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button className="btn btn-sm" type="button"
          disabled={!id || !file || busy}
          onClick={store}>
          {busy
            ? t('Storing…', '正在写入…')
            : t('Store adapter source', '写入适配器源码')}
        </button>
      </div>
    </div>
  )
}
