// tools/deploy/bootstrap.js 的部署纪律守卫。两条纪律各有一条判据：
//  1. 绝不调 npm.cmd。它按 PATH 推断 npm 在哪，机器上装过全局 Node 就会跳到全局那份，
//     版本不一致，报 ERR_REQUIRE_ESM 而错误里不提这件事（升 Node 修不了）：
//     解法是直接 `node node_modules/npm/bin/npm-cli.js`。
//  2. 依赖安装失败时不退回带解析器重试。那份 requirements 是给 --no-deps 用的冻结快照，
//     带解析器重跑只会翻出纸面冲突，在冻结环境里毫无影响。
// 另两条：venv 不可搬运，所以要健康检查后重建；平台根 venv 与引擎 venv 分工
// （根 venv 只装平台工具链，引擎依赖归各引擎自己的 .venv）。

'use strict'

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..', '..')
const BODY_REL = 'tools/deploy/bootstrap.js'
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')

/** 只取活代码（剥掉注释）：扫文本之前先问「注释会不会被算进去」。 */
function liveCode (rel) {
  return read(rel).split('\n')
    .filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join('\n')
}

function runDryRun (extraArgs = []) {
  const r = spawnSync(process.execPath,
    [path.join(ROOT, 'tools', 'deploy', 'bootstrap.js'), '--dry-run'].concat(extraArgs),
    { encoding: 'utf8', timeout: 120000, env: Object.assign({}, process.env, { NO_COLOR: '1' }) })
  return { rc: r.status, out: (r.stdout || '') + (r.stderr || '') }
}

