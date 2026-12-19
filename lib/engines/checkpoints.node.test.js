'use strict'

// lib/engines/checkpoints.js 的测试。
//
// 这里造的 profile 是手搓的对象，不是从 engines/ 里读出来的名片。
//   理由和 parseParamSchema 的测试一样：造一台假引擎要往 engines/ 里写目录，
//   而那一层有目录清点守卫盯着（root_layout / realManifests）。手搓对象能把
//   三态的每一支都精确摆出来，真名片做不到（真名片的底模在不在取决于跑测试
//   的这台机器上有没有下过模型：那种测试今天绿明天红）。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  checkpointStatus, describeCheckpointStatus, resolveCheckpointsDir, resolveWeightsLocation,
} = require('./checkpoints')
const { resolveEnginePython } = require('./platformPaths')

function tmpdir(name) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `aurivox-ckpt-${name}-`))
  test.after?.(() => { try { fs.rmSync(d, { recursive: true, force: true }) } catch (_) {} })
  // 默认给一台「下载过的」假引擎：落点 = models/x（下载记录）。
  writeSnapshot(d, 'fake-engine', 'models/x')
  return d
}

// 写一条下载记录（engines/<id>/wizard.json）：落点由记录承载，名片不再声明权重位。
function writeSnapshot(root, id, downloadDir) {
  const dir = path.join(root, 'engines', id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'wizard.json'), JSON.stringify({ downloadDir }))
}

function profileOf(over = {}) {
  return {
    id: 'fake-engine',
    dir: '/nowhere/engines/fake-engine',
    runtime: null,
    models: null,
    ...over,
  }
}

// 三态。 三条都得在：把 null 糊成 false/true 正是这个文件要防的那个 bug。

test('ready === true：名片点名的文件一个不少', () => {
  const root = tmpdir('ok')
  fs.mkdirSync(path.join(root, 'engines', 'fake-engine', 'models/x'), { recursive: true })
  fs.writeFileSync(path.join(root, 'engines', 'fake-engine', 'models/x/config.yaml'), 'a')
  fs.mkdirSync(path.join(root, 'engines', 'fake-engine', 'models/x/sub'))

  const st = checkpointStatus(profileOf({
    // 目录也算「在」：上游的底模清单里确实有整个目录算一项的情况。
    models: { checkpoints_env: null, required: ['config.yaml', 'sub'], hint: null, source: null },
  }), { env: {}, appDir: root })

  assert.strictEqual(st.ready, true)
  assert.deepStrictEqual(st.missing, [])
  assert.strictEqual(st.exists, true)
  assert.strictEqual(st.is_dir, true)
  assert.strictEqual(st.reason, null)
})

test('ready === false：目录在但点名的文件缺了，且 reason 要点名说缺哪个', () => {
  const root = tmpdir('missing')
  fs.mkdirSync(path.join(root, 'engines', 'fake-engine', 'models/x'), { recursive: true })
  fs.writeFileSync(path.join(root, 'engines', 'fake-engine', 'models/x/config.yaml'), 'a')

  const st = checkpointStatus(profileOf({
    models: { checkpoints_env: null, required: ['config.yaml', 'gpt.pth'], hint: null, source: null },
  }), { env: {}, appDir: root })

  assert.strictEqual(st.ready, false)
  assert.deepStrictEqual(st.missing, ['gpt.pth'])
  // 「底模不齐」这四个字不够：缺哪个必须写出来，否则人得自己一个个对。
  assert.match(st.reason, /gpt\.pth/)
})

test('ready === false：目录根本不存在，reason 里要有绝对路径', () => {
  const root = tmpdir('nodir')
  const st = checkpointStatus(profileOf({
    models: { checkpoints_env: null, required: ['a'], hint: null, source: null },
  }), { env: {}, appDir: root })

  assert.strictEqual(st.ready, false)
  assert.strictEqual(st.exists, false)
  // 人要去放文件，就必须知道放到哪。相对路径在这里是没用的。
  assert.ok(st.reason.includes(st.abs_path))
  assert.ok(path.isAbsolute(st.abs_path))
})

