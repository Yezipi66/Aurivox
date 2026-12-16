# Aurivox

> 全平台兼容（Windows / Linux / macOS）、引擎无关、本地优先（local-first）的 TTS 基础平台，采用 AGPL-3.0 开源协议。
>
> 最后核对：2026-12-16

Aurivox 是由引擎名片驱动的 TTS 基础平台：把多台本地或远程 TTS 引擎接入同一套工作台、流程编排与接口，向上提供统一的推理合成、试听与对比、音色资产、配方管理、逐字读音校对、引擎接入向导与 OpenAI 兼容 API。

项目按两层划分：

- **平台层**：后端入口 `server.js`、业务实现 `lib/`、前端 `web/` 与工具链 `tools/`，统一负责引擎接入、推理合成、试听与对比、音色资产、配方、逐字读音校对、接入向导、流程编排（Flow，可选启用）与 OpenAI 兼容 API。
- **引擎层**：每台引擎一个 `engines/<id>/` 目录，以 `engines/<id>/manifest.json` 名片声明身份、环境、调用方式与能力；引擎源码、运行环境与模型权重按引擎而异，多数属于本机安装数据，不随版本库分发。

平台通过名片接入任意本地或远程 TTS 引擎。新增引擎原则上只需建立引擎目录并维护名片，平台多引擎接入层不需要为某台引擎编写专门分支。

## 核心能力

- **名片驱动多引擎接入**：`lib/engines/registry.js` 将 `engines/` 下每个带 `manifest.json` 的目录视为一台引擎；`lib/engines/profile.js` 解析运行画像。通用宿主 `lib/engines/host.py` 支持 `python`（模块 / 类 / 方法反射调用）与 `cli`（命令行参数映射）两种调用形态，也支持引擎自带的 HTTP 服务。
- **双传输形态**：引擎可使用 HTTP 服务，或使用通用宿主经标准输入输出通信的 stdio 零端口传输（`lib/engines/stdioTransport.js`，按 HTTP/1.1 帧在子进程管道上收发，支持分块流式响应）。传输形态由名片推导，不由调用方指定。
- **五步引擎接入向导**：`tools/engine-wizard/` 提供五个步骤：1 克隆上游仓库；2 安装依赖并建立引擎独立环境；3 下载模型权重；4 填写 `manifest.json` 名片；5 校验（静态环境与权重检查，以及按需执行的真实合成验证）。向导界面通过 `web/wizard.vite.config.mjs` 独立运行。
- **工作台页签**：`web/src/App.jsx` 提供 Generate、Compare Refs、Assets、Tune、Engines、Broker 与 Flow 页签。其中 Tune 仅在当前选中引擎的名片声明 `capabilities.supports_finetune: true` 时显示；Flow 页签仅在画布服务可用（启动时设置 `FLOWGRAPH_ENABLED=1`）时显示。
- **统一合成服务**：`lib/services/synthesisService.js` 与 `lib/routes/synthesis.js` 共用名片解析、全局合成锁、模型位切换、参考音频与参数装载逻辑。请求必须点名引擎：直接调用裸音色时携带 `engine_id`，或使用已绑定 `engine_id` 的配方；平台不设默认引擎。
- **OpenAI 兼容 API**：提供 `POST /v1/audio/speech`、`GET /v1/models` 与 `GET /v1/models/<id>`；另有 Aurivox 原生 `POST /api/generate`。`/v1/audio/speech` 支持 `stream: true` 分块流式返回，流式仅支持引擎原生的 `wav` / `ogg` 容器；非流式支持 `wav` / `mp3` / `opus` / `aac` / `flac`。
- **资产、配方与读音校对**：音色注册表与资产位于运行期数据目录；配方记录所属引擎与参数；读音校对提供 `/api/pron/preview` 与读音词典接口，语种取值由名片 `language` 声明，可接收的读音投递方式与记法由名片 `pron` 声明。
- **训练线（仅 GPT-SoVITS）**：平台保留并承载 GPT-SoVITS 的训练流程（人声分离 / UVR5、切片、ASR、预处理、S1 / S2 微调等，位于 `lib/training/` 与 `lib/routes/training.js`）。当前训练线只支持 GPT-SoVITS 引擎，使用该引擎的独立环境与权重；其他引擎的训练/微调功能尚未实现，它们目前只接入推理合成等推理侧能力。设备支持受上游训练脚本约束，非 NVIDIA 路径尚未完成验证。
- **流程编排（Flow，可选）**：默认关闭。设置 `FLOW_ENABLED=1` 启用 Flow 运行时与 `/api/flow/*` 接口，设置 `FLOWGRAPH_ENABLED=1` 启用画布服务与 `/api/flowgraph/*` 接口及界面 Flow 页签。Flow 节点复用统一合成服务。