// 1. 绝不调 npm.cmd
test('⛔ 绝不调 npm.cmd（它按 PATH 推断 npm，装过全局 Node 的机器上会跳到全局）', () => {
  const code = liveCode(BODY_REL)
  // 主路径必须是 node + npm-cli.js
  assert.match(code, /npm-cli\.js/,
    '没有直调 npm-cli.js —— 那正是绕开前缀推断的写法')
  // 活代码里不许把 npm.cmd 当成要执行的东西。要剥掉注释再查：主体文件头里故意写了
  // npm.cmd 的来历，那段是文档，不能让它被算进活代码。
  assert.ok(!/npmExe\s*=\s*[^;\n]*npm\.cmd/i.test(code),
    '活代码里把 npm.cmd 当成了 npm 执行入口')
  assert.ok(!/spawnSync\(\s*['"`]npm\.cmd/i.test(code),
    '活代码里直接 spawn 了 npm.cmd')
  assert.match(read(BODY_REL), /ERR_REQUIRE_ESM/,
    'npm.cmd 的坑（ERR_REQUIRE_ESM）没有记录在案 —— 后人会重新踩一次')
})

// 2. --no-deps 失败不退回解析器
test('⛔ 依赖安装失败时不退回带解析器重试（那只会翻出纸面冲突）', () => {
  const code = liveCode(BODY_REL)
  // 判据：凡是装那份冻结锁的命令，都必须带 --no-deps。找的是「提到 REQ 的那些 install
  // 调用」，而不是全文搜 --no-deps：后者会被 pip check 这些无关的 install 稀释。
  const reqInstalls = code.split('\n')
    .filter(l => /\b(REQ|reqPath)\b/.test(l) && /install/.test(l))
  assert.ok(reqInstalls.length >= 1,
    '找不到装那份冻结锁的命令 —— 判据本身失效了（守卫不能因为没找到而通过）')
  for (const l of reqInstalls) {
    assert.match(l, /--no-deps/,
      `装冻结锁的命令漏了 --no-deps：${l.trim()}\n`
      + '  带解析器会翻出「纸面冲突」（accelerate 1.14 要 torch>2.2 vs 钉死的 '
      + 'torch==2.2.0+cu121）—— 它们在冻结环境里毫无影响，是红鲱鱼。')
  }
  // 不许有「失败后再跑一次不带 --no-deps」的分支。判据是「文件里不许同时出现 install 与
  // retry 两个词」：这条故意用粗判据，它拦的是「有人加了一行重试」，而那种改动本来就该被拦下讨论。
  assert.ok(!/retry/i.test(code),
    '出现了 retry —— 依赖安装失败后不许重试：那份快照是给 --no-deps 用的')
})

// 3. venv 不可搬运，必须健康检查后重建
test('⭐ venv 要健康检查，坏了才重建（venv 不可搬运）', () => {
  const code = liveCode(BODY_REL)
  // 健康检查 = 真的跑一次解释器
  assert.match(code, /'import sys'/, '没有对现有 venv 做健康检查（只 Test-Path 不算数）')
  // 坏了要重建，且重建要清掉旧的
  assert.match(code, /rmSync\(\s*VENV|rm -rf.*VENV|Remove-Item.*VENV/,
    '坏掉的 venv 没有被清掉重建')
  // 而解释器路径必须按平台推导，不能硬编码 Scripts\python.exe
  assert.ok(!/Scripts\\python\.exe/.test(liveCode(BODY_REL)),
    '活代码里出现了硬编码的 Scripts\\python.exe —— macOS/Linux 的 venv 是 bin/python')
  assert.match(code, /venvPython\(/, '没有走 platformPaths.venvPython 推导 venv 解释器')
})

// 4. 根 venv 只装平台锁
test('⭐ 根 venv 只装平台锁，退役的冻结锁不再出现', () => {
  const code = liveCode(BODY_REL)
  assert.match(code, /const REQ = path\.join\(ROOT, 'requirements-platform\.txt'\)/,
    '根 venv 的 requirements 不是平台锁')
  assert.ok(!code.includes('requirements-gpt-sovits.txt'),
    '退役的冻结锁又回到了活代码里 —— 根 venv 会重新背上引擎依赖')
  assert.ok(!code.includes('PLATFORM_ONLY'),
    '已退役的 --platform-only 开关又回到了活代码里')
})

// 5. 根 venv 不装 torch，也不误报成「装失败」
test('⭐ 根 venv 不装 torch，也不报成「装失败」', () => {
  const code = liveCode(BODY_REL)
  assert.ok(!code.includes('install-torch.js'),
    'bootstrap 又在根 venv 里装 torch —— 那是引擎环境的事')
  const summary = code.slice(code.indexOf('部署结果小结'))
  assert.match(summary, /由各引擎自己的环境提供，不在根 venv/,
    '小结没有讲清 torch 由谁提供')
  assert.ok(!/PyTorch.*MISSING|FAILED.*PyTorch/.test(summary),
    '根 venv 没装 torch 被报成装失败 —— 使用者会去补装那几 GB')
})

// 6. 无终端时绝不读 stdin
test('⭐ 没有终端时不读 stdin（否则 CI 上会挂死等一个不会来的回答）', () => {
  const src = read(BODY_REL)
  const q = src.indexOf("Download models now?")
  assert.ok(q > 0, '找不到交互提问 —— 那么就该断言它被 TTY 门控')
  const before = src.slice(Math.max(0, q - 1200), q)
  assert.match(before, /isTTY/,
    '交互提问没有被 isTTY 门控 —— 在 CI / 管道里它会一直等输入')
})

// 7. 薄壳纪律、ASCII、旧实现不复存在
test('bootstrap 的薄壳都调同一份 Node 主体，且不含逻辑', () => {
  for (const rel of ['tools/deploy/bootstrap.bat', 'tools/deploy/bootstrap.sh']) {
    const src = read(rel)
    assert.match(src, /bootstrap\.js/, `${rel} 没有指向主体`)
    assert.ok(!/venvPython|Scripts|pip.*install|npm-cli/.test(src),
      rel + ' 薄壳里出现了主体逻辑 ⇒ 两边会行为分叉')
  }
})

test('⛔ .bat 必须是纯 ASCII（.sh 不受这条约束）', () => {
  // .sh 可以含中文：bash 按 UTF-8 读脚本，不存在 cmd.exe 那种 OEM 代码页问题。
  // 这条约束的成因只有 cmd.exe 一个，套到 .sh 上就成了把判据与成因分开。
  for (const rel of ['tools/deploy/bootstrap.bat',
    'tools/deploy/install-torch.bat', 'tools/scripts/start.bat',
    'tools/scripts/stop.bat', 'start.bat', 'stop.bat']) {
    const buf = fs.readFileSync(path.join(ROOT, rel))
    const bad = [...buf].filter(b => b > 127).length
    assert.equal(bad, 0, `${rel} 里有 ${bad} 个非 ASCII 字节（cmd.exe 按 GBK 读 .bat）`)
  }
})

test('旧的 bootstrap.ps1 已不存在（两份实现 = 迟早不一致）', () => {
  assert.ok(!fs.existsSync(path.join(ROOT, 'tools', 'deploy', 'bootstrap.ps1')),
    'tools/deploy/bootstrap.ps1 又出现了。主体在 tools/deploy/bootstrap.js，'
    + '薄壳是 bootstrap.bat / bootstrap.sh。')
})

// 8. --dry-run 必须真的什么都不做
test('⭐ --dry-run 报告了要动的东西，且没开始安装', () => {
  const { rc, out } = runDryRun()
  assert.equal(rc, 0, '--dry-run 不该失败：\n' + out)
  for (const item of ['解释器', 'venv 解释器', 'requirements', '本地 wheel', 'torch', 'npm']) {
    assert.ok(out.includes(item), `--dry-run 的报告里没有「${item}」这一项`)
  }
  //  绝对不能出现的：任何一句「正在装」/「已完成」
  for (const started of ['installing with uv', 'installing with pip', 'venv created',
    'dependencies installed', 'restoring backend node deps']) {
    assert.ok(!out.includes(started),
      `--dry-run 的输出里出现了「${started}」—— 它开始了安装`)
  }
})

test('⭐ --dry-run 带上旧开关时行为与默认一致', () => {
  const { rc, out } = runDryRun(['--platform-only'])
  assert.equal(rc, 0, out)
  assert.match(out, /requirements-platform\.txt/)
  assert.match(out, /torch\s+跳过（由各引擎自己的环境安装）/)
})