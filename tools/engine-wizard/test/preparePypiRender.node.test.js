'use strict'
// 第 1 步 PyPI-only 来源：未准备时给入口，已就绪时只给下一步。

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
  const file = path.join(EDITOR_DIR, 'PreparePypi.jsx')
  const code = esbuild().transformSync(fs.readFileSync(file, 'utf8'),
    { loader: 'jsx', format: 'cjs', target: 'node18', jsx: 'automatic' }).code
  const stateCode = esbuild().transformSync(
    fs.readFileSync(path.join(EDITOR_DIR, 'prepareState.js'), 'utf8'),
    { loader: 'js', format: 'cjs', target: 'node18' }).code
  const stateMod = { exports: {} }
  // eslint-disable-next-line no-new-func
  new Function('exports', 'require', 'module', stateCode)(stateMod.exports, () => {
    throw new Error('prepareState.js 不该有依赖')
  }, stateMod)
  const stub = (id) => {
    if (id === 'react') return React
    if (id === 'react/jsx-runtime') return JSX_RUNTIME
    if (/i18n/.test(id)) return { useT: () => ({ t: (en, zh) => zh || en }) }
    if (/\.\/prepareState$/.test(id)) return stateMod.exports
    if (/\.\/postJson$/.test(id)) return { postJson: async () => ({ ok: true }) }
    if (/AdapterFilePicker/.test(id)) return () => React.createElement('div', null, '适配器源码')
    throw new Error('PreparePypi 的依赖不该被求值：' + id)
  }
  const mod = { exports: {} }
  // eslint-disable-next-line no-new-func
  new Function('exports', 'require', 'module', code)(mod.exports, stub, mod)
  return mod.exports.default
}

const PreparePypi = loadComponent()
const render = (props) => server.renderToStaticMarkup(React.createElement(PreparePypi, {
  state: {}, facts: {}, factsId: null, onChange: () => {}, onDone: () => {},
  onNext: () => {}, onReload: () => {}, ...props,
}))

test('未准备时显示依赖声明、目录名与准备入口', () => {
  const html = render({ state: { pypiSpec: 'edge-tts==6.1.19' } })
  assert.match(html, /PyPI 依赖声明/)
  assert.match(html, /edge-tts==6\.1\.19/)
  assert.match(html, /准备依赖清单/)
  assert.ok(!/下一步/.test(html))
})

test('目录就绪后只给下一步，不再显示准备入口', () => {
  const html = render({
    state: { id: 'edge-tts', pypiSpec: 'edge-tts==6.1.19' },
    facts: { prepare: true },
    factsId: 'edge-tts',
  })
  assert.match(html, /下一步/)
  assert.ok(!/准备依赖清单/.test(html))
})