## 架构与工作原理

### 名片是唯一权威

`engines/<id>/manifest.json` 是引擎声明的唯一权威。最新名片在磁盘上采用三节结构：

- `registration`：静态注册信息，例如 `id`、`label`、工作目录与环境入口（`environment`）、权重位（`weights`）、能力（`capabilities`）、语种（`language`）与读音（`pron`）等。
- `invocation`：调用字段与参数声明，按 `kind` 区分 `python` 或 `cli` 两种调用形态；自带 HTTP 服务、不由通用宿主调用的引擎可没有 `call` 调用分支。
- `acceptance`：第 5 步真实运行验收记录，例如时间、状态、权重与请求摘要。

`lib/engines/contract.js` 按现行名片契约读取名片（`contract_version` 为 4，磁盘三节结构，兼容旧版 v3 等既有名片），将三节投影为内存扁平视图供注册表、画像、宿主与前端表单使用。名片的 `maps` 负责把平台概念映射为引擎原生键名，`params` / `parameters` 派生参数面板，界面与请求组装均读取同一份声明。

多引擎接入层（注册表、画像、启动计划、宿主路由、传输层）不按具体引擎名分支；平台自身不维护第二份引擎参数表。引擎连接地址由名片 `default_base_url` / `base_url_env` 声明，启动脚本按名片解析端口并注入对应环境变量。

### 启动、传输与模型位

- **HTTP 引擎**：引擎自带 HTTP 服务并声明监听地址（`default_base_url`），或由环境变量指定远程地址；平台按地址发送请求。
- **stdio 引擎**：入口为通用宿主 `lib/engines/host.py` 且未声明监听地址的引擎，由后端看管人 `lib/engines/supervisor.js` 按需拉起，经 `lib/engines/stdioTransport.js` 管道通信，不占用 TCP 端口。
- **按需启动与进程管理**：`lib/engines/supervisor.js` 负责按需启动、忙碌标记、空闲释放，以及启动期权重位变化时的进程重开；`lib/engines/launchPlan.js` 与 `lib/engines/engine-launch-plan.cjs` 依据名片计算解释器、入口、参数与端口，启动脚本不写死引擎知识。
- **权重位**：名片 `weights[]` 声明每个模型位的名称、是否调用期切换（`call`）或启动期装载（`launch`），以及对应参数名；合成前由统一流程完成权重切换或重开进程。

### 统一合成路径

`server.js` 负责组装 Express 应用与中间件并挂载 `lib/routes/` 下的路由：系统、引擎、读音、音色、合成、产物、资产、配置、训练、UVR5 与配方；Flow 和画布路由仅在对应开关启用时挂载。

工作台（Generate / Compare Refs 经 `/api/generate`）、OpenAI 兼容口（`/v1/audio/speech`）与 Flow 节点共用同一套引擎画像解析、合成锁、参数与权重位装载、参考音频解析及结果归档逻辑。平台不替调用方挑选引擎：未指明引擎或配方缺少 `engine_id` 时直接返回错误，避免“参数正确但声音来自另一台引擎”的静默偏差。

## 跨平台与边界

