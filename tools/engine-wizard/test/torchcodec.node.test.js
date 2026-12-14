'use strict'

// torchcodec 补装规则的单元测试：版本判定矩阵、渠道探测（注入假 exec，不碰真网络）、
//   探测失败报错要列出全部已探测渠道、安装 argv 的拼装。

const { test } = require('node:test')
const assert = require('node:assert')

const {
  parseTorchaudioSpecVersion, atLeastTorchAudio29, judgeTorchcodecNeed,
  probeTorchcodecChannels, probeFailureResult, buildTorchcodecInstallArgv,
} = require('../core/torchcodecSupport.js')

test('parseTorchaudioSpecVersion — 认 torchaudio 的版本，别的包不认', () => {
  assert.deepStrictEqual(parseTorchaudioSpecVersion('torchaudio==2.11.1'), { major: 2, minor: 11, patch: 1, raw: '2.11.1' })
  assert.deepStrictEqual(parseTorchaudioSpecVersion('torchaudio>=2.9'), { major: 2, minor: 9, patch: 0, raw: '2.9' })
  assert.strictEqual(parseTorchaudioSpecVersion('torch==2.11.0'), null)
  assert.strictEqual(parseTorchaudioSpecVersion('torchaudio'), null)
  assert.strictEqual(parseTorchaudioSpecVersion(''), null)
})

test('atLeastTorchAudio29 — 2.9 是分界线，2.8.x 不达标，3.x 达标', () => {
  assert.strictEqual(atLeastTorchAudio29({ major: 2, minor: 9, patch: 0 }), true)
  assert.strictEqual(atLeastTorchAudio29({ major: 2, minor: 8, patch: 2 }), false)
  assert.strictEqual(atLeastTorchAudio29({ major: 2, minor: 11, patch: 1 }), true)
  assert.strictEqual(atLeastTorchAudio29({ major: 3, minor: 0, patch: 0 }), true)
  assert.strictEqual(atLeastTorchAudio29(null), false)
})

test('judgeTorchcodecNeed — 钉住版本按版本判，没钉住报 unknown 不装懂', () => {
  assert.deepStrictEqual(judgeTorchcodecNeed(['numpy', 'torchaudio==2.11.1']), { need: true, version: '2.11.1', decided_by: 'spec' })
  assert.deepStrictEqual(judgeTorchcodecNeed(['torchaudio==2.8.0']), { need: false, version: '2.8.0', decided_by: 'spec' })
  assert.deepStrictEqual(judgeTorchcodecNeed(['torchaudio']), { need: null, version: null, decided_by: 'unknown' })
  assert.deepStrictEqual(judgeTorchcodecNeed([]), { need: null, version: null, decided_by: 'unknown' })
})

test('probeTorchcodecChannels — 前面的渠道失败就落 PyPI 兜底', () => {
  const calls = []
  const exec = (argv) => {
    calls.push(argv)
    if (argv.includes('--index-url')) {
      return { status: 1, stdout: '', stderr: 'No solution' }
    }
    return { status: 0, stdout: 'Would install torchcodec-0.8.1' }
  }
  const r = probeTorchcodecChannels({
    candidates: [
      { channel: 'xpu', args: ['--index-url', 'https://download.pytorch.org/whl/xpu'] },
      { channel: 'pypi' },
    ],
    exec,
  })
  assert.strictEqual(r.ok, true)
  assert.strictEqual(r.channel, 'pypi')
  assert.strictEqual(r.version, '0.8.1')
  assert.strictEqual(calls.length, 2)
  assert.strictEqual(calls[0][6], 'https://download.pytorch.org/whl/xpu')
})

test('probeTorchcodecChannels — torch 索引能解析就直接用它，不再碰 PyPI', () => {
  let pypiCalls = 0
  const exec = (argv) => {
    if (!argv.includes('--index-url')) pypiCalls += 1
    return { status: 0, stdout: 'Would install torchcodec-0.8.1' }
  }
  const r = probeTorchcodecChannels({
    candidates: [
      { channel: 'xpu', args: ['--index-url', 'https://download.pytorch.org/whl/xpu'] },
      { channel: 'pypi' },
    ],
    exec,
  })
  assert.strictEqual(r.ok, true)
  assert.strictEqual(r.channel, 'xpu')
  assert.strictEqual(pypiCalls, 0)
})

