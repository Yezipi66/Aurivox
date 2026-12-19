# Aurivox 使用指南（最终用户与 FAQ）

> 最后核对：2026-12-18
>
> 适用对象：在本地或受控内网部署、使用 Aurivox 工作台与 OpenAI 兼容接口的最终用户及运维人员。
> 产品名称为 **Aurivox**，定位为本地优先、全平台兼容、引擎无关的 TTS 基础平台：以 `engines/<id>/manifest.json` 名片接入本地/远程引擎，提供统一推理合成、试听与参考对比、音色资产、配方、逐字读音校对、五步引擎接入向导、可选 Flow 画布与 OpenAI 兼容 API。GPT-SoVITS 是内置引擎之一；当前训练线只支持 GPT-SoVITS，其他引擎的训练/微调功能尚未实现。
> 跨平台与硬件口径：Windows / Linux / macOS 均提供启动、部署脚本与路径推导（`tools/scripts/start.sh`、`stop.sh`、`tools/deploy/bootstrap.sh`、`lib/engines/platformPaths.js`）；`tools/cli/install-torch.js` 按本机设备自动选择 CUDA / XPU / ROCm / CPU 后端（macOS 使用 CPU 构建 + MPS）。平台不将 Windows 或 NVIDIA CUDA 作为运行前提；当前开发与校验环境为 Windows + Intel XPU / CPU（无 NVIDIA GPU），自动化测试在 Windows 与 Ubuntu 上运行。训练线当前只支持 GPT-SoVITS 引擎，其他引擎的训练/微调功能尚未实现，其非 NVIDIA 设备路径尚未完整验证；引擎环境与权重多属本机安装数据。

## 一、产品入口

- **工作台**：启动后浏览器打开 `http://127.0.0.1:9886/`（端口被占用时启动器会自动改用其它端口，以启动摘要为准）。前端由 `web/dist` 同源提供，包含 Generate、Compare Refs、Assets、Tune、Engines、Broker，以及启用后出现的 Flow。
- **HTTP 接口**：同源地址下的 `/v1/audio/speech`、`/v1/models`、`/api/generate`、`/api/engines`、`/api/health` 等；后端默认监听 `127.0.0.1:9886`（`BROKER_HOST` / `BROKER_PORT` 可改）。
- **引擎接入向导**：独立 Vite 页面，默认 `http://127.0.0.1:5199/`，启动命令见 4.6。

## 二、环境要求

| 项目 | 要求 |
| --- | --- |
| 操作系统 | Windows / Linux / macOS（64 位），均提供启动与部署脚本；自动化测试在 Windows 与 Ubuntu 上运行，macOS 尚未完成全部引擎的真机回归。 |
| 推理硬件 | 设备无关。`install-torch.js` 自动按本机设备选择：NVIDIA → CUDA（默认 cu121，并配 `onnxruntime-gpu==1.18.0`）；Intel → XPU；AMD → ROCm（官方 wheel 仅 Linux，Windows 回退 CPU）；其余 → CPU 版 torch/onnxruntime（macOS 使用 CPU 构建 + MPS）。无 NVIDIA 显卡时推理可使用 XPU 或 CPU，速度较慢。 |
| 训练硬件 | 训练线（UVR5 人声提取、S1/S2 微调）当前只支持 GPT-SoVITS 引擎，其他引擎的训练/微调功能尚未实现；其上游训练脚本主要按 NVIDIA CUDA 验证，XPU / ROCm / CPU 路径尚未完整验证。无 CUDA 时开始微调会弹出确认（提示耗时数小时至数十倍且 UVR5 可能不可用）。 |
| 显存 | 微调建议 ≥ 8 GB；≤ 4 GB 可运行但有 OOM 风险（界面会提醒，可调小 Batch Size 或使用 Low VRAM 预设）。UVR5 的 MDX-Net 默认参数按 4 GB 显存设计，长音频仍可能 OOM。 |
| 网络 | 首次部署需联网下载依赖、PyTorch、ffmpeg（可选）与模型权重，模型约 10 GB 量级（取决于所选模型组）；模型下载脚本支持 `--mirror` 使用 hf-mirror。 |
| Python | 发行包内置 Python 3.11（`tools/runtime/python`）。`deploy.bat` 依赖内置 Python 运行部署向导；`bootstrap.js` 在内置 Python 缺失时回退到 PATH 上的 `python3` / `python`，期望 3.11.x（其它版本仅警告并继续，预编译 wheel 可能不兼容）。 |
| Node.js | 发行包内置 Node（`tools/runtime/node`），`tools/cli/start.js` 会优先使用；`start.bat`、`stop.bat`、`bootstrap.bat`、`bootstrap.sh` 会先检查 PATH 上存在 `node`。源码开发需 Node.js ≥ 18（见 `package.json` 的 `engines.node`）。 |

## 三、首次部署、启动与停止

### 3.1 Windows 首次部署

双击 `deploy.bat`（或在命令行运行 `deploy.bat`）。脚本先运行控制台部署向导 `tools/deploy/deploy_wizard.py`，展示 LICENSE/NOTICE、勾选要下载的模型组与是否下载 FFmpeg（默认勾选）、按许可组确认后写入 `tools/deploy/.deploy_selection.json`、`.deploy_models.txt`、`.deploy_ffmpeg.txt`；用户取消或拒绝时不会安装。

随后调用 `tools/deploy/bootstrap.bat` → `tools/deploy/bootstrap.js`，依次完成：

1. 定位 Python 3.11（优先内嵌运行时，其次 PATH 上的 `python3` / `python`），创建或健康检查根目录 `venv`（检查解释器可运行且 `pyvenv.cfg` 的 base 指向当前内嵌 Python；被移动、损坏或来自其它解释器的 venv 会被删除重建）；升级 pip / setuptools / wheel 并安装 uv（`TTS_NO_UV=1` 可跳过，失败自动回退 pip）。
2. 按 `--no-deps` 安装 Python 依赖：默认 `requirements-gpt-sovits.txt`（GPT-SoVITS 与训练线完整锁定快照），优先使用 `tools/wheels` 下的本地 wheel；安装失败不会退回依赖解析器重试。
3. 调用 `tools/cli/install-torch.js` 安装 `torch` / `torchaudio` / `torchvision` 与 onnxruntime（按本机设备选择 CUDA / XPU / ROCm / CPU）；按向导选择下载项目内 ffmpeg 与 ffprobe 到 `vendor/ffmpeg/<平台>/`。
4. 恢复根目录 Node 依赖（优先用内置 `node` 调用 `node_modules/npm/bin/npm-cli.js` 执行 `npm ci`，缺少 `package-lock.json` 时退回 `npm install`；已存在 `node_modules/.package-lock.json` 时跳过）；执行导入自检（torch、torchaudio、numpy、librosa、soundfile、transformers、jieba_fast、pyopenjtalk、ctranslate2、faster_whisper、fastapi、onnxruntime）并尝试安装 `hf_transfer`（非致命）。
5. 按所选模型组调用 `tools/deploy/download_models.py --set <组>` 下载模型，输出部署小结（依赖、PyTorch、ffmpeg、Node 依赖状态及修复提示）。

