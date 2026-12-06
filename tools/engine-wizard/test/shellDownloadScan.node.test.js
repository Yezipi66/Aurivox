'use strict'

// .sh / .ps1 脚本里声明的模型下载地址：通用解析能力，不针对任何具体引擎的
//   变量名或函数名写死判断。一份真实存在的上游 install.ps1/install.sh 只是验证
//   这套逻辑时用的真实样本（见 classifyRepoUrl/scanShellDownloadUrls 的函数
//   注释），本文件的夹具故意用跟它不一样的变量名、函数名，证明识别能力
//   不依赖具体项目的命名习惯。
//
// 本文件守三处：
//   ① classifyRepoUrl：URL 归一成 {tool, repo}，README/.py/.sh/.ps1 共用一份判据；
//   ② scanShellDownloadUrls：变量赋值收集（含多分支多次赋值）、下载调用识别
//     （原生命令 + 自定义壳函数）、解压落点追踪；
//   ③ 环境操作（pip/conda install）不应被误判为下载候选。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  classifyRepoUrl, scanShellDownloadUrls, shellRepoRows,
  mergeRepoRows,
} = require('../core/wizardbridge.js')

// ---- classifyRepoUrl：三种文件类型共用的判据 --------------------------------

test('classifyRepoUrl：huggingface.co 仓库页地址 -> {tool:hf, repo}', () => {
  const r = classifyRepoUrl('https://huggingface.co/some-org/some-model/resolve/main/weights.zip')
  assert.deepStrictEqual(r, { tool: 'hf', repo: 'some-org/some-model', url: 'https://huggingface.co/some-org/some-model' })
})

test('classifyRepoUrl：modelscope.cn 仓库页地址 -> {tool:modelscope, repo}', () => {
  const r = classifyRepoUrl('https://www.modelscope.cn/models/some-org/some-model/resolve/master/weights.zip')
  assert.deepStrictEqual(r, { tool: 'modelscope', repo: 'some-org/some-model', url: 'https://modelscope.cn/models/some-org/some-model' })
})

test('classifyRepoUrl：非仓库页地址（spaces/docs/单段路径）-> null', () => {
  assert.strictEqual(classifyRepoUrl('https://huggingface.co/spaces/some-org/demo'), null)
  assert.strictEqual(classifyRepoUrl('https://huggingface.co/docs/transformers'), null)
  assert.strictEqual(classifyRepoUrl('https://huggingface.co/only-one-segment'), null)
  assert.strictEqual(classifyRepoUrl('https://example.com/some-org/some-model'), null)
})

// ---- scanShellDownloadUrls：.ps1，自定义壳函数名与 GSV 不同 -----------------

function writeFixture (name, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-shell-dl-'))
  fs.writeFileSync(path.join(dir, name), content)
  return dir
}