test('ready === false：路径存在但是个文件不是目录', () => {
  const root = tmpdir('file')
  fs.rmSync(path.join(root, 'engines', 'fake-engine', 'models', 'x'), { recursive: true, force: true })
  fs.mkdirSync(path.join(root, 'engines', 'fake-engine', 'models'), { recursive: true })
  fs.writeFileSync(path.join(root, 'engines', 'fake-engine', 'models', 'x'), 'not a dir')

  const st = checkpointStatus(profileOf({
    models: { checkpoints_env: null, required: ['a'], hint: null, source: null },
  }), { env: {}, appDir: root })

  assert.strictEqual(st.ready, false)
  assert.strictEqual(st.exists, true)
  assert.strictEqual(st.is_dir, false)
})

test('没有下载记录 ⇒ 约定兜底缺失（红，带第 3 步指引）', () => {
  const root = tmpdir('undeclared')
  // 没走过第 3 步 ⇒ 没有记录 ⇒ 落点 = 约定兜底；底模在哪是确定的，状态该红就红。
  fs.rmSync(path.join(root, 'engines', 'fake-engine', 'wizard.json'), { force: true })
  const st = checkpointStatus(profileOf({ runtime: { python: 'x' } }),
    { env: {}, appDir: root })

  assert.strictEqual(st.ready, false)
  assert.strictEqual(st.declared, true)
  assert.strictEqual(st.path_source, 'default')
  assert.match(st.reason, /约定兜底/)
  assert.match(st.reason, /第 3 步/)
})

test('ready === null：目录在但 required 空 —— 平台不猜哪些文件算齐', () => {
  const root = tmpdir('norequired')
  fs.mkdirSync(path.join(root, 'engines', 'fake-engine', 'models/x'), { recursive: true })
  fs.writeFileSync(path.join(root, 'engines', 'fake-engine', 'models/x/whatever.bin'), 'a')

  const st = checkpointStatus(profileOf({
    models: { checkpoints_env: null, required: [], hint: null, source: null },
  }), { env: {}, appDir: root })

  // 这里返回 true 等于替名片作者担保他没说过的事；返回 false 等于让一台
  //   其实好好的引擎永远挂红灯。只能是"说不出来"。
  assert.strictEqual(st.ready, null)
  assert.strictEqual(st.exists, true)
  assert.strictEqual(st.entries, 1)
})

test('显式声明的无需本地权重（no_local_weights）⇒ ready === true，不要求目录存在', () => {
  const root = tmpdir('nolocal')
  const st = checkpointStatus(profileOf({
    models: { checkpoints_env: null, required: [], no_local_weights: true, hint: '云端合成', source: null },
  }), { env: {}, appDir: root })

  assert.strictEqual(st.no_local_weights, true)
  assert.strictEqual(st.ready, true)
  assert.strictEqual(st.reason, null)
  assert.deepStrictEqual(st.missing, [])
  assert.match(describeCheckpointStatus(st), /无需检查/)
})

test('models 段整个没写，也只能是"说不出来"，且不许抛', () => {
  const root = tmpdir('nomodels')
  fs.mkdirSync(path.join(root, 'engines', 'fake-engine', 'models/x'), { recursive: true })
  const st = checkpointStatus(profileOf({ models: null }),
    { env: {}, appDir: root })
  assert.strictEqual(st.ready, null)
  assert.deepStrictEqual(st.required, [])
  assert.strictEqual(st.hint, null)
  assert.strictEqual(st.source, null)
})

//  落点来源：第 3 步快照优先，其次名片写的 runtime.checkpoints


