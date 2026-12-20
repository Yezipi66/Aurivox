'use strict'
// 适配器源码收纳入口：只有选定引擎目录后才允许写入，文件输入限定 Python 源码。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const { resolveFromRoot, esbuild } = require('../../../lib/testDeps.js')

const EDITOR_DIR = path.join(__dirname, '..', 'editor')
const React = require(resolveFromRoot('react'))
const server = require(resolveFromRoot('react-dom/server'))
const JSX_RUNTIME = require(resolveFromRoot('react/jsx-runtime'))

function loadComponent () {
  const file = path.join(EDITOR_DIR, 'AdapterFilePicker.jsx')
  const code = esbuild().transformSync(fs.readFileSync(file, 'utf8'),
    { loader: 'jsx', format: 'cjs', target: 'node18', jsx: 'automatic' }).code
  const stub = (id) => {
    if (id === 'react') return React
    if (id === 'react/jsx-runtime') return JSX_RUNTIME
    if (/i18n/.test(id)) return { useT: () => ({ t: (en, zh) => zh || en }) }
    if (/\.\/postJson$/.test(id)) return { postJson: async () => ({ ok: true }) }
    throw new Error('AdapterFilePicker 的依赖不该被求值：' + id)
  }
  const mod = { exports: {} }
  // eslint-disable-next-line no-new-func
  new Function('exports', 'require', 'module', code)(mod.exports, stub, mod)
  return mod.exports.default
}

const AdapterFilePicker = loadComponent()
const render = (props) => server.renderToStaticMarkup(React.createElement(AdapterFilePicker, {
  id: '', onDone: () => {}, onChanged: () => {}, ...props,
}))

test('未选定引擎目录时写入按钮禁用', () => {
  const html = render({})
  assert.match(html, /适配器源码/)
  assert.match(html, /accept="\.py"/)
  assert.match(html, /disabled=""/)
})

test('选定引擎目录后给出写入按钮，但未选文件时仍禁用', () => {
  const html = render({ id: 'local-tts' })
  assert.match(html, /写入适配器源码/)
  assert.match(html, /disabled=""/)
})
