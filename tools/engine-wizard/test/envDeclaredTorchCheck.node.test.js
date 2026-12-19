// 自检该验谁：依赖清单里声明的 torch 系也要验，不只看命令行里出现过什么。
//
// 起因：`-r requirements.txt` 这种装法，包名不在 argv 上。只按 argv 找 torch
//   就会判成「没有可验证的依赖」，界面显示未验证，读的人据此以为 torch 没装。
//   清单是声明，命令行只是执行方式，两者都是「上游说需要什么」。
const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const envMod = require('../core/envInstall.js')

function mkEngine (id, reqText) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-declared-'))
  const dir = path.join(root, 'engines', id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(root, 'server.js'), '// anchor\n')
  fs.writeFileSync(path.join(dir, 'requirements.txt'), reqText)
  return { root, dir }
}

const okStep = async () => ({ ok: true, code: 'OK', status: 0, stdout: '', stderr: '' })

test('requirements 里声明了 torch：必须验它，而不是判成「没有可验证的依赖」', async () => {
  const { root } = mkEngine('reqtorch', 'torch\ntorchaudio\nnumpy\n')
  const seen = []
  const r = await envMod.runEnv({
    id: 'reqtorch', root, execute: true, manifest: {},
    runStep: okStep,
    probeImport: (rt, id, mod) => {
      seen.push(mod)
      return { ok: true, mod, code: 'OK', detail: '' }
    },
  })
  assert.strictEqual(r.ok, true, r.error)
  assert.strictEqual(r.envCheck.checked, true,
    '清单里声明了 torch 却没验：界面只能显示未验证，读的人会以为没装')
  assert.deepStrictEqual(r.envCheck.mods, ['torch', 'torchaudio', 'torchcodec'])
  assert.strictEqual(r.envUnverified, false)
  assert.ok(seen.includes('torch'), '自检说验了，就必须真的在该引擎环境里 import 过')
})

test('清单里没有 torch 的装法：不硬验，结论仍是「没有可验证对象」', async () => {
  const { root } = mkEngine('nocheck', 'numpy\nrequests\n')
  const r = await envMod.runEnv({
    id: 'nocheck', root, execute: true, manifest: {},
    runStep: okStep,
    probeImport: () => { throw new Error('没声明 torch 就不该验 torch') },
  })
  assert.strictEqual(r.ok, true, r.error)
  assert.strictEqual(r.envCheck.checked, false)
  assert.strictEqual(r.envCheck.reason, 'no-core-dependency-declared', r.envCheck.reason)
})

test('声明了但被人跳过：不验，且理由不能写成「上游没声明」', async () => {
  const { root } = mkEngine('skipped', 'torch\nnumpy\n')
  const r = await envMod.runEnv({
    id: 'skipped', root, execute: true, manifest: {},
    exclude: ['torch'],
    runStep: okStep,
    probeImport: () => { throw new Error('被跳过的包不该验：那不是没装成，是这次不装') },
  })
  assert.strictEqual(r.ok, true, r.error)
  assert.strictEqual(r.envCheck.checked, false)
  assert.strictEqual(r.envCheck.reason, 'declared-torch-was-skipped', r.envCheck.reason)
  assert.strictEqual(r.envUnverified, true)
  assert.match(r.noteZh, /跳过了/)
  assert.match(r.noteZh, /第 5 步/)
})

test('自检只取 torch 系：其它包名与 import 名对不上，不许猜', async () => {
  const { root } = mkEngine('mixed', 'torch\nPillow\npiper-phonemize\nsetuptools<81\n')
  const seen = []
  const r = await envMod.runEnv({
    id: 'mixed', root, execute: true, manifest: {},
    runStep: okStep,
    probeImport: (rt, id, mod) => {
      seen.push(mod)
      return { ok: true, mod, code: 'OK', detail: '' }
    },
  })
  assert.deepStrictEqual(r.envCheck.mods, ['torch'])
  assert.deepStrictEqual(seen, ['torch'])
})

