'use strict'

// probe.js 的行为守卫：上游项目读得出什么、读不出什么都如实上报，不替上游挑入口。
// 覆盖 pyproject 解析、入口与依赖清单探测、README 下载命令的三段拆分。
// 另有一条守卫钉住被测文件：具体引擎名只以拼接串出现在本测试里，不进实现。

const { test } = require('node:test')
const { extractDownloadCommands, parseDownloadCmd } = require('../core/wizardbridge')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const { probePyproject, probeProject, detectDependencyFile } =
  require('../core/probe.js')

// 一份结构完整的 pyproject（形状照真实的规范项目写）
const GOOD = `
[project]
name = "speechkit"
description = "x"
license = "Apache-2.0"
requires-python = ">=3.10"
dependencies = [
    "torch>=2.5.0",
    "torchaudio>=2.5.0",
]

[project.scripts]
speechkit = "speechkit.cli:main"

[project.optional-dependencies]
dev = ["pytest"]

[tool.setuptools.packages.find]
where = ["src"]
include = ["speechkit*"]
`

test('读出 [project.name] / [project.scripts] / src 布局', () => {
  const p = probePyproject(GOOD)
  assert.strictEqual(p.found, true)
  assert.strictEqual(p.name, 'speechkit')
  assert.deepStrictEqual(p.scripts,
    { speechkit: { module: 'speechkit.cli', attr: 'main' } })
  assert.strictEqual(p.srcRoot, 'src')
  assert.strictEqual(p.requiresPython, '>=3.10')
  assert.strictEqual(p.license, 'Apache-2.0')
})

test('提取不到就必须说没有 —— 不能返回半截默认值', () => {
  const p = probePyproject('')
  assert.strictEqual(p.found, false)
  assert.deepStrictEqual(p.scripts, {})
  assert.strictEqual(p.name, undefined)

  const p2 = probePyproject('[build-system]\nrequires = ["setuptools"]\n')
  assert.strictEqual(p2.found, true, 'section 是有的')
  assert.strictEqual(p2.name, undefined, '没有 [project.name] 就不该有包名')
  assert.deepStrictEqual(p2.scripts, {}, '没有 scripts 就是空')
})

test('null / 非字符串不能让探测器炸掉', () => {
  for (const bad of [null, undefined, 42, {}, []]) {
    const p = probePyproject(bad)
    assert.ok(p && typeof p === 'object')
    assert.strictEqual(p.name, undefined)
  }
})

// 核心：多命令时不许替用户挑
test('上游给多个命令时，如实说要人来挑，不自动选一个', () => {
  const multi = `
[project]
name = "thing"
[project.scripts]
thing = "thing.cli:main"
thing-web = "thing.web:main"
`
  const r = probeProject({ pyproject: multi, filenames: ['pyproject.toml'] })
  assert.ok(!('runtime.entry' in r.values),
    `自动挑了一个：${r.values['runtime.entry']}`)
  const u = r.unfilled.find((x) => x.key === 'runtime.entry')
  assert.ok(u, '必须报告「推不出来」')
  assert.ok(u.why.includes('thing-web'), '要把候选都列出来')
})

test('单命令，给它，并说清从哪读到的', () => {
  const r = probeProject({ pyproject: GOOD, filenames: ['pyproject.toml'] })
  assert.strictEqual(r.values['runtime.entry'], 'speechkit')
  assert.strictEqual(r.values['call.module'], 'speechkit')
  assert.ok(r.sources['runtime.entry'].includes('[project.scripts]'))
  assert.ok(r.sources['call.module'].includes('[project.name]'))
})

test('没有 scripts 时要说「上游只给 python API」，不能编一个入口', () => {
  const noScripts = `
[project]
name = "thing"
`
  const r = probeProject({ pyproject: noScripts, filenames: ['pyproject.toml'] })
  assert.ok(!('runtime.entry' in r.values))
  assert.ok(r.unfilled.some((x) => x.key === 'runtime.entry'))
  assert.strictEqual(r.values['call.module'], 'thing')
})

test('没有 [project.name] 时，退到 scripts 的模块名 —— 仍是读出来的', () => {
  const noName = `
[project.scripts]
thing = "thingpkg.cli:main"
`
  const r = probeProject({ pyproject: noName, filenames: ['pyproject.toml'] })
  assert.strictEqual(r.values['call.module'], 'thingpkg')
  assert.ok(r.sources['call.module'].includes('scripts'),
    '要说清是从 scripts 退出来的，不是从 name')
})

