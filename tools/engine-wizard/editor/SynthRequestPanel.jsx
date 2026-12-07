// 第 5 步的合成请求面板：复用 9886 生成页的同一套参数控件（ParamField / TIERS / 语言选项表），
// 让 A 级校验与真实合成发同一份参数，而不是只发文本与参考音频。
//
// 字段来源有两层，顺序不能反：
//   1) profile.param_schema 是 9886 上真正会显示的参数表（名片写了 parameters[] 才有）；
//   2) profile.defaults 是名片声明了参数却没有 schema 时，按默认值列出可改的格子。
// 第二层只在名片缺 schema 时出现，并明确标注「9886 上不显示参数面板」：
//   否则会让人以为生成页上能调这些值，而那正是这张名片待补的地方。
import React from 'react'
import { useT } from '../../../web/src/lib/i18n'
import { ParamField } from '../../../web/src/components/common/ParamField'
import { isFieldVisible, coerceParamValue } from '../../../web/src/lib/engines'
import { TARGET_LANG_OPTIONS } from '../../../web/src/lib/langOptions'
import { buildFields } from './requestFields'

export default function SynthRequestPanel ({
  profile, values, onChange,
}) {
  const { t, lang } = useT()
  const [open, setOpen] = React.useState(true)
  const [tier, setTier] = React.useState('common')
  const built = React.useMemo(() => buildFields(profile), [profile])
  const visible = built.fields.filter((f) => (f.tier === 'common' ? 'common' : 'advanced') === tier)
    .filter((f) => isFieldVisible(f, values || {}))

  if (!built.fields.length) {
    return (
      <div className="field-hint" style={{ marginTop: 6 }}>
        {t('This manifest declares no engine parameters, so there is nothing to send beyond the text and the reference audio.',
          '这张名片没有声明引擎参数，除文本与参考音频外没有可发送的项。')}
      </div>
    )
  }

  const setParam = (name, raw) => {
    const field = built.fields.find((f) => f.name === name)
    onChange({ ...(values || {}), [name]: coerceParamValue(field, raw) })
  }

  return (
    <div style={{ marginTop: 10 }}>
      <div className="wz-subhead" role="button" tabIndex={0}
        title={t('These values are sent with the synthesis request and are also what tier A runs.',
          '这些值随合成请求一起发出，也是 A 级校验实际使用的参数。')}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((v) => !v) }
        }}
        style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        {t('Synthesis parameters', '合成参数')}
        <span className="badge">{built.fields.length}</span>
        <span className="field-hint" style={{ marginLeft: 'auto' }}>
          {open ? t('click to collapse', '点击收起') : t('click to expand', '点击展开')}
        </span>
      </div>

      {open && (
        <div style={{ marginTop: 6 }}>
          {/* 名片缺 parameters[]：9886 上不会有参数面板。这句话必须露出来，
              否则第 5 步看起来「能调」，生成页却调不了。 */}
          {built.schemaMissing && (
            <div className="msg msg-warn" style={{ marginBottom: 6 }}>
              {t('This manifest declares defaults but no parameters[]. The generation page on 9886 will show no parameter panel for this engine; the fields below come from defaults and apply to this verification run only.',
                '这张名片声明了默认值，但没有声明 parameters[]。9886 生成页不会为这台引擎显示参数面板；下列格子由默认值展开，仅用于本次校验。')}
            </div>
          )}

          <div style={{ display: 'flex', gap: 'var(--sp-4)', marginBottom: 6 }}>
            {['common', 'advanced'].map((k) => (
              <button key={k} type="button" className="btn btn-sm"
                onClick={() => setTier(k)}
                style={{
                  background: tier === k ? 'var(--accent)' : 'var(--surface)',
                  color: tier === k ? '#fff' : 'var(--muted)',
                  textTransform: 'capitalize',
                }}>
                {k === 'common' ? t('Common', '常用') : t('Advanced', '高级')}
              </button>
            ))}
          </div>

          <div className="form-grid">
            {visible.map((f) => (
              <ParamField key={f.name} field={f} values={values || {}}
                onChange={setParam} lang={lang} options={[]} t={t} />
            ))}
          </div>

          {!visible.length && (
            <div className="field-hint">
              {t('No parameters in this tier.', '这一档没有参数。')}
            </div>
          )}

          <div className="field-hint" style={{ marginTop: 6 }}>
            {t('Only the keys declared by this manifest are sent; an empty value means the key is omitted.',
              '只发送名片声明的键；留空表示不发送该键。')}
          </div>
        </div>
      )}
    </div>
  )
}