- **全平台架构**：启动、路径推导与部署脚本覆盖 Windows / Linux / macOS。`lib/engines/platformPaths.js` 按 `process.platform` 将虚拟环境目录推导为 `Scripts/python.exe`（Windows）或 `bin/python`（Linux / macOS）；对应提供 `tools/scripts/start.sh` / `stop.sh` 与 `tools/deploy/bootstrap.sh`。`tools/cli/install-torch.js` 默认探测本机设备并自动选择 PyTorch / onnxruntime 构建：NVIDIA → CUDA、Intel → XPU、AMD → ROCm（官方 wheel 仅 Linux，Windows 回退 CPU）、其余 → CPU（macOS 使用 CPU 构建并走 MPS）。
- **设备无关的运行前提**：平台不把 Windows 或 NVIDIA CUDA 作为运行前提；当前开发与校验环境为 Windows + Intel XPU / CPU（无 NVIDIA GPU）。macOS 与 Linux 目前尚未完成实际运行测试：现有 CI 自动化测试与部署脚本冒烟不等同于真机运行及引擎合成验证。各引擎能否利用某后端取决于其 PyTorch / onnxruntime 实现。
- **训练线边界**：训练线（`lib/training/`，含 UVR5、S1、S2 等）当前只支持 GPT-SoVITS 引擎，使用该引擎的独立环境与权重；其他引擎的训练/微调功能尚未实现。其上游训练脚本主要按 NVIDIA CUDA 验证，XPU / ROCm / CPU 路径尚未完整验证。
- **引擎交付边界**：引擎源码、运行环境与模型权重多为本机安装数据，不进入版本库。平台运行期只做校验与调度，不承诺任意上游引擎免配置即插即用；接入者需按名片准备环境、权重与必要适配，并完成接入向导第 5 步验证。`requirements-platform.txt` 与 `--platform-only` 仅安装平台工具链包，不提供引擎运行环境与权重。

## 快速开始

### 环境要求

| 项目 | 要求 |
| --- | --- |
| 操作系统 | Windows / Linux / macOS（64 位）；均提供启动与部署脚本，当前仅 Windows 经过实际运行测试，macOS 与 Linux 尚未测试 |
| Node.js | 源码开发与后端运行需要 Node.js >= 18；分发包可携带可移植运行时 |
| Python | 部署与训练根环境使用 Python 3.11（由部署脚本定位内置或系统解释器）；各引擎使用独立的 `engines/<id>/.venv` |
| 显卡 | 设备无关：按本机设备自动选择 CUDA / XPU / ROCm / CPU 后端；无 NVIDIA 显卡可使用 XPU 或 CPU 推理，速度与显存占用因引擎而异；训练线设备边界见上文 |
| ffmpeg | 非 WAV 输出转码、UVR5 人声分离及部分引擎 / 素材解码需要；部署脚本可下载到 `vendor/ffmpeg/` |
| 磁盘与网络 | 模型权重、引擎环境与依赖体积较大且不随版本库分发，首次部署与接入引擎需要联网下载 |

### 首次部署

Windows 下运行 `deploy.bat`。该脚本先执行 `tools/deploy/deploy_wizard.py` 完成许可确认、模型组选择与 ffmpeg 选择，再调用 `tools/deploy/bootstrap.bat`，转交跨平台主体 `tools/deploy/bootstrap.js`。

macOS / Linux 下运行：

```bash
bash tools/deploy/bootstrap.sh
```

该脚本只做薄外壳，同样调用 `tools/deploy/bootstrap.js`。

部署主体负责：定位 Python 3.11 并创建/重建根 `venv`；安装 Python 依赖；按设备安装 PyTorch 与 onnxruntime；准备 ffmpeg；通过 `npm ci` 恢复后端 Node 依赖；按选择下载模型；执行导入自检。常用开关：`--dry-run` 只读预览、`--platform-only` 只装平台工具链包且跳过 PyTorch、`--venv-only` 只重建平台根 `venv`。

两份 Python 依赖锁与 torch 安装器的分工：