test('什么都没读到，全部进 unfilled，且 values 几乎是空的', () => {
  const r = probeProject({ pyproject: '', filenames: [] })
  assert.ok(!('call.module' in r.values))
  assert.ok(!('runtime.entry' in r.values))
  assert.ok(r.unfilled.length >= 2)
  for (const u of r.unfilled) {
    assert.ok(u.why && u.example, `${u.key} 缺 why 或 example`)
  }
})

// 包名兜底：元数据全无时用「顶层含 __init__.py 的目录」候选（由调用方扫好传入）
test('单候选兜底：填进去，但来源写清是目录扫描、是猜的', () => {
  const r = probeProject({ pyproject: '', filenames: [], packageDirs: ['mypkg'] })
  assert.strictEqual(r.values['call.module'], 'mypkg')
  const src = r.sources['call.module']
  assert.ok(src.includes('目录扫描'), `来源没说是扫描来的：${src}`)
  assert.ok(src.includes('猜'), `来源没说是猜的：${src}`)
})

test('多候选不替用户选：列出来还给他，选错安装与校验会全炸', () => {
  const r = probeProject({ pyproject: '', filenames: [], packageDirs: ['alpha', 'beta'] })
  assert.ok(!('call.module' in r.values), '替用户挑了一个')
  const u = r.unfilled.find((x) => x.key === 'call.module')
  assert.ok(u, '多候选时 call.module 必须仍在 unfilled')
  assert.ok(u.whyZh.includes('alpha') && u.whyZh.includes('beta'),
    `候选没列全：${u.whyZh}`)
  assert.ok(u.whyZh.includes('无法判断'), `没说清是平台判断不了：${u.whyZh}`)
})

test('零候选维持原文案：目录扫描没有收获时，不能换个说法就显得有把握', () => {
  const r = probeProject({ pyproject: '', filenames: [], packageDirs: [] })
  assert.ok(!('call.module' in r.values))
  const u = r.unfilled.find((x) => x.key === 'call.module')
  assert.ok(u.whyZh.includes('读不出来'), `文案变了：${u.whyZh}`)
})

test('元数据读到包名时，目录扫描不插队 —— 读到的永远比猜的优先', () => {
  const r = probeProject({ pyproject: GOOD, filenames: ['pyproject.toml'],
    packageDirs: ['something-else'] })
  assert.strictEqual(r.values['call.module'], 'speechkit')
  assert.ok(r.sources['call.module'].includes('[project.name]'),
    `来源被兜底覆盖了：${r.sources['call.module']}`)
})

test('packageDirs 里的噪声（空串、非字符串）不污染单候选判定', () => {
  const r = probeProject({ pyproject: '', filenames: [],
    packageDirs: ['  ', null, 42, 'onlypkg'] })
  assert.strictEqual(r.values['call.module'], 'onlypkg')
})

// 依赖清单探测 ： 决定装法
test('依赖清单：pyproject 优先，锁文件次之', () => {
  const r = detectDependencyFile(['README.md', 'requirements.txt', 'pyproject.toml'])
  assert.strictEqual(r.found, true)
  assert.strictEqual(r.primary.kind, 'pyproject')
  assert.strictEqual(r.all.length, 2)
})

test('只有 requirements.txt（老项目）也能认', () => {
  const r = detectDependencyFile(['requirements.txt'])
  assert.strictEqual(r.primary.kind, 'requirements')
})

test('一个都没有，如实说「没有」，不猜', () => {
  const r = detectDependencyFile(['README.md', 'assets/logo.png'])
  assert.strictEqual(r.found, false)
  // 只钉实质：确实说了「没有清单」。
  //   不钉「没找到 / 没有」这两个词 ： 措辞已统一成「未找到 / 未找到依赖清单」，
  //   断言跟着措辞变会无谓地红。
  // note 已双语化（英文为主 + noteZh 中文），断言走 noteZh，两边都要钉。
  assert.ok(/未找到|没找到|没有/.test(r.noteZh), r.noteZh)
  assert.ok(/No dependency manifest found/i.test(r.note), r.note)
  // 不许出现「平台不替你猜」这类内部术语（那是口吻问题）
  assert.ok(!/平台不替你猜|平台不会替你|——/.test(r.noteZh),
    `不许出现内部术语或破折号：${r.noteZh}`)
})

// note 是用户可见的（StepPrepare 的「依赖清单」栏直接渲染）
//   只列识别到的文件名，不得掺「因此用哪种装法」的判据。
test('依赖清单的 note 只列文件名，不说「因此用哪种装法」', () => {
  const r = detectDependencyFile(['pyproject.toml', 'uv.lock'])
  assert.strictEqual(r.note, 'pyproject.toml；uv.lock')
  assert.ok(!/uv pip|uv sync|conda env|pip install/.test(r.note),
    `note 不该包含装法（那是判据，属维护者信息）：${r.note}`)
})