首次部署通常需要 20–60 分钟（取决于网络）；中途失败可重新运行脚本续跑。部署日志写入 `logs/deploy_<时间戳>.log`。

### 3.2 跨平台脚本与部署选项

- macOS / Linux 首次部署使用 `bash tools/deploy/bootstrap.sh`，其内部调用同一份 `tools/deploy/bootstrap.js`；Windows 可直接运行 `tools\deploy\bootstrap.bat` 绕过部署向导。脚本运行需要 PATH 上有 `node`。`download_ffmpeg.py` 支持 Windows x86_64 与 Linux x86_64 / aarch64，会把静态构建装入项目内 `vendor/ffmpeg/<平台>/`，并下载对应的 FFmpeg 共享库（Windows 的 DLL、Linux 的 `libav*.so`）供 torchcodec 使用，不改系统 PATH 或安装全局软件；macOS 暂不自动下载，需自行提供 ffmpeg / ffprobe（放入 PATH，或参考 `lib/audio/ffmpeg.js` 放入 `vendor/ffmpeg/<平台>/`）。
- 常用部署选项：

```bat
deploy.bat --platform-only
tools\deploy\bootstrap.bat --platform-only
tools\deploy\bootstrap.bat --venv-only
node tools/deploy/bootstrap.js --dry-run
```

  - 默认安装 `requirements-gpt-sovits.txt`；`--platform-only` 改用 `requirements-platform.txt`（`uv`、`packaging`、`hf_transfer`、`huggingface_hub`、`modelscope`），不安装 torch 与设备后端，训练线不可用；`--venv-only` 只创建/重建根 `venv` 并按平台瘦版 requirements 安装后退出，不装 torch、不下 ffmpeg、不恢复 Node 依赖、不下载模型；`--dry-run` 只打印计划和路径，不安装、不改文件。
  - 两份 requirements 均以 `--no-deps` 安装。torch / onnxruntime 不在锁文件内，统一由 `tools/cli/install-torch.js` 安装（薄壳为 `tools/deploy/install-torch.bat` / `.sh`）；默认目标是根 `venv`，安装到引擎自己的环境时用 `--python` 指定解释器：

```bat
node tools/cli/install-torch.js --backend cuda
node tools/cli/install-torch.js --python engines\gpt-sovits\.venv\Scripts\python.exe --backend cuda
```

  支持 `--backend cuda|xpu|rocm|cpu`、`--cuda cu121`、`--rocm 6.1`、`--dry-run`；也读取 `TTS_TORCH_BACKEND`、`TTS_TORCH_CUDA`、`TTS_TORCH_CPU=1`、`TTS_NO_UV=1`。
- 模型与 ffmpeg 补装（在项目根使用根 `venv` 的 Python）：

```bat
venv\Scripts\python.exe tools\deploy\download_models.py --wizard
venv\Scripts\python.exe tools\deploy\download_models.py --check
venv\Scripts\python.exe tools\deploy\download_models.py --set core,asr --mirror
venv\Scripts\python.exe tools\deploy\download_ffmpeg.py --check
```

  macOS / Linux 将 `venv\Scripts\python.exe` 换成 `venv/bin/python`。`download_models.py` 支持 `--set`（分组如 `core`、`asr`、`funasr`、`g2pw`、`langdetect`、`alt_v2`、`alt_v2proplus`、`uvr5_hp`、`uvr5_deecho`、`uvr5_mdx`、`uvr5_roformer`、`all`、`default`，逗号分隔）、`--wizard`、`--check`、`--mirror`、`--jobs`、`--force`；负责 GPT-SoVITS 与训练线共用模型。其它引擎权重按各自名片声明的路径、接入向导第 3 步或 `tools/engine-checkpoints.cjs` 查询与获取。`download_ffmpeg.py` 支持 `--check`、`--require-local`（只认项目内副本，供部署后核对）与 `--force`。

### 3.3 启动、停止、端口与日志
```text
REM Windows
start.bat
stop.bat
# macOS / Linux（在项目根执行）
bash tools/scripts/start.sh
bash tools/scripts/stop.sh
```

- `start.bat` 与 `tools/scripts/start.sh` 调用同一份 `tools/cli/start.js`：读取 `engines/` 下所有可读的 `manifest.json`（可用 `ENGINE_IDS` / `ENGINE_ID` 限定，见 4.7），解析端口，后台启动后端与需要预启动的引擎；启动器退出后服务继续在后台运行。若 `web/dist` 缺失，启动器会尝试用 npm 兜底构建。`start.bat --dry-run`（或 `bash tools/scripts/start.sh --dry-run`）只解析端口，不启动任何进程。
- 端口与停止：后端默认 `9886`，`server.js` 读取 `BROKER_PORT`（或 `PORT`）与 `BROKER_HOST`（默认 `127.0.0.1`）。通过 `start.bat` / `start.sh` 启动时，启动器从 9886 起检查占用：被本安装自己的进程占用则复用，被陌生进程占用则向上寻找空闲端口，并把最终端口写入 `BROKER_PORT` 传给后端，随后打开浏览器。引擎端口取自名片 `default_base_url`（内置 GPT-SoVITS 为 `127.0.0.1:9880`），冲突处理相同，最终地址写入名片声明的 `base_url_env`。`stop.bat` / `stop.sh` 先按后端端口（9886）与名片声明的引擎端口结束进程，再按项目目录清扫仍在本安装目录下运行的残留进程；自身也支持 `--dry-run` 只报告不结束进程。
- 引擎启动策略：名片声明 `runtime.preload: true` 的引擎由启动脚本预先启动；`preload: false` 的按需引擎（内置 GPT-SoVITS 即如此）在启动时只守住端口，第一次合成时由后端拉起并加载模型；`stdio` 引擎不占端口，由后端在首次合成时启动。单台引擎启动失败不影响后端与其它引擎，启动摘要会列出跳过原因。启动脚本不等待引擎加载完成，是否上线以后端 `/api/engines` 与 `/api/health` 的探测为准。
- 日志位置：部署日志 `logs/deploy_<时间戳>.log`；启动器日志 `logs/startup.log`（端口解析、启停摘要）；后端日志 `logs/backend.log`、`logs/backend.err.log`，后端 `console.*` 同时按天写入 `lib/server/logs/aurivox-<日期>.log`（`AURIVOX_LOG_DIR` 可改目录，`AURIVOX_LOG_FILE=0` 关闭）；每台引擎独立日志 `logs/<引擎id>.log` 与 `logs/<引擎id>.err.log`（含后端按需拉起的引擎，如 `logs/gpt-sovits.log`、`logs/gpt-sovits.err.log`）；训练日志显示在 Tune 页 Live Logs，或通过接口 `GET /api/train/logs/<taskId>` 获取。
- 常见输出：`[engine] 本次要起 N 台：...`、`[port] ... 空闲，直接用 / 挪到 <端口>`、`[engine] 跳过这一台：解释器不存在...`、`按需启动（端口已守住）`、`Backend not ready in 30s`（后端 30 秒内未就绪时仍会打开浏览器，此时查看 `logs/backend*.log`）。