// 装完之后 torch 到底是哪一档：只验「能 import」不够，CPU 版也能 import。
//   选了 XPU 却装成 CPU 时，前面每一步都会显示成功。
test('选了 XPU 却装成 CPU：结论必须说出来，并按警告标记', async () => {
  const { root } = mkEngine('be1', 'torch\ntorchaudio\n')
  const r = await envMod.runEnv({
    id: 'be1', root, execute: true, manifest: {},
    backend: 'ipex',
    runStep: okStep,
    probeImport: (rt, id, mod) => ({ ok: true, mod, code: 'OK', detail: '' }),
    probeBackend: () => ({ version: '2.15.0+cpu', cuda: false, xpu: false, backend: 'cpu' }),
  })
  assert.strictEqual(r.ok, true, r.error)
  assert.strictEqual(r.backendCheck.expected, 'ipex')
  assert.strictEqual(r.backendCheck.actual, 'cpu')
  assert.strictEqual(r.backendMismatch, true, '选的后端没装上，不能按成功显示')
  assert.match(r.noteZh, /选的是 XPU/)
  assert.match(r.noteZh, /2\.15\.0\+cpu/)
})

test('装到所选后端：结论里写明是哪一档，且不算不一致', async () => {
  const { root } = mkEngine('be2', 'torch\ntorchaudio\n')
  const r = await envMod.runEnv({
    id: 'be2', root, execute: true, manifest: {},
    backend: 'ipex',
    runStep: okStep,
    probeImport: (rt, id, mod) => ({ ok: true, mod, code: 'OK', detail: '' }),
    probeBackend: () => ({ version: '2.15.0+xpu', cuda: false, xpu: true, backend: 'ipex' }),
  })
  assert.strictEqual(r.backendCheck.ok, true)
  assert.strictEqual(r.backendMismatch, false)
  assert.match(r.noteZh, /torch 是 XPU 版/)
})

test('没选后端：只报实测是哪一档，不判不一致', async () => {
  const { root } = mkEngine('be3', 'torch\n')
  const r = await envMod.runEnv({
    id: 'be3', root, execute: true, manifest: {},
    runStep: okStep,
    probeImport: (rt, id, mod) => ({ ok: true, mod, code: 'OK', detail: '' }),
    probeBackend: () => ({ version: '2.15.0+cpu', cuda: false, xpu: false, backend: 'cpu' }),
  })
  assert.strictEqual(r.backendCheck.expected, null)
  assert.strictEqual(r.backendMismatch, false)
  assert.match(r.noteZh, /torch 是 CPU 版/)
})

test('torchcodec 探测与安装步的 uv 前缀必须是完整解析前缀（python -m uv），不许只传 argv[0]', async () => {
  const { root } = mkEngine('codecprefix', 'torch\ntorchaudio\n')
  const ran = []
  const seen = []
  const r = await envMod.runEnv({
    id: 'codecprefix', root, execute: true, manifest: {},
    runStep: async (step, rt, timeoutMs, argv) => {
      ran.push({ argv: argv.slice() })
      return { ok: true, code: 'OK', status: 0, stdout: '', stderr: '' }
    },
    probeTorchcodec: (p) => {
      seen.push(p)
      return { ok: true, channel: 'pypi', version: null }
    },
    probeImport: (rt, id, mod) => ({ ok: true, mod, code: 'OK', detail: '' }),
  })
  assert.strictEqual(r.ok, true, r.error)
  assert.strictEqual(seen.length, 1, 'torchcodec 步必须恰好探测一次')
  const codecRun = ran.find((s) => s.argv.includes('torchcodec'))
  assert.ok(codecRun, '执行里必须有 torchcodec 安装步')
  const at = codecRun.argv.indexOf('pip')
  assert.ok(at > 0, `安装步形状异常：${codecRun.argv.join(' ')}`)
  assert.deepStrictEqual(seen[0].uvPrefix, codecRun.argv.slice(0, at),
    '探测收到的 uv 前缀必须与实际执行的前缀一致（完整 python -m uv）')
  // 目标解释器必须写进命令：不带 -p 时 uv 装的是平台自己的虚拟环境，
  //   而自检验的是引擎环境，界面只会报「装到了别处」。
  assert.deepStrictEqual(codecRun.argv.slice(at, at + 2), ['pip', 'install'])
  const pAt = codecRun.argv.indexOf('-p')
  assert.ok(pAt > at, `torchcodec 步缺少目标解释器：${codecRun.argv.join(' ')}`)
  // 落点按相对 .venv 的路径判：Windows 是 Scripts\python.exe，POSIX 是 bin/python。
  const pyRel = path.relative(path.join(root, 'engines', 'codecprefix', '.venv'), codecRun.argv[pAt + 1])
  assert.match(pyRel, /^(?:Scripts[\\/]python\.exe|bin[\\/]python)$/,
    `目标解释器必须落在该引擎自己的 .venv 里：${codecRun.argv[pAt + 1]}`)
  assert.strictEqual(codecRun.argv[pAt + 2], 'torchcodec')
})

