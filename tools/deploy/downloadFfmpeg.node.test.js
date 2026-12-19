'use strict'

// tools/deploy/download_ffmpeg.py 的行为测试：
//   · 平台映射（Windows / Linux x86_64 / Linux aarch64；macOS 明确不支持）
//   · 下载源从 EXTERNAL_TOOLS.json 读，Linux 指向 tar.xz 静态构建
//   · zip 与 tar.xz 都能按成员名解出 ffmpeg / ffprobe，并置可执行位
//   · --check --require-local 只认项目内副本，系统 PATH 上的 ffmpeg 不算数
// 不联网：归档用 Python 标准库现造，可执行文件用临时目录里的假脚本。

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..', '..')
const SCRIPT = path.join(__dirname, 'download_ffmpeg.py')

const PYTHON = ['python3', 'python'].find((cmd) => {
  try { return spawnSync(cmd, ['--version'], { timeout: 10000 }).status === 0 } catch { return false }
}) || null
const skip = PYTHON ? false : '本机没有 Python'

function py (body) {
  const code = [
    'import json, os, sys, tarfile, tempfile, zipfile, shutil',
    `sys.path.insert(0, ${JSON.stringify(__dirname)})`,
    `ROOT = ${JSON.stringify(ROOT)}`,
    'import download_ffmpeg as m',
    body,
  ].join('\n')
  const r = spawnSync(PYTHON, ['-c', code], {
    encoding: 'utf8', timeout: 60000,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  })
  assert.equal(r.status, 0, r.stderr + r.stdout)
  const lines = r.stdout.trim().split('\n')
  return JSON.parse(lines[lines.length - 1])
}

test('平台映射与 Linux 下载源', { skip }, () => {
  const out = py(`
assert m.detect_platform_key("Windows", "AMD64") == "windows-x86_64"
assert m.detect_platform_key("Linux", "x86_64") == "linux-x86_64"
assert m.detect_platform_key("Linux", "aarch64") == "linux-aarch64"
assert m.detect_platform_key("Linux", "arm64") == "linux-aarch64"
assert m.detect_platform_key("Darwin", "arm64") is None
assert m.detect_platform_key("Linux", "riscv64") is None

sources = m.distribution_sources(ROOT)
for key in ("windows-x86_64", "linux-x86_64", "linux-aarch64"):
    assert key in sources, key
    assert m.source_url(ROOT, key) == sources[key]
assert m.source_url(ROOT, "linux-x86_64").endswith("linux64-gpl.tar.xz")
assert m.source_url(ROOT, "linux-aarch64").endswith("linuxarm64-gpl.tar.xz")
assert m.shared_url(ROOT, "linux-x86_64").endswith("linux64-gpl-shared.tar.xz")
assert m.shared_url(ROOT, "linux-aarch64").endswith("linuxarm64-gpl-shared.tar.xz")
assert m.shared_url(ROOT, "windows-x86_64").endswith("win64-gpl-shared.zip")
assert m.MEMBERS["linux-x86_64"] == ["ffmpeg", "ffprobe"]
print(json.dumps({"ok": True}))
`)
  assert.equal(out.ok, true)
})

test('zip 与 tar.xz 都能按成员名解出 ffmpeg / ffprobe 并置可执行位', { skip }, () => {
  const out = py(`
root = tempfile.mkdtemp(prefix="ffmpeg-dl-test-")
try:
    zpath = os.path.join(root, "a.zip")
    with zipfile.ZipFile(zpath, "w") as zf:
        zf.writestr("pkg/bin/ffmpeg", "zip-ffmpeg")
        zf.writestr("pkg/bin/ffprobe", "zip-ffprobe")
        zf.writestr("pkg/bin/ffplay", "ignored")
    dest = os.path.join(root, "zip-out")
    found = m._extract_members(zpath, ["ffmpeg", "ffprobe"], dest)
    assert sorted(found) == ["ffmpeg", "ffprobe"]
    assert open(os.path.join(dest, "ffmpeg")).read() == "zip-ffmpeg"
    assert open(os.path.join(dest, "ffprobe")).read() == "zip-ffprobe"
    assert not os.path.exists(os.path.join(dest, "ffplay"))

    tpath = os.path.join(root, "a.tar.xz")
    src = os.path.join(root, "src", "pkg", "bin")
    os.makedirs(src)
    for name, body in (("ffmpeg", "tar-ffmpeg"), ("ffprobe", "tar-ffprobe")):
        with open(os.path.join(src, name), "w") as fh:
            fh.write(body)
    with tarfile.open(tpath, "w:xz") as tf:
        tf.add(os.path.join(root, "src", "pkg"), arcname="pkg")
    dest2 = os.path.join(root, "tar-out")
    found2 = m._extract_members(tpath, ["ffmpeg", "ffprobe"], dest2)
    assert sorted(found2) == ["ffmpeg", "ffprobe"]
    assert open(os.path.join(dest2, "ffmpeg")).read() == "tar-ffmpeg"
    assert open(os.path.join(dest2, "ffprobe")).read() == "tar-ffprobe"
    if os.name != "nt":
        for p in (os.path.join(dest, "ffmpeg"), os.path.join(dest2, "ffprobe")):
            assert os.access(p, os.X_OK), p
finally:
    shutil.rmtree(root, ignore_errors=True)
print(json.dumps({"ok": True}))
`)
  assert.equal(out.ok, true)
})