## 四、工作台与核心功能

### 4.1 页面导航与顶栏

顶栏页签：**Generate**、**Compare Refs**、**Assets**、**Tune**（仅当当前引擎名片 `capabilities.supports_finetune` 为 true 时显示）、**Engines**、**Broker**、**Flow**（仅当服务端启用画布、前端访问 `/api/flowgraph/status` 成功时显示；启动时设置 `FLOWGRAPH_ENABLED=1` 启用画布路由，设置 `FLOW_ENABLED=1` 启用 Flow 工作流 API；未启用时访问旧页签会提示 `FLOWGRAPH_ENABLED=1`）。

顶栏右侧：安装多台引擎时显示引擎下拉（仅一台时不显示），切换后会改变参数面板、模型位、语种/读音等可用能力；无法解析的 `manifest.json` 以红色徽标显示数量；未找到 ffmpeg 时显示 `no ffmpeg`；CUDA 状态徽标显示 `CUDA <显存>` / `No CUDA` / `GPU: detecting…`；当前引擎状态徽标（底模缺失、启动中、合成中、运行中、待命等）；语言切换。Generate 与 Compare Refs 页下方有上下文行，显示当前角色、语种、各引擎模型数量与任务状态。

### 4.2 一次合成（Generate）
1. 在顶栏确认当前引擎（多引擎时必须选择；平台没有默认引擎）；选择 Voice：包含内置虚拟音色 **Base model**（id `__base__`，使用预训练底模做零样本推理，无需微调，不出现在 Assets 管理页），以及 `assets/<voiceId>/` 中的音色资产。若引擎名片声明了权重位，界面按位显示下拉，候选来自底模与各资产对应权重位；候选为空或缺失时会在下拉旁提示原因。
2. 输入 Text；需要长文本切分时展开 **Long-Text Splitting**，设置 Split long text、Max chars、Concatenate、Silence (ms)。引擎名片声明语种落点时显示 Target language，可填名片声明的取值或自定义值；`No Set` 表示本次不发送语种键。在右侧参考音频栏选择 **Slices** 或 **Raw** 参考，可勾选 “Use reference from another voice” 借用其它音色的参考；参考音频需落在引擎声明的时长窗口内（GPT-SoVITS 为 3–10 秒），越界会警告，参考转写文本的临时编辑只影响本次合成。
3. 在 **Advanced Settings** 调整名片声明的参数；可勾选 **Engine Batch (parallel)**（整段文本一次交给引擎切分并批量推理，只输出单个音频、不保留分段文件），设置 Seed、媒体类型、输出格式与音频输入（仅名片声明时显示）。
4. 点击 **Generate** 开始，期间可点击 **Cancel** 中止；结果保存在 `outputs/generate/<id>/`（按 `source` 分目录）并写入 `meta.json`，记录引擎、权重位、参考音频与参数，Recent Generations 支持重放与载入历史设置。
5. 点击 **Save as recipe** 保存当前参考、模型、参数与语言为配方；**Load recipe** 载入后不会自动合成，需确认后点击 Generate。点击 **Proof & language…** 打开文本预处理弹窗进行汉字语言与读音校对（见 4.5）。

### 4.3 参考对比（Compare Refs）
- 设置共享的 Comparison Text 与默认目标语言，共享文本的 **Proof & language…** 对所有未单独覆盖文本的行生效；点击 **+ Add Row** / **Use Current Reference** / **Add Empty Row** / **Load From Assets** 添加行，每行可独立设置参考音频、模型、参数、语种、文本与行级 Proof & language…，并单独 **Save as recipe** 或 **Load recipe**。
- **Engine Batch (parallel)** 总开关对所有行生效，各行可在 Advanced Settings 中按“继承 / 开 / 关”覆盖；点击 **Generate All** 逐行生成并并排试听，批次结果保留在页面并可回看，输出保存于 `outputs/comparerefs/`。

### 4.4 音色资产（Assets）与配方（Broker）

- **Assets** 页展示 `assets/<voiceId>/` 下的音色资产，按健康状态筛选与显示徽标（Complete、Ready、Raw Refs、No Segments、Missing Models、No Refs、Needs Scan 等），支持 Scan All、单资产 Scan、重命名、删除、打开目录、设为当前音色、查看原始音频/切片与 segments。资产根目录默认 `assets/`，可在页面更改并持久化（重启生效）；设置环境变量 `ASSETS_ROOT` 时以环境变量为准且页面不可改。
- 可按资产状态执行 Rebuild / Rebuild slices / Rebuild Segments / Restore；可原地生成参考文本（ASR 转写）并打开 **Reference Transcript Proofing** 校对参考转写（逐行修改；可保存并标记已人工校验，或在备份后重跑 ASR）。已有 GPT 模型的资产可打开 **Refine**，基于现有音色精修训练 S1/S2 并派生新音色，原音色保留。
- 资产目录约定：`meta.json`、`segments.json`、`raw/`（未做人声提取时为原始输入；做了人声提取时为分离后的人声）、`raw_b4_extraction/`（启用提取且保留原始时的混音快照）、`slicer_opt/`、`asr_opt/`、`references/`、`models/<引擎id>/<权重位>/`（如 `models/gpt-sovits/gpt/`、`models/gpt-sovits/sovits/`；权重位名与数量由名片 `weights` 声明）。训练工作区位于 `.staging/<taskId>/`，发布成功后默认清理。
- **配方（recipe）** 保存在 `data/recipes/`（默认位置），id 为 `role/name`，包含角色、引擎 id、固定的模型位、参考音频/文本、语言与参数。创建与回载入口在 Generate 与 Compare Refs 的 **Save as recipe** / **Load recipe**；Broker 页按角色列出配方，展示 `/v1/audio/speech` 调用示例，可复制 curl 命令、修改语言、重新绑定模型或删除配方。调用配方时以其自身钉住的引擎和参数为准。

