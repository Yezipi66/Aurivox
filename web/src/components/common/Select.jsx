// 原生 <select> 的替代组件：选项菜单渲染成页面内的普通 DOM，样式与层级由本应用掌控。
// 原生下拉的选项列表是操作系统级的置顶弹窗，会盖住页面内容，也会盖住浏览器自身的界面
// （例如浏览器侧边栏），而且不受页面样式控制。改成挂到 document.body 上的普通 <div>，
// 它属于页面内容，永远在浏览器界面之下，也不会被祖先的 overflow 裁掉。
// 接口与原生 <select> 一致：value / defaultValue、onChange（收到 { target: { value } }）、
// className、style、disabled、title，以及 <option> 子元素（映射、条件或内联写法都认）；
// 另加一个 placeholder，在没有选项匹配上时显示它。
// 调用点的业务逻辑不需要改。
//
// editable：值不限于选项，可以直接打字。外观与原下拉同一套（同样的框、同样的箭头、
//   同样的展开菜单），只是把按钮换成输入框，选项回到「候选清单」的角色。
//   菜单、定位与点外关闭与下拉共用；键盘也是同一份处理，按 editable 分叉。
//   分叉只涉及「输入框要自己留着」的键：字符、空格、Home/End。
//   展开时先显示全量并把当前值命中的那项置顶；只有展开后真的打了字才按字过滤。
//   输入框的当前值是要改的对象，不是搜索串，不能拿它过滤掉其它候选。

import {
  useState, useRef, useEffect, useCallback, useLayoutEffect,
  Children, isValidElement, Fragment,
} from 'react'
import { createPortal } from 'react-dom'

const norm = (v) => (v === undefined || v === null) ? '' : String(v)

// 取 <option> 子元素的纯文本，供输入前缀匹配用；数组与嵌套元素都递归展开。
function nodeText(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join('')
  if (isValidElement(node)) return nodeText(node.props?.children)
  return ''
}

// 把子元素摊平成选项描述。Children.forEach 已经摊平了数组（例如 .map 的结果），
// 也会丢掉 null / false（例如 cond && <option/> 的结果）；这里再递归处理 <Fragment>
// 与未知的包裹元素。
function collectOptions(children, out) {
  Children.forEach(children, (child) => {
    if (child == null || typeof child === 'boolean') return
    if (!isValidElement(child)) return
    if (child.type === Fragment) { collectOptions(child.props.children, out); return }
    if (child.type === 'option') {
      out.push({
        value: child.props.value,
        label: child.props.children,
        disabled: !!child.props.disabled,
        title: child.props.title,
      })
      return
    }
    if (child.props && child.props.children) collectOptions(child.props.children, out)
  })
}