test('conda 环境文件能被认出来', () => {
  assert.strictEqual(detectDependencyFile(['environment.yml']).primary.kind, 'conda')
})

// 纪律
test('probe.js 活代码里不许出现任何具体引擎名', () => {
  const FORBIDDEN = ['gpt' + '-sovits', 'index' + 'tts2', 'cosy' + 'voice',
    'vox' + 'cpm', 'chat' + 'tts']
  const src = fs.readFileSync(path.join(__dirname, '..', 'core', 'probe.js'), 'utf-8')
  const code = src.split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  for (const bad of FORBIDDEN) {
    assert.ok(!code.toLowerCase().includes(bad), `出现了「${bad}」`)
  }
})

// 上游的下载命令提取出来必须拆成三段（工具 / 模型 / 目录），目标目录用户可改。
const README_MD = [
  '### 3. Download Models',
  '',
  '```',
  '# IndexTTS-2.5',
  'hf download IndexTeam/IndexTTS-2.5 --local-dir=checkpoints',
  'modelscope download --model IndexTeam/IndexTTS-2.5 --local_dir checkpoints',
  '```',
  '',
  'not a download: pip install -r requirements.txt',
].join('\n')

test('README 里的下载命令被提取，且拆成三段（可改目录）', () => {
  const cmds = extractDownloadCommands(README_MD)
  assert.strictEqual(cmds.length, 2, `应提取到 2 条：${JSON.stringify(cmds)}`)
  // 工具 / 模型 / 目录 三段都有
  const hf = cmds.find((c) => c.tool === 'hf')
  assert.ok(hf, '要认得 hf')
  assert.strictEqual(hf.repo, 'IndexTeam/IndexTTS-2.5')
  assert.strictEqual(hf.dir, 'checkpoints')
  const ms = cmds.find((c) => c.tool === 'modelscope')
  assert.ok(ms, '要认得 modelscope')
  assert.strictEqual(ms.repo, 'IndexTeam/IndexTTS-2.5')
  assert.strictEqual(ms.dir, 'checkpoints')
})

test('认不出的写法如实返回 null（不猜 = 不替上游编下载方式）', () => {
  assert.strictEqual(parseDownloadCmd('pip install -r req.txt'), null)
  assert.strictEqual(parseDownloadCmd('hf upload something'), null)
  assert.strictEqual(parseDownloadCmd('modelscope download'), null)
  // hf 缺仓库名，认不出
  assert.strictEqual(parseDownloadCmd('hf download --local-dir=x'), null)
})

test('提取结果必须带 dir 字段（否则界面没法让用户改目录）', () => {
  for (const c of extractDownloadCommands(README_MD)) {
    assert.ok('dir' in c,
      `这条没有 dir 字段，界面没法让用户改目标目录：${JSON.stringify(c)}`)
    assert.ok('repo' in c && 'tool' in c)
  }
})

test('不是下载命令的（pip install）不许被当模型下载', () => {
  assert.strictEqual(extractDownloadCommands('pip install -r requirements.txt').length, 0)
  assert.strictEqual(extractDownloadCommands('uv sync --all-extras').length, 0)
})

// snapshot_download 在 modelscope 与 huggingface_hub 里同名，来源只能看同一段代码里的 import
test('snapshot_download：同一个代码块里的 import 决定来源', () => {
  const fence = (body) => '```python\n' + body + '\n```\n'
  const md = [
    fence("from modelscope import snapshot_download\nsnapshot_download('org/ms-repo', local_dir='ckpt')"),
    fence("from huggingface_hub import (\n    hf_hub_download,\n    snapshot_download,\n)\nsnapshot_download('org/hf-repo')"),
    fence("import huggingface_hub\nhuggingface_hub.snapshot_download('org/hf-dotted')"),
    fence("from modelscope.hub.snapshot_download import snapshot_download\nsnapshot_download('org/ms-sub')"),
    fence("snapshot_download('org/no-import')"),
    fence("from modelscope import snapshot_download\nfrom huggingface_hub import snapshot_download\nsnapshot_download('org/both')"),
  ].join('\n')
  const got = Object.fromEntries(extractDownloadCommands(md).map((c) => [c.repo, c]))
  assert.strictEqual(got['org/ms-repo'].tool, 'snapshot')
  assert.strictEqual(got['org/ms-repo'].source, 'modelscope')
  assert.strictEqual(got['org/ms-repo'].dir, 'ckpt')
  assert.strictEqual(got['org/hf-repo'].source, 'hf')
  assert.strictEqual(got['org/hf-dotted'].source, 'hf')
  assert.strictEqual(got['org/ms-sub'].source, 'modelscope')
  assert.strictEqual(got['org/no-import'].source, 'unknown', '看不出 import 的不许猜')
  assert.strictEqual(got['org/both'].source, 'unknown', '两个库都导入时不许挑一个')
})

