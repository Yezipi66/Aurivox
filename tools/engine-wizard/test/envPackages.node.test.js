'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { buildInstallArgv } = require('../core/envPackages')

test('envPackages: uv on PATH gets the target interpreter before spec', () => {
  const argv = buildInstallArgv(['uv'], 'D:/engine/.venv/Scripts/python.exe', ['pysbd==0.3.4'])
  assert.deepEqual(argv, [
    'uv', 'pip', 'install', '-p', 'D:/engine/.venv/Scripts/python.exe', 'pysbd==0.3.4',
  ])
})

test('envPackages: python -m uv keeps its own prefix and still targets the engine', () => {
  const argv = buildInstallArgv(
    ['D:/platform/venv/Scripts/python.exe', '-m', 'uv'],
    'D:/engine/.venv/Scripts/python.exe',
    ['langdetect'])
  assert.deepEqual(argv, [
    'D:/platform/venv/Scripts/python.exe', '-m', 'uv', 'pip', 'install',
    '-p', 'D:/engine/.venv/Scripts/python.exe', 'langdetect',
  ])
})