test('resolveCheckpointsDir 单独也能用（它是这里唯一的路径真相）', () => {
  const root = tmpdir('resolve')
  const loc = resolveCheckpointsDir(profileOf(), {}, root)
  assert.strictEqual(loc.declared, 'engines/fake-engine/models/x')
  assert.strictEqual(loc.path_source, 'record')
  assert.ok(path.isAbsolute(loc.abs_path))
})

test('没有下载记录时回落到名片写的 runtime.checkpoints（存量名片仍可用）', () => {
  const root = tmpdir('fallback')
  fs.rmSync(path.join(root, 'engines', 'fake-engine', 'wizard.json'), { force: true })
  fs.mkdirSync(path.join(root, 'models/from-card'), { recursive: true })
  fs.writeFileSync(path.join(root, 'models/from-card/config.yaml'), 'a')

  const st = checkpointStatus(profileOf({
    runtime: { checkpoints: 'models/from-card' },
    models: { checkpoints_env: null, required: ['config.yaml'], hint: null, source: null },
  }), { env: {}, appDir: root })

  assert.strictEqual(st.ready, true)
  assert.strictEqual(st.path_source, 'manifest')
  assert.strictEqual(st.abs_path, path.join(root, 'models/from-card'))
})

test('记录在时以记录为准，名片写的那一项不参与', () => {
  const root = tmpdir('snapshot-wins')
  fs.mkdirSync(path.join(root, 'engines', 'fake-engine', 'models/x'), { recursive: true })
  fs.writeFileSync(path.join(root, 'engines', 'fake-engine', 'models/x/config.yaml'), 'a')

  const st = checkpointStatus(profileOf({
    runtime: { checkpoints: 'models/elsewhere' },
    models: { checkpoints_env: null, required: ['config.yaml'], hint: null, source: null },
  }), { env: {}, appDir: root })

  assert.strictEqual(st.ready, true)
  assert.strictEqual(st.path_source, 'record')
  assert.strictEqual(st.abs_path, path.join(root, 'engines/fake-engine/models/x'))
})

test('记录与名片都没有 ⇒ 落到约定兜底目录，来源 default', () => {
  const root = tmpdir('convention')
  fs.rmSync(path.join(root, 'engines', 'fake-engine', 'wizard.json'), { force: true })

  const loc = resolveWeightsLocation(root, 'fake-engine', '')
  assert.strictEqual(loc.path, 'engines/fake-engine/checkpoints')
  assert.strictEqual(loc.source, 'default')

  // 约定兜底是确定答案：底模在哪是确定的，齐不齐如实报缺。
  const st = checkpointStatus(profileOf({ runtime: { python: 'x' } }), { env: {}, appDir: root })
  assert.strictEqual(st.ready, false)
  assert.strictEqual(st.declared, true)
})

test('记录坏值一律视为无记录：绝对路径 / 带 .. / 空串', () => {
  const root = tmpdir('badrecord')
  const write = (v) => {
    fs.mkdirSync(path.join(root, 'engines', 'fake-engine'), { recursive: true })
    fs.writeFileSync(path.join(root, 'engines', 'fake-engine', 'wizard.json'),
      JSON.stringify({ downloadDir: v }))
  }
  // 名片声明在：坏记录被跳过，落到名片。
  // 绝对路径样例按平台取：'D:/x' 在非 Windows 宿主上不算绝对路径，拒不了它。
  const ABS = process.platform === 'win32' ? 'D:/elsewhere/x' : '/elsewhere/x'
  for (const bad of [ABS, '../escape', '   ']) {
    write(bad)
    const loc = resolveWeightsLocation(root, 'fake-engine', 'models/from-card')
    assert.strictEqual(loc.source, 'manifest', `坏值 ${JSON.stringify(bad)} 应跳过记录`)
  }
  // 名片也没写：落到约定兜底。
  write('../escape')
  const loc = resolveWeightsLocation(root, 'fake-engine', '')
  assert.strictEqual(loc.source, 'default')
})

