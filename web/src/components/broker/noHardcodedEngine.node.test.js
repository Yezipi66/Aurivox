// Broker 页不许写死一台引擎：读源码的守卫。
// JSX 在这个仓库里跑不了单测（node --test 不经 vite，也没有 jsdom），所以只守源码里看得见的事：
// 引擎身份读配方自己记的 engine_id、模型位来自名片、参数摘要走 paramsSummaryOf、
// 权重按位名存取、文件过滤不写死扩展名。
// 守的是代码不是注释：这些名字写在注释里不算违规。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readDirSources, stripComments } from '../../__testsupport__/readDirSources.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
// 读本目录下全部源码：组件拆成多个文件后，只读 BrokerTab.jsx 会看不见拆出去的部分，守卫静默失效。
const SRC = readDirSources(import.meta.url, '.')

// 注释里可以提这些名字，守卫只查代码。
const CODE = stripComments(SRC)

test('⛔ REBIND_ENGINE 这个常量不许回来', () => {
  assert.ok(!/\bREBIND_ENGINE\b/.test(CODE),
    'REBIND_ENGINE 又回来了，这正是「这一页写死一台引擎」的证据。' +
    '引擎身份来自配方自己记的 engine_id，名片从已装引擎列表里取。')
})

test('⭐ 引擎身份读配方，模型位读名片，不在代码里写死', () => {
  // 配方带着 engine_id，所以身份是读出来的，不是从钉住的权重路径反查出来的：
  // 反查会把「这份文件属于谁」当成「这张配方要连哪台引擎」，两件事并不等价。
  assert.ok(CODE.includes('recipe.engine_id'), '引擎身份没有从 recipe.engine_id 读')
  assert.ok(CODE.includes('slotsOf'), '模型位没有走 slotsOf（名片的 weight_slots）')
  assert.ok(!/api\/recipes-models/.test(CODE),
    '还在按角色问后端要模型位。位是引擎的属性，不是角色的属性：' +
    '按角色取位会让同一台引擎在不同角色下画出不同的栏数。')
  assert.ok(CODE.includes('enginesInMeta') === false,
    '前端不该复制一份 enginesInMeta，那是后端的事实')
})

