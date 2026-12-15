# -*- coding: utf-8 -*-
"""通用引擎宿主：一份，所有引擎共用，按名片调用上游。

它是什么
--------
把「传话的」样板（HTTP 服务、探活、四类 400 校验、wav 头解析、
推理排队、洗 sys.path）从每台引擎的目录里收上来，只留下名片描述的那部分。
引擎目录里不该再出现自带的 shim.py：需要它，说明通用宿主漏了东西。

它怎么知道要跑哪台引擎
----------------------
 它不读 `manifest.json`。
名片的语义只有一个实现：`lib/engines/profile.js`。宿主收的是已经解析好
的 JSON。理由是（已删的）`shim.py` 里的那段自白：

    #  2) 参数白名单：与 manifest.json 的 param_keys 必须一致
    LOAD_TIME_KEYS = frozenset({...})

「必须一致」＝没有任何东西保证一致。名片语义写两遍（JS 一遍、Python 一遍）
迟早分叉，那正是这个项目在消灭的那类 bug。

    python lib/engines/host.py --profile-json <路径>
    python lib/engines/host.py --profile-json -      # 从 stdin 读

调试时用 `tools/dev/emit_profile.cjs` 打印解析结果，管道灌进来即可。

三条硬纪律（继承自 shim.py，改这个文件前先读）
---------------------------------------------
1. 只用标准库。 这个进程跑在引擎自己的 venv 里，和 broker 的 venv
   没有任何共同依赖。装第三方包 = 给那个环境引入新的冲突面。
2. 启动即加载，不许懒加载。 冷启动可能 60 秒以上，而请求超时只有 300 秒。
   把加载挪到启动阶段，请求窗口才安全。代价是启动慢，所以有 /health。
3. 洗 sys.path。 宿主机上别的软件（如 Hermes）会把自己的 site-packages
   注入并排在引擎 venv 前面，把 tokenizers / numpy 换成它的版本。
   必须在 import 引擎之前剔除。
"""

import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import threading
import time
import traceback
import wave

BANNER = "[engine-host / 2026-08-26]"

# Windows 的 stdio 默认走本地代码页（cp936）。宿主被平台或向导以管道拉起时，
#   中文日志会写成 GBK，而两端都按 UTF-8 读，界面上就是一片乱码；
#   stdio 模式从 stdin 读 JSON 时也会把中文请求解错。这里统一成 UTF-8。
for _stream in (sys.stdin, sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

# 向导校验时（AURIVOX_STREAM_ENGINE_OUTPUT=1）宿主是 HTTP 形态，stdout 空闲：
#   宿主自己的状态行改走 stdout，与引擎 stdout 一起算正常输出，界面按两路染色时
#   只有真正的告警与异常是红的。平台常驻（含 stdio 协议）仍写 stderr，行为不变。
_RELAY_ENGINE_OUTPUT = os.environ.get("AURIVOX_STREAM_ENGINE_OUTPUT") == "1"


def _status(msg):
    """宿主的状态行：正在做什么、路径是什么。不是错误。"""
    stream = sys.stdout if _RELAY_ENGINE_OUTPUT else sys.stderr
    stream.write(msg)
    stream.flush()

# ---------------------------------------------------------------------------
# 0) 洗环境：必须在 import 引擎之前
# ---------------------------------------------------------------------------
# 用「路径片段包含」而不是精确相等，因为盘符和用户名会变。
_ALIEN_PATH_MARKERS = (
    os.path.join("hermes", "hermes-agent"),
    os.path.join("hermes-agent", "venv"),
)


def _scrub_sys_path():
    """剔除非本引擎的注入路径，返回 (被剔除的, 剩下的)。"""
    kept, dropped = [], []
    for p in sys.path:
        norm = os.path.normcase(str(p))
        if any(os.path.normcase(m) in norm for m in _ALIEN_PATH_MARKERS):
            dropped.append(p)
        else:
            kept.append(p)
    sys.path[:] = kept
    return dropped, kept


_DROPPED, _KEPT = _scrub_sys_path()

# 联网：有些引擎在运行期才去拉权重（声码器、分词器这类小模型），
#   宿主一律离线会把它们判成「缺文件」，而盘上只是尚未下载。
# 判据是「谁都没有声明过」：平台没设、环境里也没有 ⇒ 放行，让引擎自己
#   按 huggingface_hub / modelscope 的规则走；要断网由平台或使用者显式
#   把对应变量设成 1（环境里的缓存目录由 spawnEngine 指定）。
for _offline_key in ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "MODELSCOPE_OFFLINE"):
    os.environ[_offline_key] = os.environ.get(_offline_key) or "0"

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer  # noqa: E402


def _decode_text(raw):
    """字节 → 文本：UTF-8 优先，GBK 兜底。

    引擎是别人写的，在 Windows 上可能直接吐 GBK 的中文报错。硬按
    UTF-8 + replace 会把汉字整段换成方块，比原文更难查；硬按 GBK 解
    UTF-8 也一样糟。所以先严格 UTF-8，再严格 cp936，都不成才替换，
    并在调用方那侧说明「这串字不是原文」。
    """
    for enc in ("utf-8", "cp936"):
        try:
            return raw.decode(enc), enc
        except (UnicodeDecodeError, LookupError):
            continue
    return raw.decode("utf-8", "replace"), None


def _stderr_tail_note(tail):
    """失败信息里的 stderr 尾巴。

    向导校验时两路输出已经实时推给界面（_RELAY_ENGINE_OUTPUT），再拼一遍会让
    同一段 traceback 在日志里出现两次，反而看不出哪一段是宿主自己的调用栈。
    """
    if _RELAY_ENGINE_OUTPUT:
        return ""
    return "\n--- stderr（末尾 4000 字）---\n%s" % tail[-4000:]





# ---------------------------------------------------------------------------
# 1) 播种：call.seed（"none" / 引擎自己收 / 宿主播全局 RNG）
# ---------------------------------------------------------------------------
# 每个 RNG 一个独立函数，返回「真的播到了吗」。
# 不许 try/except: pass 吞掉：那会让播种失败变成静默的，
# 而静默失效最难查。播不到就照实说，由调用方决定怎么办。
def _seed_python(seed):
    import random
    random.seed(seed)
    return "python"


def _seed_numpy(seed):
    import numpy
    numpy.random.seed(seed % (2 ** 32))
    return "numpy"


def _seed_torch(seed):
    import torch
    torch.manual_seed(seed)
    return "torch"


def _seed_torch_cuda(seed):
    import torch
    if not torch.cuda.is_available():
        return None          # 不是错误：本机就是没有 CUDA
    torch.cuda.manual_seed_all(seed)
    return "torch.cuda"


# ---------------------------------------------------------------------------
# init_args 里的 {占位符}
# ---------------------------------------------------------------------------
# `init_args` 里的 {占位符} 必须在传进构造函数之前替换掉：
# 否则名片里写 "{checkpoints}/config.yaml" 会把大括号本身当字面量传给
# 上游构造函数：上游拿到一个不存在的路径，报一个跟名片毫无关系的错。
# ⇒ 又是「夹具比现实简单」造成的假绿，和 requires_reference_audio 同一类：
# 探针里那台假引擎的 init_args 是写死的字面值，不带占位符。
# 占位符表故意和 launchPlan.js 的 PLACEHOLDERS 对齐（那边是
# host/port/root/engine_dir/checkpoints，再加上名片声明的 launch 位位名）。这里只认路径
# 那几个：构造一个模型对象不需要知道自己监听在哪；位名那一份从 runtime.slot_paths 读。
# 两边同名同义，别让它们分叉。
# 词法也只有一条，跟 JS 侧共用 lib/engines/placeholder.js：成对的花括号都算占位符。
# 字符集收窄到 [a-z_]+ 时，{model_1}、{s2-pro} 这类名字连匹配都匹配不上，
# 一个字面量原样传给上游，报的错跟名片毫无关系，正是上面说要治的那一种。
_PLACEHOLDER_RE = re.compile(r"\{([^{}]+)\}")


def _venv_python(venv_dir):
    """runtime.python 写的是虚拟环境目录，这里落到它的解释器。

    规则与 lib/engines/platformPaths.js 的 venvPythonRelPath 同一份：按平台拼，不去盘上探测。
    直接把目录当命令执行，子进程报的是 PermissionError，看不出是名片哪一项的事。
    """
    if os.name == "nt":
        return os.path.join(venv_dir, "Scripts", "python.exe")
    return os.path.join(venv_dir, "bin", "python")


# 平台自带的 ffmpeg 落在 vendor/ffmpeg/<平台>/ 下，目录名与
#   lib/audio/ffmpeg.js 的 vendoredFfmpegPath 同一份，两边不许分叉。
def _vendored_ffmpeg_dir(root):
    """项目自带的 ffmpeg 所在目录；没有就返回 None。

    为什么要进 PATH：上游代码（pydub 这类）自己调 "ffmpeg"，它们不读平台的
    封装，只查 PATH。不给这条路，找不到时只在 stderr 留一行警告，到真要转码
    那一步才失败，而那时已经离现场很远了。

    目录名按平台拼，不去盘上猜：猜的话会把别的平台的二进制加进来，
    而 Windows 上执行一个 Linux 的 ELF 会报「不是有效的 Win32 应用程序」，
    看不出是平台选错了。
    """
    plat = sys.platform
    if plat.startswith("win"):
        keys = ("windows-x86_64",)
    elif plat == "darwin":
        keys = ("darwin-arm64", "darwin-x86_64") if "arm" in (os.uname().machine or "") \
            else ("darwin-x86_64", "darwin-arm64")
    else:
        keys = ("linux-aarch64", "linux-x86_64") if "aarch" in (os.uname().machine or "") \
            else ("linux-x86_64", "linux-aarch64")
    bin_name = "ffmpeg.exe" if plat.startswith("win") else "ffmpeg"
    for key in keys:
        d = os.path.join(root, "vendor", "ffmpeg", key)
        if os.path.isfile(os.path.join(d, bin_name)):
            return d
    return None


def _activate_runtime_env(profile):
    """把引擎运行期需要的东西摆好：PATH 上有平台自带的 ffmpeg。

    这一层只做「摆环境」，不碰 cwd（那是 call.cwd 的事，见 _resolve_cwd）。
    摆完把实际用了哪个目录印出来：这类东西可调且必须可见，不然出了岔子
    只能靠猜是谁把目录挪了。
    """
    root = _placeholder_values(profile)["root"]
    ffmpeg_dir = _vendored_ffmpeg_dir(root)
    if not ffmpeg_dir:
        return None
    sep = ";" if os.name == "nt" else ":"
    if ffmpeg_dir in (os.environ.get("PATH") or "").split(sep):
        return ffmpeg_dir
    os.environ["PATH"] = ffmpeg_dir + sep + (os.environ.get("PATH") or "")
    return ffmpeg_dir


def _placeholder_values(profile):
    engine_dir = os.path.abspath(profile.get("dir") or ".")
    # engines/<id>/ 的上两级 = 项目根
    root = os.path.dirname(os.path.dirname(engine_dir))
    runtime = profile.get("runtime") or {}
    ckpt = runtime.get("checkpoints")
    # engine_python：kind="cli" 的 argv 第一个词几乎总是「这台引擎自己的
    # 解释器」。名片里写 `runtime.python` 已经有了， 不该逼作者再抄一遍
    # 抄两遍就会有一天只改了其中一遍，而且不报错。
    py = runtime.get("python")
    values = {
        "root": root,
        "engine_dir": engine_dir,
        "engine_python": _venv_python(os.path.abspath(os.path.join(root, py))) if py else None,
        # 名片里 checkpoints 是相对项目根的，这里转成绝对路径再给上游
        # 上游不该关心我们的目录约定。
        "checkpoints": os.path.abspath(os.path.join(root, ckpt)) if ckpt else None,
    }
    # 每个 launch 位一个占位符，位名 → 那一份路径由启动计划算好写进这份 JSON
    # （launchPlan.js 的 slot_paths 经 hostProfile.js 落到 runtime.slot_paths）。
    # 宿主不重算 <底模目录>/<位名> 那条磁盘规则：同一个事实两处写，迟早不一致。
    for name, slot_path in (runtime.get("slot_paths") or {}).items():
        if slot_path:
            values[name] = slot_path
    return values


def _sys_path_dirs(profile):
    """runtime.verify.sys_path 里的目录，按项目根解析成绝对路径。

    这些路径与 envCheck 同一口径（相对项目根），不是相对宿主进程的工作目录。
    平台拉起宿主时工作目录是引擎目录，按 cwd 解析会把 engines/<id>/GPT_SoVITS
    解析成引擎下的同名子目录，验证阶段能过、真正启动却找不到模块。
    """
    decl = ((profile.get("runtime") or {}).get("verify") or {}).get("sys_path") or []
    root = _placeholder_values(profile)["root"]
    out = []
    for p in decl:
        ap = p if os.path.isabs(p) else os.path.join(root, p)
        out.append(os.path.abspath(ap))
    return out


def _expand_init_args(init_args, profile, built=None):
    """把 init_args 里的 {占位符} 换成真路径。

     不认识的占位符当场抛，不是原样留着，原样留着会变成一个
      长得像路径的字符串传进上游，错误信息里再也看不出是名片写错了。
    """
    if not init_args:
        return {}
    values = _placeholder_values(profile)
    built = built or {}
    out = {}
    for key, raw in init_args.items():
        if not isinstance(raw, str):
            out[key] = raw
            continue
        if raw.startswith("$") and raw[1:] in built:
            # 整串精确匹配 "$别名"：换成 call.init_chain 构造出来的那个对象
            #   本身，不是字符串展开。换出来的可能是一个 TTS_Config 实例，
            #   不是路径，所以必须在走到下面的占位符替换逻辑之前拦住。
            out[key] = built[raw[1:]]
            continue
        missing = []

        def _sub(m):
            name = m.group(1)
            if name not in values or values[name] is None:
                missing.append(name)
                return m.group(0)
            return values[name]

        expanded = _PLACEHOLDER_RE.sub(_sub, raw)
        if missing:
            raise ValueError(
                "call.init_args.%s 里的占位符 %s 填不出来（认得的是：%s）"
                % (key, ", ".join("{%s}" % m for m in missing),
                   ", ".join("{%s}" % k for k in sorted(values))))
        out[key] = expanded
    return out