test('记录的来源字段落进 record_source；不认识的来源不编造', () => {
  const root = tmpdir('recordsource')
  const write = (extra) => {
    fs.mkdirSync(path.join(root, 'engines', 'fake-engine'), { recursive: true })
    fs.writeFileSync(path.join(root, 'engines', 'fake-engine', 'wizard.json'),
      JSON.stringify(Object.assign({ downloadDir: 'checkpoints' }, extra)))
  }
  write({ source: 'manual' })
  assert.strictEqual(resolveWeightsLocation(root, 'fake-engine', '').record_source, 'manual')
  write({ source: '瞎写的' })
  assert.strictEqual(resolveWeightsLocation(root, 'fake-engine', '').record_source, null)
  write({})
  assert.strictEqual(resolveWeightsLocation(root, 'fake-engine', '').record_source, null)
})

test('id 非法 ⇒ 解析器返回 null（不存在这样的引擎目录）', () => {
  const root = tmpdir('badid')
  assert.strictEqual(resolveWeightsLocation(root, '', ''), null)
  assert.strictEqual(resolveWeightsLocation(root, '../evil', ''), null)
  assert.strictEqual(resolveWeightsLocation(root, 'a/b', ''), null)
})

test('名片声明绝对路径 ⇒ 原样采用（直接消费 profile 的调用方与测试依赖它）', () => {
  const root = tmpdir('absdeclared')
  fs.rmSync(path.join(root, 'engines', 'fake-engine', 'wizard.json'), { force: true })
  const loc = resolveWeightsLocation(root, 'fake-engine', 'D:/elsewhere/cp')
  assert.strictEqual(loc.path, 'D:/elsewhere/cp')
  assert.strictEqual(loc.source, 'manifest')
})

//  取回办法：平台只填占位符，不生成命令

test('source.command 的占位符被填成绝对路径，且原样搬运不改写', () => {
  const root = tmpdir('source')
  const st = checkpointStatus(profileOf({
    models: {
      checkpoints_env: null,
      required: ['a'],
      hint: '自己下',
      source: {
        url: 'https://example.invalid/m',
        license_gate: true,
        command: ['some-downloader', 'get', '--out', '{checkpoints}', '--from', '{root}'],
        cwd: 'root',
      },
    },
  }), { env: {}, appDir: root })

  assert.deepStrictEqual(st.source.command,
    ['some-downloader', 'get', '--out', path.resolve(root, 'engines/fake-engine/models/x'), '--from', root])
  assert.strictEqual(st.source.cwd, root)
  assert.strictEqual(st.source.license_gate, true)
  assert.strictEqual(st.hint, '自己下')
})

test('source.command 的 {engine_python} 按平台展开成虚拟环境里的解释器', () => {
  const root = tmpdir('srcpy')
  const st = checkpointStatus(profileOf({
    dir: path.join(root, 'engines', 'fake-engine'),
    runtime: { python: 'engines/fake-engine/.venv' },
    models: {
      checkpoints_env: null,
      required: ['a'],
      hint: null,
      source: {
        url: null,
        license_gate: false,
        command: ['{engine_python}', '-m', 'downloader', '--out', '{checkpoints}'],
        cwd: 'engine_dir',
      },
    },
  }), { env: {}, appDir: root })

  assert.strictEqual(st.source.command[0],
    resolveEnginePython(root, 'engines/fake-engine/.venv', process.platform))
})

test('cwd 默认 engine_dir，填的是引擎目录不是项目根', () => {
  const root = tmpdir('cwd')
  const st = checkpointStatus(profileOf({
    dir: path.join(root, 'engines', 'fake-engine'),
    models: {
      checkpoints_env: null,
      required: ['a'],
      hint: null,
      source: {
        url: null,
        license_gate: false,
        command: ['d', '{engine_dir}', '{checkpoints}'],
        cwd: 'engine_dir',
      },
    },
  }), { env: {}, appDir: root })

  assert.strictEqual(st.source.cwd, path.join(root, 'engines', 'fake-engine'))
  assert.strictEqual(st.source.command[1], path.join(root, 'engines', 'fake-engine'))
})

