'use strict'
// 第 1 步本地目录来源：没有仓库链接时也能按 install-state 的 prepare 判就绪并进入下一步。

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
  const file = path.join(EDITOR_DIR, 'PrepareLocal.jsx')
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
    if (/components\/common\/Select/.test(id)) {
      return (props) => React.createElement('select', {
        value: props.value, onChange: () => {},
      }, props.children)
    }
    if (/\.\/prepareState$/.test(id)) return stateMod.exports
    if (/AdapterFilePicker/.test(id)) return () => React.createElement('div', null, '适配器源码')
    throw new Error('PrepareLocal 的依赖不该被求值：' + id)
  }
  const mod = { exports: {} }
  // eslint-disable-next-line no-new-func
  new Function('exports', 'require', 'module', code)(mod.exports, stub, mod)
  return mod.exports.default
}

const PrepareLocal = loadComponent()
const render = (props) => server.renderToStaticMarkup(React.createElement(PrepareLocal, {
  state: {}, facts: {}, factsId: null, engineDirs: [], onChange: () => {}, onNext: () => {},
  onReload: () => {}, ...props,
}))

test('未选目录时给出选择提示，不显示下一步', () => {
  const html = render({})
  assert.match(html, /选择 engines\/ 下的目录/)
  assert.ok(!/下一步/.test(html))
})

test('目录有内容（facts.prepare=true）⇒ 显示就绪与下一步，不要求仓库链接', () => {
  const html = render({
    state: { id: 'edge-tts' },
    facts: { prepare: true },
    factsId: 'edge-tts',
    engineDirs: [{ id: 'edge-tts', manifestPresent: true }],
  })
  assert.match(html, /engines\/edge-tts\//)
  assert.match(html, /下一步/)
  assert.ok(!/不存在或为空/.test(html))
})

test('目录不存在或为空 ⇒ 显示提醒与重新检查，不显示下一步', () => {
  const html = render({
    state: { id: 'edge-tts' },
    facts: { prepare: false },
    factsId: 'edge-tts',
    engineDirs: [{ id: 'edge-tts', manifestPresent: false }],
  })
  assert.match(html, /不存在或为空/)
  assert.match(html, /重新检查/)
  assert.ok(!/下一步/.test(html))
})