def _expand_word(raw, values, where):
    """把一个词里的 {占位符} 换成真路径。认不出来当场抛（同 init_args 的理由）。"""
    missing = []

    def _sub(m):
        name = m.group(1)
        if name not in values or values[name] is None:
            missing.append(name)
            return m.group(0)
        return values[name]

    out = _PLACEHOLDER_RE.sub(_sub, raw)
    if missing:
        raise ValueError(
            "%s 里的占位符 %s 填不出来（认得的是：%s）"
            % (where, ", ".join("{%s}" % m for m in missing),
               ", ".join("{%s}" % k for k in sorted(values))))
    return out


def _apply_preimport(call, profile):
    """import 引擎模块之前要做的准备：设环境变量、按顺序预 import 几个模块。

    这是给「原生库对加载顺序敏感」的引擎用的通用出口：某些引擎要求在 import
    自己的推理类之前，先设好某个环境变量（如 OpenMP 重复运行时的兼容开关），
    或者先 import 另一个库，否则在部分环境上会在原生层崩溃，连 Python 的
    traceback 都拿不到。这件事和具体引擎无关：平台怎么起一个 Python 进程、
    import 顺序该怎么摆，是契约该管的范畴，不该逼着接入者去改引擎自己的源码，
    改了就是平台欠引擎作者一笔「为了配合这一个宿主，多了一段和上游不一致的分叉」。

    preimport_env：环境变量名 -> 值（值里的 {占位符} 会展开，同 init_args）。
      用 setdefault：平台或使用者已经设过的值不覆盖，名片只兜底，不抢所有权。
    preimport_modules：模块名列表，按顺序逐个 import，在设完环境变量之后、
      在 import call.module 之前。导入失败就是加载失败，走 _load_python
      已有的 (Exception, SystemExit) 处理，不在这里额外吞错误。
    """
    values = _placeholder_values(profile)
    for key, raw in (call.get("preimport_env") or {}).items():
        val = _expand_word(str(raw), values, "call.preimport_env.%s" % key)
        os.environ.setdefault(key, val)
        _status("%s preimport_env %s=%s (setdefault)\n" % (BANNER, key, val))
    for mod_name in call.get("preimport_modules") or []:
        _status("%s preimport %s\n" % (BANNER, mod_name))
        __import__(mod_name)


def _apply_append_sys_path(call, profile):
    """按 call.append_sys_path 把目录追加到 sys.path 末尾，不插到最前面。

    与 main() 里 runtime.verify.sys_path 的 insert(0, ...) 刻意相反：那条路
    给的是“优先于别的同名顶层模块”，这里给的是“能解析得到裸 import，但不
    遮蔽已经在 sys.path 前面的同名顶层模块”。有些引擎自己的子目录下有
    text/tools/module/configs 这类通用名字的目录，插到最前面会遮蔽掉别的
    正常依赖包里的同名顶层模块，必须追加到末尾。
    """
    values = _placeholder_values(profile)
    for raw in call.get("append_sys_path") or []:
        p = _expand_word(str(raw), values, "call.append_sys_path")
        if p not in sys.path:
            sys.path.append(p)
            _status("%s append_sys_path += %s\n" % (BANNER, p))


def _expand_scalar(raw, profile):
    """把一个标量值里的 {占位符} 换成真路径；不是字符串的原样返回。"""
    if not isinstance(raw, str):
        return raw
    return _expand_word(raw, _placeholder_values(profile), "call.init_chain")


def _run_init_chain(call, profile):
    """按 call.init_chain 顺序构造中间对象，供最终 call.init_args 用 "$别名" 引用。

    每一步：{"as": 别名, "module":, "class":, "init_args": {...}, "set_attrs": {...}}。
    有些上游类（如 GPT-SoVITS 的 TTS_Config）构造完之后还要改它身上的属性，
    改完才喂给下一层构造函数。通用宿主原来的一次性 klass(**init_args) 表达
    不了这种“先配置、再构造”，这里补这一级。

    不支持链内互相引用：目前只有“上一步的产物被最终 init_args 引用”这一种
    需求，没有需要链内交叉引用的真实例子，先不做，避免过度设计。
    """
    built = {}
    for i, step in enumerate(call.get("init_chain") or []):
        alias = step["as"]
        mod = __import__(step["module"], fromlist=[step["class"]])
        klass = getattr(mod, step["class"])
        init_args = _expand_init_args(step.get("init_args"), profile)
        _status("%s init_chain[%d] constructing %s(%s)\n" % (
            BANNER, i, step["class"], ", ".join(sorted(init_args))))
        obj = klass(**init_args)
        for attr, raw in (step.get("set_attrs") or {}).items():
            setattr(obj, attr, _expand_scalar(raw, profile))
        built[alias] = obj
    return built


def _apply_param_aliases(call, kwargs):
    """call.param_aliases：把调用期参数名折成上游真正认的参数名。

    这不是 call.maps（界面词汇 -> 调用期参数名，在 Node 侧完成）：到这里
    kwargs 已经是调用期参数，这一步只解决“同一个调用期参数在上游代码里换了
    名字”这种情况（比如某个参数的规范名是 if_sr，上游真正的方法参数叫
    super_sampling）。折错方向的后果是静默的：上游方法悄悄忽略一个它不认识
    的多余键，用户打开开关、点生成，声音一点不变，不报任何错。
    """
    for old, new in (call.get("param_aliases") or {}).items():
        if old in kwargs:
            kwargs[new] = kwargs.pop(old)


def _apply_hook(hook_cfg, bind_source):
    """执行 call.hooks.before / call.hooks.after 声明的一次钩子调用。

    hook_cfg: {"module":, "function":, "bind": {钩子参数名: 调用期参数名}}。
    bind_source 是一份只读的调用期参数快照：钩子参数名对应的调用期参数名在
    里面缺失、或被判定为“没给”（见 _is_absent）时，这个钩子参数就不传，让
    钩子自己的默认值生效，不编一个空值糊弄它。
    """
    mod = __import__(hook_cfg["module"], fromlist=[hook_cfg["function"]])
    fn = getattr(mod, hook_cfg["function"])
    hook_kwargs = {}
    for hook_arg, call_time_name in (hook_cfg.get("bind") or {}).items():
        val = bind_source.get(call_time_name)
        if not _is_absent(val):
            hook_kwargs[hook_arg] = val
    fn(**hook_kwargs)


# call.bind 的槽位。与 lib/engines/hostProfile.js 的 BIND_SLOTS 同一张表，有测试盯着两边一致。
#   定义在这里是因为下面那两处都要用它：按开关名发值（build_cli_argv）与按位置发值（占位符）。
BIND_SLOTS = ("text", "phonemes", "ref_audio", "ref_text", "output_path")

# 槽位占位符：命令行上没有开关名的位置参数，只能按位置给值。
#   名字只有一个来源，就是上面列出的四个槽位：多写一份清单，迟早有一处改漏。
SLOT_PLACEHOLDER_RE = re.compile(r"\{(%s)\}" % "|".join(BIND_SLOTS))


def argv_slot_names(argv):
    """argv 里出现了哪些槽位占位符，按出现顺序去重。

    与 call.bind 的槽位互斥：同一个槽位声明两次会把它发两遍，
    上游多收一个词就报错，或者更糟，把后一个词当成另一个位置参数。
    """
    names = []
    for word in argv or []:
        for m in SLOT_PLACEHOLDER_RE.finditer(str(word)):
            if m.group(1) not in names:
                names.append(m.group(1))
    return names


# ---------------------------------------------------------------------------
# 1.5) kind="cli"：一个参数 → 命令行上的 0..N 个词
# ---------------------------------------------------------------------------
# 平台词「不指定」：请求体里那个参数的值是它时，那个开关整个不上命令行。
# 它与 lib/engines/payload.js 的 NO_SET_LANG 是同一个词，两份各写一处：那一份管 Node
# 这一侧，这一份管宿主这一侧，跨语言的两侧没有共享常量可读。写成大写是因为语种码在这个
# 域里都是小写，而语种那一格收用户自己打的值，大写的那一个词撞不上一个真取值。
NO_SET_LANG = "NO_SET"


# 这一段是 `call.args` 那份表的唯一解释处，而且它必须穷举：没有
# 「其余情况看着办」的分支。看着办 = 宿主替名片作者猜，猜错不报错，
# 只是那个开关没上命令行，声音悄悄变了。
def _is_absent(value):
    """这一项算不算「没给值」。

    空值一律不上命令行：null、空串、空数组。false 与 0 是有意义的取值，照发。
    判据只留这一份：bind 槽位、call_time 参数、python 形态的 kwargs 都走它。
    分开判会出现「同一个空值，从参考文本进来就不发，从参数格进来就发一个空词」，
    而上游对空词的反应各不相同（有的当路径不存在，有的当合法空串继续跑）。
    """
    if value is None:
        return True
    if isinstance(value, str):
        return value.strip() == ""
    if isinstance(value, (list, tuple)):
        return len(value) == 0
    return False


def _render_cli_arg(name, entry, value):
    flag = str(entry.get("flag") or "").strip()
    # 空白开关名等于这张名片没声明它：塞一个空白词进命令行没人能解释。
    if not flag:
        return []
    # 没给值就不出词，也不替使用者决定「否」：boolean_optional 的 false 是明确的否，
    #   而 null 只表示这一项没填，二者不能混成一个 --no-x。
    if _is_absent(value):
        return []
    style = entry.get("style") or "value"

    # 「不发」在三种 style 上都该是「一个词都不上命令行」，所以判在 style 分支之前：
    # 值 None 那一条只盖到 style="value"，而 boolean_optional 拿到一个 falsy 会拼出
    # --no-xxx，那是发一个相反的意思，不是不发。
    if value == NO_SET_LANG:
        return []

    if style == "boolean":
        # 真才出现；假就整个不出现（上游没有否定式可用）
        return [flag] if value else []

    if style == "boolean_optional":
        # argparse 的 BooleanOptionalAction：「不传」和「传 false」是两件事，
        # 所以这里两种都要出词， 不能把 false 当成「不传」。
        if flag.startswith("--"):
            return [flag] if value else ["--no-" + flag[2:]]
        raise ValueError(
            'call.args.%s.style = "boolean_optional" 需要长开关（--），现在是 %r'
            % (name, flag))

    if style == "join":
        if not isinstance(value, (list, tuple)):
            raise ValueError(
                'call.args.%s.style = "join" 要一个数组，现在收到 %s'
                % (name, type(value).__name__))
        sep = entry.get("join") or ","
        return [flag, sep.join(str(v) for v in value)]

    if style == "repeat":
        if not isinstance(value, (list, tuple)):
            raise ValueError(
                'call.args.%s.style = "repeat" 要一个数组，现在收到 %s'
                % (name, type(value).__name__))
        out = []
        for v in value:
            out.extend([flag, str(v)])
        return out

    if style == "value":
        # 多选的音频：一个开关后面跟多个词（argparse 的 nargs="+"）。
        #   前端的选择器本来就能选多个，路径是按数组下来的；写成 str(value) 会把
        #   整份列表塞成 "--aux ['a', 'b']" 这样一个词，上游只会说「文件不存在」。
        #   只收单个值的上游拿到多个会自己报错，stderr 原样带回，不在这里替它裁掉。
        if isinstance(value, (list, tuple)):
            return [flag] + [str(v) for v in value]
        return [flag, str(value)]

    raise ValueError("call.args.%s.style 认不出来：%r" % (name, style))


def stdin_payload(call, text):
    """CLI 子进程的 stdin 内容。

    有的上游从标准输入读要合成的文本，命令行上没有 --text 开关。没送 stdin 时
    子进程会一直等 EOF，表现出来是合成超时，而超时信息指向不出这一格。
    只有名片写了 text_via="stdin" 才送；其余引擎保持原来的 stdin 继承行为。
    """
    via = call.get("text_via")
    if via is None:
        return None
    if via != "stdin":
        raise ValueError('call.text_via 只认 "stdin"，写的是 %r' % (via,))
    if (call.get("bind") or {}).get("text"):
        raise ValueError("call.text_via 与 call.bind.text 同时声明了文本入口")
    if "text" in argv_slot_names(call.get("argv")):
        raise ValueError("call.text_via 与 call.argv 里的 {text} 同时声明了文本入口")
    return str(text or "").encode("utf-8")


def declares_text(call, mcfg=None):
    """名片有没有声明文本入口：bind.text 的开关、text_via 指定的通道，或 argv 里的 {text} 位置参数。"""
    bind = (mcfg or {}).get("bind") or call.get("bind") or {}
    return ("text" in bind) or (call.get("text_via") == "stdin") or \
        ("text" in argv_slot_names(call.get("argv")))