test('.ps1：变量在多个分支里被赋成不同镜像站的 URL，全部收集，不止取第一个', () => {
  const content = [
    'Param([string]$Mirror)',
    '$WeightsUrl = ""',
    'switch ($Mirror) {',
    '    "Primary" {',
    '        $WeightsUrl = "https://huggingface.co/some-org/some-model/resolve/main/pack.zip"',
    '    }',
    '    "China" {',
    '        $WeightsUrl = "https://www.modelscope.cn/models/some-org/some-model/resolve/master/pack.zip"',
    '    }',
    '}',
    'function Get-File {',
    '    param([string]$Uri, [string]$OutFile)',
    '    Invoke-WebRequest -Uri $Uri -OutFile $OutFile',
    '}',
    'Get-File -Uri $WeightsUrl -OutFile "pack.zip"',
    'Expand-Archive -Path "pack.zip" -DestinationPath "assets"',
  ].join('\n')
  const dir = writeFixture('setup.ps1', content)
  try {
    const got = scanShellDownloadUrls(dir, ['setup.ps1'])
    assert.strictEqual(got.length, 2, `应收集到两条（两个镜像站各一条），实际 ${JSON.stringify(got)}`)
    const tools = got.map((e) => e.tool).sort()
    assert.deepStrictEqual(tools, ['hf', 'modelscope'])
    for (const e of got) {
      assert.strictEqual(e.repo, 'some-org/some-model')
      assert.strictEqual(e.extract_to, 'assets', '解压落点没有追到')
      assert.strictEqual(e.target_file, 'pack.zip')
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('.ps1：自定义壳函数名与 GSV 完全不同（Get-File 不是 Invoke-Download），同样能识别', () => {
  // 上面那条用例本身就是证据：函数名 Get-File，不是 GSV 的 Invoke-Download，
  //   识别逻辑认的是「函数体内部调了 Invoke-WebRequest」，不是这个具体名字。
  const content = [
    'function Fetch-Thing {',
    '    param([string]$Uri, [string]$OutFile)',
    '    Invoke-WebRequest -Uri $Uri -OutFile $OutFile',
    '}',
    '$Url = "https://huggingface.co/another-org/another-model/resolve/main/x.zip"',
    'Fetch-Thing -Uri $Url -OutFile "x.zip"',
  ].join('\n')
  const dir = writeFixture('setup.ps1', content)
  try {
    const got = scanShellDownloadUrls(dir, ['setup.ps1'])
    assert.strictEqual(got.length, 1)
    assert.strictEqual(got[0].repo, 'another-org/another-model')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- scanShellDownloadUrls：.sh，自定义壳函数名同样与 GSV 不同 -------------

test('.sh：多个 if/elif 分支各赋一次 URL，自定义壳函数名跟 GSV 不同（fetch_quiet 不是 run_wget_quiet）', () => {
  const content = [
    '#!/bin/bash',
    'if [ "$SRC" = "primary" ]; then',
    '  PKG_URL="https://huggingface.co/zzz-org/zzz-model/resolve/main/pack.tar.gz"',
    'elif [ "$SRC" = "mirror" ]; then',
    '  PKG_URL="https://www.modelscope.cn/models/zzz-org/zzz-model/resolve/master/pack.tar.gz"',
    'fi',
    'fetch_quiet() {',
    '  wget -q "$1" -O "$2"',
    '}',
    'fetch_quiet "$PKG_URL" pack.tar.gz',
    'tar -xzf pack.tar.gz -C vendor',
  ].join('\n')
  const dir = writeFixture('setup.sh', content)
  try {
    const got = scanShellDownloadUrls(dir, ['setup.sh'])
    assert.strictEqual(got.length, 2, `应收集到两条，实际 ${JSON.stringify(got)}`)
    const repos = new Set(got.map((e) => e.repo))
    assert.deepStrictEqual(repos, new Set(['zzz-org/zzz-model']))
    for (const e of got) assert.strictEqual(e.extract_to, 'vendor')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('.sh：裸 wget（没包装函数）直接写字面 URL，也能识别', () => {
  const content = [
    '#!/bin/bash',
    'wget -q "https://huggingface.co/yyy-org/yyy-model/resolve/main/w.zip" -O w.zip',
    'unzip -q -o w.zip -d weights',
  ].join('\n')
  const dir = writeFixture('setup.sh', content)
  try {
    const got = scanShellDownloadUrls(dir, ['setup.sh'])
    assert.strictEqual(got.length, 1)
    assert.strictEqual(got[0].repo, 'yyy-org/yyy-model')
    assert.strictEqual(got[0].extract_to, 'weights')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- 环境操作不应被当成下载候选 ---------------------------------------------

test('pip install / conda install 这类环境操作行，不出现在下载候选里', () => {
  const content = [
    '#!/bin/bash',
    'conda install -y ffmpeg',
    'pip install torch --index-url https://download.pytorch.org/whl/cpu',
    'wget -q "https://huggingface.co/aaa-org/aaa-model/resolve/main/w.zip" -O w.zip',
  ].join('\n')
  const dir = writeFixture('setup.sh', content)
  try {
    const got = scanShellDownloadUrls(dir, ['setup.sh'])
    assert.strictEqual(got.length, 1, '环境操作那两行不该混进下载候选')
    assert.strictEqual(got[0].repo, 'aaa-org/aaa-model')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('不认 huggingface.co/modelscope.cn 以外站点的下载地址', () => {
  const content = [
    '#!/bin/bash',
    'wget -q "https://example.com/some/asset.zip" -O asset.zip',
  ].join('\n')
  const dir = writeFixture('setup.sh', content)
  try {
    assert.deepStrictEqual(scanShellDownloadUrls(dir, ['setup.sh']), [])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- 文件不存在 / 默认文件名 -------------------------------------------------

test('目标文件不存在时不报错，返回空数组', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-shell-dl-empty-'))
  try {
    assert.deepStrictEqual(scanShellDownloadUrls(dir), [])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('默认只扫 install.sh / install.ps1，不扫其他文件名', () => {
  const dir = writeFixture('other.sh',
    'wget -q "https://huggingface.co/bbb-org/bbb-model/resolve/main/w.zip" -O w.zip')
  try {
    assert.deepStrictEqual(scanShellDownloadUrls(dir), [],
      '没有 install.sh/install.ps1 时默认参数不该去扫别的文件名')
    assert.strictEqual(scanShellDownloadUrls(dir, ['other.sh']).length, 1,
      '显式传文件名时应该能扫到')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- shellRepoRows：喂给第 3 步仓库清单的形状 --------------------------------

test('shellRepoRows：产出形状与 scriptRepoRows/runtimeRepoRows 对齐，能直接合并', () => {
  const content = 'wget -q "https://huggingface.co/ccc-org/ccc-model/resolve/main/w.zip" -O w.zip\n'
    + 'unzip -q -o w.zip -d weights'
  const dir = writeFixture('install.sh', content)
  try {
    const rows = shellRepoRows(dir)
    assert.strictEqual(rows.length, 1)
    assert.deepStrictEqual(rows[0], {
      tool: 'hf', repo: 'ccc-org/ccc-model', file: 'install.sh', line: 1, extract_to: 'weights',
    })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- 真实样本：照一份真实存在的上游 install.ps1/install.sh 的结构写的夹具 ----
// 变量名、函数名、URL 内容都与上游一致，用来验证这套通用逻辑在真实样本上
// 确实能找到夹具里那个此前被两条扫描路径都漏掉的仓库。
// 这条用例证明的是「通用逻辑覆盖了这个真实样本」，不是「写了一条认 GSV 的规则」：
// 识别靠的还是上面几条用例里验证过的同一套变量收集 + 下载调用识别 + 落点追踪。

test('真实样本（GPT-SoVITS install.ps1 结构）：找到此前两条扫描路径都漏掉的仓库', () => {
  const content = [
    'Param(',
    '    [Parameter(Mandatory=$true)][ValidateSet("CU126", "CU128", "CPU")][string]$Device,',
    '    [Parameter(Mandatory=$true)][ValidateSet("HF", "HF-Mirror", "ModelScope")][string]$Source',
    ')',
    'function Invoke-Download {',
    '    param([string]$Uri, [string]$OutFile)',
    '    Invoke-WebRequest -Uri $Uri -OutFile $OutFile',
    '}',
    'function Invoke-Unzip {',
    '    param($ZipPath, $DestPath)',
    '    Expand-Archive -Path $ZipPath -DestinationPath $DestPath -Force',
    '}',
    '$PretrainedURL  = ""',
    '$G2PWURL        = ""',
    'switch ($Source) {',
    '    "HF" {',
    '        $PretrainedURL = "https://huggingface.co/XXXXRT/GPT-SoVITS-Pretrained/resolve/main/pretrained_models.zip"',
    '        $G2PWURL       = "https://huggingface.co/XXXXRT/GPT-SoVITS-Pretrained/resolve/main/G2PWModel.zip"',
    '    }',
    '    "ModelScope" {',
    '        $PretrainedURL = "https://www.modelscope.cn/models/XXXXRT/GPT-SoVITS-Pretrained/resolve/master/pretrained_models.zip"',
    '        $G2PWURL       = "https://www.modelscope.cn/models/XXXXRT/GPT-SoVITS-Pretrained/resolve/master/G2PWModel.zip"',
    '    }',
    '}',
    'Invoke-Download -Uri $PretrainedURL -OutFile "pretrained_models.zip"',
    'Invoke-Unzip "pretrained_models.zip" "GPT_SoVITS"',
    'Invoke-Download -Uri $G2PWURL -OutFile "G2PWModel.zip"',
    'Invoke-Unzip "G2PWModel.zip" "GPT_SoVITS/text"',
    'pip install torch torchcodec --index-url "https://download.pytorch.org/whl/cu128"',
  ].join('\n')
  const dir = writeFixture('install.ps1', content)
  try {
    const got = scanShellDownloadUrls(dir, ['install.ps1'])
    const repos = new Set(got.map((e) => e.repo))
    assert.ok(repos.has('XXXXRT/GPT-SoVITS-Pretrained'),
      `没有找到该仓库，实际识别到：${JSON.stringify([...repos])}`)
    const pretrained = got.find((e) => e.target_file === 'pretrained_models.zip')
    assert.ok(pretrained, '没找到 pretrained_models.zip 这条')
    assert.strictEqual(pretrained.extract_to, 'GPT_SoVITS', '没追到正确的解压落点')
    const g2pw = got.find((e) => e.target_file === 'G2PWModel.zip')
    assert.ok(g2pw, '没找到 G2PWModel.zip 这条')
    assert.strictEqual(g2pw.extract_to, 'GPT_SoVITS/text', '没追到正确的解压落点')
    assert.ok(!got.some((e) => /pytorch\.org/.test(e.url || '')),
      'pip install 那一行不该被当成仓库候选')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- 解压落点：-C/-d 必须大小写敏感，不跟附近的 -c（内联代码参数）撞车 ----
// 真实复现自一份上游 install.ps1：Invoke-Unzip 那一行旁边有一句
//   `python -c "import sys; print(sys.prefix)"`，-C 若做大小写不敏感匹配，
//   会把这个 -c 错当成 tar 的目标目录参数，截出被空白打断的错误结果。
//   这与具体项目无关：任何脚本只要在解压命令附近出现 python -c / bash -c /
//   sh -c 这类通用写法，都会踩中同样的坑。

test('解压落点：附近一行有 python -c "..." 时，不会把它误当成 tar 的 -C 参数', () => {
  const content = [
    'function Invoke-Download {',
    '    param([string]$Uri, [string]$OutFile)',
    '    Invoke-WebRequest -Uri $Uri -OutFile $OutFile',
    '}',
    'function Invoke-Unzip {',
    '    param($ZipPath, $DestPath)',
    '    Expand-Archive -Path $ZipPath -DestinationPath $DestPath -Force',
    '}',
    '$DataUrl = "https://huggingface.co/some-org/some-model/resolve/main/data.zip"',
    'Invoke-Download -Uri $DataUrl -OutFile "data.zip"',
    'Invoke-Unzip "data.zip" (python -c "import sys; print(sys.prefix)").Trim()',
  ].join('\n')
  const dir = writeFixture('install.ps1', content)
  try {
    const got = scanShellDownloadUrls(dir, ['install.ps1'])
    assert.strictEqual(got.length, 1)
    assert.notStrictEqual(got[0].extract_to, 'import',
      '把内联 python -c 的 -c 错当成 tar 的 -C 了')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('解压落点：真正的 tar -C 大写参数仍然能正确识别', () => {
  const content = [
    'wget -q "https://huggingface.co/some-org/some-model/resolve/main/pkg.tar.gz" -O pkg.tar.gz',
    'tar -xzf pkg.tar.gz -C "$TARGET_DIR"',
  ].join('\n')
  const dir = writeFixture('install.sh', content)
  try {
    const got = scanShellDownloadUrls(dir, ['install.sh'])
    assert.strictEqual(got.length, 1)
    assert.strictEqual(got[0].extract_to, '$TARGET_DIR')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('解压落点：真正的 unzip -d 小写参数仍然能正确识别', () => {
  const content = [
    'wget -q "https://huggingface.co/some-org/some-model/resolve/main/pkg.zip" -O pkg.zip',
    'unzip -q -o pkg.zip -d "$TARGET_DIR"',
  ].join('\n')
  const dir = writeFixture('install.sh', content)
  try {
    const got = scanShellDownloadUrls(dir, ['install.sh'])
    assert.strictEqual(got.length, 1)
    assert.strictEqual(got[0].extract_to, '$TARGET_DIR')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- mergeRepoRows：去重键必须带 file+line，不能只按「工具+仓库」 -----------
// 这与上面 scanShellDownloadUrls 内部去重是同一类问题，出现在合并多条扫描
// 来源结果的这一层：同一个仓库下载它的两个不同文件时（如 pretrained_models.zip
// 与 G2PWModel.zip 同属一个仓库），只按仓库去重会把后面那条当成重复提及吞掉。

test('mergeRepoRows：同一仓库的两个不同文件（不同 file/line）都保留，不被当成重复', () => {
  const rows = mergeRepoRows([
    { tool: 'hf', repo: 'some-org/some-model', file: 'install.sh', line: 10 },
    { tool: 'hf', repo: 'some-org/some-model', file: 'install.sh', line: 20 },
  ])
  assert.strictEqual(rows.length, 2, `应保留两条，实际 ${JSON.stringify(rows)}`)
})

test('mergeRepoRows：同一来源真的重复提及同一行时，仍然只留一条', () => {
  const rows = mergeRepoRows(
    [{ tool: 'hf', repo: 'some-org/some-model', file: 'install.sh', line: 10 }],
    [{ tool: 'hf', repo: 'some-org/some-model', file: 'install.sh', line: 10 }],
  )
  assert.strictEqual(rows.length, 1, '同一文件同一行的重复提及应该只留一条')
})

test('mergeRepoRows：不同来源各自报出同一仓库但文件不同时，两条都保留', () => {
  const rows = mergeRepoRows(
    [{ tool: 'hf', repo: 'some-org/some-model', file: 'README.md', line: 5 }],
    [{ tool: 'hf', repo: 'some-org/some-model', file: 'install.sh', line: 10 }],
  )
  assert.strictEqual(rows.length, 2)
})

test('mergeRepoRows：真实样本端到端，pretrained_models.zip 与 G2PWModel.zip 合并后都保留', () => {
  const content = [
    'function Invoke-Download {',
    '    param([string]$Uri, [string]$OutFile)',
    '    Invoke-WebRequest -Uri $Uri -OutFile $OutFile',
    '}',
    '$PretrainedURL = "https://huggingface.co/XXXXRT/GPT-SoVITS-Pretrained/resolve/main/pretrained_models.zip"',
    '$G2PWURL       = "https://huggingface.co/XXXXRT/GPT-SoVITS-Pretrained/resolve/main/G2PWModel.zip"',
    'Invoke-Download -Uri $PretrainedURL -OutFile "pretrained_models.zip"',
    'Invoke-Download -Uri $G2PWURL -OutFile "G2PWModel.zip"',
  ].join('\n')
  const dir = writeFixture('install.ps1', content)
  try {
    const merged = mergeRepoRows(shellRepoRows(dir))
    const files = merged.filter((r) => r.repo === 'XXXXRT/GPT-SoVITS-Pretrained')
    assert.strictEqual(files.length, 2,
      `pretrained_models.zip 与 G2PWModel.zip 应该都保留，实际 ${JSON.stringify(files)}`)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