### 4.5 逐字读音校对
- 入口：Generate 的 **Proof & language…**、Compare Refs 的共享文本或单行 **Proof & language…**、Assets 的 Reference Transcript Proofing 行内校对。文本预处理弹窗包含汉字语言（对选中汉字指定普通话 / 粤语 / 日语覆盖，支持点选或框选批量指定）与读音校对（按语言编辑拼音、粤拼、假名、ARPABET、韩语读音等）；读音预览由当前选中引擎的 `POST /api/pron/preview` 提供，必须携带 `engine_id`；修改默认可保存到个人读音词典 `data/pron_lexicon/`。
- 读音能力由名片 `pron` 段门控：`pron.modes` 声明可用投递方式（`overrides` 带外覆盖、`inline` 文本内联、`phonemes` 音素输入）；`pron.notation` 声明各语言记法；`inline` 必须提供包含 `{word}` 与 `{reading}` 的 `inline_template`。Generate 页只列出当前引擎名片声明的投递方式，并在请求中以 `pron_mode` 发送。名片未声明 `pron` 段时，`/api/engines` 返回 `pron: null`，Generate 不显示 “Reading delivery” 选择器；文本预处理弹窗的读音校对区域不展开编辑控件，而是提示“这台引擎的名片没声明 pron 段（没有读音落点）”，并说明在 `engines/<id>/manifest.json` 中声明 `pron.modes` 后才会开启。

### 4.6 接入新引擎（五步向导）
五步定义见 `tools/engine-wizard/editor/steps.js`：
1. **Clone repository / 克隆仓库**：粘贴仓库地址，系统读取项目信息并准备克隆到 `engines/<id>/`（目标目录必须为空）。
2. **Install dependencies / 安装依赖**：优先按名片 `install.env_command` 执行；未声明时从上游 `pyproject.toml`、`requirements.txt` 等推导，创建引擎独立环境（默认 `engines/<id>/.venv`）并安装依赖，GPU 相关 torch 包单独列出处理。
3. **Download models / 下载模型**：列出上游文档/发布页中的下载方式与链接，勾选后在后台下载；默认权重目录为 `engines/<id>/checkpoints` 或所选目录，下载记录写入 `engines/<id>/wizard.json`。
4. **Write manifest / 填写名片**：填写并保存 `engines/<id>/manifest.json`，界面参数面板按名片动态生成；第 3、4 步可并行推进。
5. **Verify / 检查**：分别显示运行环境完整性（解释器/入口/路径）、引擎模块可导入、模型权重完整性、语音合成可用性（B 级只检查响应格式；A 级执行一次真实合成并要求非空 WAV）；各项独立显示，互不作为前置条件。

独立启动向导（需先在 `web/` 安装依赖，确保 `web/node_modules` 含 Vite 与 React；向导自己的端点由 Vite 中间件提供，`/api` 代理到 `127.0.0.1:9886`）：

```bash
cd web
npx vite --config wizard.vite.config.mjs
```

浏览器打开 `http://127.0.0.1:5199/`（`strictPort` 固定 5199，仅绑定 `127.0.0.1`）。

名片在磁盘上按三节组织：`registration`（身份、上游、模型来源、权重位、端口/超时、能力、语种与读音声明、环境落点等静态注册信息）、`invocation`（调用方式，`kind` 为 `python` 或 `cli`，包含参数声明 `parameters` 与调用绑定）、`acceptance`（向导验收记录，可选）。详细字段与流程见 [`ENGINE_ONBOARDING_CONTRACT.md`](./ENGINE_ONBOARDING_CONTRACT.md) 与 [`ENGINE_ADOPTION_FLOW.md`](./ENGINE_ADOPTION_FLOW.md)。

### 4.7 多引擎启动、状态接口与验证工具

- 启动子集：`ENGINE_IDS=gpt-sovits,<其它id>` 只启动指定引擎；旧写法 `ENGINE_ID=<id>` 单台仍有效；同时设置时 `ENGINE_IDS` 优先；都不设置时启动 `engines/` 下所有可读名片的引擎。Windows 可在 `start.bat` 前执行 `set ENGINE_IDS=...`，macOS / Linux 在命令前加环境变量。
- 状态接口：`GET /api/engines` 返回按名片解析的引擎列表（`transport`、`param_schema`、`weight_slots`、`language`、`pron`、`checkpoints`、`online`、`process` 等）、无法解析名片的 `errors` 与内存占用 `occupancy`，可用 `?probe=0` 跳过在线探测；`GET /api/health` 返回 `version`、逐台 `engines[]`（`id` / `label` / `base_url` / `online`）、`engine_errors`、`ffmpeg_available`、`cuda` 与 `hardware`。
- 验证工具：

```bash
node tools/dev/check-engine-env.cjs --engine <id>
node tools/dev/check-engine-env.cjs --deep --engine <id>
node tools/engine-checkpoints.cjs <id>
node tools/verify-engine.cjs --engine <id> --level B
node tools/verify-engine.cjs --engine <id> --level A --request req.json
```

  `check-engine-env.cjs` 只验不建：浅层查解释器、入口与 `verify.sys_path` 是否存在；`--deep` 用引擎自己的解释器导入名片点名的模块/类/方法。`engine-checkpoints.cjs` 显示权重目录、缺失文件与名片给出的取回命令（不代为下载）。`verify-engine.cjs` 默认 B 级只检查宿主拿到合法响应，A 级需要 `req.json`（键名采用该引擎名片 `maps` 的写法）并真实合成一次，输出 WAV 时长、采样率、声道与字节数。三个工具均支持 `--json`。

### 4.8 OpenAI 兼容接口与 /api/generate

#### /v1/audio/speech
`POST /v1/audio/speech` 接受 JSON 请求体并返回音频字节：