def build_cli_argv(call, profile, slots, params):
    """拼出要执行的完整命令。

    slots：bind 槽位的实参：{"text": ..., "ref_audio": ..., "ref_text": ..., "output_path": ...}
      值是 None 或空串的槽位不上命令行：没给参考文本时不该出现一个空的 --开关。
      写进 argv 的那几个槽位（{text} 这类占位符）不适用这一条：位置参数必须占着位置，
      请求里没有值时当场抛，宁可这次合成失败，也不让后面的词错位。
    params：引擎私有参数（call_time），键必须在 call.args 里有一条形状。

     抽成纯函数是有意的：不起进程、不装上游、没有 GPU 也能逐条测到
四种开关形状写错，是这条路上判别力最高的地方。
    """
    values = _placeholder_values(profile)
    raw_argv = call.get("argv") or []
    bind = call.get("bind") or {}
    in_argv = argv_slot_names(raw_argv)
    for slot in in_argv:
        if str(bind.get(slot) or "").strip():
            raise ValueError(
                "槽位 %r 被声明了两次：call.argv 里有 {%s}，call.bind.%s 又写了开关名 %r。"
                "同一个槽位只能有一个去处，否则一次合成会把它发两遍。"
                % (slot, slot, slot, bind.get(slot)))
        val = slots.get(slot)
        if val is None or (slot == "ref_text" and val == ""):
            raise ValueError(
                "call.argv 里有 {%s}（位置参数），这次请求没有给它值。"
                "位置参数没有开关名可以省略，缺了它后面的词会错位。" % slot)
        values[slot] = str(val)
    # 空白词不进命令行：名片里写了个空格等于没声明这一项，别让它变成一个空参数。
    argv = [_expand_word(w, values, "call.argv") for w in raw_argv]
    argv = [w for w in argv if str(w).strip()]
    if not argv:
        raise ValueError('call.kind = "cli" 但 call.argv 是空的')

    for slot in BIND_SLOTS:
        # argv 里已经用占位符给过值的槽位不再按开关发一遍。
        if slot in in_argv:
            continue
        # 开关名按 trim 后判空：只写了空格等于没声明这个槽位。
        flag = str(bind.get(slot) or "").strip()
        if not flag:
            continue
        val = slots.get(slot)
        # 空值不上命令行：没给参考文本时不该出现一个空的 --开关。四个槽位同一条判据，
        #   不再只对 ref_text 特判（文字、参考音频、输出落点空着时同样是「没这项」）。
        if _is_absent(val):
            continue
        argv.extend([flag, str(val)])

    args_table = call.get("args") or {}
    for name in sorted(params):
        entry = args_table.get(name)
        if not entry:
            # 静默丢弃是这条路上最容易犯、最难发现的错：参数在界面上
            # 调了、在请求里到了、在命令行上没有：三处都不报错。
            raise ValueError(
                "参数 %r 没有在 call.args 里说明该变成哪个命令行开关"
                "宿主不替名片猜（认得的有：%s）"
                % (name, ", ".join(sorted(args_table)) or "（一个都没写）"))
        argv.extend(_render_cli_arg(name, entry, params[name]))

    # 启动期参数：平台起进程时把它们写进 call.init_args，运行设备就走这一条。
    #   每次请求都带同一份值；请求里若也带了同名键，上面那段已经发过，这里不重复。
    #   只认 role="device" 的项：init_args 里其余的是构造参数或带 {checkpoints} 的路径，
    #   cli 形态不该把它们当命令行开关。
    init_args = call.get("init_args") or {}
    for name in sorted(init_args):
        if name in params:
            continue
        entry = args_table.get(name)
        if not entry or entry.get("role") != "device":
            continue
        argv.extend(_render_cli_arg(name, entry, init_args[name]))
    return argv


def _resolve_cwd(profile):
    """算出调用时该待在哪个目录（名片的引擎环境目录）。

     上游代码里常有 `checkpoints/bpe.model` 这种相对 CWD 的硬编码，而且是
      调用实参不是默认值：显式传参救不了，chdir 是唯一不改上游源码的解法。
     目录名由名片说了算，不由宿主推：宿主不猜 dirname(checkpoints)，
      那种巧合焊进通用层会等着下一台引擎踩，而且推错了不报错只是路径不对。

     v0.1.1 起 cwd 只有一处：registration.environment.cwd。平台读盘时把它
      同时投影进 profile 的 call.cwd 与 runtime.cwd，两者同源；这里读 call.cwd
      拿到的就是那一个值，不再有「两个同名不同义的 cwd」需要分辩。
      名片里写的是相对项目根的路径（如 `engines/voxcpm`），宿主补上根；
      绝对路径原样用。没写 ⇒ 返回 None ⇒ 不 chdir，待在被拉起来的地方。
    """
    raw = (profile.get("call") or {}).get("cwd")
    if raw is None:
        return None
    if not isinstance(raw, str) or not raw.strip():
        raise ValueError("引擎环境目录得是一条非空路径，现在是 %r" % (raw,))
    if os.path.isabs(raw):
        return os.path.normpath(raw)
    root = _placeholder_values(profile)["root"]
    return os.path.normpath(os.path.join(root, raw))


SEEDERS = {
    "python": _seed_python,
    "numpy": _seed_numpy,
    "torch": _seed_torch,
    "torch.cuda": _seed_torch_cuda,
}


class SeedPlan(object):
    """把名片里的 call.seed 变成一个可执行的计划。

    三态，必须显式写出其中一种：
      {"arg": "seed"}                 引擎自己收：宿主把它塞进调用参数
      {"mode": "global", "rngs": [..]} 宿主播全局 RNG
      "none" 不可复现：宿主显式拒收 seed
    """

    def __init__(self, spec):
        self.arg_name = None
        self.rngs = []
        self.mode = None

        if spec is None:
            # 名片没写 call.seed：按 "none" 处理（不可复现，宿主显式拒收 seed 请求）。
            #   可复现性声明是增强，不是门槛：名片对不对的唯一标准是真实合成出声。
            sys.stderr.write(
                "%s call.seed 没写：按 \"none\" 处理（不可复现）。"
                "要声明可复现性，在名片 call.seed 写 "
                '{"arg":"<参数名>"} / {"mode":"global","rngs":[...]} / "none"。\n' % BANNER)
            self.mode = "none"
            return

        if spec == "none":
            self.mode = "none"
            return

        if not isinstance(spec, dict):
            raise ValueError("call.seed 只能是 \"none\" 或一个对象，收到 %r" % (spec,))

        if "arg" in spec:
            self.mode = "arg"
            self.arg_name = spec["arg"]
            if not isinstance(self.arg_name, str) or not self.arg_name:
                raise ValueError("call.seed.arg 必须是非空字符串，收到 %r" % (self.arg_name,))
            return

        if spec.get("mode") == "global":
            self.mode = "global"
            self.rngs = list(spec.get("rngs") or [])
            if not self.rngs:
                raise ValueError(
                    'call.seed 写了 mode:"global" 却没列 rngs。'
                    "平台不得替你猜要播哪几个随机源：猜错就是静默失效。")
            unknown = [r for r in self.rngs if r not in SEEDERS]
            if unknown:
                raise ValueError(
                    "call.seed.rngs 里有宿主不认识的随机源：%s（认识的是：%s）"
                    % (", ".join(unknown), ", ".join(sorted(SEEDERS))))
            # scope 是 MUST：播种改的是进程级全局状态
            if spec.get("scope") != "locked":
                raise ValueError(
                    'call.seed 的 scope 必须是 "locked"（契约 §5.2.1）。'
                    "播种改的是**进程级**全局状态，不在同一把锁内的并发请求"
                    "会互相冲掉对方刚播下的种子。")
            return

        raise ValueError("call.seed 认不出来：%r" % (spec,))

    def apply(self, seed):
        """播种。返回实际生效的 RNG 列表（进 meta，供取证）。"""
        if self.mode != "global":
            return None
        applied, failed = [], []
        for name in self.rngs:
            try:
                got = SEEDERS[name](seed)
            except Exception as exc:
                # 照实记下来。名片列了却播不到 = 环境和名片不匹配，
                # 该由注册时的第一道校验（核对引擎环境）拦掉，不是运行时假装没事。
                failed.append("%s(%s)" % (name, exc.__class__.__name__))
                continue
            if got:
                applied.append(got)
        if failed:
            sys.stderr.write("%s SEED FAILED on: %s\n" % (BANNER, ", ".join(failed)))
        return {"applied": applied, "failed": failed}