export function Select({
  value, defaultValue, onChange,
  className = '', style, disabled = false, title, id, placeholder,
  editable = false, inputProps,
  children, ...rest
}) {
  const options = []
  collectOptions(children, options)

  const isControlled = value !== undefined
  const [internal, setInternal] = useState(
    defaultValue !== undefined ? defaultValue : (options[0] ? options[0].value : '')
  )
  const current = isControlled ? value : internal
  const curNorm = norm(current)

  // 本次打开之后有没有真的打过字。editable 的输入框值有两重身份：打开前它是「要改的
  //   当前值」，打开后打字它才成了「搜索串」。只用后者过滤：拿当前值过滤会把要改的那一项
  //   之外的候选全滤掉，人看不到其它可选入口，也分不清当前值对不对。
  const typedRef = useRef(false)
  // 打开即全量，并把当前命中的那一项排到最前：最匹配的就是当前值对应的候选，
  //   藏在中间要人逐行找。打字之后按字面顺序过滤，不再重排，否则每敲一个字顺序都在跳。
  const query = typedRef.current ? curNorm : ''
  const matchQuery = (o, n) => norm(o.value).toLowerCase().includes(n)
    || nodeText(o.label).toLowerCase().includes(n)
  const orderedOptions = (editable && !query) ? (() => {
    const at = options.findIndex((o) => norm(o.value) === curNorm)
    return at > 0 ? [options[at], ...options.slice(0, at), ...options.slice(at + 1)] : options
  })() : options
  const visibleOptions = (editable && query)
    ? orderedOptions.filter((o) => matchQuery(o, query.toLowerCase()))
    : orderedOptions

  const selectedIdx = options.findIndex((o) => norm(o.value) === curNorm)
  const selected = selectedIdx >= 0 ? options[selectedIdx] : null
  const displayLabel = selected ? selected.label : (placeholder ?? '')

  const [open, setOpen] = useState(false)
  const visSelectedIdx = visibleOptions.findIndex((o) => norm(o.value) === curNorm)
  const [hi, setHi] = useState(visSelectedIdx >= 0 ? visSelectedIdx : 0)
  const [pos, setPos] = useState(null)
  // 可编辑形态专用：有没有真的用方向键挪过高亮项。
  //   菜单展开着的时候打字不会跟着移动高亮：高亮还停在打开那一刻的位置
  //   （通常是当前选中项或第一项）。如果 Enter 不分青红皂白地提交 hi，
  //   打完字按回车选中的就是那个没动过的高亮项，不是刚打的字。
  //   这面旗子只在「真正按过方向键」时为真；打字、重新打开菜单都会把它放倒。
  const navigatedRef = useRef(false)

  const triggerRef = useRef(null)
  const inputRef = useRef(null)
  const menuRef = useRef(null)
  const typeahead = useRef({ str: '', t: 0 })

  // 收起菜单后焦点回到这个值上：下拉回到按钮，可编辑时回到输入框。
  const focusTrigger = () => {
    const el = inputRef.current || triggerRef.current
    if (el && typeof el.focus === 'function') el.focus()
  }

  const computePos = useCallback(() => {
    const el = triggerRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const vh = window.innerHeight
    const vw = window.innerWidth
    const spaceBelow = vh - r.bottom
    const spaceAbove = r.top
    const desired = 300
    let placement = 'down'
    let maxHeight = Math.min(desired, spaceBelow - 8)
    if (spaceBelow < 200 && spaceAbove > spaceBelow) {
      placement = 'up'
      maxHeight = Math.min(desired, spaceAbove - 8)
    }
    setPos({
      left: Math.round(r.left),
      top: placement === 'down' ? Math.round(r.bottom + 4) : undefined,
      bottom: placement === 'up' ? Math.round(vh - r.top + 4) : undefined,
      minWidth: Math.round(r.width),
      maxWidth: Math.max(Math.round(r.width), Math.round(vw - r.left - 8)),
      maxHeight: Math.max(120, Math.round(maxHeight)),
      placement,
    })
  }, [])

  const firstEnabled = () => {
    for (let i = 0; i < visibleOptions.length; i++) if (!visibleOptions[i].disabled) return i
    return 0
  }
  const lastEnabled = () => {
    for (let i = visibleOptions.length - 1; i >= 0; i--) if (!visibleOptions[i].disabled) return i
    return visibleOptions.length - 1
  }
  const nextEnabled = (from, dir) => {
    const n = visibleOptions.length
    if (n === 0) return -1
    let i = from
    for (let step = 0; step < n; step++) {
      i = (i + dir + n) % n
      if (!visibleOptions[i].disabled) return i
    }
    return from
  }

  const openMenu = useCallback(() => {
    if (disabled) return
    computePos()
    navigatedRef.current = false
    typedRef.current = false
    setHi(visSelectedIdx >= 0 ? visSelectedIdx : firstEnabled())
    setOpen(true)
  }, [disabled, computePos, visSelectedIdx]) // eslint-disable-line react-hooks/exhaustive-deps

  // 值往外走只有一个口：受控时由调用方持有，非受控时自己记一份。
  const emit = useCallback((next) => {
    const v = norm(next)
    if (!isControlled) setInternal(v)
    onChange && onChange({ target: { value: v } })
  }, [isControlled, onChange])

  const commit = useCallback((opt) => {
    if (!opt || opt.disabled) return
    emit(opt.value)
    setOpen(false)
    focusTrigger()
  }, [emit]) // eslint-disable-line react-hooks/exhaustive-deps

  // 绘制前先算好位置，菜单展开时也不会错位。
  useLayoutEffect(() => { if (open) computePos() }, [open, computePos])
  // 展开期间跟随滚动与窗口缩放重新定位；点击菜单与触发器之外的位置则关闭菜单。
  useEffect(() => {
    if (!open) return
    const reflow = () => computePos()
    const onDoc = (e) => {
      if (triggerRef.current && triggerRef.current.contains(e.target)) return
      if (menuRef.current && menuRef.current.contains(e.target)) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', onDoc, true)
    window.addEventListener('scroll', reflow, true)
    window.addEventListener('resize', reflow)
    return () => {
      document.removeEventListener('pointerdown', onDoc, true)
      window.removeEventListener('scroll', reflow, true)
      window.removeEventListener('resize', reflow)
    }
  }, [open, computePos])

  // 打字把候选过滤小了之后，高亮要跟着落回新清单里的第一条：旧的 hi 是按过滤前的
  //   下标记的，过滤之后这个下标可能落在一个完全不同的行上，甚至越界。
  //   真在用方向键挑选时不要插手（navigatedRef.current 为真），
  //   那是人在选，不是刚打完字；打字那一刻 navigatedRef 已经被 onChange 放倒。
  useEffect(() => {
    if (!open || !editable) return
    if (navigatedRef.current) return
    setHi(visSelectedIdx >= 0 ? visSelectedIdx : firstEnabled())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curNorm, open, editable])

  // 让高亮的那一项保持在可视区域内。
  useEffect(() => {
    if (!open || !menuRef.current) return
    const node = menuRef.current.querySelector(`[data-idx="${hi}"]`)
    if (node) node.scrollIntoView({ block: 'nearest' })
  }, [hi, open])

  const runTypeahead = (ch) => {
    const now = Date.now()
    const ta = typeahead.current
    ta.str = (now - ta.t < 600 ? ta.str : '') + ch.toLowerCase()
    ta.t = now
    const n = options.length
    for (let k = 1; k <= n; k++) {
      const i = (hi + k) % n
      const o = options[i]
      if (!o.disabled && nodeText(o.label).toLowerCase().startsWith(ta.str)) { setHi(i); return }
    }
  }

  // 一份键盘处理，两种触发形态共用。分叉只有三类，都是「输入框要自己留着」的键：
  //   字符、空格、Home/End。按钮形态拿它们走 typeahead 与首尾跳转，
  //   输入框形态要让它们落到正文与光标上，否则带空格的候选值根本选不出来。
  const onKeyDown = (e) => {
    if (disabled) return
    if (!open) {
      if (e.key === 'ArrowDown'
        || (!editable && (e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' '))) {
        e.preventDefault(); openMenu()
      }
      return
    }
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); navigatedRef.current = true; setHi((h) => nextEnabled(h, 1)); break
      case 'ArrowUp': e.preventDefault(); navigatedRef.current = true; setHi((h) => nextEnabled(h, -1)); break
      case 'Home':
        if (!editable) { e.preventDefault(); setHi(firstEnabled()) }
        break
      case 'End':
        if (!editable) { e.preventDefault(); setHi(lastEnabled()) }
        break
      case 'Enter':
        e.preventDefault()
        // 可编辑形态：没真按过方向键就不提交高亮项。输入框里打的字已经通过
        //   onChange 原样交给调用方了，回车在这里只是收起菜单、确认那份输入。
        //   方向键挪过的话，那才是人在候选里点名要选这一项，提交它。
        if (editable && !navigatedRef.current) { setOpen(false); focusTrigger(); break }
        commit(visibleOptions[hi])
        break
      case ' ':
        if (editable) break
        e.preventDefault(); commit(visibleOptions[hi]); break
      case 'Escape': e.preventDefault(); setOpen(false); focusTrigger(); break
      case 'Tab': setOpen(false); break
      default:
        if (!editable && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault(); runTypeahead(e.key)
        }
    }
  }

  const menu = (open && pos) ? createPortal(
    <div
      ref={menuRef}
      className="ui-select-menu"
      role="listbox"
      style={{
        position: 'fixed',
        left: pos.left,
        minWidth: pos.minWidth,
        maxWidth: pos.maxWidth,
        width: 'max-content',
        maxHeight: pos.maxHeight,
        ...(pos.placement === 'down' ? { top: pos.top } : { bottom: pos.bottom }),
      }}
    >
      {visibleOptions.map((o, i) => (
        <div
          key={i}
          data-idx={i}
          role="option"
          aria-selected={i === visSelectedIdx}
          aria-disabled={o.disabled || undefined}
          title={o.title}
          className={
            'ui-select-option'
            + (i === hi ? ' is-active' : '')
            + (i === visSelectedIdx ? ' is-selected' : '')
            + (o.disabled ? ' is-disabled' : '')
          }
          onMouseEnter={() => { if (!o.disabled) setHi(i) }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => commit(o)}
        >
          {o.label}
        </div>
      ))}
      {visibleOptions.length === 0 && (
        // 两种空是两件事：候选本来就是空的，与候选存在、只是打的字没有一条匹配。
        //   这个组件没有 t()（纯展示层，文案由调用方传），不能在这里新造一句英文
        //   文案。继续用同一个占位符：改打的字就有候选，空清单本身已经说明情况。
        <div className="ui-select-option is-disabled">—</div>
      )}
    </div>,
    document.body
  ) : null

  // 可打字的下拉：框与箭头照抄下拉那一套，只是把按钮换成输入框。
  //   两侧仍是同一个值：输入框里打什么就是什么，清单是它的候选，选中后回填。
  if (editable) {    return (
      <>
        <div
          {...rest}
          ref={triggerRef}
          id={id}
          title={title}
          className={`control ui-select ui-select-editable${open ? ' is-open' : ''} ${className}`.trim()}
          style={style}
        >
          <input
            {...(inputProps || {})}
            ref={inputRef}
            className="ui-select-input"
            value={curNorm}
            placeholder={placeholder}
            disabled={disabled}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-haspopup="listbox"
            onChange={(e) => {
              // 打字之后，上一次方向键挪的高亮就不作数了：接下来的 Enter 要确认
              // 刚打的字，不能提交一个已经与当前输入脱节的候选项。
              navigatedRef.current = false
              typedRef.current = true
              emit(e.target.value)
            }}
            onKeyDown={onKeyDown}
          />
          <button type="button" tabIndex={-1} disabled={disabled}
            className="ui-select-pick"
            aria-label={title || undefined}
            aria-expanded={open}
            onClick={() => (open ? setOpen(false) : openMenu())}>
            <span className="ui-select-arrow" aria-hidden="true">▾</span>
          </button>
        </div>
        {menu}
      </>
    )
  }

  return (
    <>
      <button
        {...rest}
        type="button"
        ref={triggerRef}
        id={id}
        title={title}
        disabled={disabled}
        className={`ui-select ${className}`.trim()}
        style={style}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKeyDown}
      >
        <span className="ui-select-value">{displayLabel}</span>
        <span className="ui-select-arrow" aria-hidden="true">▾</span>
      </button>
      {menu}
    </>
  )
}

export default Select