- `voice` 或 `model`：二者必须给出其之一。`voice` 可为配方 id（`role/name`，推荐：自带固定引擎、模型、参考音频与参数）或已登记音色 id；使用裸音色 id 时必须同时提供 `engine_id`，否则返回 400。`model` 可作 `voice` 的别名（标准 OpenAI 客户端可将 `/v1/models` 返回的配方或音色 id 填入 `model`）；两者同时给出时 `voice` 优先。配方自带的引擎与请求中的 `engine_id` 冲突时返回 400。
- `input`：待合成文本，必填，上限 5000 字符。
- `response_format`：默认 `wav`；支持 `wav`、`mp3`、`opus`、`aac`、`flac`。非 WAV 格式需要服务端有 ffmpeg，否则返回 400（`code: ffmpeg_unavailable`）；转码失败返回 500（`code: transcode_failed`）。
- `speed`：语速倍率；配方已固定语速时优先使用配方值。`language`：Aurivox 扩展字段，作为本次朗读语言以最高优先级覆盖配方/资产语言；取值原样作为引擎文本语种发送，不做换算（须符合该引擎声明的取值，例如 GPT-SoVITS 的 `all_zh`、`auto_zh_ja_yue` 等）。
- `stream: true`：分块流式返回，仅支持 `response_format` 为 `wav` 或 `ogg`（引擎原生容器，不需要 ffmpeg）；其它格式与流式同时使用返回 400（`code: stream_format_unsupported`）。流式默认不落盘，传 `persist: true` 时一边返回一边归档到 `outputs/broker/<genId>/`，响应带 `X-Output-Url`。客户端断开即中止上游合成。
- 非流式调用每次都会归档到 `outputs/broker/<genId>/` 并写入 `meta.json`。上游错误收敛为 502（响应含 `type: upstream_error`、`engine`、`detail` 等）；排队超过上限返回 503 并带 `Retry-After`；请求体 JSON 非法或校验失败返回 400。

#### /v1/models
`GET /v1/models` 以 OpenAI 列表格式列出 TTS 模型条目（`id`、`object: "model"`、`owned_by: "aurivox-tts"`、`task: "tts"`），包括全部配方 id、已登记音色 id 与内置底模 id；`GET /v1/models/<id>` 返回单个条目，未知 id 返回 404。配方 id 可直接作为 `/v1/audio/speech` 的 `voice` 或 `model`。

#### /api/generate 与 /v1/audio/speech 的实际差异
| 维度 | `/api/generate` | `/v1/audio/speech` |
| --- | --- | --- |
| 目标选择 | 必填 `voice`（资产 id，含 `__base__`）与 `engine_id`；不接受配方 id | `voice` 或 `model`；配方 `role/name` 自带引擎，裸音色需 `engine_id` |
| 文本与参数 | `text`（或 `phonemes`）、`speed_factor`、`seed`、`text_lang`、`prompt_lang`、`auto_base_lang`、`method`、`engine_params`、`engine_load_params`、`launch_weights`、`audio_inputs`、`format_input`、`force_resynth`；支持长文本 `split`、`max_chars`、`concat`、`silence_ms`、`engine_batch`、`aux_ref_audio_paths`、`pron_mode`、`pron_overrides`、`lang_overrides` | `input`、`response_format`、`speed`、`language`、`stream`、`persist`、`engine_id`；其余使用配方内固定参数 |
| 输出 | 始终生成 WAV，保存到 `outputs/<source>/<id>/`（默认 `generate`），返回 `ok`、`id`、`audio_url`、`seed`、分段信息、`platform_warnings`、`engine_output` 等 JSON | 直接返回请求格式的音频字节；错误以 JSON 返回 |
| 文本上限 | 5000 字符 | 5000 字符 |

#### 鉴权与调用示例
服务端读取 `BROKER_API_KEY`（也接受 `API_KEY`）。默认仅监听 `127.0.0.1`，本机回环请求免鉴权；非回环请求必须携带密钥，请求头为 `Authorization: Bearer <token>` 或 `x-api-key: <token>`。未配置密钥时远程请求返回 401 `API_KEY not configured for remote access.`；密钥缺失或不匹配返回 401 `Unauthorized`。设置 `REQUIRE_KEY_FOR_DESTRUCTIVE=1` 后本机回环请求也必须带密钥；Host 头非 `localhost` / `127.0.0.1` 且来源不是回环地址时返回 403。

Bash 示例（`role/recipe-name` 替换为实际配方 id；未配置密钥且从本机调用时可去掉 `Authorization` 行）：

```bash
curl -sS http://127.0.0.1:9886/v1/audio/speech \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $BROKER_API_KEY" \
  -d '{"voice":"role/recipe-name","input":"你好，这是一段示例。","response_format":"wav"}' \
  --output out.wav

curl -N http://127.0.0.1:9886/v1/audio/speech \
  -H "Content-Type: application/json" \
  -d '{"voice":"role/recipe-name","input":"你好，这是一段流式示例。","response_format":"wav","stream":true,"persist":false}' \
  --output out.wav

curl -sS http://127.0.0.1:9886/v1/models
```

Windows PowerShell 示例（写入 UTF-8 请求体文件以避免引号转义问题）：

```powershell
@'
{"voice":"role/recipe-name","input":"你好，这是一段示例。","response_format":"wav"}
'@ | Set-Content -Encoding UTF8 body.json
curl.exe -sS http://127.0.0.1:9886/v1/audio/speech -H "Content-Type: application/json" --data-binary "@body.json" --output out.wav
```

### 4.9 训练线（仅 GPT-SoVITS Tune）

Tune 页仅在当前引擎名片 `capabilities.supports_finetune` 为 true 时显示并可用；训练线当前只支持 GPT-SoVITS 引擎，Python 取自 `lib/training/python.json`（指向 `engines/gpt-sovits/.venv`），其他引擎的训练/微调功能尚未实现（目前只接入推理合成等推理侧能力）。