# ---------------------------------------------------------------------------
# 2) 名片描述的那台引擎
# ---------------------------------------------------------------------------
class Engine(object):
    """持有一个已加载的上游模型。

    推理串行化：一块 GPU 上并发跑两个 infer 只会互相拖慢并可能 OOM，
    所以用一把锁把 /tts 排成队。ThreadingHTTPServer 仍然让 /health 在
    推理进行中可以立刻回答：别人在等，但探活不能挂。
    """

    def __init__(self, profile):
        self.profile = profile
        self.call = profile["call"]
        self.kind = self.call.get("kind") or "python"
        self.seed_plan = SeedPlan(self.call.get("seed"))
        self.obj = None
        # 设备的唯一来源是平台下发的名片，宿主不自己去探。
        self.device = _declared_device(self.call)
        self.ready = False
        self.error = None
        self.load_seconds = None
        self.infer_lock = threading.Lock()
        self.busy = False
        self.served = 0
        # 热切换权重：call.weight_setters 里每个参数名上次真正切成了哪个值。
        #   同一把 infer_lock 内读写，天然串行，不需要再加锁。
        self._weights_applied = {}

    # -- 加载 ---------------------------------------------------------------
    def load(self):
        if self.kind == "cli":
            return self._load_cli()
        return self._load_python()

    def _load_cli(self):
        """cli 形态没有「加载」这一步：每次请求起一个新进程。

         这里不许装出一副模型已驻留的样子：`/health` 上的 resident=False
          是给上层看的诚实读数。模型每次重载的代价由驻留策略去解决，
          不该靠宿主谎报。
        """
        t0 = time.time()
        try:
            argv = build_cli_argv(self.call, self.profile,
                                  {"text": "", "output_path": ""}, {})
            exe = argv[0]
            # 只验第一个词能不能找到，这是「装没装对」最早能喊出来的时刻。
            if os.path.isabs(exe) and not os.path.exists(exe):
                raise RuntimeError("call.argv 第一个词指向的可执行文件不存在：%s" % exe)
            _status("%s cli: %s\n" % (BANNER, " ".join(argv)))
            self.load_seconds = round(time.time() - t0, 2)
            self.ready = True
            _status("%s ready (cli, per-request process, device=%s)\n"
                    % (BANNER, self.device))
        except Exception:
            self.error = traceback.format_exc()
            self.load_seconds = round(time.time() - t0, 2)
            sys.stderr.write("%s LOAD FAILED\n%s\n" % (BANNER, self.error))

    def _load_python(self):
        t0 = time.time()
        try:
            # 原生库对加载顺序敏感的引擎，在这里设好环境变量、预 import 好依赖。
            _apply_append_sys_path(self.call, self.profile)
            _apply_preimport(self.call, self.profile)
            module_name = self.call["module"]
            class_name = self.call["class"]
            mod = __import__(module_name, fromlist=[class_name])
            klass = getattr(mod, class_name)

            # 留个证据：装的到底是哪一份源码。搬家/装包出错时这一行最值钱。
            root_mod = sys.modules.get(module_name.split(".")[0])
            _status("%s %s.__file__ = %s\n" % (
                BANNER, module_name.split(".")[0],
                getattr(root_mod, "__file__", "?")))

            built = _run_init_chain(self.call, self.profile)
            init_args = _expand_init_args(self.call.get("init_args"), self.profile, built)
            _status("%s constructing %s(%s)\n" % (
                BANNER, class_name, ", ".join(sorted(init_args))))
            self.obj = klass(**init_args)
            self.load_seconds = round(time.time() - t0, 2)
            self.ready = True
            _status("%s ready in %ss on %s\n"
                    % (BANNER, self.load_seconds, self.device))
        # SystemExit 也要接住：上游在 import 或构造时调 sys.exit()（缺依赖时自己下载失败就退出，
        #   spacy.cli.download 在没有 pip 的环境里就是这样），不接的话宿主跟着退出，
        #   平台只看到连接断了，看不到上游说了什么。
        except (Exception, SystemExit):
            self.error = traceback.format_exc()
            self.load_seconds = round(time.time() - t0, 2)
            sys.stderr.write("%s LOAD FAILED after %ss\n%s\n"
                             % (BANNER, self.load_seconds, self.error))

    def _generator_rate_fallbacks(self):
        """流式产出的每块不带采样率时，依次退到的来源。

        名片声明在前：那是接入者明确写下的值，用来覆盖引擎对象上读错的属性。
        引擎对象自述在后：不写名片也能接上，换一份权重时跟着权重走。
        两者都有且不一致时照名片取，并在状态行里说出分歧，不静默选一个。
        """
        out = []
        declared = _positive_rate(self.call.get("generator_sample_rate"))
        if declared:
            out.append((declared, "manifest:call.generator_sample_rate"))
        own = _object_rate(self.obj)
        if own:
            if declared and own[0] != declared:
                _status("%s WARNING 名片 call.generator_sample_rate=%d，引擎对象 %s=%d，"
                        "两者不一致，按名片写出\n" % (BANNER, declared, own[1], own[0]))
            out.append(own)
        caps = _positive_rate(self.profile.get("output_sample_rate"))
        if caps:
            out.append((caps, "manifest:capabilities.output_sample_rate"))
        return out

    # -- 合成 ---------------------------------------------------------------
    def can_stream(self):
        """只有 python 形态、返回生成器的引擎能按块吐音频。"""
        return self.kind == "python" and self.call.get("returns", "file") == "generator"

    def synthesize(self, text, ref_audio_path, call_params, seed=None, method_cfg=None,
                   ref_text=None, phonemes=None, stream_sink=None):
        """返回 (wav_bytes, meta)。ref_text 是参考音频里念的那句话，没给就是 None。

        phonemes 非空时这一趟走「整段音素」：调用方已经给出读音串，平台不再把文本
        交给上游的 G2P（那一步正是要绕开的）。往哪个槽位送由名片 call.bind.phonemes 说。
        stream_sink 非空且引擎能流式时，生成器逐块交给 sink(pcm_bytes, rate)，
        返回值里的 data 为空，meta 记总字节与采样率。
        """
        if self.kind == "cli":
            # cli 形态不接 call.methods：命令行只有一个入口，「切方法」要
            # 的是另一套 argv 模板，没写就不许假装支持。
            return self._synthesize_cli(text, ref_audio_path, call_params, seed,
                                        ref_text=ref_text, phonemes=phonemes)
        return self._synthesize_python(text, ref_audio_path, call_params, seed,
                                       method_cfg, ref_text=ref_text, phonemes=phonemes,
                                       stream_sink=stream_sink)

    def _synthesize_cli(self, text, ref_audio_path, call_params, seed=None, ref_text=None,
                        phonemes=None):
        returns = self.call.get("returns", "file")
        params = dict(call_params)
        if seed is not None and self.seed_plan.mode == "arg":
            params[self.seed_plan.arg_name] = seed
            seed_info = {"applied": ["engine:%s" % self.seed_plan.arg_name],
                         "failed": []}
        else:
            # mode="global" 在 cli 形态下播不到：种子要播的是子进程里的
            # 全局 RNG，我们这个进程播了它也看不见。名片写了就当场喊，
            # 不许收下再默默无效。
            if seed is not None and self.seed_plan.mode == "global":
                raise RuntimeError(
                    'call.seed.mode = "global" 在 kind="cli" 下无效：种子要播的是'
                    "子进程里的随机源，这个进程播不到它。请给上游一个种子开关，"
                    'call.seed 写 {"mode":"arg", ...}。')
            seed_info = None

        out_path = None
        out_dir = None
        try:
            if returns == "file":
                fd, out_path = tempfile.mkstemp(prefix="host_", suffix=".wav")
                os.close(fd)
                # mkstemp 会把这个空文件真的建出来。有些引擎（例如较新的 CLI）拒绝覆盖
                # 已存在的输出路径，于是还没开始合成就以「output file already exists」退出。
                # 宿主只需要一个不冲突的路径，不需要文件先存在：删掉它再交给引擎。
                os.unlink(out_path)
            elif returns == "dir":
                # 引擎自己起文件名：给它一个空目录，事后再从里面取那个音频。
                out_dir = tempfile.mkdtemp(prefix="host_out_")
            # 整段音素时 text 不上命令行：同一个槽位先后给两份文本，上游取哪一份
            #   取决于它的参数顺序，而那不是名片能保证的事。
            argv = build_cli_argv(
                self.call, self.profile,
                {"text": "" if phonemes else text, "ref_audio": ref_audio_path,
                 "ref_text": ref_text,
                 "phonemes": phonemes,
                 "output_path": out_dir if returns == "dir" else out_path},
                params)

            t0 = time.time()
            payload = stdin_payload(self.call, phonemes if phonemes else text)
            proc = subprocess.Popen(
                argv, cwd=_resolve_cwd(self.profile),
                stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                stdin=subprocess.PIPE if payload is not None else None)
            # 边跑边把子进程的话转给本进程的 stderr：上游宿主（平台的、向导的）
            #   都在收这一路，于是界面可以边跑边看，而不是等几十秒后只拿到一句结论。
            #   只在被要求时转发：正常合成的日志量不该因为这条通道变多。
            relay = os.environ.get("AURIVOX_STREAM_ENGINE_OUTPUT") == "1"
            out_chunks, err_chunks = [], []

            def _pump(stream, chunks, sink):
                for raw in iter(stream.readline, b""):
                    chunks.append(raw)
                    if relay:
                        try:
                            # 原路转发：stdout 保持 stdout。合成一路的话，界面只能把
                            #   引擎的正常输出也当成 stderr 染红，读的人分不出哪句是异常。
                            sink.write(_decode_text(raw)[0])
                            sink.flush()
                        except (OSError, ValueError):
                            pass
                try:
                    stream.close()
                except OSError:
                    pass

            readers = [
                threading.Thread(target=_pump, args=(proc.stdout, out_chunks, sys.stdout), daemon=True),
                threading.Thread(target=_pump, args=(proc.stderr, err_chunks, sys.stderr), daemon=True),
            ]
            for th in readers:
                th.start()
            if payload is not None:
                try:
                    proc.stdin.write(
                        payload if isinstance(payload, (bytes, bytearray))
                        else str(payload).encode("utf-8"))
                    proc.stdin.close()
                except OSError:
                    pass
            proc.wait()
            for th in readers:
                th.join(timeout=10)
            stdout_bytes = b"".join(out_chunks)
            stderr_bytes = b"".join(err_chunks)
            returncode = proc.returncode
            elapsed = time.time() - t0

            # 引擎的 stderr 可能是 GBK（Windows 上的默认代码页）：
            #   硬按 UTF-8 + replace 会把中文报错整段换成方块，比原文更难查。
            tail = _decode_text(stderr_bytes)[0].strip()
            if returncode != 0:
                # 照抄子进程说的话。自己重写一遍错误信息 = 把最值钱的
                # 那几行冲掉，剩下一句「合成失败」。
                raise RuntimeError(
                    "%s 退出码 %d%s"
                    % (os.path.basename(argv[0]), returncode, _stderr_tail_note(tail)))

            if returns == "file":
                with open(out_path, "rb") as fh:
                    data = fh.read()
                if not data:
                    raise RuntimeError(
                        "命令退出码 0，却没往 %s 写出任何字节%s"
                        % (out_path, _stderr_tail_note(tail)))
            elif returns == "dir":
                data = _pick_audio_in_dir(out_dir, os.path.basename(argv[0]))
            else:
                data = stdout_bytes
                if not data:
                    raise RuntimeError(
                        'call.returns 写的是 "bytes"，但命令的 stdout 是空的%s'
                        % _stderr_tail_note(tail))

            meta = _wav_meta(data)
            meta["seed_applied"] = (
                "+".join(seed_info["applied"])
                if seed_info and seed_info["applied"] else None)
            meta["infer_seconds"] = round(elapsed, 2)
            if meta.get("duration"):
                meta["rtf"] = round(elapsed / meta["duration"], 2)
            return data, meta
        finally:
            if out_path:
                try:
                    os.unlink(out_path)
                except OSError:
                    pass
            if out_dir:
                shutil.rmtree(out_dir, ignore_errors=True)

    def _synthesize_python(self, text, ref_audio_path, call_params, seed=None, method_cfg=None,
                           ref_text=None, phonemes=None, stream_sink=None):
        bind = self.call["bind"]
        returns = self.call.get("returns", "file")
        # 一次请求一个方法。call.methods 里每个方法可以带自己
        # 的 method 名和 bind（别名）：vc 的 source_wav 跟 zero_shot 的
        # prompt_wav 是同一个输入的不同叫法。
        if method_cfg:
            method = getattr(self.obj, method_cfg.get("method") or self.call["method"])
            bind = method_cfg.get("bind") or bind
        else:
            method = getattr(self.obj, self.call["method"])
        method_label = '%s.%s' % (self.call["class"],
                                   (method_cfg or {}).get("method") or self.call["method"])

        # 空值不往下游传：与 cli 形态同一条判据（见 _is_absent）。空串作为 kwargs
        #   到了上游常常是「有一个空路径」或「有一段空文本」，比不传更容易出错。
        # 「不指定」在这条出口上同样不是一个值：它得整个不在 kwargs 里，上游方法才会
        #   用它自己那个默认。留着一个平台词在上游的参数表里，等于让上游去读它。
        kwargs = {k: v for k, v in call_params.items()
                  if not _is_absent(v) and v != NO_SET_LANG}
        _apply_param_aliases(self.call, kwargs)
        # 整段音素：调用方直接给读音串，文本不进 kwargs。上游再拿文本走一次 G2P，
        #   就等于把调用方刚改掉的读音又改回去了。槽位由名片声明；没声明的那台
        #   平台侧先拦过，这里再兜一次，免得把串塞进一个不认它的方法。
        if phonemes:
            slot = bind.get("phonemes")
            if not slot:
                raise RuntimeError(
                    "这台引擎的 call.bind 没有 phonemes 槽位：它收不了整段音素串。"
                    "要开这个入口，先在名片里写 call.bind.phonemes。")
            kwargs[slot] = phonemes
        else:
            kwargs[bind["text"]] = text
        # 方法级 requires_ref_audio=False（用内置音色，不要参考音频），而顶层 bind
        # 有 ref_audio ⇒ merge 之后 merged 仍带它 ⇒ 宿主把参考音频塞进
        # kwargs ⇒ 上游报
        # TypeError: inference_sft() got an unexpected keyword argument
        # 'prompt_wav'
        # 剪在这里而不是在 resolve_method 里剪：bind 是填充用的入口，
        # kwargs 才是真发出去的东西。剪错了地方会让 bind["text"] /
        # bind["output_path"] 这些入口 KeyError。
        wants_ref = (method_cfg or {}).get("requires_ref_audio")
        if wants_ref is not False and bind.get("ref_audio") and ref_audio_path is not None:
            kwargs[bind["ref_audio"]] = ref_audio_path
        # 参考文本跟着参考音频走：方法说了不要参考音频，它那句原话也不该进去。
        #   没绑 ref_text ⇒ 平台不知道往哪放 ⇒ 不放；值是空串同样不放。
        if wants_ref is not False and bind.get("ref_text") and ref_text not in (None, ""):
            kwargs[bind["ref_text"]] = ref_text
        # vc 这类方法不读 text（它转换已有音频）：硬塞一个空串会让上游
        # 以为「有个空文本要念」而多产出几秒静音，或直接报错。
        #   bind 里可能根本没有 text 槽位：整段音素那一趟只声明 phonemes（见上面的分支）。
        if bind.get("text") and not str(text or "").strip():
            kwargs.pop(bind["text"], None)

        # 有些上游方法签名上必填、但在实际走的那条
        # 路上根本不用。CosyVoice2 的 zero_shot 是典型：
        # inference_zero_shot(tts_text, prompt_text, prompt_wav, zero_shot_spk_id='')
        # 复用已存音色时这两个传空串即可（上游 example.py 就是这么写的），
        # 但平台不给 ⇒ TypeError: missing 2 required positional arguments。
        # methods.<名>.blank_when = {"<平台侧名字>": "<触发参数名>"}
        # 触发参数在请求里有值时，把那个平台侧名字对应的上游参数填空串。
        # 键写平台侧的名字，值才是触发参数；宿主认得平台侧的名字，因为
        # bind 那个槽位（ref_audio_path）可能压根没进 kwargs（没给参考音频时）。
        blank_when = (method_cfg or {}).get("blank_when") or {}
        if blank_when:
            active = [t for t in blank_when.values()
                      if call_params.get(t) not in (None, "")]
            if active:
                for slot in blank_when:
                    # 平台侧的键 → 上游的参数名，走已经验过的那条映射：
                    # text            → bind["text"]
                    # reference_audio → bind["ref_audio"]（参考音频那个槽位；旧写法 ref_audio_path 同义）
                    # reference_text  → bind["ref_text"]（参考文本那个槽位）
                    # 其它             → 同名（call_time 参数本来就是平台侧词）
                    if slot == "text":
                        up = bind.get("text")
                    elif slot in ("reference_audio", "ref_audio_path", "ref_audio"):
                        up = bind.get("ref_audio") or slot
                    elif slot in ("reference_text", "ref_text"):
                        up = bind.get("ref_text") or slot
                    else:
                        up = slot
                    if up:
                        kwargs[up] = ""

        # 权重热切换：call.weight_setters 把某个调用期参数名（如 gpt_model）接到上游对象
        #   的一个方法（如 init_t2s_weights(weights_path=...)）上。这个参数因此有两副身份：
        #   平台眼里它是一次推理的普通参数，上游眼里它根本不是 run()/推理方法的参数，
        #   是另一条「先调一下再推理」的指令。宿主在这里把它从 kwargs 里摘出来，摘完
        #   kwargs 就只剩推理方法真正认的那些键，method(**kwargs) 不会收到一个它不认识的词。
        #   值跟上次切成的一样就不重复切：引擎一次只装得下一份，白切一次只是浪费时间，
        #   不是错误，但每次都切完全不省：缓存就是为了省这个。
        #   必须在 infer_lock 内：调用方已经持锁（do_POST 的 with eng.infer_lock），
        #   「切权重」与「推理」天然排成一队，不会有另一个请求在切到一半时闯进来推理。
        weight_setters = self.call.get("weight_setters") or {}
        for pname, setter in weight_setters.items():
            if pname not in kwargs:
                continue
            value = kwargs.pop(pname)
            if _is_absent(value):
                continue
            if self._weights_applied.get(pname) == value:
                continue
            getattr(self.obj, setter["method"])(**{setter["arg"]: value})
            self._weights_applied[pname] = value

        out_path = None
        out_dir = None
        if returns == "file":
            fd, out_path = tempfile.mkstemp(prefix="host_", suffix=".wav")
            os.close(fd)
            # 与 cli 形态同一条规矩：只借路径，不把空文件留给引擎。
            os.unlink(out_path)
            kwargs[bind["output_path"]] = out_path
        elif returns == "dir":
            # 引擎自己起文件名：给它一个空目录，事后再从里面取那个音频。
            out_dir = tempfile.mkdtemp(prefix="host_out_")
            kwargs[bind["output_path"]] = out_dir

        seed_info = None
        rate_source = None
        streamed = None
        try:
            if seed is not None:
                if self.seed_plan.mode == "arg":
                    kwargs[self.seed_plan.arg_name] = seed
                    seed_info = {"applied": ["engine:%s" % self.seed_plan.arg_name],
                                 "failed": []}
                else:
                    # 必须在调用之前播，且在同一把锁内：调用方已经持锁。
                    seed_info = self.seed_plan.apply(seed)

            # call.hooks：调用前后各执行一次的副作用通道（设置/清理全局状态这类，
            #   根本不是上游推理方法的参数，字段描述不了「这是数据」，只能描述
            #   「这是一个动作」）。before 失败不阻断合成，只是这一次的旁路功能
            #   不生效；after 只在 before 真正生效时才配对执行。
            hooks = self.call.get("hooks") or {}
            before_hook = hooks.get("before")
            after_hook = hooks.get("after")
            hook_bind_source = dict(kwargs)
            hook_active = False
            if before_hook:
                try:
                    _apply_hook(before_hook, hook_bind_source)
                    hook_active = True
                except Exception as exc:
                    _status("%s WARNING call.hooks.before 执行失败（%r），"
                            "本次不生效，继续合成\n" % (BANNER, exc))
                for name in before_hook.get("consumes") or []:
                    # 这些调用期参数只是喂给钩子的旁路输入，不是上游推理方法
                    #   的参数：留着不摘，会在下面打包进 kwargs 时带出一个
                    #   上游根本不认的多余键。
                    kwargs.pop(name, None)

            # call.pack_kwargs_as：上游推理方法不是逐个参数接收，是收一个打包好的
            #   dict（如 GPT-SoVITS 的 run(self, inputs: dict)）。到这一步 kwargs 已经是
            #   「最终会发给上游的那一份」（bind、blank_when、权重热切换的摘除都做完了），
            #   原样整个塞进这一个参数名，不是另起一份：塞两份就会有一份漏了更新。
            pack_key = self.call.get("pack_kwargs_as")
            if pack_key:
                kwargs = {pack_key: kwargs}

            try:
                t0 = time.time()
                result = method(**kwargs)
                elapsed = time.time() - t0

                if returns == "file":
                    with open(out_path, "rb") as fh:
                        data = fh.read()
                    if not data:
                        raise RuntimeError("%s wrote an empty file" % self.call["class"])
                elif returns == "dir":
                    data = _pick_audio_in_dir(out_dir, self.call["class"])
                elif returns == "generator":
                    # 采样率的取值顺序见 _collect_generator；取到的是哪一个来源，
                    #   随结果记进 meta 与响应头，兜底值不冒充引擎给的值。
                    #   每块的形状由 call.generator_item 声明，没写就是宿主原生认的 dict 形状。
                    if stream_sink is not None:
                        total, srate, rate_source = _stream_generator(
                            result, method_label, self._generator_rate_fallbacks(),
                            self.call.get("generator_item") or "dict", stream_sink)
                        streamed = {"bytes": total, "sample_rate": srate}
                        data = b""
                    else:
                        data, _rate, rate_source = _collect_generator(
                            result, method_label, self._generator_rate_fallbacks(),
                            item_shape=self.call.get("generator_item") or "dict")
                else:
                    data = result
                    if not isinstance(data, (bytes, bytearray)):
                        raise RuntimeError(
                            'call.returns 写的是 "bytes"，但 %s.%s 返回的是 %s'
                            % (self.call["class"], method_label.split('.')[-1],
                               type(data).__name__))
                    data = bytes(data)
            finally:
                # 清理失败不影响已经生成的音频，静默吞掉：跟权重热切换那条路
                #   同一个克制程度，不借题发挥把一次旁路清理的失败升级成整次
                #   请求的失败。
                if hook_active and after_hook:
                    try:
                        _apply_hook(after_hook, hook_bind_source)
                    except Exception:
                        pass

            if streamed is not None:
                srate = streamed["sample_rate"]
                meta = {
                    "bytes": streamed["bytes"],
                    "sample_rate": srate,
                    "channels": 1,
                    "sample_width": 2,
                    "duration": round(streamed["bytes"] / 2.0 / srate, 3) if srate else None,
                }
            else:
                meta = _wav_meta(data)
            # 播了什么必须记下来。只播不记，就分不清「播了」和「以为播了」。
            meta["seed_applied"] = "+".join(seed_info["applied"]) if seed_info and seed_info["applied"] else None
            if seed_info and seed_info["failed"]:
                meta["seed_failed"] = seed_info["failed"]
            meta["infer_seconds"] = round(elapsed, 2)
            if meta.get("duration"):
                meta["rtf"] = round(elapsed / meta["duration"], 2)
            if rate_source:
                meta["sample_rate_source"] = rate_source
                if rate_source == "fallback":
                    _status("%s WARNING %s 没有给出采样率（每块产出、名片、引擎对象都没有），"
                            "按 %d Hz 写出 WAV，音调可能不对。在名片 call.generator_sample_rate "
                            "写上引擎真实的输出采样率即可消除这条提示\n"
                            % (BANNER, method_label, GENERATOR_FALLBACK_RATE))
            return data, meta
        finally:
            if out_path:
                try:
                    os.unlink(out_path)
                except OSError:
                    pass
            if out_dir:
                shutil.rmtree(out_dir, ignore_errors=True)


