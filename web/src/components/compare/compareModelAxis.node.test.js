// 对比页的模型轴必须按名片的位长，不按第一台引擎的两个字段。#134 的守卫。
//
// 这一页的 JSX 在本仓库里跑不了渲染测试（node --test 不经 vite，也没有 jsdom），
// 所以这里守三件只有源码里才看得见的事：
//   1) 请求体按名片的位声明发（body[slot.param]），不写死 gpt_model / sovits_model；
//   2) 组合按全部位做笛卡尔积，不是取前两位；
//   3) 行模型的数据读写走 weights 表，不再出现 rowModel.gptCheckpoint / rowModel.sovitsModel。
//       存量行数据的「读时投影」是唯一例外，写在 rowModelOf 里，这里按函数名放行。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readDirSources, stripComments } from '../../__testsupport__/readDirSources.mjs'

const SRC = readDirSources(import.meta.url, '.')
const CODE = stripComments(SRC)

test('⛔ 模型轴：请求体不许写死 gpt_model / sovits_model', () => {
  for (const name of ['gpt_model', 'sovits_model']) {
    const re = new RegExp(`body\\.${name}\\b`)
    assert.ok(!re.test(CODE), `请求体里又出现写死的 ${name}：应当按名片的位参数名发`)
  }
})

test('⭐ 模型轴：请求体按名片的位声明逐个发（body[slot.param]）', () => {
  assert.match(CODE, /for \(const slot of cmpSlots\)/,
    '没有按位循环，权重仍写死在代码里')
  assert.match(CODE, /body\[slot\.param\]\s*=/,
    '没有按 slot.param 发权重：换一台引擎参数名就不对了')
})

test('⭐ 模型轴：组合按全部位展开，不取前两位', () => {
  assert.match(CODE, /flatMap\(/,
    '组合不是笛卡尔积：三位引擎的第三位会被静默丢掉')
  assert.match(CODE, /slots\.map\(name => modelsFromMeta\(/,
    '没有按名片声明的全部位取候选')
})

test('⛔ 模型轴：行模型不许再读写 rowModel.gptCheckpoint / rowModel.sovitsModel', () => {
  for (const name of ['gptCheckpoint', 'sovitsModel']) {
    const re = new RegExp(`rowModel\\.${name}\\b`)
    assert.ok(!re.test(CODE), `CompareRow 仍在直接读写 rowModel.${name}：数据应走 weights 表`)
  }
})

test('⭐ 模型区按名片的位逐个画下拉，不是固定两个', () => {
  assert.match(CODE, /cmpSlots\.map\(slot\s*=>/,
    '模型区没有按位循环渲染：三位引擎的第三位画不出来')
  assert.match(CODE, /slotLabel\(slot\)/,
    '位标签没有取名片的 label：换一台引擎栏标题就不对')
})

test('⛔ 位归属不许再读写 rowModel.gptVoiceId / rowModel.sovitsVoiceId', () => {
  for (const name of ['gptVoiceId', 'sovitsVoiceId']) {
    const re = new RegExp(`rowModel\\.${name}\\b`)
    assert.ok(!re.test(CODE), `仍在直接读写 rowModel.${name}：位归属应走 slotVoice 表`)
  }
})
