// lib/engines/hostProfileCli.node.test.js
//
// kind="cli"：名片能不能这么写（校验那一半）。
//
// 这里钉不到「命令真的跑起来了」：那半在 host.py 里，用 node 测它只能
//   测到「文件里有这几个字」。真跑一次的读数在 tools/dev/probe_cli_host.py
//   （起真进程、拿真 wav 字节）。两半分开，是因为它们会以不同方式失败。
//
// 这一刀的形状是删限制 + 让名片描述，所以每一条负向测试都在问同一句话：
//   名片写错的时候，是当场喊，还是悄悄不生效？

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..', '..')
const { deadArgsOf, hostContractError } = require('./hostProfile')
const ID = 'cli-fake'

// 一张最小的、能过 resolveEngineProfile 的名片，call 段是 cli 形态。
function manifest(call, paramsOverride) {
  return {
    // 这里原本写的是 `manifest_version`：契约里
    //   没有这个键，正确的名字是 `contract_version`。它被静默忽略了不知多久，
    // 顶层白名单一上来当场就把它抓出来了。第一个被这道闸拦下的是我们自己。
    contract_version: 2,
    id: ID,
    label: 'CLI Fake',
    default_base_url: 'http://127.0.0.1:59998',
    timeout_ms: 1000,
    timeout_ms_source: 'estimated',
    max_chars: 20,
    max_chars_source: 'estimated',
    // 抓到：这里原本还写了 hard_max_chars: 40。
    //   那不是名片键：它是 profile.js 算出来的（max_chars × 2）。
    // 写了整整多久都在被扔掉，而 40 恰好 == 20×2 ⇒ 连一条测试都不会红。
    //   这就是「你设了它，但什么都没发生」的原样。
    capabilities: {
      requires_reference_audio: false,
      reference_clip_seconds: null,
      streaming: false,
      output_sample_rate: 16000,
      supports_finetune: false,
    },
    maps: {},
    payload_keys: ['speed'],
    // call_time 覆盖 call.args 里的每一个键：这张测试名片是为了测开关形状，
    //   不是为了测白名单。死参数（args 里有、却未接入命令行）有它自己的用例。
    params: paramsOverride || {
      load_time: [],
      call_time: [...new Set(['speed', ...Object.keys((call && call.args) || {})])],
      schema: {},
    },
    call,
  }
}

const GOOD_CALL = {
  kind: 'cli',
  argv: ['{engine_python}', '-m', 'fake.cli', 'synth'],
  bind: { text: '--text', output_path: '--output' },
  args: { speed: { flag: '--speed' } },
  returns: 'file',
  seed: 'none',
}