# 音频扩展名：returns="dir" 时要在引擎自己起名的目录里找出那一个音频。
#   只按扩展名判，不按大小或时间挑：挑错文件得到的是别人的声音，而且不报错。
_AUDIO_EXTS = (".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac", ".opus", ".webm")


def _pick_audio_in_dir(out_dir, label):
    """从引擎自己起名的目录里取出唯一那个音频。

    多于一个不挑：同一目录里躺着两条音频时，平台没有任何依据判断哪条是这次的输出。
    """
    try:
        names = sorted(os.listdir(out_dir))
    except OSError as exc:
        raise RuntimeError("%s 的输出目录无法读取（%s）：%s" % (label, out_dir, exc))
    files = [n for n in names if os.path.isfile(os.path.join(out_dir, n))]
    hits = [n for n in files if os.path.splitext(n)[1].lower() in _AUDIO_EXTS]
    if not hits:
        raise RuntimeError(
            "%s 退出码 0，但传给它的目录里没有音频文件（目录内容：%s）"
            % (label, ", ".join(names) or "空"))
    if len(hits) > 1:
        raise RuntimeError(
            '%s 在那个目录里写下了 %d 个音频（%s）。call.returns = "dir" 要求恰好一个：'
            "同一目录里躺着多条音频时，平台没有依据判断哪条是这次的输出。"
            % (label, len(hits), ", ".join(hits)))
    picked = os.path.join(out_dir, hits[0])
    with open(picked, "rb") as fh:
        data = fh.read()
    if not data:
        raise RuntimeError("%s 在 %s 里写了一个空文件" % (label, picked))
    return data


# 流式产出的采样率兜底：每块自带的、名片声明的、引擎对象自述的都没有时，按这个值写 WAV。
#   这一路不拒收：平台无从验证采样率对不对，拒收只会让一台合法引擎整台不可用；
#   用兜底值写出，并在 meta / 响应头 / 状态行里标明「这是猜的」，由调用方据实判断。
GENERATOR_FALLBACK_RATE = 24000

# 引擎对象上表示输出采样率的常见属性名。只在读到正整数时采用，
#   读到布尔、字符串、张量或越界的数一律当没有。
_RATE_ATTRS = ("sample_rate", "sampling_rate", "output_sample_rate", "sr")


def _positive_rate(value):
    """采样率只认正整数赫兹（整数形式的浮点也算），上限 768000。其余一律 None。"""
    if isinstance(value, bool):
        return None
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    if f <= 0 or f != int(f) or f > 768000:
        return None
    return int(f)


def _object_rate(obj):
    """引擎对象自述的采样率：先看对象本身，再看它的 model 属性。返回 (采样率, 来源) 或 None。"""
    if obj is None:
        return None
    holders = [(obj, "engine")]
    try:
        inner = getattr(obj, "model", None)
    except Exception:
        inner = None
    if inner is not None:
        holders.append((inner, "engine.model"))
    for holder, label in holders:
        for name in _RATE_ATTRS:
            try:
                rate = _positive_rate(getattr(holder, name, None))
            except Exception:
                rate = None
            if rate:
                return rate, "%s.%s" % (label, name)
    return None


# 每一块的形状。两个形状的编码约定不同，不能互换：
#   "dict"            {"tts_speech": float_tensor_or_list, "sample_rate": N}（CosyVoice 这一类）
#                     音频是归一化浮点 [-1, 1]，宿主负责缩放成 int16（× 32767）。
#   "tuple_sr_audio"  (int_sample_rate, numpy_int16_array)（GPT-SoVITS 的 TTS.run() 就是这样）
#                     音频已经是 int16 整数，宿主直接夹限即可，不许再乘 32767：
#                     否则会将 PCM 整数值当成浮点再放大，输出爆音。
#   "attrs"           对象，按属性路径取音频：{"shape": "attrs", "audio": "output.audio",
#                     "sample_rate": 24000}（kokoro 的 KPipeline.Result.output.audio）。
#                     音频是归一化浮点，与 "dict" 同一套缩放；区别只在「怎么从一块里取出来」。
# 新形状要进来就得先在这张表报到，而不是在 _unpack_generator_item 里悄悄多认一种，
# 免得将来再来一种形状时，没人知道这个函数已经认了几种。
GENERATOR_ITEM_SHAPES = ("dict", "tuple_sr_audio", "attrs")


def _item_shape_spec(spec):
    """把 call.generator_item 归一成 (形状名, 这一种的参数)。

    两种写法：字符串就是形状名（没有参数）；对象要带 "shape"，其余键交给那一种形状
    自己解释。写成对象而形状名不认识时照样报错，不猜。
    """
    if spec is None:
        return "dict", {}
    if isinstance(spec, str):
        return spec, {}
    if isinstance(spec, dict) and isinstance(spec.get("shape"), str):
        return spec["shape"], {k: v for k, v in spec.items() if k != "shape"}
    raise RuntimeError(
        "call.generator_item 写成了 %r：要么是形状名字符串，要么是带 shape 的对象"
        % (spec,))


def _dig_item(obj, dotted):
    """按点分路径从一块产出里取值：先试键、再试属性，路径断了返回 None。

    上游的产出是对象还是 dict 由它自己决定，平台不该为这件事要求它改形状。
    """
    cur = obj
    for part in str(dotted).split("."):
        if cur is None:
            return None
        if isinstance(cur, dict):
            cur = cur.get(part)
        else:
            cur = getattr(cur, part, None)
    return cur


def _unpack_generator_item(item, call_desc, item_shape):
    """按声明的形状从一块产出里取出 (音频, 采样率, already_int16)。

    already_int16 = True  音频已经是 int16 整数，调用方直接夹限，不再乘 32767。
    already_int16 = False 音频是归一化浮点 [-1, 1]，调用方负责缩放。
    采样率没有就是 None。
    """
    shape, opts = _item_shape_spec(item_shape)
    if shape == "attrs":
        # 对象形状：音频在名片声明的那个属性路径上，采样率可以是常量，也可以是另一段路径。
        audio_at = opts.get("audio")
        if not str(audio_at or "").strip():
            raise RuntimeError(
                "call.generator_item 声明了 attrs 形状却没写 audio 路径：宿主猜不出音频在哪个属性上")
        speech = _dig_item(item, audio_at)
        if speech is None:
            raise RuntimeError(
                "%s 吐出来的那块上没有 %r（类型是 %s）"
                % (call_desc, audio_at, type(item).__name__))
        rate_spec = opts.get("sample_rate")
        rate_raw = _dig_item(item, rate_spec) if isinstance(rate_spec, str) else rate_spec
        # 与 "dict" 同一编码约定：归一化浮点，调用方负责缩放。
        return speech, _positive_rate(rate_raw), False
    item_shape = shape
    if item_shape not in GENERATOR_ITEM_SHAPES:
        raise RuntimeError(
            "call.generator_item 写的是 %r，宿主认得的是：%s"
            % (item_shape, " / ".join(GENERATOR_ITEM_SHAPES)))
    if item_shape == "tuple_sr_audio":
        if not (isinstance(item, (tuple, list)) and len(item) == 2):
            raise RuntimeError(
                "%s 吐出来的不是 (采样率, 音频) 二元组（是 %s），这一段按 tuple_sr_audio 形状写的"
                % (call_desc, type(item).__name__))
        rate_raw, speech = item
        # tuple_sr_audio：音频已经是 int16（见 GENERATOR_ITEM_SHAPES 注释），直接夹限不缩放。
        return speech, _positive_rate(rate_raw), True
    if not isinstance(item, dict):
        raise RuntimeError(
            "%s 吐出来的不是 dict（是 %s），这一段按 dict 形状写的"
            % (call_desc, type(item).__name__))
    speech = item.get("tts_speech")
    if speech is None:
        # 静默跳过 = 音频缺一段而你不知道是哪一段
        raise RuntimeError(
            "%s 吐出来的 item 里没有 tts_speech（键有：%s）"
            % (call_desc, ", ".join(sorted(item)) or "空"))
    # dict：tts_speech 是归一化浮点 tensor，调用方负责缩放成 int16。
    return speech, _positive_rate(item.get("sample_rate")), False


