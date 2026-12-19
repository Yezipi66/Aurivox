#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""为项目下载自带的 ffmpeg 与 ffprobe（项目内安装，不改全局环境）。

平台用 ffmpeg 把引擎的 WAV 转成 mp3/opus/aac/flac，训练流水线的 UVR5 步骤
（pipeline/uvr5/webui.py）用 ffprobe 与 ffmpeg 探测、重整输入。脚本把静态构建
解压到项目内的 vendor/ffmpeg/<platform>/，不修改系统 PATH、环境变量、包管理器
或注册表。服务端优先用项目内这份，没有才退回 PATH 上的系统 ffmpeg；两者都没有时，
非 WAV 的响应格式直接报错，不按 WAV 交付。

支持的平台：
  windows-x86_64   BtbN win64-gpl 静态构建（zip）
  linux-x86_64     BtbN linux64-gpl 静态构建（tar.xz）
  linux-aarch64    BtbN linuxarm64-gpl 静态构建（tar.xz）
macOS 暂不自动下载：需自行提供 ffmpeg / ffprobe，放到 PATH 或
vendor/ffmpeg/darwin-<arch>/。

Windows 与 Linux 上同一目录还要放一份 FFmpeg 共享库（Windows 的 avcodec-*.dll 等，
Linux 的 libavcodec.so.<major> 等）。torchaudio 2.9 起 load()/save() 经 torchcodec，
而 torchcodec 动态链接 FFmpeg 的共享库：只有静态 ffmpeg 可执行文件不够，缺这批库时
引擎会在读参考音频那一步报 `Could not load libtorchcodec`。静态 exe 与共享库互不影响：
exe 不动，共享库只被 torchcodec 按需加载。

下载地址与许可分类以 THIRD_PARTY_LICENSES/EXTERNAL_TOOLS.json 为准，读不到该
文件时用内置默认值。ffmpeg 不随发行包分发：GPL 文本与源码义务随这次下载走，
落在上游分发者（BtbN）身上，不落在这个项目身上。

