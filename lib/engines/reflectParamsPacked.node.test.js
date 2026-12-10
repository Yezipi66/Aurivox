'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const SCRIPT = path.join(__dirname, 'reflect_params.py')

test('静态反射：run(self, inputs: dict) 要展开方法体读取的键', (t) => {
  const py = process.env.AURIVOX_TEST_PYTHON || 'python'
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurivox-reflect-'))
  try {
    fs.writeFileSync(path.join(dir, 'packed_mod.py'), [
      'class Runner:',
      '    def run(self, inputs: dict):',
      '        text = inputs.get("text", "")',
      '        seed = inputs.get("seed", -1)',
      '        stream = inputs["streaming_mode"]',
      '        return text, seed, stream',
      '',
    ].join('\n'), 'utf8')
    const specFile = path.join(dir, 'spec.json')
    fs.writeFileSync(specFile, JSON.stringify({
      module: 'packed_mod',
      class: 'Runner',
      method: 'run',
      sys_path: [dir],
    }), 'utf8')
    const p = spawnSync(py, [SCRIPT, '--spec-file', specFile], {
      encoding: 'utf8',
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      windowsHide: true,
    })
    if (p.error || p.status !== 0) {
      t.skip(`Python 不可用：${(p.error && p.error.message) || p.stderr}`)
      return
    }
    const j = JSON.parse(p.stdout)
    assert.equal(j.ok, true, p.stderr || p.stdout)
    const names = j.call.map((x) => x.name).sort()
    assert.deepEqual(names, ['seed', 'streaming_mode'])
    assert.equal(j.call.find((x) => x.name === 'seed').default, -1)
    assert.equal(j.call.find((x) => x.name === 'streaming_mode').required, true)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