// buildHostProfile 走 registry ⇒ 要一个真的 ENGINES_DIR ⇒ 子进程。
function build(call, paramsOverride) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-fake-'))
  try {
    fs.mkdirSync(path.join(dir, ID))
    fs.writeFileSync(path.join(dir, ID, 'manifest.json'),
      JSON.stringify(manifest(call, paramsOverride), null, 2))
    const script = `
      const { buildHostProfile } = require(${JSON.stringify(path.join(ROOT, 'lib/engines/hostProfile'))});
      try { process.stdout.write(JSON.stringify({ ok: buildHostProfile(${JSON.stringify(ID)}) })) }
      catch (e) { process.stdout.write(JSON.stringify({ err: e.message, errEn: e.messageEn || null })) }
    `
    const stdout = execFileSync(process.execPath, ['-e', script], {
      cwd: ROOT,
      env: { ...process.env, ENGINES_DIR: dir },
      encoding: 'utf-8',
    })
    return JSON.parse(stdout)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

function rejects(call, needle, message) {
  const got = build(call)
  assert.equal(got.ok, undefined, `本该被拒，却过了：${JSON.stringify(call)}`)
  assert.match(got.err, needle, message)
}

test('⭐ kind="cli" 的名片能被平台读进去（在这一刀之前它是当场被拒的）', () => {
  const got = build(GOOD_CALL)
  assert.equal(got.err, undefined, got.err)
  assert.equal(got.ok.call.kind, 'cli')
  // 原样带过去：宿主读的是这份 JSON， 不是 manifest.json。
  assert.deepEqual(got.ok.call.argv, GOOD_CALL.argv)
  assert.deepEqual(got.ok.call.bind, GOOD_CALL.bind)
  assert.deepEqual(got.ok.call.args, GOOD_CALL.args)
})

test('认不出的 kind 仍然当场拒（放开的是值域，不是闸门）', () => {
  rejects({ ...GOOD_CALL, kind: 'carrier-pigeon' }, /carrier-pigeon/)
})

test('⭐ 键表按 kind 分：cli 名片里写 module ⇒ 拒，⛔ 不许写了不生效', () => {
  rejects({ ...GOOD_CALL, module: 'indextts.infer_v2' }, /call\.module/)
})

test('⭐ 反过来也一样：python 名片里写 argv ⇒ 拒', () => {
  rejects({
    kind: 'python',
    module: 'm', class: 'C', method: 'infer',
    bind: { text: 't', output_path: 'o' },
    argv: ['x'], seed: 'none',
  }, /call\.argv/)
})

test('cli 少了 argv ⇒ 拒（平台不知道该执行什么）', () => {
  const { argv, ...noArgv } = GOOD_CALL
  rejects(noArgv, /call\.argv/)
})

test('argv 是空数组 ⇒ 拒', () => {
  rejects({ ...GOOD_CALL, argv: [] }, /call\.argv/)
})

test('⭐ bind 槽位里写成了方法参数名（不以 - 开头）⇒ 拒，⛔ 不许变成位置参数', () => {
  rejects({ ...GOOD_CALL, bind: { text: 'text', output_path: '--output' } },
    /命令行开关/)
})

test('returns="file" 却没有 bind.output_path ⇒ 拒（老规矩，cli 也照用）', () => {
  rejects({ ...GOOD_CALL, bind: { text: '--text' } }, /output_path/)
})

test('returns="bytes" 时不需要 output_path（从 stdout 拿）', () => {
  const got = build({ ...GOOD_CALL, returns: 'bytes', bind: { text: '--text' } })
  assert.equal(got.err, undefined, got.err)
  assert.equal(got.ok.call.returns, 'bytes')
})

test('returns="dir" 与 file 同一口径：宿主要把目录递过去，也一样得绑 output_path', () => {
  const got = build({ ...GOOD_CALL, returns: 'dir', bind: { text: '--text' } })
  assert.match(got.err || '', /output_path/)
  // 绑上就能过：这一态以前只在名片里被接受、宿主没实现，现在两边对齐了。
  const ok = build({ ...GOOD_CALL, returns: 'dir' })
  assert.equal(ok.err, undefined, ok.err)
  assert.equal(ok.ok.call.returns, 'dir')
})

test('call.args 的四种开关形状都认', () => {
  const got = build({
    ...GOOD_CALL,
    args: {
      speed: { flag: '--speed' },
      verbose: { flag: '--verbose', style: 'boolean' },
      fp16: { flag: '--fp16', style: 'boolean_optional' },
      emo: { flag: '--emotion-vector', style: 'join', join: ',' },
    },
  })
  assert.equal(got.err, undefined, got.err)
})

test('style 打错字 ⇒ 拒（⛔ 不许当成默认的 value 悄悄过去）', () => {
  rejects({ ...GOOD_CALL, args: { speed: { flag: '--speed', style: 'boolen' } } },
    /style/)
})

test('flag 不以 - 开头 ⇒ 拒', () => {
  rejects({ ...GOOD_CALL, args: { speed: { flag: 'speed' } } }, /flag/)
})

test('⭐ join 写在别的 style 下 ⇒ 拒（写了不生效是最难发现的那种错）', () => {
  rejects({ ...GOOD_CALL, args: { speed: { flag: '--speed', join: ',' } } }, /join/)
})

test('boolean_optional 配短开关 ⇒ 拒（造不出 --no-x）', () => {
  rejects({ ...GOOD_CALL, args: { f: { flag: '-f', style: 'boolean_optional' } } },
    /boolean_optional/)
})

test('call.args 里多写一个认不出的键 ⇒ 拒', () => {
  rejects({ ...GOOD_CALL, args: { speed: { flag: '--speed', when: 'always' } } },
    /when/)
})

test('运行设备的标记：role="device" 认，两种写法都认，别的值拒', () => {
  for (const fmt of ['torch', 'index']) {
    const got = build({
      ...GOOD_CALL,
      args: { device: { flag: '--device', role: 'device', device_format: fmt } },
    })
    assert.equal(got.err, undefined, `device_format="${fmt}" 本该通过：${got.err}`)
    assert.equal(got.ok.call.args.device.role, 'device')
  }
  // 不写 device_format 也认：按 torch 处理，它是主流写法
  const plain = build({
    ...GOOD_CALL,
    args: { device: { flag: '--device', role: 'device' } },
  })
  assert.equal(plain.err, undefined, plain.err)
  rejects({ ...GOOD_CALL, args: { device: { flag: '--device', role: 'gpu' } } }, /role/)
})

test('device_format 只在 role="device" 下有意义，写错地方当场喊', () => {
  rejects({ ...GOOD_CALL, args: { speed: { flag: '--speed', device_format: 'torch' } } },
    /role/)
  rejects({
    ...GOOD_CALL,
    args: { device: { flag: '--device', role: 'device', device_format: 'cuda' } },
  }, /device_format/)
})

test('cli 的 call.seed 缺了 ⇒ 按 none 处理，不再拒', () => {
  // 可复现性声明是增强，不是门槛：宿主（host.py SeedPlan）按 "none" 处理并打告警行。
  const { seed, ...noSeed } = GOOD_CALL
  const got = build(noSeed)
  assert.equal(got.err, undefined, got.err)
  assert.equal(got.ok.call.seed, undefined)
})

test('call.args 中有未接入命令行的参数 ⇒ 不拒收，deadArgsOf 点名（合成时进 platform_warnings）', () => {
  // 此类参数在界面上可填，但不会产生效果，也不报错。它拼得出一次尝试，所以名片照常读进去。
  // 常见形态：call.args 列了 device / speed，params.call_time 为空数组，
  // 宿主因此收不到这两个值，命令行上也不出现对应的开关。
  const call = { ...GOOD_CALL, args: { speed: { flag: '--speed' }, verbose: { flag: '--verbose' } } }
  const params = { load_time: [], call_time: ['speed'], schema: {} }
  const got = build(call, params)
  assert.equal(got.err, undefined, got.err)
  assert.deepEqual(deadArgsOf(call, params), ['verbose'], '在 call_time 里的参数不该被点名')
})

test('写进 call_time 的参数不算死参数', () => {
  const got = build(
    { ...GOOD_CALL, args: { speed: { flag: '--speed' }, verbose: { flag: '--verbose' } } },
    { load_time: [], call_time: ['speed', 'verbose'], schema: {} },
  )
  assert.equal(got.err, undefined, got.err)
})

test('带 role 的参数不算死参数：它的值由平台控件喂，不进 call_time', () => {
  // 辅助参考音频就是一个这样的开关：写的是 call.args.emotion-audio + role=audio_ref，
  //   没有 parameters 行，也不在 bind 里。它的值来自平台，宿主按 role 展开开关。
  //   按「没进 call_time 就是死参数」判，会把这类声明一律拒掉。
  const got = build(
    { ...GOOD_CALL, args: { 'emotion-audio': { flag: '--emotion-audio', role: 'audio_ref' } } },
    { load_time: [], call_time: [], schema: {} },
  )
  assert.equal(got.err, undefined, got.err)
})

test('带 role 的参数之外，真正的死参数仍然被点名', () => {
  const call = {
    ...GOOD_CALL,
    args: {
      'emotion-audio': { flag: '--emotion-audio', role: 'audio_ref' },
      verbose: { flag: '--verbose' },
    },
  }
  const params = { load_time: [], call_time: [], schema: {} }
  assert.equal(build(call, params).err, undefined)
  assert.deepEqual(deadArgsOf(call, params), ['verbose'], '带 role 的那一条不该被点名')
})

test('开关已经写进 call.argv 的参数不算死参数', () => {
  const got = build(
    { ...GOOD_CALL, args: { speed: { flag: '--speed' } }, argv: ['{engine_python}', '-m', 'fake.cli', '--speed', '1.0'] },
    { load_time: [], call_time: [], schema: {} },
  )
  assert.equal(got.err, undefined, got.err)
})

// ---- 位置参数：argv 里的 {text} / {output_path} ---------------------------
//   上游把要合成的文本或输出落点写成位置参数时，命令行上没有开关名可绑。
//   名片就把它写进 argv，宿主按请求里的槽位值替换。

test('位置参数名片：输出落在 argv 的 {output_path}，不再要求 bind 里有它', () => {
  const got = build({
    ...GOOD_CALL,
    argv: ['{engine_python}', '-m', 'fake.cli', '{text}', '-f', '{output_path}'],
    bind: {},
  })
  assert.equal(got.err, undefined, got.err)
  assert.deepEqual(got.ok.call.bind, {})
  assert.deepEqual(got.ok.call.argv, ['{engine_python}', '-m', 'fake.cli', '{text}', '-f', '{output_path}'])
})

test('参考音频写成 {ref_audio} 也算声明了去处', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-fake-'))
  try {
    fs.mkdirSync(path.join(dir, ID))
    const base = manifest({
      ...GOOD_CALL,
      argv: ['{engine_python}', '-m', 'fake.cli', '{text}', '{ref_audio}', '{output_path}'],
      bind: {},
    })
    base.capabilities.requires_reference_audio = true
    fs.writeFileSync(path.join(dir, ID, 'manifest.json'), JSON.stringify(base, null, 2))
    const script = `
      const { buildHostProfile } = require(${JSON.stringify(path.join(ROOT, 'lib/engines/hostProfile'))});
      try { process.stdout.write(JSON.stringify({ ok: buildHostProfile(${JSON.stringify(ID)}) })) }
      catch (e) { process.stdout.write(JSON.stringify({ err: e.message, errEn: e.messageEn || null })) }
    `
    const out = JSON.parse(execFileSync(process.execPath, ['-e', script], {
      cwd: ROOT, env: { ...process.env, ENGINES_DIR: dir }, encoding: 'utf-8',
    }))
    assert.equal(out.err, undefined, out.err)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('同一个槽位两处都写 ⇒ 当场拒，不等合成时发两遍', () => {
  rejects({
    ...GOOD_CALL,
    argv: ['{engine_python}', '-m', 'fake.cli', '{text}', '{output_path}'],
    bind: { output_path: '--output' },
  }, /同一个槽位声明了两次/)
})

test('argv 里认不出的占位符 ⇒ 当场拒，并列出认得的那几个', () => {
  rejects({
    ...GOOD_CALL,
    argv: ['{engine_python}', '-m', 'fake.cli', '{texts}', '{output_path}'],
  }, /\{texts\}.*\n?.*\{text\}|认得的只有/)
})

test('契约错误消息成对给：英文位不能是中文', () => {
  // 这一句会一路带到界面上（第 5 步的宿主启动失败），而界面可能正显示英文。
  //   英文位退回中文的话，英文界面里会嵌一段中文，读的人分不清那是原文还是缺陷。
  const err = hostContractError(ID, 'call.args.verbose', '这一项写错了。', 'this entry is malformed.')
  assert.equal(err.code, 'ENGINE_HOST_CONTRACT_INVALID')
  assert.equal(err.field, 'call.args.verbose')
  assert.ok(err.messageEn, '错误消息缺英文位')
  assert.doesNotMatch(err.messageEn, /[\u4e00-\u9fff]/, '英文位里不许出现中文')
  assert.match(err.messageEn, /verbose/, '英文位也要点名是哪个字段')
  // 拼出来的句子不该出现两个句号
  assert.doesNotMatch(err.message, /。。/, '中文消息不该有两个句号')
  assert.doesNotMatch(err.messageEn, /[.][.]/, '英文消息不该有两个句号')
})