test('⭐ 位名只从名片来，不许写死 gpt/sovits，也不许再存一份位名 state', () => {
  // 位名与位数都由名片决定，前端不猜、不抄、不另存一份：
  // 另存一份就会与名片漂移，而漂移的表现是少画一栏，界面上没有任何一句话说明。
  assert.ok(!CODE.includes('slotNames'), '位名又被存进了一份 state，它会与名片漂移')
  assert.ok(!CODE.includes('slotNamesOf'), '还在从后端返回的对象里取位名')
  assert.ok(!/Object\.keys\([^)]*slots/.test(CODE), '还在按对象的键枚举位名')
  for (const re of [/slots\.(gpt|sovits)\b/, /slots\[['"](gpt|sovits)['"]\]/,
                    /['"](gpt|sovits)['"]\s*:/, /\bname\s*===\s*['"](gpt|sovits)['"]/]) {
    assert.ok(!re.test(CODE), `还在用写死的 gpt/sovits 位名：${re}`)
  }
})

test('⭐ 参数摘要走 paramsSummaryOf，不许手抄键名', () => {
  assert.ok(CODE.includes('paramsSummaryOf'), '参数摘要没有走 paramsSummaryOf')
  const HARDCODED_KEYS = ['top_k', 'temperature', 'speed', 'text_split_method', 'repetition_penalty']
  const found = HARDCODED_KEYS.filter(k => new RegExp(`\\b${k}\\b`).test(CODE))
  assert.deepEqual(found, [],
    '这些参数名又出现在 Broker 页面里了。它们属于某一台引擎的名片，' +
    '写在这里意味着换一台引擎时摘要显示的一串 undefined。')
})

test('⭐ 一位一栏：栏数由名片的位数决定，不是固定两栏', () => {
  // 固定两栏的渲染会把第三个位静默丢掉：用户钉不住它，也看不出少了一栏。
  // 名片只声明一位时就只有一栏，声明零位时一栏都没有（并说出原因）。
  assert.ok(/slots\.map/.test(CODE), '模型位没有按 slots.map 逐位渲染')
  assert.ok(!/slotNames\.length > 1/.test(CODE),
    '还在按「有没有第二个位」决定画不画第二栏，这是固定两栏的形状')
})

test('文件选择器的扩展名不写死成 GPT-SoVITS 的形状', () => {
  // 除 .ckpt/.pth 外至少要能选到 safetensors / onnx / bin，否则「浏览」看不到文件。
  assert.ok(/exts=\{\[?'\.safetensors'/.test(CODE) || CODE.includes('WEIGHT_EXTS'),
    '文件过滤还是写死的一两个扩展名')
  const hardExt = CODE.match(/exts=\{\[([^\]]*)\]\}/g) || []
  for (const h of hardExt) {
    assert.ok(!/\.ckpt['"]\s*,\s*'\.pt/.test(h) || h.includes('.safetensors'),
      `文件过滤又退回 .ckpt/.pt 两项了：${h}`)
  }
})

test('⭐ 列不出模型位时，界面说得出原因与恢复办法', () => {
  // 引擎身份缺失、引擎不在已装列表、名片没声明位，是三件不同的事，
  // 恢复办法也不同。一句都不说 ⇒ 用户看到的是一个空面板，与「没有模型」无从分辨。
  assert.ok(/recipe\.engine_id/.test(CODE), '引擎身份没有进代码，只写在注释里不算')
  assert.ok(/\{blocked && <div className="msg msg-warn">\{blocked\}<\/div>\}/.test(CODE),
    '列不出模型位时没有把那句原因画出来')
  assert.ok(/Generate page|生成页/.test(CODE),
    '配方没记引擎时没有告诉用户去哪里补上（生成页载入后重新保存）')
  // 光说一句不够：保存按钮还能按的话，按下去送的是一张空表，
  // 整表替换会把配方原来钉住的每一位都清掉，而界面上刚说过「列不出模型位」。
  assert.ok(/disabled=\{[^}]*blocked/.test(CODE),
    '列不出模型位时保存按钮没有被禁用，按下去会用一张空表覆盖配方钉住的权重')
  // 卡片是默认视图，面板要点开才看得见。存量配方多数没记 engine_id，
  // 卡片上一行都不画就是把权重信息整个抹掉，且没有任何一句话说明。
  assert.ok(/slots\.length === 0 &&/.test(CODE) && CODE.includes('Model slots cannot be listed'),
    '卡片在一位都列不出来时没有留一行说明')
})

test('⛔ 存量那两个权重字段不许再出现在这一页的代码里', () => {
  // 按位名存权重的配方再收到这两个字段就是 400：一张卡片上的保存动作会让整张配方存不进去。
  // 读旧数据的那一条回落在 web/src/lib/recipes.js 里，这一页只按位名读写。
  for (const f of ['gpt_ckpt', 'sovits_pth']) {
    assert.ok(!CODE.includes(f), `${f} 又出现在 Broker 页的代码里，按位存的配方会因此被后端拒绝`)
  }
})

test('⭐ 候选跨全部角色加底模，走 candidatesForSlot', () => {
  // 自己按角色筛一遍候选，就把「权重与参考音频解耦」这件事又收回去了：
  // 用户想给这一位挑另一个角色的权重时，下拉里根本没有那一份。
  assert.ok(CODE.includes('candidatesForSlot'), '候选没有走 candidatesForSlot')
})

test('⭐ 保存的权重走 recipeWeightFields，键是位名', () => {
  // 手拼 body 就会漏掉「整表替换」这条规矩：漏送 weights 键时后端沿用盘上那张表，
  // 用户把某一位清空的动作等于没做。
  assert.ok(CODE.includes('recipeWeightFields'), '保存的权重没有走 recipeWeightFields')
})