test('名片只写了 url 没写 command —— command 是 null，不许平台自己编一条', () => {
  const root = tmpdir('nocmd')
  const st = checkpointStatus(profileOf({
    models: {
      checkpoints_env: null,
      required: ['a'],
      hint: '手动放',
      source: { url: 'https://example.invalid/m', license_gate: false, command: null, cwd: 'engine_dir' },
    },
  }), { env: {}, appDir: root })

  assert.strictEqual(st.source.command, null)
  assert.strictEqual(st.source.url, 'https://example.invalid/m')
})

//  只验不建

test('查一遍不会把目录建出来 —— 这里只验不建', () => {
  const root = tmpdir('readonly')
  writeSnapshot(root, 'fake-engine', 'models/x/y/z')
  checkpointStatus(profileOf({
    models: { checkpoints_env: null, required: ['a'], hint: null, source: null },
  }), { env: {}, appDir: root })
  assert.strictEqual(fs.existsSync(path.join(root, 'models')), false)
})

//  一句人话：两个消费者共用一处

test('describeCheckpointStatus 三态各说各的话，且都不是空字符串', () => {
  const a = describeCheckpointStatus({ ready: true, abs_path: '/x', reason: null })
  const b = describeCheckpointStatus({ ready: false, abs_path: '/x', reason: '少了 1 个文件：gpt.pth' })
  const c = describeCheckpointStatus({ ready: null, abs_path: null, reason: null })
  for (const s of [a, b, c]) assert.ok(typeof s === 'string' && s.trim())
  assert.notStrictEqual(a, b)
  assert.notStrictEqual(b, c)
  assert.notStrictEqual(a, c)
  assert.match(b, /gpt\.pth/)
})

// 守卫：这个文件里不许出现任何引擎名、任何下载器名
// 这条不是洁癖。一旦某个具体引擎或某个具体下载器的名字进了 lib/，
// 「接引擎不用碰 lib/」就破了：而破的那一刻没有任何测试会红，
// 除了这一条。同类守卫在 profile.js / paramTable.js 上都有。

test('lib/engines/checkpoints.js 里不许写死引擎名或下载器名', () => {
  const src = fs.readFileSync(path.join(__dirname, 'checkpoints.js'), 'utf8')
  // 先剥注释：注释里讲历史（比如"以前只有 GPT-SoVITS 有底模"）是允许的，
  // 真正要禁的是代码里出现这些名字。剥注释再 grep 的手法同 verify_ac.py。
  const code = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')

  const banned = [
    'gpt-sovits', 'gpt_sovits', 'sovits', 'indextts', 'index-tts',
    'modelscope', 'huggingface', 'hf_hub', 'git-lfs', 'gsv_pretrained',
  ]
  for (const name of banned) {
    assert.ok(!code.toLowerCase().includes(name),
      `checkpoints.js 的代码里出现了 ${name} —— 底模这件事必须由名片说，` +
      '平台一旦认识某个具体引擎或某个具体下载器，接下一台就得改 lib/。')
  }
})

// ---- 下载中间态：.tmp 在不在，决定「继续下载」还是「需要下载」 ----

test('只有 .tmp 没有正式文件 ⇒ 下载未完成，与「从没下过」分开说', () => {
  const root = tmpdir('partial')
  fs.mkdirSync(path.join(root, 'engines', 'fake-engine', 'models/x'), { recursive: true })
  fs.writeFileSync(path.join(root, 'engines', 'fake-engine', 'models/x/model.bin.tmp'), 'half')

  const st = checkpointStatus(profileOf({
    models: { checkpoints_env: null, required: ['model.bin'], hint: null, source: null },
  }), { env: {}, appDir: root })

  assert.strictEqual(st.ready, false)
  assert.deepStrictEqual(st.missing, [], '有 .tmp 不算「缺失」，不能让人从头再下一遍')
  assert.deepStrictEqual(st.partial, ['model.bin'])
  assert.match(st.reason, /没下完/)
  assert.match(st.reason, /继续下载/)
})