- 流程：Train New Voice 填写显示名（服务端推导 ASCII 音色 id）、语言、输入音频目录并选择训练预设；在管线图中按步骤配置：**Vocal Extraction（人声提取 / UVR5，可选）→ Slicing（切片）→ ASR（Faster Whisper 或 FunASR，可选）→ Preprocess（预处理）→ S1 (GPT) → S2 (SoVITS) → Finalize → Publish**。提供 Default、Low VRAM Safe、Quick Smoke Test、Custom 等预设。
- 点击 **Start Tuning** 创建任务：同名音色会请求覆盖确认；无 CUDA 会弹出确认；所选 SoVITS 版本底模缺失时按钮禁用并提示先下载底模；启用人声提取但缺少对应 UVR5 模型时主按钮变为下载模型。ASR 选 FunASR 但语言非中文/粤语时会弹出告知（继续 / 切换 Whisper / 取消）。
- 任务运行后显示状态面板（`running` / `awaiting_review` / `completed` / `failed` / `cancelled` / `interrupted`）与 Live Logs；可点击 Cancel 取消（`POST /api/train/cancel/<id>`）。勾选“ASR 之后暂停以进行人工校对”时任务进入 `awaiting_review`，在 Tune 页校对转写后通过 Resume（`POST /api/train/resume/<id>`）继续。失败或中断的任务可在“恢复失败的任务”面板恢复：原地恢复（同一任务续跑）或作为新任务恢复（分叉，修改上游参数后从更早步骤重跑）；Clean Cache 清理已完成任务的 `.staging` 工作区。
- 训练接口：`POST /api/train/start`（`displayName` 或 `voiceId`、`language`、`inputDir`、`steps`、`customParams`、`overwrite` 等）、`GET /api/train/status/<id>`、`POST /api/train/cancel/<id>`、`GET /api/train/logs/<id>`、`GET /api/train/tasks`、`POST /api/train/resume/<id>`、`GET /api/train/recoverable`、`POST /api/train/clear-staging`。
- 发布后资产目录：`meta.json`、`segments.json`、`raw/`（启用人声提取后为分离后人声，否则为原始输入）、`raw_b4_extraction/`（启用提取且保留原始混音时生成）、`slicer_opt/`、`asr_opt/`、`references/`、`models/gpt-sovits/gpt/`、`models/gpt-sovits/sovits/`（目录名对应引擎 id 与名片权重位）。`2-name2text.txt`、`4-cnhubert/`、`5-wav32k/`、`6-name2semantic.tsv`、`logs_s1/`、`logs_s2/` 等为训练工作区中间产物，位于 `.staging/<taskId>/`，发布后清理。

## 五、常见问题(FAQ)

### Q1. 启动提示未检测到 venv / 引擎解释器不存在?

当前启动脚本不检查单一根 `venv`，而是按名片逐台检查引擎解释器（`runtime.python` 目录下的 `Scripts/python.exe` 或 `bin/python`）。若日志出现 `[engine][ERROR] <id> 的解释器不存在: ... 这台引擎还没部署（跑一次首次部署）。跳过它，其余照常起。`，请按该引擎名片声明的路径安装环境（内置 GPT-SoVITS 为 `engines/gpt-sovits/.venv`）：使用引擎接入向导第 2 步，或按引擎作者说明安装。根 `venv` 缺失或损坏时，运行 `tools\deploy\bootstrap.bat --venv-only`（macOS / Linux 用 `bash tools/deploy/bootstrap.sh --venv-only`）重建。若 `deploy.bat` 提示 `Embedded Python not found`，说明发行包缺少 `tools/runtime/python`，或改用 `tools\deploy\bootstrap.bat` 并确保 PATH 上有 Python 3.11。

### Q2. 端口被占用怎么办?

`start.bat` / `tools/scripts/start.sh` 会自动处理：被本安装自己的进程占用则复用，被其它程序占用则自动向上寻找空闲端口，并把最终端口写入 `BROKER_PORT`（后端）或名片 `base_url_env`（引擎），浏览器打开实际端口。可运行 `start.bat --dry-run`（或 `bash tools/scripts/start.sh --dry-run`）查看端口解析结果，或先运行 `stop.bat` / `tools/scripts/stop.sh` 停止旧服务再启动。若引擎端口被挪动而名片没有声明 `base_url_env`，启动日志会提示后端仍会连接旧端口，需要在名片中补上 `base_url_env`。直接运行 `node server.js` 时后端读取 `BROKER_PORT`（默认 9886）。

### Q3. CUDA 不可用 / 状态徽标显示 No CUDA?

`No CUDA` 来自平台向操作系统探测 NVIDIA CUDA 设备的结果；在没有 NVIDIA 显卡的机器（例如 Intel XPU 或纯 CPU 环境）上显示 `No CUDA` 属于预期状态，推理仍由对应后端执行。若本机确有 NVIDIA 显卡，确认驱动已安装且 `nvidia-smi` 可用，然后按本机设备重装 torch：根 `venv` 运行 `node tools/cli/install-torch.js --backend cuda`；引擎环境运行 `node tools/cli/install-torch.js --python <引擎解释器> --backend cuda`（例如 `engines/gpt-sovits/.venv/Scripts/python.exe`，macOS / Linux 为 `engines/gpt-sovits/.venv/bin/python`）。Intel 设备对应 `--backend xpu`，AMD/Linux 对应 `--backend rocm`，其余可用 `--backend cpu`。无 CUDA 时 Tune 页开始训练会弹出确认（极慢且 UVR5 可能不可用）；训练线当前绑定 GPT-SoVITS 引擎，非 NVIDIA 设备路径尚未完整验证。可通过 `GET /api/health` 的 `cuda` / `hardware`、`node tools/dev/check-engine-env.cjs --deep --engine <id>` 核对实际环境。

### Q4. 提示一台引擎都没有 / 某台引擎启动失败?

`start.js` 在 `engines/` 下没有任何可读 `manifest.json` 时输出 `[engine][ERROR] 一台引擎都没有：engines\ 下没有读得出来的 manifest.json。` 并退出，后端不启动；请确认引擎目录存在且 `manifest.json` 合法，或用接入向导完成接入。仅某台引擎启动失败时，后端与其它引擎仍正常：查看 `logs/startup.log` 中的跳过原因、`logs/<id>.log` / `logs/<id>.err.log`，并在 Engines 页或 `GET /api/engines` / `GET /api/health` 查看名片错误（`errors` / `engine_errors`）与 `online` 状态。常见原因包括解释器或入口不存在、名片解析失败（顶栏会显示无法读取的 `manifest.json` 数量）、按需引擎首次合成仍在加载（GPT-SoVITS `ready_timeout_ms` 为 180 秒，冷启动需数十秒）。Engines 页可手动启动/停止引擎并查看各引擎占用与状态。

### Q5. 引擎环境与依赖如何安装?

平台不代为安装引擎依赖，接入向导第 2 步负责建环境：选择 `engines/<id>` 后按名片 `install.env_command`（未声明时从上游依赖清单推导）创建 `engines/<id>/.venv` 并安装依赖，可重跑。torch 属于引擎层：可用 `node tools/cli/install-torch.js --python <引擎解释器> [--backend ...]` 直接安装到该引擎环境。根 `venv` 与各引擎 `.venv` 相互独立，修好根 `venv` 不等于修好引擎环境。检查命令：`node tools/dev/check-engine-env.cjs --engine <id>`；加 `--deep` 会用引擎自己的解释器验证名片声明的模块/类/方法能否导入（较慢，只读不安装）。