test('装上的 torchaudio 还不到 2.9：不补装 torchcodec，自检也不要求它', async () => {
  const { root } = mkEngine('oldta', 'torch\ntorchaudio\n')
  const ran = []
  const r = await envMod.runEnv({
    id: 'oldta', root, execute: true, manifest: {},
    runStep: async (step, rt, timeoutMs, argv) => {
      ran.push({ argv: argv.slice() })
      return { ok: true, code: 'OK', status: 0, stdout: '', stderr: '' }
    },
    probeTorchaudioVersion: () => ({ major: 2, minor: 8 }),
    probeImport: (rt, id, mod) => ({ ok: true, mod, code: 'OK', detail: '' }),
  })
  assert.strictEqual(r.ok, true, r.error)
  assert.ok(!ran.some((s) => s.argv.includes('torchcodec')),
    `torchaudio 2.8 由它自己解码，不该再补装：${JSON.stringify(ran.map((s) => s.argv.join(' ')))}`)
  assert.deepStrictEqual(r.envCheck.mods, ['torch', 'torchaudio'],
    '用不上的包不能算进自检，否则第二步永远卡在红上')
  const skipped = r.stepsRun.find((s) => s.code === 'SKIPPED' && /torchaudio 2\.8/.test(s.output || ''))
  assert.ok(skipped, '跳过这一步要写清原因，不能让界面看起来像漏装')
})

test('装上的 torchaudio 是 2.9：照常补装，并带上目标解释器', async () => {
  const { root } = mkEngine('newta', 'torch\ntorchaudio\n')
  const ran = []
  const r = await envMod.runEnv({
    id: 'newta', root, execute: true, manifest: {},
    runStep: async (step, rt, timeoutMs, argv) => {
      ran.push({ argv: argv.slice() })
      return { ok: true, code: 'OK', status: 0, stdout: '', stderr: '' }
    },
    probeTorchaudioVersion: () => ({ major: 2, minor: 9 }),
    probeTorchcodec: () => ({ ok: true, channel: 'pypi', version: null }),
    probeImport: (rt, id, mod) => ({ ok: true, mod, code: 'OK', detail: '' }),
  })
  assert.strictEqual(r.ok, true, r.error)
  const codec = ran.find((s) => s.argv.includes('torchcodec'))
  assert.ok(codec, '2.9 起解码走 torchcodec，这一步必须执行')
  const pAt = codec.argv.indexOf('-p')
  assert.ok(pAt > 0, `补装必须指定目标解释器：${codec.argv.join(' ')}`)
  const pyRel = path.relative(path.join(root, 'engines', 'newta', '.venv'), codec.argv[pAt + 1])
  assert.match(pyRel, /^(?:Scripts[\\/]python\.exe|bin[\\/]python)$/,
    `目标解释器必须落在该引擎自己的 .venv 里：${codec.argv[pAt + 1]}`)
})

