#!/usr/bin/env python3
"""列出当前解释器环境里已安装的包及其依赖关系。"""
import json
import re
import sys

try:
    from importlib import metadata
except ImportError:
    import importlib_metadata as metadata

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

NAME_RE = re.compile(r"^\s*([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)")


def normalize(name):
    return re.sub(r"[-_.]+", "-", str(name or "")).lower()


def read_requirements(dist):
    out = []
    for raw in (dist.requires or []):
        text = str(raw)
        m = NAME_RE.match(text)
        if not m:
            continue
        name = m.group(1)
        out.append({
            "name": name,
            "key": normalize(name),
            "constraint": text[m.end():].strip(),
        })
    return out


def main():
    try:
        dists = list(metadata.distributions())
    except Exception as exc:
        print(json.dumps({"ok": False, "error": "无法读取已安装的包：%s" % exc},
                         ensure_ascii=False))
        return

    packages = []
    installed = {}
    for dist in dists:
        name = str((dist.metadata or {}).get("Name") or "").strip()
        if not name:
            continue
        row = {
            "name": name,
            "key": normalize(name),
            "version": str(dist.version or ""),
            "requires": read_requirements(dist),
        }
        packages.append(row)
        installed[row["key"]] = row

    used_by = {}
    for row in packages:
        deps = []
        for req in row.pop("requires"):
            hit = installed.get(req["key"])
            deps.append({
                "name": req["name"],
                "constraint": req["constraint"],
                "installed_version": hit["version"] if hit else None,
            })
            used_by.setdefault(req["key"], []).append(row["name"])
        row["dependencies"] = deps
        row["required_by"] = []

    for row in packages:
        row["required_by"] = sorted(set(used_by.get(row["key"], [])))

    packages.sort(key=lambda r: r["name"].lower())
    print(json.dumps({
        "ok": True,
        "python": sys.version.split()[0],
        "executable": sys.executable,
        "packages": packages,
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
