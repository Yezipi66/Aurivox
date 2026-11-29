const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const editor = path.join(__dirname, '..', 'editor')
async function loadKeys () {
  return import(pathToFileURL(path.join(editor, 'optionalKeys.js')).href)
}

test('参考音频不预填：没写就交给平台按 call.bind 推导', async () => {
  const keys = await loadKeys()
  assert.strictEqual(keys.prefillReferenceAudio, undefined, '预填函数已拆，不能再导出')
  const item = keys.OPTIONAL_KEYS.find((it) => it.path === 'capabilities.requires_reference_audio')
  assert.ok(item, '可选项里仍要有这一格，人可以显式改')
  assert.ok(!/^(yes|是)$/.test(item.fallbackEn) && !/^(yes|是)$/.test(item.fallbackZh), '缺省说法不能再是「是」')

  const src = fs.readFileSync(path.join(editor, 'OptionalConfig.jsx'), 'utf8')
  assert.ok(!src.includes('prefillReferenceAudio'), '组件不能再替人写 true')
  assert.ok(!/requires_reference_audio['"]?\s*[,)]\s*true/.test(src), '组件不能再替人写 true')
  assert.ok(!/referenceAudioState|当前算作|按名片推导/.test(src), '旧说法不能与新规则并存')
})

test('界面里的常量默认与平台 DEFAULTS 一致，不各写一份', async () => {
  const { PLATFORM_DEFAULTS } = await loadKeys()
  const { DEFAULTS } = require(path.join(__dirname, '..', '..', '..', 'lib', 'engines', 'profile.js'))
  for (const key of Object.keys(PLATFORM_DEFAULTS)) {
    assert.ok(key in DEFAULTS, `平台没有这个默认值：${key}`)
    assert.strictEqual(PLATFORM_DEFAULTS[key], DEFAULTS[key], `默认值对不上：${key}`)
  }
})
