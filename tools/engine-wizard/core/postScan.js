'use strict'

// 从引擎目录里的上游安装脚本（install.sh / install.ps1）扫出解压与建目录动作，
// 给第 3 步的「下载后处理」编辑区做预填建议。扫描只提建议，名片里的声明才是
// 事实源：手填的权威，预填只是省事。
// 识别的写法按上游安装脚本的常见用法整理：
//   sh: unzip [opts] <archive> -d <dest>；tar -x?z? <archive> -C <dest>；mkdir -p <dirs>
//   ps1: Expand-Archive [-Path] <archive> [-DestinationPath] <dest>；
//        Invoke-Unzip "<archive>" "<dest>"；New-Item -ItemType Directory ... -Path <dirs>
// 带变量（$var）、盘符、绝对路径、.. 段的参数一律跳过，不进建议。

const fs = require('node:fs')
const path = require('node:path')

// 名片 schema 认的压缩扩展名，与 lib/engines/profile/models.js 的 MODELS_POST_EXTRACT_EXTS 同口径。
const ARCHIVE_RE = /\.(zip|tar\.gz|tgz|tar)$/i

function cleanToken (s) {
  return String(s || '').replace(/^["']|["']$/g, '').trim()
}

// 建议里只收引擎目录内的相对路径：带 $ 变量、盘符、绝对路径、.. 段的不要。
function safeSuggestionPath (value) {
  const raw = cleanToken(value).replace(/\\/g, '/')
  if (!raw || /\$/.test(raw) || /^[A-Za-z]:/.test(raw) || raw.startsWith('/')) return null
  // 命令替换或表达式形态的 token（如现场取 python 前缀、反引号、分号）不是字面路径，一律跳过。
  if (/[()`;]/.test(raw)) return null
  const parts = raw.split('/').filter((p) => p && p !== '.')
  if (parts.some((p) => p === '..')) return null
  return parts.join('/')
}

function shDestOf (tokens, flag) {
  const i = tokens.indexOf(flag)
  return i >= 0 ? cleanToken(tokens[i + 1]) : '.'
}

// 逐行扫一个脚本文本，抽出解压对与建目录。
function scanLines (text, out) {
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim()
    if (t.startsWith('#')) continue
    const tokens = t.split(/\s+/)
    if (tokens[0] === 'unzip') {
      const archive = tokens.slice(1).find((s) => ARCHIVE_RE.test(cleanToken(s)))
      const to = safeSuggestionPath(shDestOf(tokens, '-d'))
      const from = safeSuggestionPath(archive)
      if (from && to !== null && !out.extract.some((e) => e.archive === from && e.to === to)) {
        out.extract.push({ archive: from, to })
      }
    } else if (tokens[0] === 'tar' && ARCHIVE_RE.test(tokens.find((s) => ARCHIVE_RE.test(cleanToken(s))) || '')) {
      const archive = cleanToken(tokens.find((s) => ARCHIVE_RE.test(cleanToken(s))))
      const to = safeSuggestionPath(shDestOf(tokens, '-C'))
      const from = safeSuggestionPath(archive)
      if (from && to !== null && !out.extract.some((e) => e.archive === from && e.to === to)) {
        out.extract.push({ archive: from, to })
      }
    } else if (tokens[0] === 'mkdir') {
      for (const s of tokens.slice(1)) {
        if (s.startsWith('-')) continue
        const dir = safeSuggestionPath(s)
        if (dir && !out.mkdir.includes(dir)) out.mkdir.push(dir)
      }
    } else if (tokens[0] === 'Expand-Archive' || tokens[0] === 'Invoke-Unzip') {
      // PowerShell：先认 -Path / -DestinationPath 标志对，再认位置参数（Invoke-Unzip 只有两个引号参数）。
      let from = null
      let to = null
      const pi = tokens.indexOf('-Path')
      const di = tokens.findIndex((s) => s === '-DestinationPath' || s === '-Destination')
      if (pi >= 0) from = tokens[pi + 1]
      if (di >= 0) to = tokens[di + 1]
      if (from === null && di < 0 && tokens[0] === 'Invoke-Unzip') {
        from = tokens[1]
        to = tokens[2]
      } else if (from === null) {
        const pos = tokens.slice(1).filter((s) => !s.startsWith('-'))
        from = pos[0]
        if (to === null) to = pos[1]
      }
      const f = safeSuggestionPath(from)
      const d = safeSuggestionPath(to)
      if (f && ARCHIVE_RE.test(f) && d !== null &&
          !out.extract.some((e) => e.archive === f && e.to === d)) {
        out.extract.push({ archive: f, to: d })
      }
    } else if (tokens[0] === 'New-Item') {
      const di = tokens.indexOf('-Path')
      if (di < 0) continue
      for (const s of tokens.slice(di + 1)) {
        if (s.startsWith('-') || /^[|>;]$/.test(s)) break
        const dir = safeSuggestionPath(s)
        if (dir && !out.mkdir.includes(dir)) out.mkdir.push(dir)
      }
    }
  }
}

// 扫引擎目录的上游安装脚本，返回 { extract: [{archive, to}], mkdir: [相对路径] }。
// 脚本不存在或不可读时返回空结果，不抛错：建议缺失不是故障。
function scanDeclaredPostActions (dir) {
  const out = { extract: [], mkdir: [] }
  for (const name of ['install.sh', 'install.ps1']) {
    let text = ''
    try {
      text = fs.readFileSync(path.join(dir, name), 'utf8')
    } catch (e) {
      continue
    }
    scanLines(text, out)
  }
  return out
}

module.exports = { scanDeclaredPostActions }