用法：python download_ffmpeg.py [--check [--require-local] | --force] [--dest <项目根>]
"""

import argparse
import json
import os
import platform
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zipfile

WINDOWS_KEY = "windows-x86_64"

# 内置默认下载地址（BtbN 的 gpl 静态构建）。EXTERNAL_TOOLS.json 里有条目时
# 以那份为唯一事实来源。
DEFAULT_URLS = {
    WINDOWS_KEY: (
        "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/"
        "ffmpeg-master-latest-win64-gpl.zip"
    ),
    "linux-x86_64": (
        "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/"
        "ffmpeg-master-latest-linux64-gpl.tar.xz"
    ),
    "linux-aarch64": (
        "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/"
        "ffmpeg-master-latest-linuxarm64-gpl.tar.xz"
    ),
}

MEMBERS = {
    WINDOWS_KEY: ["ffmpeg.exe", "ffprobe.exe"],
    "linux-x86_64": ["ffmpeg", "ffprobe"],
    "linux-aarch64": ["ffmpeg", "ffprobe"],
}

ARCHIVE_SUFFIX = {
    WINDOWS_KEY: ".zip",
    "linux-x86_64": ".tar.xz",
    "linux-aarch64": ".tar.xz",
}

# torchcodec 的 libtorchcodec_coreN 直接导入这几族 FFmpeg 共享库。
#   Windows 是 avdevice 之外的 DLL（coreN 不导入 avdevice）；
#   Linux 的 coreN 链接 avdevice，且按 SONAME 查找（libavcodec.so.63 这类）。
SHARED_REQUIRED = ("avcodec-", "avfilter-", "avformat-", "avutil-",
                   "swresample-", "swscale-")
LINUX_SHARED_PREFIXES = ("libavcodec", "libavfilter", "libavformat", "libavutil",
                         "libavdevice", "libswresample", "libswscale")
SHARED_KEYS = (WINDOWS_KEY, "linux-x86_64", "linux-aarch64")


def _norm_machine(machine=None):
    m = (machine if machine is not None else platform.machine() or "").strip().lower()
    if m in ("x86_64", "amd64", "x64"):
        return "x86_64"
    if m in ("aarch64", "arm64"):
        return "aarch64"
    return m


def detect_platform_key(system=None, machine=None):
    """把系统与架构映射为 vendor/ffmpeg/<key> 的目录名；不支持时返回 None。"""
    sys_name = (system if system is not None else platform.system()).strip().lower()
    mach = _norm_machine(machine)
    if sys_name == "windows" and mach == "x86_64":
        return WINDOWS_KEY
    if sys_name == "linux" and mach in ("x86_64", "aarch64"):
        return "linux-" + mach
    return None


def unsupported_message():
    sys_name = platform.system()
    mach = platform.machine()
    if sys_name.strip().lower() == "darwin":
        return (
            f"[ffmpeg] macOS ({mach}) is not supported by the automatic downloader. "
            "Provide ffmpeg/ffprobe on PATH or place them in "
            "vendor/ffmpeg/darwin-arm64/ or vendor/ffmpeg/darwin-x86_64/."
        )
    return (
        f"[ffmpeg] unsupported platform: {sys_name} {mach}. "
        f"Supported: {', '.join(MEMBERS)}."
    )


def project_root(dest):
    if dest:
        return os.path.abspath(dest)
    # 本脚本在 tools/deploy/ 下。向上找带 server.js 的目录来定位项目根，
    # 找不到就退回上两级。
    here = os.path.dirname(os.path.abspath(__file__))
    cur = here
    for _ in range(5):
        if os.path.exists(os.path.join(cur, "server.js")):
            return cur
        parent = os.path.dirname(cur)
        if parent == cur:
            break
        cur = parent
    return os.path.dirname(os.path.dirname(here))


def distribution_sources(root):
    """读 EXTERNAL_TOOLS.json 里 ffmpeg 的下载地址表，读不到时返回空表。"""
    candidates = [
        os.path.join(root, "THIRD_PARTY_LICENSES", "EXTERNAL_TOOLS.json"),
        os.path.join(os.path.dirname(os.path.abspath(__file__)),
                     "..", "..", "THIRD_PARTY_LICENSES", "EXTERNAL_TOOLS.json"),
    ]
    for p in candidates:
        try:
            with open(p, "r", encoding="utf-8") as fh:
                data = json.load(fh)
            for tool in data.get("tools", []):
                if tool.get("tool_id") == "ffmpeg":
                    return tool.get("distribution_sources") or {}
        except Exception:
            continue
    return {}


def source_url(root, key):
    """从 EXTERNAL_TOOLS.json 读指定平台的静态包地址，读不到时用内置默认值。"""
    return distribution_sources(root).get(key) or DEFAULT_URLS[key]


def shared_url(root, key=WINDOWS_KEY):
    """共享库压缩包地址：优先读 <key>-shared，否则由静态地址派生。

    派生规则写在名字上：同一个 BtbN release 里 `-gpl.zip` / `-gpl.tar.xz` 与
    `-gpl-shared.zip` / `-gpl-shared.tar.xz` 是同一份构建，静态 exe 与共享库版本
    因此天然对齐。
    """
    explicit = distribution_sources(root).get(key + "-shared")
    if explicit:
        return explicit
    base = source_url(root, key)
    if base.endswith("-gpl.zip"):
        return base[:-4] + "-shared.zip"
    if base.endswith("-gpl.tar.xz"):
        return base[:-len("-gpl.tar.xz")] + "-gpl-shared.tar.xz"
    raise RuntimeError(f"cannot derive the shared archive URL from {base}")


def platform_dir(root, key):
    return os.path.join(root, "vendor", "ffmpeg", key)


def target_path(root, key, member_basename):
    return os.path.join(platform_dir(root, key), member_basename)


def is_runnable(binary):
    """文件存在且 `<binary> -version` 能跑通时返回 True。"""
    if not (binary and os.path.isfile(binary)):
        return False
    try:
        subprocess.run([binary, "-version"], stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, timeout=15, check=True)
        return True
    except Exception:
        return False


def _human(n):
    for unit in ("B", "KiB", "MiB", "GiB"):
        if n < 1024 or unit == "GiB":
            return f"{n:.1f}{unit}" if unit != "B" else f"{int(n)}B"
        n /= 1024


def _progress(done, total, width=36):
    if total > 0:
        frac = min(done / total, 1.0)
        filled = int(width * frac)
        bar = "#" * filled + "-" * (width - filled)
        msg = f"\r[ffmpeg] [{bar}] {frac*100:5.1f}%  {_human(done)}/{_human(total)}"
    else:
        msg = f"\r[ffmpeg] {_human(done)} downloaded"
    end = "\n" if (total > 0 and done >= total) else ""
    print(msg, end=end, file=sys.stderr, flush=True)


def _download(url, out_path):
    print(f"[ffmpeg] downloading {url}")
    req = urllib.request.Request(url, headers={"User-Agent": "tts-broker/ffmpeg-setup"})
    with urllib.request.urlopen(req, timeout=120) as resp, open(out_path, "wb") as fh:
        total = int(resp.headers.get("Content-Length") or 0)
        chunk = 1024 * 256
        done = 0
        show = sys.stderr.isatty()
        while True:
            buf = resp.read(chunk)
            if not buf:
                break
            fh.write(buf)
            done += len(buf)
            if show:
                _progress(done, total)
        if show and total <= 0:
            print(file=sys.stderr)

    size = os.path.getsize(out_path)
    if size < 1024 * 1024:
        raise RuntimeError(f"downloaded archive is implausibly small ({size} bytes)")
    print(f"[ffmpeg] downloaded {size / (1024 * 1024):.1f} MiB")


def _make_executable(dest_binary):
    mode = os.stat(dest_binary).st_mode
    os.chmod(dest_binary, mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)


def _extract_members(archive, member_basenames, dest_dir):
    """把压缩包（zip 或 tar.xz）里指定的可执行文件解压到 dest_dir。

    压缩包里没有的成员会告警，解压结果里就没有它。
    """
    os.makedirs(dest_dir, exist_ok=True)
    wanted = set(member_basenames)
    found = []

    def _copy(src_fh, base):
        dest_binary = os.path.join(dest_dir, base)
        with src_fh, open(dest_binary, "wb") as dfh:
            shutil.copyfileobj(src_fh, dfh)
        _make_executable(dest_binary)
        found.append(base)
        wanted.discard(base)

    if archive.lower().endswith(".zip"):
        with zipfile.ZipFile(archive) as zf:
            for name in zf.namelist():
                if name.endswith("/"):
                    continue
                base = os.path.basename(name)
                if base in wanted:
                    _copy(zf.open(name), base)
    else:
        with tarfile.open(archive, "r:*") as tf:
            for member in tf.getmembers():
                if not member.isfile():
                    continue
                base = os.path.basename(member.name)
                if base in wanted:
                    src = tf.extractfile(member)
                    if src is not None:
                        _copy(src, base)
    if wanted:
        print(f"[ffmpeg] WARNING: not found inside archive: {', '.join(sorted(wanted))}",
              file=sys.stderr)
    return found


def shared_libs_ok(dest_dir, key=WINDOWS_KEY):
    """共享库齐不齐：Windows 看 DLL 前缀，Linux 看 SONAME 文件。"""
    try:
        names = [n for n in os.listdir(dest_dir)
                 if os.path.isfile(os.path.join(dest_dir, n))]
    except OSError:
        return False
    if key == WINDOWS_KEY:
        low = [n.lower() for n in names if n.lower().endswith(".dll")]
        return all(any(n.startswith(pre) for n in low) for pre in SHARED_REQUIRED)
    if str(key).startswith("linux-"):
        return all(any(n.startswith(pre + ".so.") for n in names)
                   for pre in LINUX_SHARED_PREFIXES)
    return True


def _shared_required_label(key):
    return LINUX_SHARED_PREFIXES if str(key).startswith("linux-") else SHARED_REQUIRED


def _extract_shared_libs(archive, dest_dir, key=WINDOWS_KEY):
    """只解压 FFmpeg 的共享库；静态 exe 与其他文件一律不碰。

    Windows 取 av*/sw*.dll；Linux 从 tar.xz 里取带版本号的实际库文件，按 SONAME
    （libavutil.so.61 这类）落到目标目录，符号链接副本不重复落盘。解压不覆盖
    ffmpeg / ffprobe：静态构建继续由平台调用，共享库只被 torchcodec 按需加载。
    """
    os.makedirs(dest_dir, exist_ok=True)
    found = []
    if key == WINDOWS_KEY:
        prefixes = SHARED_REQUIRED + ("avdevice-",)
        with zipfile.ZipFile(archive) as zf:
            for name in zf.namelist():
                base = os.path.basename(name)
                low = base.lower()
                if not low.endswith(".dll"):
                    continue
                if not any(low.startswith(pre) for pre in prefixes):
                    continue
                with zf.open(name) as sfh, open(os.path.join(dest_dir, base), "wb") as dfh:
                    shutil.copyfileobj(sfh, dfh)
                found.append(base)
        return found

    with tarfile.open(archive, "r:*") as tf:
        for member in tf.getmembers():
            if not member.isfile():
                continue
            base = os.path.basename(member.name)
            for pre in LINUX_SHARED_PREFIXES:
                m = re.match(r"^" + re.escape(pre) + r"\.so\.(\d+)(?:\.\d+)*$", base)
                if not m:
                    continue
                soname = pre + ".so." + m.group(1)
                src = tf.extractfile(member)
                if src is None:
                    continue
                with src, open(os.path.join(dest_dir, soname), "wb") as dfh:
                    shutil.copyfileobj(src, dfh)
                if soname not in found:
                    found.append(soname)
                break
    return found


def provision_shared(root, force=False, key=WINDOWS_KEY):
    """把 torchcodec 需要的共享库补进 vendor 目录；已经齐了就跳过。"""
    dest_dir = platform_dir(root, key)
    if not force and shared_libs_ok(dest_dir, key):
        print(f"[ffmpeg] shared libraries already present in {dest_dir}")
        return dest_dir

    url = shared_url(root, key)
    tmpdir = tempfile.mkdtemp(prefix="ffmpeg-shared-")
    try:
        archive = os.path.join(tmpdir, "ffmpeg-shared" + ARCHIVE_SUFFIX[key])
        _download(url, archive)
        print(f"[ffmpeg] extracting shared libraries -> {dest_dir}")
        found = _extract_shared_libs(archive, dest_dir, key)
        print(f"[ffmpeg] shared libraries: {len(found)} file(s)")
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)

    if not shared_libs_ok(dest_dir, key):
        raise RuntimeError(
            "shared FFmpeg libraries are incomplete after extraction: "
            + ", ".join(_shared_required_label(key)))
    return dest_dir


def provision(root, force=False, key=None):
    """把 ffmpeg 与 ffprobe 装到 root 下，返回安装目录。

    已经装好且能跑的两个文件会被跳过，除非 force 为真。
    解压出来的二进制跑不起来时抛 RuntimeError。
    """
    key = key or detect_platform_key()
    if key is None:
        raise RuntimeError(unsupported_message())
    members = MEMBERS[key]
    dest_dir = platform_dir(root, key)
    missing = [m for m in members if force or not is_runnable(target_path(root, key, m))]
    if missing:
        url = source_url(root, key)
        tmpdir = tempfile.mkdtemp(prefix="ffmpeg-dl-")
        try:
            archive = os.path.join(tmpdir, "ffmpeg-archive" + ARCHIVE_SUFFIX[key])
            _download(url, archive)
            print(f"[ffmpeg] extracting {', '.join(missing)} -> {dest_dir}")
            _extract_members(archive, missing, dest_dir)
        finally:
            shutil.rmtree(tmpdir, ignore_errors=True)

        not_runnable = [m for m in members if not is_runnable(target_path(root, key, m))]
        if not_runnable:
            raise RuntimeError(f"extracted binaries are not runnable: {', '.join(not_runnable)}")
        print(f"[ffmpeg] OK: {', '.join(members)} in {dest_dir}")
    else:
        print(f"[ffmpeg] already present and runnable: {', '.join(members)} in {dest_dir}")

    # 共享库与静态 exe 是两件事：Windows 与 Linux 都要补，
    #   否则 torchaudio 2.9+ 的 torchcodec 起不来。下载失败只告警：
    #   平台的转码能力不依赖这批库，不该因为它连 ffmpeg 都装不上。
    if key in SHARED_KEYS:
        try:
            provision_shared(root, force, key)
        except Exception as e:
            print(f"[ffmpeg] WARNING: shared FFmpeg libraries were not installed: {e}",
                  file=sys.stderr)
            print("[ffmpeg] torchaudio 2.9+ needs them for torchcodec; engine audio decoding may "
                  "fall back to system libraries or fail.", file=sys.stderr)
    return dest_dir


def check(root, key, require_local=False):
    """打印状态并返回退出码。

    require_local 为真时只认项目内副本（bootstrap 安装后核对用）：系统 PATH 上有
    同名程序不算通过，否则「没装进项目」会被系统副本掩盖。
    """
    print(f"[ffmpeg] platform     : {key}")
    overall = True
    for m in MEMBERS[key]:
        dest = target_path(root, key, m)
        local_ok = is_runnable(dest)
        print(f"[ffmpeg] project-local: {m:<12} {'present' if local_ok else 'absent'} ({dest})")
        sys_ok = is_runnable(shutil.which(os.path.splitext(m)[0]))
        print(f"[ffmpeg] system PATH  : {m:<12} {'present' if sys_ok else 'absent'}")
        overall = overall and (local_ok if require_local else (local_ok or sys_ok))
    if key in SHARED_KEYS:
        shared_ok = shared_libs_ok(platform_dir(root, key), key)
        print(f"[ffmpeg] shared libs  : {'present' if shared_ok else 'absent'} ({platform_dir(root, key)})")
        if not shared_ok:
            print("[ffmpeg] note: torchaudio 2.9+ needs the shared libraries for torchcodec.",
                  file=sys.stderr)
        overall = overall and shared_ok
    return 0 if overall else 1


def main():
    ap = argparse.ArgumentParser(
        description="Provision a project-local ffmpeg + ffprobe (no global changes).")
    ap.add_argument("--dest", default=None, help="Project root (default: auto-detected).")
    ap.add_argument("--force", action="store_true", help="Re-download even if already present.")
    ap.add_argument("--check", action="store_true", help="Report status only; download nothing.")
    ap.add_argument("--require-local", action="store_true",
                    help="With --check: only the project-local copy counts as present.")
    args = ap.parse_args()

    key = detect_platform_key()
    if key is None:
        print(unsupported_message(), file=sys.stderr)
        return 2

    root = project_root(args.dest)

    if args.check:
        return check(root, key, require_local=args.require_local)

    try:
        provision(root, args.force, key)
        return 0
    except Exception as e:
        print(f"[ffmpeg] provisioning failed: {e}", file=sys.stderr)
        print("[ffmpeg] the broker will fall back to a system ffmpeg or WAV-only.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