def _speech_to_pcm16(speech, already_int16):
    """一块生成器产出 → PCM16 小端字节（单声道交错前）。"""
    import array
    try:
        import torch
    except ImportError:
        torch = None
    if already_int16:
        # 数据已经是 int16 整数，只需要夹限，不许再缩放。
        #   喂给它一个 int16 值再乘 32767 = 把 1000 变成 32,767,000，
        #   夹到 ±32768 后几乎每个采样点都顶满，输出爆音。
        x = array.array("h")
        for v in speech:
            x.append(max(-32768, min(32767, int(v))))
        return x.tobytes()
    if torch is not None and isinstance(speech, torch.Tensor):
        flat = speech.detach().to("cpu").reshape(-1)
        # 浮点 → int16：乘 32767 再夹。 不写 32768
        # 那个在 +1.0 时会溢出成 -32768（那一格 audible 的「咔」）。
        return flat.clamp(-1.0, 1.0).mul(32767.0).round().to(torch.int16).numpy().tobytes()
    x = array.array("h")
    for v in speech:
        iv = int(round(float(v) * 32767.0))
        x.append(max(-32768, min(32767, iv)))
    return x.tobytes()


def _collect_generator(result, call_desc, fallbacks=None, item_shape="dict"):
    """把上游的生成器收成一个 WAV 字节流，返回 (字节, 采样率, 来源)。

     为什么要有第三种形态

      `call.returns` 原本只有两种：
        "file"   上游接受 output_path，自己写文件
        "bytes"  上游返回 bytes
      流式合成天然是另一种形状：推理方法一次 yield 一块
      `{"tts_speech": tensor[, "sample_rate": N]}`，非流式时也只是攒完再 yield 一次。
      平台必须认这个形状，而不是给某一台引擎单独写 wrapper：
      每个非标准引擎配一个 wrapper，两套实现迟早分叉。

     收的规则：
      - 每个 item 的形状由 item_shape 声明（见 GENERATOR_ITEM_SHAPES），取出 (音频, 采样率)；
        "dict" 取 `tts_speech`（torch tensor 或数值序列）；"tuple_sr_audio" 是二元组本身。
      - 有几块就拼几块，不假设「只有一块」：上游改了就静默截断
      - 采样率按这个顺序取，取到即停：
          1) item 自带的 sample_rate（各块必须一致，不一致说明上游坏了，拼起来会变调）
          2) fallbacks：名片声明 > 引擎对象自述 > 名片能力段（见 Engine._generator_rate_fallbacks）
          3) GENERATOR_FALLBACK_RATE，来源记为 "fallback"
      - 落盘用标准库 `wave` + 手写 int16，不 import torchaudio：
        宿主只用标准库（这个进程跑在引擎自己的 venv 里，torchaudio 装没装宿主说了不算）。
    """
    chunks = []
    item_rates = []
    for item in result:
        speech, r, already_int16 = _unpack_generator_item(item, call_desc, item_shape)
        if r is not None:
            if item_rates and r != item_rates[0]:
                raise RuntimeError(
                    "%s 中途换了采样率（%s → %s）：拼起来会变调"
                    % (call_desc, item_rates[0], r))
            item_rates.append(r)
        chunks.append((speech, already_int16))
    if not chunks:
        raise RuntimeError("%s 一个字节都没吐（生成器是空的）" % call_desc)

    if item_rates:
        rate, source = item_rates[0], "item"
    elif fallbacks:
        rate, source = fallbacks[0]
    else:
        rate, source = GENERATOR_FALLBACK_RATE, "fallback"

    waves = [_speech_to_pcm16(t, already_int16) for t, already_int16 in chunks]
    data = b"".join(waves)

    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(int(rate))
        w.writeframes(data)
    return buf.getvalue(), int(rate), source


def _stream_generator(result, call_desc, fallbacks, item_shape, sink):
    """逐块把生成器产出推给 sink(pcm_bytes, rate)，返回 (总字节, 采样率, 来源)。

    采样率必须在第一块就定下来（WAV 头要先写出去）；之后每块若带采样率必须一致。
    """
    rate = None
    source = None
    total = 0
    got = False
    for item in result:
        speech, r, already_int16 = _unpack_generator_item(item, call_desc, item_shape)
        if r is not None:
            if rate is not None and r != rate:
                raise RuntimeError(
                    "%s 中途换了采样率（%s → %s）：流式响应没法改 WAV 头"
                    % (call_desc, rate, r))
            if source is None or source == "fallback":
                rate, source = r, "item"
        if rate is None:
            if fallbacks:
                rate, source = fallbacks[0]
            else:
                rate, source = GENERATOR_FALLBACK_RATE, "fallback"
        pcm = _speech_to_pcm16(speech, already_int16)
        total += len(pcm)
        got = True
        sink(pcm, int(rate))
    if not got:
        raise RuntimeError("%s 一个字节都没吐（生成器是空的）" % call_desc)
    return total, int(rate), source


def _wav_stream_header(rate, channels=1, bits=16):
    """流式 WAV 头：长度未知，RIFF/data 长度写 0xFFFFFFFF（ffmpeg 管道输出同一约定）。"""
    import struct
    brate = int(rate) * channels * bits // 8
    align = channels * bits // 8
    return (b"RIFF" + struct.pack("<I", 0xFFFFFFFF) + b"WAVE"
            + b"fmt " + struct.pack("<IHHIIHH", 16, 1, channels, int(rate), brate, align, bits)
            + b"data" + struct.pack("<I", 0xFFFFFFFF))


def _declared_device(call):
    """平台为这台引擎指定的运行设备，没有指定就写 auto。

      只从名片来：平台起进程时把设备写进 call.init_args，宿主照抄这一份。
      宿主不 import torch 去问本机有什么卡：那读的是引擎 venv 里的 torch，
      同一个字段在不同引擎上会变成三种含义（型号 / cpu / unknown），
      而「本机有哪些设备」该由平台从系统层读一次，全机一份。
    """
    init = call.get("init_args") or {}
    value = init.get("device")
    if value is None or str(value).strip() == "":
        return "auto"
    return str(value)


def _wav_meta(data):
    """从 WAV 字节里读采样率/声道/时长。拼接侧关心这个：采样率一致才拼得对。"""
    try:
        with wave.open(io.BytesIO(data), "rb") as w:
            frames = w.getnframes()
            rate = w.getframerate()
            return {
                "bytes": len(data),
                "sample_rate": rate,
                "channels": w.getnchannels(),
                "sample_width": w.getsampwidth(),
                "duration": round(frames / float(rate), 3) if rate else None,
            }
    except Exception:
        return {"bytes": len(data)}


# ---------------------------------------------------------------------------
# 3) HTTP，这一段每台引擎逐字一样
# ---------------------------------------------------------------------------
STATE = {"engine": None, "profile": None}