- `requirements-gpt-sovits.txt`：根 `venv` 的完整冻结快照（训练与 GPT-SoVITS 推理栈），默认部署以 `--no-deps` 安装；其中不包含 PyTorch 三件套与 onnxruntime-gpu。
- `requirements-platform.txt`：平台工具链瘦锁（uv、packaging、hf_transfer、huggingface_hub、modelscope），供 `--platform-only` 或 `--venv-only` 安装。
- `tools/cli/install-torch.js`：独立安装 PyTorch 与 onnxruntime；默认探测本机设备并在 CUDA / XPU / ROCm / CPU 之间选择，也可用 `--backend` 或环境变量显式指定。`bootstrap.js` 默认委托它安装，`--platform-only` 时跳过。
- 各引擎自身的运行依赖安装在其独立环境（如 `engines/<id>/.venv`），由引擎接入向导第 2 步或用户按名片自行准备。

### 启动与停止

```bat
start.bat
stop.bat
```

```bash
bash tools/scripts/start.sh
bash tools/scripts/stop.sh
```

Windows 批处理与 POSIX 脚本都是薄壳，分别调用同一份 Node 主体 `tools/cli/start.js` 与 `tools/cli/stop.js`：

- `start.js` 从 `engines/*/manifest.json` 读取引擎列表与期望端口，解析端口冲突，将最终后端端口与各引擎地址写入环境变量，再后台启动后端并按名片决定是否预启动引擎；stdio 与按需引擎留待后端在首次合成时拉起。支持 `--dry-run` 只解析端口不启动进程。
- `stop.js` 按端口与项目目录清理后端及引擎进程，同样支持 `--dry-run`。
- 运行日志位于 `logs/`（后端 `backend.log` / `backend.err.log`，引擎 `logs/<id>.log` / `logs/<id>.err.log` 等）。

### 环境变量

后端直接读取进程环境变量，**不会自动加载 `.env` 文件**。仓库中的 `.env.example` 仍保留旧版项目名与部分已废弃或不再读取的条目（例如旧的 `GPT_SOVITS_SWITCH_MODELS`、`BROKER_PUBLIC_BASE_URL`），仅作历史参考，不应直接照搬；以下变量以后端与脚本代码实际读取为准：

| 变量 | 作用 |
| --- | --- |
| `BROKER_PORT` | 后端监听端口，默认 `9886`（未设置时回退 `PORT`） |
| `BROKER_HOST` | 后端监听地址，默认 `127.0.0.1`（未设置时回退 `HOST`） |
| `BROKER_API_KEY` | API 访问密钥；代码同时接受 `API_KEY`，设置后非本机回环请求需携带密钥 |
| `REQUIRE_KEY_FOR_DESTRUCTIVE` | 设为 `1` 时，本机回环请求也必须通过 API 密钥校验 |
| `ENGINE_IDS` | 启动脚本本次启动的引擎 id 列表，逗号分隔；默认启动全部可读名片的引擎；旧写法 `ENGINE_ID` 仍可识别 |
| `FLOW_ENABLED` | 设为 `1`（或任意非 `0` 值）启用 Flow 运行时与 `/api/flow/*` |
| `FLOWGRAPH_ENABLED` | 设为 `1`（或任意非 `0` 值）启用 Flow 画布与 `/api/flowgraph/*`，工作台显示 Flow 页签 |
| `AURIVOX_CORS_ORIGIN` | 允许的浏览器跨域来源，默认 `http://127.0.0.1:5173`；可用逗号分隔多个来源，`*` 放行全部 |
| `AURIVOX_APP_DIR` | 项目根覆盖；未设置时由入口文件位置推导 |
| `DATA_DIR` / `ASSETS_ROOT` / `OUTPUT_DIR` / `MODELS_DIR` / `ENGINES_DIR` / `CACHE_DIR` | 运行期数据、资产根、产物、模型、引擎目录与缓存目录的覆盖；默认值见 `lib/paths/` |
| `GPT_SOVITS_BASE_URL` 等引擎变量 | 由各引擎名片 `base_url_env` 声明；启动脚本会按解析后的地址写入，用于覆盖该引擎连接地址 |