test('正式文件在、旁边有 .tmp ⇒ 通过；.tmp 只做提示，不影响判定', () => {
  const root = tmpdir('stale')
  fs.mkdirSync(path.join(root, 'engines', 'fake-engine', 'models/x'), { recursive: true })
  fs.writeFileSync(path.join(root, 'engines', 'fake-engine', 'models/x/model.bin'), 'full')
  fs.writeFileSync(path.join(root, 'engines', 'fake-engine', 'models/x/model.bin.tmp'), 'leftover')

  const st = checkpointStatus(profileOf({
    models: { checkpoints_env: null, required: ['model.bin'], hint: null, source: null },
  }), { env: {}, appDir: root })

  assert.strictEqual(st.ready, true, '文件已经就位，残留的 .tmp 不该把结论改成不完整')
  assert.deepStrictEqual(st.stale_tmp, ['model.bin'])
})

test('名片把临时文件名写进 required ⇒ 单独标出来，指向名片而不是盘', () => {
  const root = tmpdir('declaredtmp')
  fs.mkdirSync(path.join(root, 'engines', 'fake-engine', 'models/x'), { recursive: true })
  fs.writeFileSync(path.join(root, 'engines', 'fake-engine', 'models/x/model.bin'), 'full')

  const st = checkpointStatus(profileOf({
    models: { checkpoints_env: null, required: ['model.bin.tmp'], hint: null, source: null },
  }), { env: {}, appDir: root })

  assert.strictEqual(st.ready, false)
  assert.deepStrictEqual(st.declared_tmp, ['model.bin.tmp'])
})

test('两样都没有 ⇒ 判缺失（这才是真的需要下载）', () => {
  const root = tmpdir('absent')
  fs.mkdirSync(path.join(root, 'engines', 'fake-engine', 'models/x'), { recursive: true })

  const st = checkpointStatus(profileOf({
    models: { checkpoints_env: null, required: ['model.bin'], hint: null, source: null },
  }), { env: {}, appDir: root })

  assert.strictEqual(st.ready, false)
  assert.deepStrictEqual(st.missing, ['model.bin'])
  assert.deepStrictEqual(st.partial, [])
  assert.match(st.reason, /需要下载/)
})

test('⭐ 名片点名的环境变量顶掉下载记录与声明：设了它就是要去那个位置', () => {
  const root = tmpdir('env-wins')
  const p = profileOf({
    runtime: { checkpoints: 'models/declared' },
    models: { checkpoints_env: 'FAKE_CK', required: [], hint: null, source: null },
  })
  // 三个来处同时存在，env 赢：它是部署时的显式口令。
  const loc = resolveCheckpointsDir(p, { FAKE_CK: 'D:/elsewhere/weights' }, root)
  assert.strictEqual(loc.path_source, 'env:FAKE_CK')
  assert.strictEqual(loc.abs_path, path.resolve(root, 'D:/elsewhere/weights'))
  assert.strictEqual(loc.record_source, null, '走了 env 就不再声称来自下载记录')
})

test('名片点了环境变量但环境里没有它 ⇒ 照旧按记录、声明、兜底的顺序走', () => {
  const root = tmpdir('env-missing')
  const p = profileOf({
    runtime: { checkpoints: 'models/declared' },
    models: { checkpoints_env: 'FAKE_CK', required: [], hint: null, source: null },
  })
  const loc = resolveCheckpointsDir(p, {}, root)
  assert.strictEqual(loc.path_source, 'record', '没设 env 就还是下载记录说了算')
})