test('probeTorchcodecChannels — 全部渠道失败时报错列全已探测渠道', () => {
  const exec = () => ({ status: 1, stdout: '', stderr: 'no matching distribution' })
  const r = probeTorchcodecChannels({
    candidates: [{ channel: 'xpu', args: ['--index-url', 'https://x'] }, { channel: 'pypi' }],
    exec,
  })
  assert.strictEqual(r.ok, false)
  const fail = probeFailureResult(r.probed)
  assert.strictEqual(fail.ok, false)
  assert.strictEqual(fail.code, 'TORCHCODEC_NO_CHANNEL')
  assert.match(fail.error, /xpu, pypi/)
  assert.match(fail.errorZh, /xpu, pypi/)
})

test('buildTorchcodecInstallArgv — 渠道参数原样跟在包名后面', () => {
  assert.deepStrictEqual(
    buildTorchcodecInstallArgv(['--index-url', 'https://download.pytorch.org/whl/xpu']),
    ['uv', 'pip', 'install', 'torchcodec', '--index-url', 'https://download.pytorch.org/whl/xpu'])
  assert.deepStrictEqual(buildTorchcodecInstallArgv([]), ['uv', 'pip', 'install', 'torchcodec'])
})

test('probeTorchcodecChannels — 探测 argv 带完整 uv 前缀（python -m uv），不把 pip 当脚本找', () => {
  const calls = []
  const exec = (argv) => {
    calls.push(argv.slice())
    return { status: 0, stdout: 'Would install torchcodec-0.8.1' }
  }
  const py = 'C:/engine/.venv/Scripts/python.exe'
  const r = probeTorchcodecChannels({
    candidates: [
      { channel: 'xpu', args: ['--index-url', 'https://download.pytorch.org/whl/xpu'] },
      { channel: 'pypi' },
    ],
    exec,
    uvPrefix: [py, '-m', 'uv'],
    python: py,
  })
  assert.strictEqual(r.ok, true)
  // 探测必须按目标解释器解析：同一份索引对不同 Python 版本的轮子可用性不同，
  //   不带 -p 会拿到平台环境的结论，探测说能装、安装时必然失败。
  assert.deepStrictEqual(calls[0], [
    py, '-m', 'uv', 'pip', 'install', '--dry-run', '-p', py, 'torchcodec',
    '--index-url', 'https://download.pytorch.org/whl/xpu',
  ])
})

test('probeTorchcodecChannels — 该渠道按目标解释器无轮子时，退到 PyPI 并如实报渠道', () => {
  const calls = []
  const exec = (argv) => {
    calls.push(argv.slice())
    if (argv.includes('--index-url')) {
      return {
        status: 2,
        stdout: '',
        stderr: '× No solution found when resolving dependencies: all versions of '
          + 'torchcodec have no wheels with a matching platform tag (e.g., `win_amd64`)',
      }
    }
    return { status: 0, stdout: 'Would install torchcodec==0.16.0' }
  }
  const py = 'C:/engine/.venv/Scripts/python.exe'
  const r = probeTorchcodecChannels({
    candidates: [
      { channel: 'xpu', args: ['--index-url', 'https://download.pytorch.org/whl/xpu'] },
      { channel: 'pypi' },
    ],
    exec,
    uvPrefix: [py, '-m', 'uv'],
    python: py,
  })
  assert.strictEqual(r.ok, true)
  assert.strictEqual(r.channel, 'pypi', '渠道胜出结果要按探测顺序如实给出')
  assert.strictEqual(r.version, '0.16.0')
  assert.strictEqual(calls.length, 2, '两个候选各探一次')
  assert.ok(calls[1].includes('-p') && calls[1].includes(py), '退到 PyPI 也要按目标解释器解析')
})