### Q6. 模型权重未下载 / 提示底模缺失?

引擎权重位置以名片 `runtime.checkpoints` 为准，可被名片 `models.checkpoints_env` 声明的环境变量或向导下载记录 `engines/<id>/wizard.json` 覆盖，未声明时兜底为 `engines/<id>/checkpoints`。运行 `node tools/engine-checkpoints.cjs <id>` 可查看实际目录、缺失文件及名片给出的取回命令（工具不代为下载）。可通过接入向导第 3 步下载，或按名片说明手动放入后复核。GPT-SoVITS 与训练线模型由 `tools/deploy/download_models.py` 管理：`--check` 体检、`--wizard` 交互下载、`--set <组>` 按组补下（macOS / Linux 使用 `venv/bin/python`）。若第 5 步中“运行环境完整性”通过而“模型权重完整性”失败，说明环境已装好、只缺权重，不需要重装环境。

### Q7. 需要 ffmpeg 吗?

看用途。ffmpeg 不随包分发；部署脚本会在 Windows 与 Linux 上把项目内副本装到 `vendor/ffmpeg/<平台>/`（Windows 由部署向导勾选，Linux 由 `bootstrap.sh` 安装；均不修改系统环境），同时装入 FFmpeg 共享库供 torchaudio 2.9 起的 torchcodec 使用，broker 优先使用项目内副本，其次才回退系统 PATH 上的 ffmpeg。以下场景需要 ffmpeg / ffprobe：

1. `/v1/audio/speech` 请求 `response_format` 为 `mp3`、`opus`、`aac`、`flac`：引擎只输出 WAV，非 WAV 格式由 broker 调用 ffmpeg 转码；未安装 ffmpeg 时请求直接返回 400（`code: ffmpeg_unavailable`），不会静默降级为 WAV，转码失败返回 500（`code: transcode_failed`）。`response_format: "wav"` 与流式 `wav` / `ogg` 不需要 ffmpeg。训练线的人声提取（UVR5）依赖 ffmpeg / ffprobe；训练素材中无法直接读取的压缩格式（如 mp3、m4a、aac）也由 ffmpeg 兜底解码，缺失时会跳过并计入失败统计。

检查与安装（项目内副本）：

```bat
venv\Scripts\python.exe tools\deploy\download_ffmpeg.py
venv\Scripts\python.exe tools\deploy\download_ffmpeg.py --check
venv\Scripts\python.exe tools\deploy\download_ffmpeg.py --check --require-local
venv\Scripts\python.exe tools\deploy\download_ffmpeg.py --force
```

Linux 上使用 `venv/bin/python` 执行同一脚本（支持 x86_64 与 aarch64）。`download_ffmpeg.py` 支持的平台为 Windows x86_64、Linux x86_64 / aarch64；macOS 暂不自动下载，需自行安装 ffmpeg 与 ffprobe 到 PATH（或放入 `vendor/ffmpeg/<平台>/`）。`--check` 会同时报告项目内副本、共享库与系统 PATH 的状态；`--require-local` 只认项目内副本，系统 PATH 上恰好有 ffmpeg 不会掩盖未安装进项目。顶栏未找到 ffmpeg 时显示 `no ffmpeg`，`GET /api/health` 的 `ffmpeg_available` 同时反映该状态。

### Q8. 流式接口怎么用? 为什么只有 wav 或 ogg?

在 `POST /v1/audio/speech` 请求体加 `"stream": true` 即可按块返回音频。流式响应只支持 `response_format` 为 `wav`（默认）或 `ogg`，因为二者是引擎原生可流式容器，不需要转码；与 `mp3`、`opus`、`aac`、`flac` 组合会返回 400（`code: stream_format_unsupported`）。需要这些格式时去掉 `stream`，整段合成后由 ffmpeg 转码。流式默认不落盘，需要归档时传 `"persist": true`（响应带 `X-Output-Url` 并写入 `outputs/broker/<genId>/`）；建议使用 `curl -N` 避免客户端缓冲；客户端断开连接会中止上游合成。`cli` 形态的通用宿主引擎暂不支持分块流式，HTTP 引擎与返回 generator 的 `python` 宿主引擎支持。

### Q9. 接口返回 401 / 403 怎么处理?

- 401 `API_KEY not configured for remote access.`：请求来自非回环地址且服务端未配置 `BROKER_API_KEY`（或 `API_KEY`），启动后端前设置该环境变量。
- 401 `Unauthorized`：未携带密钥或密钥不匹配。本机回环请求默认免鉴权；设置 `REQUIRE_KEY_FOR_DESTRUCTIVE=1` 后本机也需鉴权。请求头可用 `Authorization: Bearer <token>` 或 `x-api-key: <token>`。
- 403 `Forbidden: Invalid Host header`：Host 头不是 `localhost` / `127.0.0.1` 且请求来源不是回环地址。默认只服务本机访问，调整 `BROKER_HOST` 或经反向代理暴露时需同时评估 Host 与来源限制。

### Q10. 安装路径含中文或非 ASCII 字符?

部署（`bootstrap.js`）与启动（`start.js`）检测到路径含非 ASCII 字符时会输出警告并继续，并为子进程设置 `PYTHONUTF8=1`、`PYTHONIOENCODING=utf-8`、`PYTHONUNBUFFERED=1`；但部分 Windows 配置下 Python / ffmpeg 仍可能无法启动。若部署或启动失败，请将整个项目目录移到纯英文路径（例如 `D:\Aurivox`）后重新部署。目录移动后 `venv` 的 base 路径会失效，部署脚本会自动重建根 `venv`；引擎环境与下载记录位于引擎目录，需按新路径重新部署或由接入向导修复。

### Q11. 日志在哪里?

部署日志：`logs/deploy_<时间戳>.log`；启动器：`logs/startup.log`；后端：`logs/backend.log`、`logs/backend.err.log` 以及按天滚动的 `lib/server/logs/aurivox-<日期>.log`（`AURIVOX_LOG_DIR` 可改目录，`AURIVOX_LOG_FILE=0` 关闭）；引擎：`logs/<引擎id>.log` 与 `logs/<引擎id>.err.log`（例如 `logs/gpt-sovits.log`、`logs/gpt-sovits.err.log`），按引擎 id 命名，不再使用单一推理日志文件；训练：Tune 页 Live Logs 或 `GET /api/train/logs/<taskId>`。

