'use strict'
// host.py 的 {engine_python}：runtime.python 是虚拟环境目录，展开出来必须是目录里的解释器。
//   展开成目录本身时，cli 形态每次合成都以 PermissionError 失败（把目录当命令执行）。
// 真跑一次 host.py 里的纯函数（不起服务、不装上游）：只读字面量测不出展开结果。
const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { venvPythonRelPath } = require('./platformPaths')

const HOST = path.join(__dirname, 'host.py')
const PY = process.platform === 'win32' ? 'python' : 'python3'

function expand (profile, argv) {
  const code = [
    'import importlib.util, json, sys',
    `spec = importlib.util.spec_from_file_location("host", ${JSON.stringify(HOST)})`,
    'm = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)',
    'p = json.loads(sys.argv[1])',
    'print(json.dumps(m.build_cli_argv({"argv": json.loads(sys.argv[2]), "bind": {"text": "--text"}}, p, {"text": "hi"}, {})))',
  ].join('\n')
  const r = spawnSync(PY, ['-c', code, JSON.stringify(profile), JSON.stringify(argv)], { encoding: 'utf8' })
  if (r.error) return { skip: r.error.message }
  assert.equal(r.status, 0, r.stderr)
  return { argv: JSON.parse(r.stdout) }
}

test('{engine_python} 展开成虚拟环境里的解释器，不是虚拟环境目录', (t) => {
  const root = path.resolve(__dirname, '..', '..')
  const profile = { dir: path.join(root, 'engines', 'demo'), runtime: { python: 'engines/demo/.venv' } }
  const r = expand(profile, ['{engine_python}', '-m', 'demo.cli', 'synth'])
  if (r.skip) { t.skip(`本机没有 ${PY}：${r.skip}`); return }
  assert.equal(r.argv[0], path.join(root, 'engines', 'demo', '.venv', venvPythonRelPath(process.platform)))
  assert.deepStrictEqual(r.argv.slice(1), ['-m', 'demo.cli', 'synth', '--text', 'hi'])
})

// host.py 里的 _PLACEHOLDER_RE 是 lib/engines/placeholder.js 那条词法的镜像，两份同字符集
// （上一条守卫盯着字面，这一条盯行为）。收窄的后果不是报错：名片里写 {model_1}
// 匹配不上，一个字面量原样进了上游的构造函数，上游报的错里不会提名片。
function runInitArgs (rawValue, profile) {
  const code = [
    'import importlib.util, json, sys',
    `spec = importlib.util.spec_from_file_location("host", ${JSON.stringify(HOST)})`,
    'm = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)',
    'p = json.loads(sys.argv[1])',
    'print(json.dumps(m._expand_init_args({"ckpt": sys.argv[2]}, p)))',
  ].join('\n')
  return spawnSync(PY, ['-c', code, JSON.stringify(profile), rawValue], { encoding: 'utf8' })
}

test('host.py: 认识的名字照旧展开，不认识的花括号当场抛，不留字面量给上游', (t) => {
  const root = path.resolve(__dirname, '..', '..')
  const profile = { dir: path.join(root, 'engines', 'demo'), runtime: { checkpoints: 'engines/demo/checkpoints' } }

  const good = runInitArgs('{checkpoints}/config.yaml', profile)
  if (good.error) { t.skip(`本机没有 ${PY}：${good.error.message}`); return }
  assert.equal(good.status, 0, good.stderr)
  assert.ok(JSON.parse(good.stdout).ckpt.endsWith('checkpoints/config.yaml'), good.stdout)

  // model_1 是平台自己生成的位名（名片写 weights: 2 就是它），带数字，旧字符集接不住。
  for (const tok of ['{model_1}', '{s2-pro}']) {
    const r = runInitArgs(tok, profile)
    assert.notEqual(r.status, 0, `${tok} 被原样填进了 init_args：${r.stdout}`)
    assert.ok(/填不出来/.test(r.stderr), `${tok} 的报错要说清是占位符填不出来：${r.stderr}`)
    assert.ok(r.stderr.includes(tok), `${tok} 要在报错里被点名`)
  }
})

// 每一位一个占位符：那一份路径由启动计划算好写进 profile_json 的 runtime.slot_paths，
// 宿主只读它，不重算 <底模目录>/<位名> 那条磁盘规则。
test('host.py: profile 带 runtime.slot_paths 时位名展开成那一份路径', (t) => {
  const root = path.resolve(__dirname, '..', '..')
  const codec = path.join(root, 'models', 'base', 'codec')
  const profile = {
    dir: path.join(root, 'engines', 'demo'),
    runtime: { checkpoints: 'engines/demo/checkpoints', slot_paths: { weight2: codec } },
  }
  const r = runInitArgs('{weight2}', profile)
  if (r.error) { t.skip(`本机没有 ${PY}：${r.error.message}`); return }
  assert.equal(r.status, 0, r.stderr)
  assert.equal(JSON.parse(r.stdout).ckpt, codec)
})

// 整段音素在 cli 形态上的拼装：call.bind.phonemes 说开关名，槽位有值时上线，
//   同时文本槽位必须是空的（同一趟不把两份「要念的东西」先后给上去）。
function argvWithPhonemes (call, slots) {
  const code = [
    'import importlib.util, json, sys',
    `spec = importlib.util.spec_from_file_location("host", ${JSON.stringify(HOST)})`,
    'm = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)',
    'print(json.dumps(m.build_cli_argv(json.loads(sys.argv[1]), {}, json.loads(sys.argv[2]), {})))',
  ].join('\n')
  const r = spawnSync(PY, ['-c', code, JSON.stringify(call), JSON.stringify(slots)], { encoding: 'utf8' })
  if (r.error) return { skip: r.error.message }
  assert.equal(r.status, 0, r.stderr)
  return { argv: JSON.parse(r.stdout) }
}

test('call.bind.phonemes：音素串上命令行，文本槽位同时为空', (t) => {
  const call = {
    argv: ['demo-cli'],
    bind: { text: '--text', phonemes: '--phonemes', output_path: '--out' },
  }
  const r = argvWithPhonemes(call, {
    text: '', phonemes: 'həˈloʊ', ref_audio: null, ref_text: null, output_path: 'o.wav',
  })
  if (r.skip) { t.skip(`本机没有 ${PY}：${r.skip}`); return }
  assert.ok(r.argv.includes('--phonemes'), '音素开关要上线')
  assert.equal(r.argv[r.argv.indexOf('--phonemes') + 1], 'həˈloʊ')
  assert.ok(!r.argv.includes('--text'), '同一趟不许再把文本发一遍')
})