class Handler(BaseHTTPRequestHandler):
    server_version = "AurivoxEngineHost/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        # 默认那行 access log 会把每个请求打到 stderr，混在推理进度条里没法看。
        pass

    # -- helpers ------------------------------------------------------------
    def _send(self, code, body, ctype="application/json; charset=utf-8"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
        elif isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            # broker 端超时断开时会走到这里。推理已经白跑了，但进程不该死。
            pass

    def _fail(self, code, message, **extra):
        payload = {"detail": message}
        payload.update(extra)
        self._send(code, payload)

    def _write_chunk(self, data):
        if not data:
            return
        self.wfile.write(("%X\r\n" % len(data)).encode("ascii"))
        self.wfile.write(data)
        self.wfile.write(b"\r\n")
        try:
            self.wfile.flush()
        except (OSError, ValueError):
            pass

    def _end_chunks(self):
        self.wfile.write(b"0\r\n\r\n")
        try:
            self.wfile.flush()
        except (OSError, ValueError):
            pass

    def _read_json(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    # -- routes -------------------------------------------------------------
    def do_GET(self):
        eng = STATE["engine"]
        prof = STATE["profile"]
        path = self.path.split("?", 1)[0].rstrip("/") or "/"
        if path in ("/health", "/"):
            self._send(200 if eng.ready else 503, {
                "ready": eng.ready,
                # start.ps1 的轮询靠这个字段提早退出：failed=true 时
                # 继续等下去没有任何意义。
                "failed": bool(eng.error),
                "busy": eng.busy,
                "device": eng.device,
                "load_seconds": eng.load_seconds,
                # 形态和「模型在不在显存里」是两个不同的问题，各占一个字段。
                # cli 形态每次请求起一个新进程 ⇒ resident=False， 不许瞒着。
                "call_kind": eng.kind,
                "resident": eng.kind != "cli",
                "served": eng.served,
                "engine": prof["id"],
                "banner": BANNER,
                "seed_mode": eng.seed_plan.mode,
                "seed_rngs": eng.seed_plan.rngs or None,
                "error": eng.error,
                "scrubbed_paths": _DROPPED,
            })
            return
        self._fail(404, "unknown path: %s" % path)

    def do_POST(self):
        eng = STATE["engine"]
        prof = STATE["profile"]
        path = self.path.split("?", 1)[0].rstrip("/") or "/"
        if path != "/tts":
            self._fail(404, "unknown path: %s" % path)
            return

        if not eng.ready:
            # 「还在加载」和「加载已经失败」必须分开说。两者都 not ready，
            # 但前者该继续等，后者等到天荒地老也不会好。
            if eng.error:
                self._fail(503,
                           "engine failed to load and will not recover; "
                           "restart the host after fixing the cause",
                           failed=True, load_seconds=eng.load_seconds,
                           error=eng.error)
            else:
                self._fail(503, "engine is still loading; poll /health until ready",
                           failed=False, load_seconds=eng.load_seconds)
            return

        try:
            body = self._read_json()
        except Exception as exc:
            self._fail(400, "request body is not valid JSON: %s" % exc)
            return

        err = validate_request(body, prof, eng.seed_plan)
        if err is not None:
            code, message, extra = err
            self._fail(code, message, **extra)
            return

        # 一次请求一个方法。请求带 method=… 就是切方法；
        # 不带就走名片写的 default_method。
        # text 允许为空：vc 这类方法转换的是已有音频，不读文本。
        # （validate_request 已按方法判过要不要 text。）
        text = str(body.get("text") or "")
        # 整段音素串（可选）。给了它就走音素入口，文本按空处理，见 synthesize 的说明。
        phonemes = str(body.get("phonemes") or "")
        # 名片声明式文本前缀（call.text_prefix）：宿主在调用前拼到文本开头，客户端发裸
        #   文本即可；已带前缀的文本不重复拼。前缀属于名片契约，不算引擎私有参数。
        prefix = str(prof.get("text_prefix") or "")
        if prefix and text and not text.startswith(prefix):
            text = prefix + text
        ref = request_ref_audio(body)
        ref_text = body.get(REQUEST_REF_TEXT_KEY)
        ref_text = None if ref_text in (None, "") else str(ref_text)
        seed = int(body["seed"]) if body.get("seed") is not None else None
        method_name, method_cfg, _ = resolve_method(prof, body.get("method"))
        call_time = set(prof["params"].get("call_time") or [])
        if method_cfg and method_cfg.get("call_time") is not None:
            call_time = set(method_cfg["call_time"])
        call_params = {k: body[k] for k in body if k in call_time}
        want_stream = _stream_requested(body, prof) and eng.can_stream()
        stream_state = {"started": False}

        def _stream_sink(pcm, rate):
            if not stream_state["started"]:
                self.send_response(200)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Transfer-Encoding", "chunked")
                self.send_header("X-Engine", prof["id"])
                self.send_header("X-Sample-Rate", str(rate))
                self.send_header("X-Streaming", "true")
                self.end_headers()
                self._write_chunk(_wav_stream_header(rate))
                stream_state["started"] = True
            self._write_chunk(pcm)

        with eng.infer_lock:
            eng.busy = True
            try:
                if want_stream:
                    data, meta = eng.synthesize(text, ref, call_params, seed=seed,
                                                method_cfg=method_cfg, ref_text=ref_text,
                                                phonemes=phonemes, stream_sink=_stream_sink)
                else:
                    data, meta = eng.synthesize(text, ref, call_params, seed=seed,
                                                method_cfg=method_cfg, ref_text=ref_text,
                                                phonemes=phonemes)
                eng.served += 1
            # SystemExit 同加载段：上游推理途中 sys.exit() 时照样回 500 带 traceback，
            #   请求不会变成一条没有回应的断连。
            except (Exception, SystemExit):
                tb = traceback.format_exc()
                sys.stderr.write("%s INFER FAILED\n%s\n" % (BANNER, tb))
                if stream_state["started"]:
                    # 响应头已经发出去了，不能再回 JSON 错误；以终止块收尾并断开，
                    #   让上层看到的是截断的音频而不是两个响应拼在一起。
                    try:
                        self._end_chunks()
                    except (OSError, ValueError):
                        pass
                    self.close_connection = True
                    return
                self._fail(500, "%s inference failed" % prof["id"], traceback=tb)
                return
            finally:
                eng.busy = False

        _status("%s served bytes=%s sr=%s dur=%ss infer=%ss rtf=%s seed=%s\n" % (
            BANNER, meta.get("bytes"), meta.get("sample_rate"), meta.get("duration"),
            meta.get("infer_seconds"), meta.get("rtf"), meta.get("seed_applied")))

        if stream_state["started"]:
            try:
                self._end_chunks()
            except (BrokenPipeError, ConnectionResetError, OSError, ValueError):
                pass
            return

        # 直接返回 WAV 字节流：模仿传输，不模仿词汇表。
        # 这一条是「lib/ 响应侧零改动」的全部理由。
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Engine", prof["id"])
        self.send_header("X-Sample-Rate", str(meta.get("sample_rate", "")))
        # 采样率取自哪里（item / manifest:... / engine.<属性> / fallback）。fallback 表示是猜的。
        if meta.get("sample_rate_source"):
            self.send_header("X-Sample-Rate-Source", str(meta["sample_rate_source"]))
        self.send_header("X-Infer-Seconds", str(meta.get("infer_seconds", "")))
        # 让「seed 到底生效没有」在 HTTP 层可见。空值就是没生效。
        self.send_header("X-Seed-Applied", str(meta.get("seed_applied") or ""))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass


# ---------------------------------------------------------------------------
# 4) 请求校验：抽成纯函数，才能不起进程就测
# ---------------------------------------------------------------------------
# 请求体里的三个输入用平台自己的词（lib/engines/payload.js 的 CORE_KEYS）：
#   text / reference_audio / reference_text。启动脚本是本宿主时，平台的 maps 因此是恒等映射，
#   由 profile.js 的 inferMaps 补上，名片不用写；profile.node.test.js 直接读本文件核对这几个键。
# "method"：请求用它切推理方法（call.methods）。
REQUEST_TEXT_KEY = "text"
# 整段音素串：调用方自己给的读音，绕过上游 G2P。往哪个槽位送由 call.bind.phonemes 说。
PHONEMES_KEY = "phonemes"
REQUEST_REF_AUDIO_KEY = "reference_audio"
REQUEST_REF_TEXT_KEY = "reference_text"
# 旧名片显式写过 maps.reference_audio = "ref_audio_path"（平台照名片发这个键）。
#   宿主照收，与 reference_audio 同义；两者都给时以 reference_audio 为准。
LEGACY_REF_AUDIO_KEY = "ref_audio_path"
CORE_KEYS = frozenset({REQUEST_TEXT_KEY, PHONEMES_KEY, REQUEST_REF_AUDIO_KEY,
                      REQUEST_REF_TEXT_KEY, LEGACY_REF_AUDIO_KEY, "seed", "format",
                      "media_type", "method"})
def _stream_requested(body, profile):
    """请求里是否要求分块响应：看名片把平台词 streaming 映射到哪个键。"""
    if not profile.get("streaming"):
        return False
    key = (profile.get("maps") or {}).get("streaming")
    if not key:
        return False
    v = body.get(key)
    return v not in (None, False, 0, "", "0", "false", "False")


def request_ref_audio(body):
    """请求里的参考音频路径；没给或给了空串都是 None。"""
    ref = body.get(REQUEST_REF_AUDIO_KEY)
    if ref in (None, ""):
        ref = body.get(LEGACY_REF_AUDIO_KEY)
    return None if ref in (None, "") else ref


def resolve_method(profile, requested):
    """决定这一次合成走哪个方法。

     CosyVoice2 有五个推理方法（sft / zero_shot /
      cross_lingual / instruct2 / vc），它们要的参数互不相同
      （sft 要 spk_id，vc 要两个音频，instruct2 要 instruct_text…）。
      宿主一次只认 `getattr(self.obj, call["method"])` 这一个方法时，
      「换参数」就换不到方法：请求里写 spk_id 也好、写 instruct_text
      也好，跑的永远是 inference_zero_shot。

       而那份要求在名片里是真的写着的（每个参数带 applies_to）。名片许
      愿，平台不执行 ⇒ 用户传了正确的参数却被当成零值兜底，合成出错的
      声音而不报错。这是功能缺失，不是体验问题。

     现在的形状：
        call.methods = { "zero_shot": {...}, "cross_lingual": {...}, … }
        call.default_method = "zero_shot"
      请求里带 method（或 operation）即可切换； 不带就用 default_method。
      call.method（单数）继续支持：引擎只有一个推理入口时它就是全部。

    返回 (方法名, 方法配置, 请求里的 method 值)。
    """
    call = profile.get("call") or {}
    methods = call.get("methods")
    single = call.get("method")

    if not isinstance(methods, dict) or not methods:
        # 单方法：call.method 仍是权威，请求里带 method 也照样用这一个
        # （这样同一份请求能同时跑新旧两种名片）。
        if requested and requested != single:
            return None, None, requested
        return single, {}, requested

    name = requested or call.get("default_method")
    if not name:
        # 没写 default_method  不能瞎挑第一个：dict 顺序是书写顺序，
        # 「取第一个」会随名片编辑而漂移，等于让行为不可预测。
        return None, None, requested
    if name not in methods:
        return None, None, requested
    cfg = methods[name] or {}
    # 方法级 bind 是整体替换，不是逐键覆盖。
    # 逐键覆盖（顶层 bind 打底 + 方法级覆盖）在「方法只是换个别名」时对，
    # 在「方法不要某个槽位」时完全错：
    # cosyvoice-300m-sft 名片（本身写对了）：
    # 顶层   bind = {text: tts_text, ref_audio: prompt_wav}
    # sft bind = {text: tts_text} ← 故意没有 ref_audio
    # 上游   inference_sft(tts_text, spk_id, …) ← 签名里没有 prompt_wav
    # merge 之后 merged 仍是 {text, ref_audio} ⇒ 宿主把参考音频塞进
    # kwargs ⇒ 上游报
    # TypeError: CosyVoice.inference_sft() got an unexpected keyword
    # argument 'prompt_wav'
    # 为什么「方法级没写」等于「这个方法不要」而不是「沿用顶层」：
    # requires_ref_audio: false 就是那个声明（validate_request:1095-1098
    # 已经在读它）。bind 里没那个键 = 平台不知道往哪放 ⇒ 不该放。
    # 反过来「方法级显式写了 ref_audio」时它照旧生效。
    # 「方法只是换个别名」时逐键覆盖是对的，但整体替换会出错：
    # vc.bind 只写 {"ref_audio": "prompt_wav"}（它不读文本，所以没有 text
    # 键）。整体替换会把顶层 bind 里的 text 丢掉 ⇒ vc 那个槽位就没了。
    # 那 300M-SFT 的 sft 为什么还坏？它的 sft.bind = {"text": "tts_text"}
    # （故意不写 ref_audio），而顶层 bind 有 ref_audio ⇒ merge 后
    # merged 仍带 ref_audio ⇒ 宿主塞了 prompt_wav ⇒ 上游
    # TypeError: inference_sft() got an unexpected keyword argument
    # 关键：「方法级没写某个槽位」= 这个方法不要它，而不是
    # 「沿用顶层」。那个信息由 requires_ref_audio / requires_text 声明
    # 它们已经是这个意思（validate_request:1091-1098 在读）。
    # ⇒ 修法：merge 之后，按 requires_* 把「这个方法明确不要」的槽位删掉。
    # 剪枝不能在这里做：bind["text"] / bind["output_path"] 是宿主
    # 填充用的入口（_synthesize_python:615 / :656 无条件用它们），
    # 删了就 KeyError。剪枝发生在「往 kwargs 里放」那一步
    # 见 _synthesize_python 里那两处按 requires_* 的判断。
    merged = dict(call.get("bind") or {})
    for k, v in (cfg.get("bind") or {}).items():
        merged[k] = v
    return name, {"method": cfg.get("method", name),
                  "bind": merged,
                  "requires_text": cfg.get("requires_text", True),
                  "requires_ref_audio": cfg.get("requires_ref_audio", None),
                  "call_time": cfg.get("call_time", None),
                  # blank_when 必须一起带下去：少了它，「签名必填但实际
                  # 那条路不用」的参数就永远填不上 ⇒ TypeError。
                  # 它必须由 resolve_method 一起带下来：写在下面的函数里，
                  # 等于 resolve_method 已配置好、调用方拿到的却没有。
                  "blank_when": cfg.get("blank_when", None)}, requested


def validate_request(body, profile, seed_plan):
    """校验通过返回 None，否则返回 (状态码, 说明, 附加字段)。

     抽成纯函数是有意的：四类 400 是这份宿主里判别力最高的部分，
      它必须能在没有 GPU、没有上游包、不起 HTTP 服务的机器上被逐条测到。
    """
    load_time = set(profile["params"].get("load_time") or [])
    call_time = set(profile["params"].get("call_time") or [])
    formats = set(f.lower() for f in (profile.get("output_formats") or ["wav"]))
    # 这里曾经写成 profile.get("capabilities", {}).get("requires_reference_audio")。
    # `resolveEngineProfile()` 真出的那份里它是扁平顶层的，不在 capabilities 下
    # ⇒ 那个读法在真名片上恒为 None ⇒ needs_ref 恒为 False ⇒
    # 「必须给参考音频」那道 400 静默消失（不报错、不告警，闸只是不存在了）。
    # 手写夹具测出力形漂移：见 tools/dev/probe_profile_contract.py.
    needs_ref = bool(profile.get("requires_reference_audio"))

    name, mcfg, _ = resolve_method(profile, body.get("method"))
    if mcfg is None:
        avail = sorted((profile.get("call") or {}).get("methods") or {}) or \
            [((profile.get("call") or {}).get("method"))]
        return 400, ("'method'=%r is not available on %s. Available: %s"
                     % (body.get("method"), profile["id"], ", ".join(str(a) for a in avail))), \
               {"available_methods": [a for a in avail if a]}

    # 方法级覆盖全局：vc 不用 text（它转换已有音频），sft 不用参考音频
    # （它用内置音色）。一刀切的全局要求会误杀这些方法：给 vc 传个
    # 空 text 会被「text 不能为空」拦下，而 vc 本来就不读 text。
    mbind = mcfg.get("bind") or (profile.get("call") or {}).get("bind") or {}
    needs_text = mcfg.get("requires_text",
                          declares_text(profile.get("call") or {}, mcfg))
    # 整段音素时文本按空处理：这一趟要的是读音串，上游不该再看到文本。
    #   判据与 phonemes 那条入口同源，两处不能各写一遍字面量。
    has_phonemes = bool(str(body.get(PHONEMES_KEY) or "").strip())
    if needs_text and not has_phonemes and not str(body.get("text") or "").strip():
        return 400, "'text' is required and must not be empty", {}

    if mcfg.get("requires_ref_audio") is True:
        needs_ref = True
    elif mcfg.get("requires_ref_audio") is False:
        needs_ref = False

    # 参考音频有时可选。
    # CosyVoice2 的 zero_shot 有两种用法
    # ① 带参考音频，现场克隆音色（要 ref）
    # ② zero_shot_spk_id，复用以前存好的音色（ 不要 ref）
    # 而 requires_ref_audio 是静态布尔 ⇒ ② 会被「必须给参考音频」
    # 那道 400 拦下，而它本来就不需要参考音频。
    # 更糟的是那条报错会把人带偏：它说「这台引擎从参考音频克隆音色」，
    # 而用户明明只是想复用一个已经存在的音色。
    # call.ref_audio_optional_if = ["<参数名>"]：列出的任一参数在请求里
    # 有值，就豁免参考音频要求。没有这个字段 = 旧行为，一字不改。
    optional_if = (profile.get("call") or {}).get("ref_audio_optional_if") or []
    if needs_ref and any(body.get(k) not in (None, "") for k in optional_if):
        needs_ref = False

    # 方法可以自带 call_time 参数（sft 要 spk_id、instruct2 要 instruct_text）。
    # 不声明就沿用全局那份：多数方法就是全局的子集。
    # call_time 白名单要逐方法一份：一份全局的，
    # 属于别的方法的参数会被原样塞进 kwargs ⇒
    # `TypeError: upstream_instruct2() got an unexpected keyword argument
    # 'prompt_text'`：一个 500，把「你填错方法了」说成「引擎炸了」。
    # 正确做法是只放行这个方法自己认的参数，别的一律在 validate 阶段
    # 就 400 掉（用户能在请求里看出来，而不是拿到一个 500）。
    m_call_time = mcfg.get("call_time")
    if m_call_time is not None:
        call_time = set(m_call_time)
    else:
        # 没声明 = 沿用全局，但仍要把全局里不被任何方法认的参数挡掉吗？
        # 不挡：一份旧名片（call.method 单数）里 call_time 是它唯一的声明，
        # 挡了就等于让它什么都不传：那是破坏向后兼容。
        call_time = set(call_time)

    ref = request_ref_audio(body)
    if needs_ref:
        if not ref:
            return 400, ("'%s' is required (%s clones from a "
                         "reference clip)" % (REQUEST_REF_AUDIO_KEY, profile["id"])), {}
        if not os.path.isfile(ref):
            return 400, ("reference audio not found on the engine host: %s"
                         % ref), {}

    # 未知键拦下不放行：拼错的参数名否则会被静默忽略，看起来像生效了。
    # 名片 maps 的落点也算合法键：平台的词（text_lang 一类）是经 maps 换成引擎自己的
    #   键名才发出来的，只认平台的词会把这些映射过的键当成拼错，报出来的是
    #   「unknown parameter(s)」，而该引擎的名片声明无误。
    mapped = set((profile.get("maps") or {}).values())
    known = CORE_KEYS | call_time | load_time | mapped
    if seed_plan.arg_name:
        known = known | {seed_plan.arg_name}
    unknown = sorted(k for k in body if k not in known)
    if unknown:
        return 400, ("unknown parameter(s): %s — a mistyped name would otherwise "
                     "be silently ignored and look like it took effect"
                     % ", ".join(unknown)), {"unknown": unknown}

    # 加载期参数出现在调用里 = 调用方以为能热切，实际不能。
    in_call = sorted(k for k in body if k in load_time)
    if in_call:
        return 400, ("%s can only be set when the engine process starts, not per "
                     "request; restart the host with different flags instead"
                     % ", ".join(in_call)), {"load_time_only": in_call}

    # format / media_type： 别默默返回 wav 而让调用方以为拿到了它要的 mp3。
    for key in ("format", "media_type"):
        want = body.get(key)
        if want is not None and str(want).lower() not in formats:
            return 400, ("%s=%r is not supported by this engine; it only emits "
                         "%s. Transcoding belongs in the broker, not here."
                         % (key, want, "/".join(sorted(formats)))), \
                {"supported": sorted(formats)}

    seed = body.get("seed")
    if seed is not None:
        # 名片写了 "none" 就显式拒收，绝不收下扔掉。
        if seed_plan.mode == "none":
            return 400, ("this engine declares call.seed = \"none\": it cannot "
                         "reproduce a previous run, so the broker must not record "
                         "a seed for it. Accepting the seed and ignoring it would "
                         "put a seed in meta.json that never took effect."), \
                {"seed_mode": "none"}
        try:
            seed = int(seed)
        except (TypeError, ValueError):
            return 400, "'seed' must be an integer, got %r" % (seed,), {}
        if seed < 0:
            # broker 的 resolveSeed 已经把 -1/空 解析成具体值了；还看到负数
            # 说明它没走那条路，此时静默随机会让 meta.json 记的 seed 失真。
            return 400, ("'seed' must be >= 0; the broker is expected to resolve "
                         "random seeds to a concrete value before calling, so that "
                         "meta.json records the seed that was actually used"), {}
    return None


# ---------------------------------------------------------------------------
# 5) 名片解析结果的形状检查
# ---------------------------------------------------------------------------
REQUIRED_TOP = ("id", "runtime", "call", "params")
REQUIRED_CALL_PY = ("module", "class", "method", "bind")
REQUIRED_CALL_CLI = ("argv", "bind")


def validate_profile(profile):
    """返回问题清单。空清单才启动：名片不全就别装出一副能跑的样子。"""
    problems = []
    for k in REQUIRED_TOP:
        if k not in profile:
            problems.append("缺 %s" % k)
    call = profile.get("call") or {}
    kind = call.get("kind") or "python"
    if kind not in ("python", "cli"):
        problems.append(
            "call.kind = %r，这份宿主实现的是 python / cli 两种形态"
            "（契约 §5.2、§5.3）。http 形态是分开的一条路。" % (kind,))
        return _finish_profile(problems, call)

    required = REQUIRED_CALL_PY if kind == "python" else REQUIRED_CALL_CLI
    # call.methods 存在时，call.method 不再必需：一个引擎
    # 可以有五个推理入口，单数字段表达不了。两条路互斥：写了 methods
    # 就以它为准，没写才认 method（旧名片一个字不改照跑）。
    methods = call.get("methods")
    multi = isinstance(methods, dict) and bool(methods)
    for k in required:
        if k == "method" and multi:
            continue
        if k not in call:
            problems.append("缺 call.%s" % k)

    if kind == "cli":
        argv = call.get("argv")
        if argv is not None and (not isinstance(argv, list) or not argv
                                 or not all(isinstance(w, str) and w for w in argv)):
            problems.append("call.argv 得是一个非空的字符串数组")
        # cli 只有一个 argv 入口，切方法要的是另一套模板：名片写了
        # methods 却不生效，等于骗人。不许放它过去。
        if multi:
            problems.append(
                "call.kind=cli 上写了 call.methods，这份宿主只在 python 形态"
                "实现了切方法；命令行只有一个入口，argv 模板得另写一套")

    bind = call.get("bind") or {}
    if multi:
        default = call.get("default_method")
        # 必须说清默认走哪个：不许「取第一个」：dict 顺序是书写顺序，
        # 「取第一个」会随名片编辑而漂移，等于让行为不可预测。
        if not default:
            problems.append("call.methods 有 %d 个方法，但没写 call.default_method"
                            % len(methods))
        elif default not in methods:
            problems.append("call.default_method=%r 不在 call.methods 里（现有：%s）"
                            % (default, ", ".join(sorted(methods))))
        for mname, mcfg in methods.items():
            mcfg = mcfg or {}
            if not (mcfg.get("method") or mname):
                problems.append("call.methods.%s 没写 method" % mname)
            mbind = mcfg.get("bind") or bind
            # 默认「读不读文本」看这张名片绑没绑 text：没绑就是这个引擎不读文本
            #   （vc 这类转换已有音频的方法）。只有明确写了 requires_text: true
            #   才把它当成「要文本却没接线」的矛盾。
            if (mcfg.get("requires_text") is True
                    and not declares_text(call, mcfg)):
                problems.append("call.methods.%s 写了 requires_text: true 却没有 bind.text"
                                "平台不知道该把正文放进哪个参数" % mname)
            if (mcfg.get("requires_ref_audio", None) is True
                    and not mbind.get("ref_audio")):
                problems.append("call.methods.%s 要参考音频却没有 bind.ref_audio"
                                % mname)
    else:
        # 不绑 text 是这个引擎不需要正文（vc 这类）。有能力、没能力都由名片自己说，
        #   平台不因为「TTS 一般都要文本」就先拦一道。
        pass

    # returns=file 时要 output_path：多方法也得各自有，否则某个方法
    # 合成完宿主找不到文件。多方法下顶层那个可被方法级覆盖。
    if call.get("returns", "file") == "file":
        owners = [("call", bind)]
        if multi:
            owners = [("call", bind)] + [
                ("call.methods.%s" % n, (c or {}).get("bind") or bind)
                for n, c in methods.items()]
        for label, b in owners:
            if "output_path" not in b:
                problems.append(
                    'call.returns 是 "file"，但 %s.bind 没有 output_path'
                    "平台不知道该让引擎把音频写到哪里" % label)
    return _finish_profile(problems, call)


def _finish_profile(problems, call):
    try:
        SeedPlan(call.get("seed"))
    except ValueError as exc:
        problems.append(str(exc))
    return problems


# ---------------------------------------------------------------------------
# 6) main
# ---------------------------------------------------------------------------
def _flag(name):
    """「有没有」型开关：只认 --name 单独出现（可 --name=true/false）。

     不能用 _arg 读它：--stdio 是不带值的开关，而 _arg 遇到
       "--stdio" 且后面还有参数时会把下一个参数当成它的值。
       实测（管道那轮踩过）：--pipe 放最后时 _arg 返回 None
       ⇒ 传输模式静默失效，退回监听端口。
       症状是「我明明开了，怎么还在占端口」，而原因在两行之外。"""
    pref = "--%s=" % name
    for a in sys.argv[1:]:
        if a == "--%s" % name:
            return True
        if a.startswith(pref):
            return a[len(pref):].strip().lower() not in ("0", "false", "no", "off", "")
    return False


def _arg(name, default=None):
    """--name=value 或 --name value 都认。"""
    pref = "--%s=" % name
    argv = sys.argv[1:]
    for i, a in enumerate(argv):
        if a.startswith(pref):
            return a[len(pref):]
        if a == "--%s" % name and i + 1 < len(argv):
            return argv[i + 1]
    return default


def load_profile(source):
    if source == "-":
        return json.loads(sys.stdin.read())
    with open(source, "rb") as f:
        return json.loads(f.read().decode("utf-8"))


def main():
    source = _arg("profile-json")
    if not source:
        sys.stderr.write(
            "%s FATAL: --profile-json <路径|-> 是必须的。\n"
            "  宿主**不读 manifest.json**：名片语义只有 lib/engines/profile.js\n"
            "  一个实现，写两遍迟早分叉。调试时用：\n"
            "    node tools/dev/emit_profile.cjs <引擎id> | python lib/engines/host.py --profile-json -\n"
            % BANNER)
        return 2

    try:
        profile = load_profile(source)
    except Exception as exc:
        sys.stderr.write("%s FATAL: 无法读取解析结果 %s：%s\n" % (BANNER, source, exc))
        return 2

    problems = validate_profile(profile)
    if problems:
        sys.stderr.write("%s FATAL: 解析结果不完整，拒绝启动：\n" % BANNER)
        for p in problems:
            sys.stderr.write("    %s\n" % p)
        return 2

    runtime = profile.get("runtime") or {}
    # stdio 传输：引擎不监听任何 TCP 端口，也没有 socket 可用。
    # 管道那轮踩过：填 0 会让操作系统随机分配一个端口
    # （--pipe 模式下 host.py 若照常监听，就是「以为省了、实际又多一个」）。
    # 也不许回落成 127.0.0.1:<名片端口>：那个端口没人听，
    # 而「连不上」和「连上了别人的引擎」症状完全不同。
    use_stdio = _flag("stdio") or os.environ.get("AURIVOX_ENGINE_TRANSPORT") == "stdio"
    host = _arg("host", os.environ.get("ENGINE_HOST", "127.0.0.1"))
    port = int(_arg("port", os.environ.get("ENGINE_PORT", "0")) or 0)
    if not use_stdio and not port:
        sys.stderr.write("%s FATAL: --port=<端口> 是必须的"
                         "（或者 --stdio 走 stdio 传输，零端口）\n" % BANNER)
        return 2
    if use_stdio:
        host, port = None, None

    # 引擎源码目录进 sys.path（名片 runtime.verify.sys_path）
    # 必须读 runtime.verify.sys_path：名片里没有 runtime.sys_path 那个键，
    # 读它等于永远 += []，最后死在 ModuleNotFoundError。
    # 用的是校验块的路径不是笔误：注册时的第一道校验导入哪条路径，
    # 宿主就必须加载哪条路径，否则验的和跑的不是同一个模块。
    sys_path_dirs = _sys_path_dirs(profile)
    for ap in sys_path_dirs:
        if ap in sys.path:
            sys.path.remove(ap)
        sys.path.insert(0, ap)

    # 上游代码里常有 `checkpoints/xxx` 这种相对 CWD 的硬编码，而且是
    # 调用实参不是默认值：显式传参救不了。chdir 是唯一不改上游源码
    # 的解法。 只在这里定一次，之后进程不再改。
    # v0.1.1 起 cwd 只有一处（名片的引擎环境目录），平台把它投影进
    # profile 的 call.cwd；host 直接读它，不再有启动目录/调用目录两种口径。
    try:
        cwd = _resolve_cwd(profile)
    except ValueError as exc:
        sys.stderr.write("%s FATAL: %s\n" % (BANNER, exc))
        return 2
    if cwd:
        if not os.path.isdir(cwd):
            sys.stderr.write(
                "%s FATAL: 引擎环境目录不存在：%s\n"
                "%s        名片 %s 里写的是 %r\n"
                % (BANNER, cwd, BANNER, profile["id"],
                   (profile.get("call") or {}).get("cwd")))
            return 2
        os.chdir(cwd)

    _status("%s starting  engine=%s host=%s port=%s\n"
            % (BANNER, profile["id"], host, port))
    # 印实际值 + 印它是哪来的。判据/路径这类东西「可调但必须可见」，
    # 不然出了岔子只能靠猜是谁把目录挪了。
    _status("%s cwd=%s (%s)\n"
            % (BANNER, os.getcwd(),
               ("引擎环境目录=%r" % (profile.get("call") or {}).get("cwd"))
               if cwd else "名片没写引擎环境目录，沿用启动目录"))
    _status("%s python=%s\n" % (BANNER, sys.executable))
    _status("%s sys_path+=%s\n" % (BANNER, sys_path_dirs))
    # 运行期环境：PATH 上有平台自带的 ffmpeg（上游 pydub 这类只查 PATH）。
    #   放在 chdir 之后：目录名按平台拼，与 cwd 无关，但印出来的值要能让
    #   人对着现场核对，所以等 cwd 定下来再摆。
    _ffmpeg_dir = _activate_runtime_env(profile)
    _status("%s ffmpeg=%s\n"
            % (BANNER, _ffmpeg_dir or "PATH 上没有（上游自己找不到 ffmpeg 时只警告）"))
    if _DROPPED:
        _status("%s scrubbed %d alien sys.path entr%s: %s\n"
                % (BANNER, len(_DROPPED),
                   "y" if len(_DROPPED) == 1 else "ies", _DROPPED))

    # stdio：先把 stdout 收归协议，再碰上游代码（见 stdio_transport.claim_stdout）。
    #   加载在后台线程里跑，一边加载一边答 /health，晚一步收就会有上游的输出落进管道。
    proto_out = None
    if use_stdio:
        try:
            import stdio_transport
        except ImportError as exc:
            sys.stderr.write("%s FATAL: --stdio 需要 stdio_transport.py（%s）\n"
                             % (BANNER, exc))
            return 2
        proto_out = stdio_transport.claim_stdout()

    engine = Engine(profile)
    STATE["engine"] = engine
    STATE["profile"] = profile
    _status("%s seed plan = %s %s\n"
            % (BANNER, engine.seed_plan.mode, engine.seed_plan.rngs or ""))

    # 先绑端口再加载模型：这样调用方一 spawn 就能连上 /health 拿到
    # 503 + load_seconds，知道「在起，别急」。反过来那段时间里探活是
    # 「连接被拒」，和「进程崩了」长得一模一样。
    threading.Thread(target=engine.load,
                     name="%s-load" % profile["id"], daemon=True).start()

    # 两条路，Handler 是同一个。
    # 这是整件事的关键：Handler 一个字没改 ⇒ 请求格式、响应格式、
    # 错误形状、音频字节全部不变 ⇒ 上层 7 个调用方零改动。
    # 端口该在模型加载之前就绪（HTTP 路线的老规矩：spawn 完立刻
    # 能连上 /health 拿 503 + load_seconds）。stdio 路线没有端口，
    # 但「立刻能问」这件事一样要成立：平台 spawn 完就写第一个 /health。
    if use_stdio:
        sys.stderr.write("%s stdio 就绪（引擎 %s，零 TCP 端口）\n"
                         % (BANNER, profile["id"]))
        sys.stderr.flush()
        return stdio_transport.serve(
            Handler, profile["id"],
            on_ready=lambda eid: None, writer=proto_out)

    httpd = ThreadingHTTPServer((host, port), Handler)
    httpd.daemon_threads = True

    try:
        httpd.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        _status("%s shutting down\n" % BANNER)
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