API 密钥校验同时接受 `Authorization: Bearer <key>` 与 `x-api-key` 请求头。默认情况下本机回环请求免密钥；来自其他主机的请求必须携带有效密钥。引擎连接地址由各名片 `base_url_env` 声明，不在平台代码中写死端口。

### 开发模式

```bash
npm install
(cd web && npm install)

# 后端（默认 http://127.0.0.1:9886，也可用 npm start）
npm run dev

# 前端 Vite 开发服务器（默认 5173，代理 /api、/outputs、/assets 到 9886）
npm run web

# 构建前端产物到 web/dist
npm run build

# 引擎接入向导的独立 Vite 配置（http://127.0.0.1:5199，代理 /api 到 9886）
cd web && npx vite --config wizard.vite.config.mjs

# 测试入口：等价于 node tools/run_tests.cjs，收集仓库内 *.node.test.js 交给 node --test
npm test
```

后端入口为 `server.js`（`package.json` 的 `dev` 与 `start` 均启动它）。生产界面由后端托管 `web/dist`，开发前端与接入向导分别使用独立的 Vite 配置与端口。

## API 与服务使用

默认服务地址为 `http://127.0.0.1:9886`（由 `BROKER_PORT` / `BROKER_HOST` 决定）。除健康检查、引擎列表等只读接口外，写操作与对外推理接口按需进行 API 密钥校验。

### OpenAI 兼容合成

```bash
curl -N http://127.0.0.1:9886/v1/audio/speech \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $BROKER_API_KEY" \
  -d '{"model":"<recipe-id>","input":"你好，这是一段流式合成示例。","response_format":"wav","stream":true}'
```

- `model` 可填配方 id（形如 `<role>/<name>`，配方自带所属 `engine_id`）或音色名；`voice` 为同义字段，两者同时出现时 `voice` 优先。直接使用裸音色时必须同时提供 `engine_id`。
- `response_format` 非流式支持 `wav`、`mp3`、`opus`、`aac`、`flac`；非 WAV 格式依赖 ffmpeg 转码。流式模式（`stream: true`）仅支持 `wav` 与 `ogg`，由引擎原生输出。
- 流式模式默认不在服务端落盘；增加 `persist: true` 时同时归档到 `outputs/broker/`。非流式请求每次都会归档音频与 `meta.json`。
- 可选字段包括 `language`（本次请求的语种覆盖）、`speed`、`seed`、`engine_id` 等；请求体过大、参数越界或未指定引擎会返回结构化错误。
- 配置了 `BROKER_API_KEY`（或 `API_KEY`）时，非本机回环调用需携带 `Authorization: Bearer <key>` 或 `x-api-key`；本机回环默认放行，设置 `REQUIRE_KEY_FOR_DESTRUCTIVE=1` 后强制校验。

### 原生生成接口

```bash
curl http://127.0.0.1:9886/api/generate \
  -H "Content-Type: application/json" \
  -d '{"engine_id":"<engine-id>","voice":"<voice>","text":"你好，这是一段合成示例。","split":true,"concat":true}'
```

返回 JSON（包含 `ok`、`id`、`audio_url`、`segments`、`seed` 等字段），音频与元数据归档在 `/outputs/` 对应目录下。

### 查询与校验

- `GET /api/engines`：返回引擎列表（`id`、`label`、`transport`、`param_schema`、`language`、`pron`、能力字段、`online`、进程状态、`occupancy` 等），以及无法解析的名片错误列表。可用 `?probe=0` 跳过在线探活。
- `GET /api/health`：返回服务版本、`engines[]`（含各引擎地址与在线状态）、`engine_errors`、`ffmpeg_available`、`cuda` 与 `hardware` 探测结果。
- `GET /v1/models` 与 `GET /v1/models/<id>`：以 OpenAI 模型列表形式返回可调用的配方、音色与内置底模条目；返回的 `id` 可作为 `/v1/audio/speech` 的 `model` / `voice` 使用。