test('snapshot_download：同一块里先后给出两种来源，按 import 分组判', () => {
  // README 常把「魔搭一组、Hugging Face 一组」并排列在同一个代码块里。
  //   整块交给来源判定会同时看到两个库，旧规则只能 unknown；分组后每组应各自有来源。
  const md = [
    '```python',
    'from modelscope import snapshot_download',
    "snapshot_download('iic/CosyVoice2-0.5B', local_dir='pretrained_models/CosyVoice2-0.5B')",
    'from huggingface_hub import snapshot_download',
    "snapshot_download('FunAudioLLM/CosyVoice2-0.5B', local_dir='pretrained_models/CosyVoice2-0.5B')",
    '```',
  ].join('\n')
  const got = Object.fromEntries(extractDownloadCommands(md).map((c) => [c.repo, c]))
  assert.strictEqual(got['iic/CosyVoice2-0.5B'].source, 'modelscope')
  assert.strictEqual(got['FunAudioLLM/CosyVoice2-0.5B'].source, 'hf')
})

test('snapshot_download：别的代码块里的 import 不算数', () => {
  const md = '```python\nfrom modelscope import snapshot_download\n```\n\n'
    + '```python\nsnapshot_download("org/other-block")\n```\n'
  const [c] = extractDownloadCommands(md)
  assert.strictEqual(c.repo, 'org/other-block')
  assert.strictEqual(c.source, 'unknown')
})

test('CLI 形态自带来源；parseDownloadCmd 不给上下文时只看命令本身', () => {
  assert.strictEqual(parseDownloadCmd('hf download org/a --local-dir=x').source, 'hf')
  assert.strictEqual(parseDownloadCmd('modelscope download --model org/b --local_dir x').source, 'modelscope')
  assert.strictEqual(parseDownloadCmd("snapshot_download('org/c')").source, 'unknown')
  assert.strictEqual(
    parseDownloadCmd("snapshot_download('org/d')", 'from huggingface_hub import snapshot_download').source, 'hf')
})

// 上游把权重下载写在单独的安装文档里（README 只放一句「去 docs 看」）很常见。
//   兜底是同一个提取器加宽取材范围：有界的文档候选清单 + docs/ 一层子目录。
//   这里锁两件事：候选清单包含常见位置；兜底只在 README 一个命令都没读到时才跑。
test('安装文档兜底：候选清单与触发条件都被钉住', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'core', 'wizardbridge.js'), 'utf8')
  assert.match(src, /const DOC_CANDIDATES = \[[^\]]*'docs\/en\/install\.md'[^\]]*\]/,
    '按语言分目录的仓库最常见，这一项要在清单里')
  assert.match(src, /dlScripts\.length === 0 && readmeCmds\.length === 0/,
    'README 已经给出命令时不再去读安装文档')
  assert.match(src, /downloader_cmds: readmeCmds,[\s\S]{0,120}docs_scanned: docsScanned,/,
    '要如实说出读过哪些文档，不能悄悄换取材范围')
})

test('安装文档里的命令：仓库与目标目录都拆得出来', () => {
  const DOC = `## Download Weights

\`\`\`bash
hf download fishaudio/drama-3 --local-dir checkpoints/drama-3
hf download fishaudio/s2-pro --local-dir checkpoints/s2-pro
\`\`\`
`
  const cmds = extractDownloadCommands(DOC)
  assert.equal(cmds.length, 2)
  assert.deepStrictEqual(cmds.map((c) => c.repo), ['fishaudio/drama-3', 'fishaudio/s2-pro'])
  assert.deepStrictEqual(cmds.map((c) => c.dir), ['checkpoints/drama-3', 'checkpoints/s2-pro'],
    '目录要原样带出来，落点靠它决定')
  assert.ok(cmds.every((c) => c.tool === 'hf'))
})

// 上游把权重打包进 release 时，仓库里没有下载脚本，README 也不列文件。
//   兜底只读最新一个 release 的资产清单，且只在两条主路径都没结果时才多打一次 API。
test('release 资产兜底：触发条件与响应字段被钉住', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'core', 'wizardbridge.js'), 'utf8')
  assert.match(src, /releases\/latest/, '只读最新一个 release，不翻历史')
  assert.match(src, /dlScripts\.length === 0 && readmeCmds\.length === 0/,
    '有脚本或 README 命令时不再多打一次 API')
  assert.match(src, /release_assets: releaseAssets,/, '响应要如实带出探测结果')
})