### Q12. 向导验证通过但合成失败?

第 5 步的四项校验互相独立：解释器/入口/路径、模块导入、权重完整性属于静态或导入核对；语音合成项的 B 级只检查响应格式，只有 A 级才真正执行一次合成并检查非空 WAV。静态项全绿不代表一定能出声。合成失败时依次检查：目标引擎是否在线（`GET /api/health` 的 `engines[]` 或 Engines 页；按需引擎首次合成需要等待加载）；请求或界面选中的 `engine_id` 是否与当前引擎一致；配方/请求钉住的权重文件是否存在；参考音频是否满足要求（如 GPT-SoVITS 要求 3–10 秒且参考文本非空）；引擎参数声明与请求是否匹配；引擎环境的 torch 与所选设备是否匹配。查看 `logs/<id>.log` / `logs/<id>.err.log`，或用 `node tools/verify-engine.cjs --engine <id> --level A --request req.json` 以真实参考音频重跑 A 级合成；`/api/generate` 的错误详情以及响应的 `platform_warnings`、`engine_output` 也会带回引擎输出窗口。

### Q13. 为什么读音校对不显示 / 没有读音投递选择?

读音校对由引擎名片的 `pron` 段门控。名片未声明 `pron` 段时，`/api/engines` 返回 `pron: null`，Generate 页不显示 “Reading delivery” 选择器，Generate 页文本预处理弹窗中的读音校对区域不展开编辑控件，并显示“这台引擎的名片没声明 pron 段，也就是没有读音落点”的说明；`pron.modes` 为空或缺失时同理。需在 `engines/<id>/manifest.json` 中声明 `pron.modes`（`overrides` / `inline` / `phonemes`），按需提供 `notation`，声明 `inline` 时必须同时提供包含 `{word}` 与 `{reading}` 的 `inline_template`；修改后刷新页面重新拉取引擎列表生效。另外，读音预览 `POST /api/pron/preview` 必须携带当前 `engine_id`，且目标引擎需已配置并能响应 `/pron/preview`（引擎未上线或无该接口时代码会报错或灰掉）。若通过 API 对未声明 `pron` 的引擎显式指定 `pron_mode` 为 `inline` 或 `phonemes`，后端返回 400（`code: PRON_NO_LANDING`）；未指定模式或走 `overrides` 时按旧路径透传，但引擎未必读取。

### Q14. 接口返回 400 / 404 / 503 的常见原因?

- 400 `Missing 'engine_id'`：`/v1/audio/speech` 使用裸音色 id 未带 `engine_id`，或 `/api/generate` 缺少 `engine_id`；改用配方 `role/name`（`/v1` 路径）或显式提供 `engine_id`。400 `RECIPE_NO_ENGINE` 或权重位无法投递：配方未记录引擎或钉住的权重位在当前引擎名片中不存在；在 Broker 页重新绑定模型或重新保存配方，配方与请求 `engine_id` 冲突时去掉请求中的 `engine_id`。404：音色、配方或 `/v1/models/<id>` 对应的 id 不存在；503（带 `Retry-After`）：合成请求排队超过上限（`AURIVOX_MAX_QUEUE` 默认 32），稍后重试。
- 400 请求内容问题：`input` / `text` 为空或超过 5000 字符；参考音频不存在或超出名片声明的时长窗口；`response_format` 不在支持列表；`engine_params` 传入了其它引擎的参数格子；`phonemes` 与 `pron_overrides` 同时提供；`pron_mode` 与名片声明不符。

## 六、已知限制与边界

1. 运行环境：平台不限定操作系统或显卡厂商；Windows / Linux / macOS 均提供启动脚本与路径推导，`install-torch.js` 支持 CUDA / XPU / ROCm / CPU 构建（macOS 使用 CPU 构建 + MPS，Windows 上的 AMD 设备自动落 CPU 构建，ROCm 官方 wheel 仅提供 Linux 版本）。自动化测试在 Windows 与 Ubuntu 上运行；macOS 与部分引擎组合尚未完成真机全量回归，可能出现平台差异。
2. 训练线（UVR5 人声提取、S1 / S2 微调、发布与精修）当前只支持 GPT-SoVITS 引擎，Python 使用 `engines/gpt-sovits/.venv`，其他引擎的训练/微调功能尚未实现；Tune 页仅在当前引擎名片声明 `supports_finetune: true` 时显示。上游训练脚本主要按 NVIDIA CUDA 验证，XPU / ROCm / CPU 路径尚未完整验证：无 CUDA 时微调仅能在显式确认后以极慢速度尝试，UVR5 可能不可用；微调建议显存 ≥ 8 GB，≤ 4 GB 有 OOM 风险，MDX-Net 默认参数按 4 GB 显存设计。
3. 引擎接入依赖本机数据：`engines/<id>/` 下的上游源码、`.venv`、权重与下载记录多属本机安装数据，通常不进入版本库；换机或重装后需通过接入向导或引擎说明重新安装环境与获取权重。安装路径建议使用纯英文、无空格路径；非 ASCII 路径仅告警不拒绝，部分 Windows 配置下仍可能导致 Python / ffmpeg 启动失败。
4. 流式输出仅支持 `wav` / `ogg`，与其它 `response_format` 互斥；非 WAV 输出与 UVR5、非 WAV 素材解码依赖 ffmpeg。`download_ffmpeg.py` 支持 Windows 与 Linux 项目内安装，macOS 需自行提供系统 ffmpeg / ffprobe。`cli` 形态引擎暂不支持分块流式。
5. Flow 为可选功能，默认关闭：设置 `FLOWGRAPH_ENABLED=1` 启用画布路由与 Flow 页签，设置 `FLOW_ENABLED=1` 启用 Flow 工作流 API（`/api/flow/*`）；画布中的引擎节点需显式提供 `engine_id`，平台不代为选择默认引擎。
6. 平台合成请求由全局生成锁串行处理，多个请求按队列依次执行；排队超过 `AURIVOX_MAX_QUEUE`（默认 32）返回 503 与 `Retry-After`（`AURIVOX_RETRY_AFTER` 默认 3 秒）。模型留驻与参考音频缓存减少重复加载，但不并行执行多个合成请求。ONNX 系引擎的推理设备由运行时（Execution Provider）决定，平台的设备注入只覆盖 torch 引擎；XPU / ROCm 环境下 onnxruntime 仍安装 CPU 版本，相关 ONNX 步骤（如 MDX-Net 人声分离、g2pW 多音字消歧）不会获得 GPU 加速。