引擎接入与运行检查命令：

```bash
# 浅层检查环境落点（毫秒级），--deep 会启动引擎自己的解释器做真实 import（较慢）
node tools/dev/check-engine-env.cjs --engine <id> [--deep] [--json]

# 第三道校验：B 级验证宿主与引擎能通信；A 级真实合成，需要请求体
node tools/verify-engine.cjs --engine <id> --level B [--json]
node tools/verify-engine.cjs --engine <id> --level A --request req.json
```

## 顶层目录导览

以下仅列出版本库与运行期稳定目录；`engines/` 内的具体引擎名称、`assets/`、`models/`、`outputs/`、`data/`、`state/`、`vendor/`、`cache/` 与 `logs/` 下的本机数据不计入源码清单。

| 路径 | 职责 |
| --- | --- |
| `server.js` | Express 后端入口：中间件、路由装配、静态资源与前端托管、启动与优雅停机 |
| `lib/` | 平台后端实现：`lib/engines/`（注册表、画像、契约、通用宿主 `host.py`、启动计划、监督器、传输层、校验与检测）、`lib/routes/`、`lib/services/synthesisService.js`、`lib/server/`、`lib/training/`、`lib/audio/`、`lib/workflow/`、`lib/flowgraph/`、`lib/paths/` 等 |
| `web/` | Vite + React 前端：`src/` 页面与组件、`vite.config.js`、`wizard.vite.config.mjs`（接入向导）、`dist/` 构建产物 |
| `tools/` | 工具链：`engine-wizard/`（五步接入向导前端与核心）、`deploy/`（部署向导与 `bootstrap.js`）、`cli/`（`start.js`、`stop.js`、`install-torch.js`）、`scripts/`（启停薄壳）、`dev/`（检查与开发辅助）、`verify-engine.cjs`、`run_tests.cjs`、`wheels/` 等 |
| `engines/<id>/` | 单台引擎目录：`manifest.json` 名片、引擎代码与适配；源码、`.venv` 与权重多为本机安装数据 |
| `docs/` | 用户指南、引擎接入、流程设计与历史文档（见下节） |
| `data/` | 运行期数据：音色注册表、音色目录、配方、备份、训练默认值与读音词典等（`DATA_DIR` 可覆盖） |
| `outputs/` | 合成与流程产物：`generate/`、`comparerefs/`、`broker/`、`flowgraph/`（`OUTPUT_DIR` 可覆盖） |
| `assets/` | 音色资产根目录，默认 `<项目根>/assets`，可由 `ASSETS_ROOT` 或应用配置覆盖 |
| `state/` | 本机状态与临时记录，如引擎耗时记录、向导令牌与参考音频暂存；被 `.gitignore` 排除 |
| `pipeline/` | 与具体 TTS 引擎无关的数据处理脚本与资源：UVR5 人声分离、ASR、切片等 |
| `models/` | 模型权重根目录（多为本机下载，不随版本库分发；可由 `MODELS_DIR` 覆盖） |
| `vendor/` | 第三方本地二进制（如 `vendor/ffmpeg/<platform>/` 下的 ffmpeg / ffprobe） |
| `cache/`、`logs/` | 本机缓存与运行日志，由部署、启动与后端按需创建 |
| `test/` | 跨模块验收测试；与各目录下 `*.node.test.js` 一起由 `tools/run_tests.cjs` 收集执行 |
| `requirements-*.txt` | 平台工具链锁 `requirements-platform.txt` 与根环境完整冻结锁 `requirements-gpt-sovits.txt` |

## 文档索引

以下文档分别说明用户使用、引擎接入、内部设计与历史记录：

