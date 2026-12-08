// scanDeclaredPostActions：从上游安装脚本扫出解压与建目录建议，只提建议不当事实。
// 具体写法按上游安装脚本的真实用法整理，fixture 沿用同样形状。
const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { scanDeclaredPostActions } = require('../core/postScan.js')

function mkEngine (files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wizard-postscan-'))
  const dir = path.join(root, 'engines', 'demo')
  fs.mkdirSync(dir, { recursive: true })
  for (const [name, text] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), text)
  }
  return dir
}

test('install.sh 的 unzip / tar / mkdir 都扫得出来，越界与变量的参数不要', () => {
  const dir = mkEngine({
    'install.sh': [
      'unzip -q -o pretrained_models.zip -d GPT_SoVITS',
      'unzip -q -o G2PWModel.zip -d GPT_SoVITS/text',
      'tar -xzf open_jtalk_dic_utf_8-1.11.tar.gz -C "$PYOPENJTALK_PREFIX"',
      'mkdir -p GPT_SoVITS/pretrained_models/fast_langdetect',
      'mkdir -p ../outside C:/Windows',
      '# unzip -q -o commented.zip -d GPT_SoVITS/comment',
      'unzip -q -o G2PWModel.zip -d GPT_SoVITS/text',
    ].join('\n'),
  })
  const out = scanDeclaredPostActions(dir)
  assert.deepStrictEqual(out.extract, [
    { archive: 'pretrained_models.zip', to: 'GPT_SoVITS' },
    { archive: 'G2PWModel.zip', to: 'GPT_SoVITS/text' },
  ])
  assert.deepStrictEqual(out.mkdir, ['GPT_SoVITS/pretrained_models/fast_langdetect'])
})

test('install.ps1 的 Invoke-Unzip / Expand-Archive / New-Item 都扫得出来', () => {
  const dir = mkEngine({
    'install.ps1': [
      'Invoke-Unzip "pretrained_models.zip" "GPT_SoVITS"',
      'Expand-Archive -Path $ZipPath -DestinationPath $DestPath',
      'Expand-Archive -Path "tools.zip" -DestinationPath "tools/uvr5"',
      'New-Item -ItemType Directory -Force -Path "GPT_SoVITS/pretrained_models/fast_langdetect" | Out-Null',
    ].join('\n'),
  })
  const out = scanDeclaredPostActions(dir)
  assert.deepStrictEqual(out.extract, [
    { archive: 'pretrained_models.zip', to: 'GPT_SoVITS' },
    { archive: 'tools.zip', to: 'tools/uvr5' },
  ])
  assert.deepStrictEqual(out.mkdir, ['GPT_SoVITS/pretrained_models/fast_langdetect'])
})

test('两个脚本的相同建议去重；没有脚本或没有可认的行时返回空结果不抛错', () => {
  const dir = mkEngine({
    'install.sh': 'unzip -q -o a.zip -d out\n',
    'install.ps1': 'Invoke-Unzip "a.zip" "out"\n',
  })
  assert.deepStrictEqual(scanDeclaredPostActions(dir).extract, [{ archive: 'a.zip', to: 'out' }])
  const empty = mkEngine({})
  assert.deepStrictEqual(scanDeclaredPostActions(empty), { extract: [], mkdir: [] })
  const nothing = mkEngine({ 'install.sh': 'pip install -r requirements.txt\n' })
  assert.deepStrictEqual(scanDeclaredPostActions(nothing), { extract: [], mkdir: [] })
})

test('目标写成命令替换或表达式（如现场取 python 前缀）时整条跳过，不出残缺建议', () => {
  const dir = mkEngine({
    'install.ps1': [
      'Invoke-Download -Uri $NLTKURL -OutFile "nltk_data.zip"',
      'Invoke-Unzip "nltk_data.zip" (python -c "import sys; print(sys.prefix)").Trim()',
      'Invoke-Unzip "G2PWModel.zip" "GPT_SoVITS/text"',
    ].join('\n'),
    'install.sh': [
      'unzip -q -o nltk_data.zip -d "$PY_PREFIX"',
      'mkdir -p GPT_SoVITS/pretrained_models/fast_langdetect',
    ].join('\n'),
  })
  const out = scanDeclaredPostActions(dir)
  assert.deepStrictEqual(out.extract, [{ archive: 'G2PWModel.zip', to: 'GPT_SoVITS/text' }])
  assert.deepStrictEqual(out.mkdir, ['GPT_SoVITS/pretrained_models/fast_langdetect'])
})
