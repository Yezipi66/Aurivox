'use strict'
// python 形态的入口候选：静态扫描类与方法，不导入任何模块。
//   判据：收文本的方法都列入；再按有没有参考音频、输出落点、模型分确定档与次级档排序。

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { scanClasses, scanPythonEntries } = require('../core/pyClassScan')

const SRC = `
# 一个典型的库形态引擎：合成入口藏在类里，命令行上是看不到的
class TTS:

    def __init__(self, model_dir=None, device="cpu"):
        self.model = model_dir

    def synthesize(self, text, output_path, reference_audio=None, seed=42):
        pass

    def load_later(self, text):
        pass

class Helper:
    def format(self, name):
        pass
`

test('类与方法读得出来，参数名剥掉注解与默认值', () => {
  const classes = scanClasses(SRC)
  assert.deepStrictEqual(classes.map((c) => c.name), ['TTS', 'Helper'])
  const synth = classes[0].methods.find((m) => m.name === 'synthesize')
  assert.deepStrictEqual(synth.params, ['text', 'output_path', 'reference_audio', 'seed'])
  assert.deepStrictEqual(classes[0].methods.find((m) => m.name === '__init__').params,
    ['model_dir', 'device'])
})

test('方法签名跨行也读得全', () => {
  const text = [
    'class A:',
    '    def infer(',
    '        self,',
    '        text: str,',
    '        out_dir: str = "out",',
    '    ) -> None:',
    '        pass',
  ].join('\n')
  const m = scanClasses(text)[0].methods[0]
  assert.strictEqual(m.name, 'infer')
  assert.deepStrictEqual(m.params, ['text', 'out_dir'])
})

/** 造一台假引擎：只写磁盘，不碰真 engines/。 */
function plant (files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-pyentry-'))
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(dir, ...rel.split('/'))
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, text, 'utf8')
  }
  return dir
}

test('⭐ 收文本的方法都进候选：确定档在前，仅收文本的次级档在后', () => {
  const dir = plant({
    'engine/tts.py': SRC,
    'engine/__init__.py': '',
    'engine/utils.py': 'def add(a, b):\n    return a + b\n',
  })
  const out = scanPythonEntries(dir)
  // synthesize 收文本 + 落点（确定档），load_later 只收文本（次级档），两条都列。
  //   只给确定档时清单可能只剩一条，人看不到其它候选也换不了。
  assert.strictEqual(out.length, 2, '两条收文本的方法都该在候选里')
  assert.strictEqual(out[0].module, 'engine.tts')
  assert.strictEqual(out[0].className, 'TTS')
  assert.strictEqual(out[0].method, 'synthesize', '确定档排在最前')
  assert.strictEqual(out[0].tier, 'recommended')
  assert.deepStrictEqual(out[0].params.text, ['text'])
  assert.deepStrictEqual(out[0].params.out, ['output_path'])
  assert.strictEqual(out[1].method, 'load_later', '仅收文本的排在后面')
  assert.strictEqual(out[1].tier, 'source')
})

test('常见方法名排在前面，得分相同的时候也一样', () => {
  const dir = plant({
    'a.py': [
      'class A:',
      '    def run(self, text, output_path):',
      '        pass',
      '    def synthesize(self, text, output_path):',
      '        pass',
    ].join('\n'),
  })
  const out = scanPythonEntries(dir)
  assert.strictEqual(out[0].method, 'synthesize')
})

test('src 布局的模块名要剥掉 src', () => {
  const dir = plant({
    'src/pkg/model.py': SRC,
  })
  const out = scanPythonEntries(dir)
  assert.strictEqual(out[0].module, 'pkg.model')
  assert.strictEqual(out[0].srcRoot, 'src')
})

test('目录不存在时返回空数组，不抛', () => {
  assert.deepStrictEqual(scanPythonEntries(path.join(os.tmpdir(), 'aurivox-not-here-9f')), [])
})

test('打包字典的入口：签名只有一个 dict，参数名取自方法体读取的键', () => {
  // 这类方法的签名里看不到 text / ref_audio_path，只有 run(self, inputs)。
  //   按签名判会整条过滤掉，按方法体读取的字典键判才认得出。
  const dir = plant({
    'pkg/infer.py': [
      'class Engine:',
      '    def run(self, inputs: dict):',
      '        text = inputs["text"]',
      '        ref = inputs.get("ref_audio_path", "")',
      '        out = inputs.get("output_path", "")',
      '        for chunk in self._synth(text, ref, out):',
      '            yield chunk',
    ].join('\n'),
  })
  try {
    const out = scanPythonEntries(dir)
    assert.strictEqual(out.length, 1, '打包字典的入口要被扫出来')
    const e = out[0]
    assert.strictEqual(`${e.className}.${e.method}`, 'Engine.run')
    assert.strictEqual(e.packed_kwargs, 'inputs', '打包用的形参名要一并交出来')
    assert.deepStrictEqual(e.params.text, ['text'])
    assert.deepStrictEqual(e.params.ref, ['ref_audio_path'])
    assert.ok(e.params.out.includes('output_path'))
    assert.strictEqual(e.generator, true)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