| 类别 | 文档 | 说明 |
| --- | --- | --- |
| 用户指南 | [`docs/GUIDANCE.md`](./docs/GUIDANCE.md) | 面向最终用户的部署、启动、停止与常见问题说明 |
| 引擎接入 | [`docs/ENGINE_ONBOARDING_CONTRACT.md`](./docs/ENGINE_ONBOARDING_CONTRACT.md) | 引擎接入契约：已实现行为说明（标注 `[实测]` / `[读码]`） |
| 引擎接入 | [`docs/ENGINE_ADOPTION_FLOW.md`](./docs/ENGINE_ADOPTION_FLOW.md) | 引擎接入流程当前设计：五步流程、下载、名片与表单口径 |
| 引擎接入 | [`docs/LANGUAGE_FIELD_LEDGER.md`](./docs/LANGUAGE_FIELD_LEDGER.md) | 语种字段与读音覆盖相关台账 |
| 引擎接入 | [`docs/ONBOARDING_PLAN.md`](./docs/ONBOARDING_PLAN.md) | 引擎接入进度台账（进度与待办以该文档为准） |
| 引擎接入 | [`docs/ENGINE_ONBOARDING_STATUS.md`](./docs/ENGINE_ONBOARDING_STATUS.md) | 引擎接入方向、目标与当前兑现情况 |
| 内部记录 | [`docs/README.md`](./docs/README.md) | 内部设计文档索引与维护约定 |
| 历史 | [`docs/CHANGELOG.md`](./docs/CHANGELOG.md) | 版本变更历史 |

## 已知限制与注意点

- **训练线绑定**：训练线（UVR5 人声分离、ASR、切片、预处理、S1 / S2 微调等）当前只支持 GPT-SoVITS 引擎，使用该引擎的独立环境与权重；其他引擎的训练/微调功能尚未实现，目前仅接入推理合成等推理侧能力。其上游训练脚本主要按 NVIDIA CUDA 验证，XPU / ROCm / CPU 路径尚未完整验证。Tune 页签按所选引擎名片是否声明 `capabilities.supports_finetune: true` 决定显示，但平台训练线实现本身仍以 GPT-SoVITS 为固定目标。
- **跨平台状态**：Windows / Linux / macOS 均提供启动、部署脚本与路径推导；当前实际运行验证仅覆盖 Windows（开发环境为 Windows + Intel XPU / CPU，无 NVIDIA GPU）。macOS 与 Linux 尚未测试，实际运行与各引擎合成能力仍可能出现平台或后端差异。
- **引擎环境与权重自备**：平台运行期只校验不代建；各引擎需自备运行环境、依赖与模型权重，或通过接入向导按名片逐步安装。引擎代码、环境与权重多为本机数据，不进入版本库；任意上游引擎不保证免配置即插即用。
- **ffmpeg 依赖**：平台侧 WAV 输出与流式 `wav` / `ogg` 不依赖 ffmpeg 转码；非 WAV 的 `response_format`、UVR5 人声分离及部分引擎或素材解码需要 ffmpeg。缺失时非 WAV 请求会明确报错而不会静默降级格式。
- **流式范围**：`stream: true` 仅在 `/v1/audio/speech` 提供，且只支持 `wav` / `ogg`；默认不落盘，`persist: true` 才归档。当前分块流式由 `python` 生成器形态的宿主引擎支持，`cli` 形态暂不分块。
- **必须显式选择引擎**：平台没有默认引擎。裸音色调用必须携带 `engine_id`，配方路径则使用配方自身绑定的 `engine_id`；缺少引擎信息会返回 400 而不是回落到某台引擎。
- **Flow 默认关闭**：Flow 运行时与画布均需显式设置 `FLOW_ENABLED=1` / `FLOWGRAPH_ENABLED=1` 才挂载对应路由与界面页签。
- **安装路径提示**：安装路径包含非 ASCII 字符时部署与启动脚本会发出警告并继续执行；部分 Windows 配置下仍可能影响 Python、ffmpeg 或引擎启动，遇到异常时建议将整个目录移至纯英文路径后重试。
- **环境变量与示例文件**：后端只读取进程环境，不加载 `.env`；`.env.example` 中存在旧版命名与过期条目，配置前请以代码和上文变量表为准。