test('--check --require-local 只认项目内副本', { skip }, () => {
  const out = py(`
key = m.detect_platform_key()
if key is not None:
    root = tempfile.mkdtemp(prefix="ffmpeg-check-test-")
    try:
        assert m.check(root, key, require_local=True) == 1
        if os.name != "nt":
            d = m.platform_dir(root, key)
            os.makedirs(d)
            for name in m.MEMBERS[key]:
                p = os.path.join(d, name)
                with open(p, "w") as fh:
                    fh.write("#!/bin/sh\\nexit 0\\n")
                os.chmod(p, 0o755)
            if key == "windows-x86_64":
                for pre in m.SHARED_REQUIRED:
                    with open(os.path.join(d, pre + "1.dll"), "w") as fh:
                        fh.write("x")
            else:
                for pre in m.LINUX_SHARED_PREFIXES:
                    with open(os.path.join(d, pre + ".so.1"), "w") as fh:
                        fh.write("x")
            assert m.check(root, key, require_local=True) == 0
            shared = [n for n in os.listdir(d) if n.endswith(".dll") or ".so." in n]
            assert shared, "shared library fixture missing"
            os.remove(os.path.join(d, shared[0]))
            assert m.check(root, key, require_local=True) == 1
    finally:
        shutil.rmtree(root, ignore_errors=True)
print(json.dumps({"ok": True}))
`)
  assert.equal(out.ok, true)
})

test('CLI：空项目根上 --check --require-local 返回非零', { skip: skip || process.platform === 'darwin' }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ffmpeg-cli-'))
  try {
    const r = spawnSync(PYTHON, [SCRIPT, '--dest', root, '--check', '--require-local'], {
      encoding: 'utf8', timeout: 30000,
    })
    assert.strictEqual(r.status, 1, r.stdout + r.stderr)
    assert.match(r.stdout, /project-local: ffmpeg(?:\.exe)?\s+absent/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('Linux 共享库从 gpl-shared 归档提取并按 SONAME 落地', { skip }, () => {
  const out = py(`
root = tempfile.mkdtemp(prefix="ffmpeg-shared-test-")
try:
    tpath = os.path.join(root, "shared.tar.xz")
    libdir = os.path.join(root, "src", "ffmpeg-master-latest-linux64-gpl-shared", "lib")
    os.makedirs(libdir)
    real = {
        "libavcodec.so.63.31.102": "codec",
        "libavfilter.so.12.13.100": "filter",
        "libavformat.so.63.22.100": "format",
        "libavutil.so.61.22.101": "util",
        "libavdevice.so.63.6.100": "device",
        "libswresample.so.7.7.100": "resample",
        "libswscale.so.10.6.100": "scale",
    }
    for name, body in real.items():
        with open(os.path.join(libdir, name), "w") as fh:
            fh.write(body)
    with tarfile.open(tpath, "w:xz") as tf:
        tf.add(os.path.join(root, "src", "ffmpeg-master-latest-linux64-gpl-shared"),
               arcname="ffmpeg-master-latest-linux64-gpl-shared")
    dest = os.path.join(root, "out")
    found = m._extract_shared_libs(tpath, dest, "linux-x86_64")
    assert sorted(found) == [
        "libavcodec.so.63", "libavdevice.so.63", "libavfilter.so.12",
        "libavformat.so.63", "libavutil.so.61", "libswresample.so.7",
        "libswscale.so.10",
    ], found
    assert open(os.path.join(dest, "libavcodec.so.63")).read() == "codec"
    assert not os.path.exists(os.path.join(dest, "libavcodec.so.63.31.102"))
    assert m.shared_libs_ok(dest, "linux-x86_64") is True
    assert m.shared_libs_ok(dest, "windows-x86_64") is False
finally:
    shutil.rmtree(root, ignore_errors=True)
print(json.dumps({"ok": True}))
`)
  assert.equal(out.ok, true)
})
