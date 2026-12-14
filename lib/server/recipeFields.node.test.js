'use strict'

//  recipeFields：按位名钉的权重与那两个存量字段走同一套模型权限
//
//  这一层是配方保存路上唯一改写托管路径的地方。要守的是两件事：
//  每一位都真的被分类（漏掉一位就是把客户端给的裸路径原样落盘），
//  以及模型权限与音频权限互不代签（模型放行不许顺带放行参考音频）。
//
//  资产根与项目根都用临时目录，且必须在 require 之前设好：lib/paths 在加载时
//  就把这两个根定下来了，加载之后改环境变量对已被测模块没有任何作用。

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const APP = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-recipefields-app-'))
const ASSETS = path.join(APP, 'assets')
const OUTSIDE = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-recipefields-out-'))
fs.mkdirSync(ASSETS, { recursive: true })
process.env.AURIVOX_APP_DIR = APP
process.env.ASSETS_ROOT = ASSETS

const { classifyRecipeManagedFields } = require('./recipeFields')

const fwd = (p) => String(p).replace(/\\/g, '/')

// 资产内的真实文件：分类成 { base:'asset' } 的那一支要求路径真的落在资产根下。
function assetFile (rel) {
  const p = path.join(ASSETS, rel)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, Buffer.alloc(8))
  return p
}
// 资产外的真实文件：只有显式放行模型权限才收。
function outsideFile (name) {
  const p = path.join(OUTSIDE, name)
  fs.writeFileSync(p, Buffer.alloc(8))
  return p
}

const ACOUSTIC = assetFile('alice/models/acoustic.ckpt')
const VOCODER = assetFile('alice/models/vocoder.pth')
assetFile('alice/models/codec.bin')
const FAR_MODEL = outsideFile('far.ckpt')
const FAR_AUDIO = outsideFile('far.wav')

const v3 = (body, over = {}) => classifyRecipeManagedFields(body, Object.assign({
  targetV3: true, allowExternalModels: false, allowExternalAudio: false, role: 'alice',
}, over))

test('⭐ v3 分支：weights 每一位都按模型权限分类成 { base: asset, path }', () => {
  const body = { weights: { acoustic: ACOUSTIC, vocoder: VOCODER, codec: 'alice/models/codec.bin' } }
  const r = v3(body)
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(body.weights, {
    acoustic: { base: 'asset', path: 'alice/models/acoustic.ckpt' },
    vocoder: { base: 'asset', path: 'alice/models/vocoder.pth' },
    codec: { base: 'asset', path: 'alice/models/codec.bin' },
  })
})

test('⛔ v3 分支：资产外的绝对路径没有 allowExternalModels 时被拒，field 指向那一位', () => {
  const body = { weights: { acoustic: ACOUSTIC, codec: FAR_MODEL } }
  const r = v3(body)
  assert.equal(r.ok, false)
  assert.equal(r.code, 'external')
  assert.equal(r.field, 'weights.codec')
  assert.match(r.error, /^weights\.codec: /)
  // 音频权限不能代签模型位：只放行音频时这一位照样被拒。
  const audioOnly = v3({ weights: { codec: FAR_MODEL } }, { allowExternalAudio: true })
  assert.equal(audioOnly.ok, false)
  assert.equal(audioOnly.code, 'external')
  assert.equal(audioOnly.field, 'weights.codec')
})

test('v3 分支：给了 allowExternalModels ⇒ 同一位放行成 { base: external, path }', () => {
  const body = { weights: { acoustic: ACOUSTIC, codec: FAR_MODEL } }
  const r = v3(body, { allowExternalModels: true })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(body.weights.acoustic, { base: 'asset', path: 'alice/models/acoustic.ckpt' })
  assert.deepEqual(body.weights.codec, { base: 'external', path: fwd(FAR_MODEL) })
})

test('⭐ 模型权限不放行音频：reference_audio 指向资产外时，allowExternalModels 也救不了它', () => {
  // 同一组权限下，资产外的模型位放行、资产外的参考音频被拒：两个权限各管各的。
  const models = v3({ weights: { codec: FAR_MODEL } }, { allowExternalModels: true })
  assert.equal(models.ok, true, models.error)
  const body = { reference_audio: FAR_AUDIO, weights: { codec: FAR_MODEL } }
  const r = v3(body, { allowExternalModels: true })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'external')
  assert.equal(r.field, 'reference_audio')
})

test('非 v3 分支（targetV3:false）：weights 走 normalizeModelPath 的字符串语义，不被改成对象', () => {
  const body = { weights: { acoustic: 'alice/models/acoustic.ckpt', vocoder: ACOUSTIC, codec: FAR_MODEL } }
  const r = classifyRecipeManagedFields(body, { targetV3: false, allowExternalModels: true })
  assert.equal(r.ok, true, r.error)
  assert.equal(body.weights.acoustic, 'alice/models/acoustic.ckpt')
  // 项目内的绝对路径换成项目相对字符串（带 assets/ 前缀，与存量字段同口径）
  assert.equal(body.weights.vocoder, 'assets/alice/models/acoustic.ckpt')
  assert.equal(body.weights.codec, fwd(FAR_MODEL))
  for (const v of Object.values(body.weights)) assert.equal(typeof v, 'string')
  // 不放行时同样是 external，field 指向那一位
  const bad = classifyRecipeManagedFields({ weights: { codec: FAR_MODEL } }, { targetV3: false })
  assert.equal(bad.ok, false)
  assert.equal(bad.code, 'external')
  assert.equal(bad.field, 'weights.codec')
})

test('空值的位跳过，不报错（两个分支都一样）', () => {
  const body = { weights: { acoustic: '', vocoder: null, codec: 'alice/models/codec.bin' } }
  assert.equal(v3(body).ok, true)
  assert.equal(body.weights.acoustic, '')
  assert.equal(body.weights.vocoder, null)
  assert.deepEqual(body.weights.codec, { base: 'asset', path: 'alice/models/codec.bin' })
  const legacy = { weights: { acoustic: '', vocoder: null, codec: 'alice/models/codec.bin' } }
  assert.equal(classifyRecipeManagedFields(legacy, { targetV3: false }).ok, true)
  assert.deepEqual(legacy.weights, { acoustic: '', vocoder: null, codec: 'alice/models/codec.bin' })
})

test('那两个存量字段的分类行为一个字没变', () => {
  const body = { gpt_ckpt: ACOUSTIC, sovits_pth: 'alice/models/vocoder.pth' }
  assert.equal(v3(body).ok, true)
  assert.deepEqual(body.gpt_ckpt, { base: 'asset', path: 'alice/models/acoustic.ckpt' })
  assert.deepEqual(body.sovits_pth, { base: 'asset', path: 'alice/models/vocoder.pth' })

  const legacy = { gpt_ckpt: ACOUSTIC, sovits_pth: 'alice/models/vocoder.pth' }
  assert.equal(classifyRecipeManagedFields(legacy, { targetV3: false }).ok, true)
  assert.equal(legacy.gpt_ckpt, 'assets/alice/models/acoustic.ckpt')
  assert.equal(legacy.sovits_pth, 'alice/models/vocoder.pth')

  const bad = v3({ gpt_ckpt: FAR_MODEL })
  assert.equal(bad.ok, false)
  assert.equal(bad.code, 'external')
  assert.equal(bad.field, 'gpt_ckpt')
})