test('包装上了但 import 失败：结论是「加载失败」，不许再叫使用者补装', async () => {
  const { root } = mkEngine('abimiss', 'torch\n')
  const r = await envMod.runEnv({
    id: 'abimiss', root, execute: true, manifest: {},
    runStep: okStep,
    probeImport: (rt, id, mod) => (mod === 'torch'
      ? { ok: false, mod, code: 'IMPORT_FAILED',
        detail: 'OSError: Could not load libtorchcodec.' }
      : { ok: true, mod, code: 'OK', detail: '' }),
  })
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.code, 'ENGINE_ENV_IMPORT_FAILED',
    '装上了但加载不了，与「没装上」是两件事，处置也不同')
  assert.match(r.errorZh, /已经装进/)
  assert.ok(!/装到了别处/.test(r.errorZh),
    '装载失败时再建议补装一次，只会让人反复重装同一个包')
  assert.match(r.errorZh, /Could not load libtorchcodec/)
})

test('换后端的 torch 系安装：把 torch 钉到 torchaudio 的同一档，不各挑最新', async () => {
  const { root } = mkEngine('pinpair', 'numpy\ntorch\ntorchaudio\n')
  const ran = []
  const r = await envMod.runEnv({
    id: 'pinpair', root, execute: true, manifest: {},
    backend: 'ipex', recommendedBackend: 'ipex',
    runStep: async (step, rt, timeoutMs, argv) => {
      ran.push(argv.slice())
      return { ok: true, code: 'OK', status: 0, stdout: '', stderr: '' }
    },
    probeTorchPair: () => ({ version: '2.11.1', minor: '2.11' }),
    probeImport: (rt, id, mod) => ({ ok: true, mod, code: 'OK', detail: '' }),
  })
  const step = ran.find((a) => a.includes('torchaudio') && a.includes('--index-url'))
  assert.ok(step, `换后端那一步必须执行：${JSON.stringify(ran.map((a) => a.join(' ')))}`)
  assert.ok(step.includes('torch==2.11.*'),
    `torch 应钉到 torchaudio 的同一档，否则两者各挑最新就会错配：${step.join(' ')}`)
  assert.ok(step.includes('--reinstall-package') && step[step.indexOf('--reinstall-package') + 1] === 'torch',
    '重装标记后面的包名不能被改写成版本串')
})

test('问不到索引上的 torchaudio 版本时照原命令装，不猜版本', async () => {
  const { root } = mkEngine('pinpair2', 'numpy\ntorch\ntorchaudio\n')
  const ran = []
  await envMod.runEnv({
    id: 'pinpair2', root, execute: true, manifest: {},
    backend: 'ipex', recommendedBackend: 'ipex',
    runStep: async (step, rt, timeoutMs, argv) => {
      ran.push(argv.slice())
      return { ok: true, code: 'OK', status: 0, stdout: '', stderr: '' }
    },
    probeTorchPair: () => null,
    probeImport: (rt, id, mod) => ({ ok: true, mod, code: 'OK', detail: '' }),
  })
  const step = ran.find((a) => a.includes('torchaudio') && a.includes('--index-url'))
  assert.ok(step, '换后端那一步仍要执行')
  assert.ok(!step.some((a) => /^torch==/.test(a)),
    `问不到版本时不许猜一个钉上去：${step.join(' ')}`)
})

test('索引探测拿不到版本但环境里已装 torchaudio ⇒ 按已装版本对齐 torch', async () => {
  const { root } = mkEngine('pinpair3', 'numpy\ntorch\ntorchaudio\n')
  const ran = []
  await envMod.runEnv({
    id: 'pinpair3', root, execute: true, manifest: {},
    backend: 'ipex', recommendedBackend: 'ipex',
    runStep: async (step, rt, timeoutMs, argv) => {
      ran.push(argv.slice())
      return { ok: true, code: 'OK', status: 0, stdout: '', stderr: '' }
    },
    probeTorchPair: () => null,
    probeTorchaudioVersion: () => ({ major: 2, minor: 8 }),
    probeImport: (rt, id, mod) => ({ ok: true, mod, code: 'OK', detail: '' }),
  })
  const step = ran.find((a) => a.includes('torchaudio') && a.includes('--index-url'))
  assert.ok(step, '换后端那一步仍要执行')
  assert.ok(step.includes('torch==2.8.*'),
    `重跑时环境里已有 torchaudio，torch 要钉到同一档：${step.join(' ')}`)
})