// 上游不写下载命令、只在文档里贴模型页链接，是很常见的形态。
//   这里只认 URL 形状，不判断链接指向的是不是权重：候选交给人选。
test('模型页链接：HF 与魔搭都认，非模型页与重复项排除', () => {
  const { extractRepoLinks } = require('../core/wizardbridge.js')
  const md = `
Weights: https://huggingface.co/Org/Model-A/tree/main and
https://huggingface.co/Org/Model-A again.
Mirror: https://www.modelscope.cn/models/iic/CosyVoice2-0.5B
Demo: https://huggingface.co/spaces/Org/Demo
Docs: https://huggingface.co/docs/transformers/index
File: https://huggingface.co/Org/Model-B/resolve/main/config.json
`
  const links = extractRepoLinks(md)
  assert.deepStrictEqual(links.map((l) => l.tool + ':' + l.repo),
    ['hf:Org/Model-A', 'modelscope:iic/CosyVoice2-0.5B', 'hf:Org/Model-B'])
  assert.deepStrictEqual(links.map((l) => l.url), [
    'https://huggingface.co/Org/Model-A',
    'https://modelscope.cn/models/iic/CosyVoice2-0.5B',
    'https://huggingface.co/Org/Model-B',
  ])
})

test('模型页链接：响应里带出候选，且与已有下载命令去重', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'core', 'wizardbridge.js'), 'utf8')
  assert.match(src, /repo_links: repoLinks,/)
  assert.match(src, /!readmeCmds\.some\(\(c\) => c\.repo === l\.repo\)/,
    '已经在命令里出现的仓库不再重复列为候选')
  assert.match(src, /extractRepoLinks\(\[readmeText, \.\.\.docTexts\]/,
    'README 与安装文档都作为取材范围')
})

// 未认证 GitHub API 只有 60 次/小时，连续探测十来个仓库就会限流。
//   原来各端点静默返回 null，界面看起来像「上游没给」，实际是没读到。
test('GitHub 请求头：有令牌就带上，没有令牌不编造', () => {
  const { githubHeaders } = require('../core/wizardbridge.js').__test__
  const before = { GITHUB_TOKEN: process.env.GITHUB_TOKEN, GH_TOKEN: process.env.GH_TOKEN }
  try {
    delete process.env.GITHUB_TOKEN
    delete process.env.GH_TOKEN
    assert.strictEqual(githubHeaders().authorization, undefined)
    process.env.GITHUB_TOKEN = 'unit-test-token'
    assert.strictEqual(githubHeaders().authorization, 'Bearer unit-test-token')
    assert.strictEqual(githubHeaders({ accept: 'x' }).accept, 'x')
  } finally {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
})

test('限流不再静默：三处 API 端点都把限流如实报出来', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'core', 'wizardbridge.js'), 'utf8')
  assert.match(src, /resolve\(\{ limited: true \}\)/, '限流要返回可辨认的标记')
  assert.match(src, /release 资产这次没读到；结果不是/, 'release 限流不能显示成「上游没有」')
  assert.match(src, /docs 子目录这次没读全/, '安装文档限流也要如实说明')
  assert.strictEqual((src.match(/headers: githubHeaders\(\)/g) || []).length, 3,
    '三个 API 端点都要走同一个公共请求头')
})

test('可选依赖按组保留，且不计入运行时 dependencies', () => {
  const py = [
    '[project]',
    'name = "speechkit"',
    'dependencies = [',
    '    "numpy>=1.26.0",',
    ']',
    '',
    '[project.optional-dependencies]',
    'cpu = [',
    '    "torch>=2.2",',
    '    "torchaudio>=2.2.0",',
    ']',
    'dev = ["pytest"]',
    'zh = ["pypinyin>=0.40.0", "spacy_pkuseg>=1.0.1"]',
    '',
    '[tool.uv.sources]',
    'torch = [',
    '    { index = "pytorch-cpu", extra = "cpu" },',
    ']',
  ].join('\n')
  const p = probePyproject(py)
  assert.deepStrictEqual(p.dependencies, ['numpy>=1.26.0'])
  assert.deepStrictEqual(p.optionalDependencies.cpu, ['torch>=2.2', 'torchaudio>=2.2.0'])
  assert.deepStrictEqual(p.optionalDependencies.dev, ['pytest'])
  assert.deepStrictEqual(p.optionalDependencies.zh, ['pypinyin>=0.40.0', 'spacy_pkuseg>=1.0.1'])
})
