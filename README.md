# Aurivox

> **引擎接入现状**：`engines/<id>/manifest.json`（`registration` / `invocation` / `acceptance` 三节结构）是引擎声明的唯一权威，平台通过 `lib/engines/` 的注册表、画像与通用宿主解析和调度引擎。接入契约、流程、语种与读音字段口径及接入进度分别见 [`docs/ENGINE_ONBOARDING_CONTRACT.md`](./docs/ENGINE_ONBOARDING_CONTRACT.md)、[`docs/ENGINE_ADOPTION_FLOW.md`](./docs/ENGINE_ADOPTION_FLOW.md)、[`docs/LANGUAGE_FIELD_LEDGER.md`](./docs/LANGUAGE_FIELD_LEDGER.md) 与 [`docs/ONBOARDING_PLAN.md`](./docs/ONBOARDING_PLAN.md)。

Aurivox 是一个本地优先（local-first）的多引擎 TTS 工作台，面向 **Windows + NVIDIA CUDA** 环境，**采用 AGPL-3.0 开源协议**。推理侧由 `engines/<id>/manifest.json` 声明引擎，平台通过 `lib/engines/` 中的注册表、画像与通用宿主接入，多引擎接入层不写死具体引擎名；训练线（人声提取、S1/S2 微调等）目前仍绑定 GPT-SoVITS 与 NVIDIA CUDA。对外提供 OpenAI 兼容接口，用于兼容其他客户端。

## 亮点速览

- **多引擎接入**：新增引擎以 `engines/<id>/` 目录与 `manifest.json` 名片声明；平台提供通用宿主（`python` / `cli` 两种调用形态）、引擎注册表、运行画像、进程监督与传输层，平台代码不按具体引擎分支，引擎差异由名片与目录内的适配声明。
- **五步接入向导**：`tools/engine-wizard/` 提供克隆仓库、安装依赖、下载模型、填写名片与检查五个步骤，界面参数面板按名片动态生成。
- **多语种混排**：合成页可按框选的语种族分段，逐段携带各自语种发往引擎后拼接；语种取值与落点由引擎名片的 `language` 段声明。
- **逐字读音校对**：支持拼音、粤拼、kana、ARPABET 等记法的多级校对，可框选或点选批量指定汉字读音与语言，并可保存到词典；引擎可接收的读音投递方式（带外覆盖 `overrides`、文本内联 `inline`、音素输入 `phonemes`）与记法由名片 `pron` 段声明。
- **全链路训练管线（GPT-SoVITS）**：人声提取 → 切片 → ASR → 预处理 → S1(GPT) → S2(SoVITS)，带断点续训与失败恢复。
- **OpenAI 兼容推理**：`/v1/audio/speech` 可直接被标准 OpenAI 客户端调用，`/v1/models` 提供模型列表；支持 HTTP 引擎与零端口 stdio 宿主引擎。
- **解压即用分发包**：内嵌可重定位 Python 与 Node.js 运行时，配合部署向导完成建 venv、装依赖、下载模型与自检。

> 📖 **最终用户请先读 [`GUIDANCE.md`](./docs/GUIDANCE.md)**（部署 / 启动 / 停止 + 常见问题 FAQ）。
> 本文件现在同时面向最终用户、开发者和二次开发者：部署、启动、训练管线、推理、API 和开发说明都集中在这里。历史变更单独记录在 [`CHANGELOG.md`](./docs/CHANGELOG.md)。

## 支持范围与不支持范围

- **正式支持环境**：Windows 10/11 x64、NVIDIA CUDA。推理在无 NVIDIA GPU 时可回退 CPU，但速度明显较慢；CPU 不作为微调和 UVR5 的目标环境。
- **多引擎范围**：推理侧为多引擎结构。引擎以 `engines/<id>/manifest.json` 声明，由 `lib/engines/` 的注册表、画像、通用宿主与监督器统一接入；语种、读音、参考音频、流式、输出格式、可微调等能力均由名片声明。仓库内置的 GPT-SoVITS 引擎支持 v2 / v2Pro / v2ProPlus。
- **跨平台**：启动与路径推导已有 macOS / Linux 分支（`lib/engines/platformPaths.js` 按 `process.platform` 推导 `Scripts/python.exe` 或 `bin/python`），但 NVIDIA 之外的路径尚未完成回归测试，「能启动」与「正式支持」不同。
- **训练线限制**：微调与训练管线（UVR5 / S1 / S2 等，`lib/training/`）当前仍绑定 GPT-SoVITS 与 NVIDIA CUDA，尚未通用化到其它引擎，见 [`docs/ONBOARDING_PLAN.md`](./docs/ONBOARDING_PLAN.md)。

项目结构分为平台层与引擎层：平台层（`server.js`、`lib/`、`web/`）负责资产管理、配方、训练编排、OpenAI 兼容接口与引擎接入；引擎层（`engines/<id>/`）存放各引擎的源码与适配、独立运行环境及 `manifest.json`。GPT-SoVITS（[RVC-Boss/GPT-SoVITS](https://github.com/RVC-Boss/GPT-SoVITS)，v2 / v2Pro / v2ProPlus）是仓库内置的一台引擎，其推理运行时位于 `engines/gpt-sovits/infer/`，训练线由 `lib/training/` 实现。

- **训练（GPT-SoVITS）**：人声提取 → 切片 → ASR → 预处理 → S1(GPT) → S2(SoVITS) 全链路管线，带失败恢复。
- **推理（多引擎）**：OpenAI 兼容接口与通用宿主并存，详见「推理」章节。
- **分发**：`deploy.bat`（首次部署向导）+ `start.bat`（启动），无需手工配置环境。


## 顶层目录导览

> 仅列稳定的顶层职责，避免随业务频繁变动而过时；细节以代码为准。

| 路径 | 职责 |
| --- | --- |
| `server.js` | Express 后端入口，只做依赖注入与路由装配；业务实现位于 `lib/server/`、`lib/routes/` 与 `lib/services/` |
| `web/` | 前端（Vite + React）；`src/` 分为 `lib/` 与 `components/{generate,compare,train,assets,broker,engines,pron,common,flowgraph}`；`wizard.vite.config.mjs` 为引擎接入向导的独立开发与预览配置 |
| `lib/engines/` | 多引擎抽象层：`registry.js`（目录即注册）、`profile.js`（名片解析为运行画像）、`host.py`（通用宿主）、`contract.js`、`supervisor.js` / `launchPlan.js` / `spawnEngine.js` / `engineChannel.js` / `stdioTransport.js`（启动、监督与 HTTP / stdio 传输）等 |
| `lib/routes/` · `lib/services/` | REST 与 OpenAI 兼容路由；`services/synthesisService.js` 为 Generate、API 与 Flow 共用的合成服务 |
| `lib/training/` | GPT-SoVITS 训练管线：`pipeline.js` 状态机（实现拆在 `pipeline/`）与 `steps/`（denoise/slice/asr/preprocess/train_s1/train_s2/finalize/promote）；仍绑定 `gpt-sovits` 的 `gpt` / `sovits` 权重位（`pipelineIdentity.js`） |
| `lib/inference/` | GPT-SoVITS 专用推理服务入口 `infer_server.py` 及其配置修复、别名折叠脚本；推理运行时本体在 `engines/gpt-sovits/infer/`。其它引擎经通用宿主 `lib/engines/host.py` 接入 |
| `pipeline/` | 训练线共用的音频预处理第三方代码：`uvr5/`（人声分离）、`asr/`（语音识别）、`slicer/`（音频切分） |
| `vendor/` | 第三方成品（如 `ffmpeg/`），原样使用 |
| `engines/<id>/` | 一台引擎一个目录：上游源码与适配、独立环境（如 `.venv`）、`manifest.json` 名片，以及可选的 `scan.json`（扫描约定）、`checkpoints/`（底模）与 `.cache/`（缓存）。带 `manifest.json` 的目录即被注册；底模实际位置以名片 `runtime.checkpoints`（或 `models.checkpoints_env` 声明的环境变量）为准。引擎源码、环境与权重多属本机安装数据，通常不进入版本库 |
| `models/` | 权重目录，二进制文件可重新下载、不进 git。按用途分为 `tts/<引擎id>/<版本>/`、`asr/`、`separation/`、`vocoder/`、`sr/`、`lang/` 等；GPT-SoVITS 训练线使用 `models/tts/gpt-sovits/` |
| `assets/{voiceId}/` | 已发布角色资产（`meta.json`、`segments.json`、训练素材与模型目录，见「训练 Pipeline · 目录约定」） |
| `.staging/{taskId}/` | 训练任务工作区（`task.json`、运行日志与中间产物；发布成功后默认清理，`keepStaging` 可保留），默认位于资产根同级的 `.staging/` |
| `tools/` | 开发与运维脚本：`run_tests.cjs`（测试入口，即 `npm test`）、`cli/`（启动、停止与安装 torch 的跨平台主体）、`engine-wizard/`（五步引擎接入向导）、`engine-checkpoints.cjs`（查看底模状态与取回命令）、`scaffold-params.cjs` / `verify-engine.cjs`、`dev/`（补丁与探针）、`scripts/`（启停薄壳与辅助 PowerShell）、`deploy/`（部署与下载）、`build/`（发行版构建）、`tests/`（服务级集成测试）、`wheels/`（离线预编译 wheel）与发布时生成的 `runtime/` |
| `docs/` | 项目文档、契约、流程与决策记录，入口见 [`docs/README.md`](./docs/README.md) |
| `data/` | 运行期数据，默认集中于此：音色注册表 `voices.json` 及轮转备份 `backups/`、配方 `recipes/`、画布图与运行状态 `flowgraph/`、参考音频导入暂存区 `voices/`、读音词典 `pron_lexicon/`、本地配置 `app-config.json`、默认值 `advanced_params.json` / `training_defaults.json`。除仓库内置的 `training_defaults.json` 外，运行期文件不进入版本库 |
| `outputs/` | 推理与运行产物，按来源分为 `generate/` · `comparerefs/` · `broker/` · `flowgraph/`（画布输出）· `_flow_runs/`（Flow 运行记录） |
| `state/` | 本机状态记录（不进 git）：引擎内存账本 `engine_memory.json`、本机测得超时 `engine-timings/`，以及接入向导保存的 `hf-token` / `modelscope-token` |

> **路径权威**：除 `state/` 由引擎监督与向导模块按项目根读写外，上述目录与运行期文件的位置统一定义在 `lib/paths.js`，其它模块
> 一律从该文件取常量，不得自行拼接目录名。要调整某个目录的位置，只需改动该文件；
> 守卫测试 `lib/paths.node.test.js` 会拦截绕过该约定的写法。

## 快速开始

### 环境要求

| 项目 | 要求 |
| --- | --- |
| 操作系统 | Windows 10 / 11（64 位）为正式支持；macOS / Linux 提供启动脚本 |
| 显卡(推理) | 推荐 NVIDIA(**CUDA 12.1+**);**无 NVIDIA GPU 卡也可用** —— 自动回退 CPU 运行,可用但明显更慢 |
| 显卡(微调 / 训练) | **必须 NVIDIA GPU**;CPU 训练慢到基本不可用,且人声分离(UVR5)不支持 CPU |
| 显存 | 微调建议 ≥ 8 GB;**≤4 GB 也能微调**,但有 OOM 风险 |
| 网络 | 首次部署需联网,下载 PyTorch 与模型,约 **10 GB** 流量 |
| Python / Node | 分发包内置 Python 3.11 与 Node.js 运行时；命令行入口 `start.bat` / `stop.bat` 需 PATH 中存在 `node`，源码开发需 Node.js ≥ 18 |

> 🟢 **CUDA 状态灯**:界面右上角有一颗状态徽章 —— `CUDA <显存>`(绿=检测到 N 卡)/ `CPU only`(红=未检测到)/ `GPU: detecting…`(灰=检测中)。鼠标悬停可看设备名与显存。
> - **非NVIDIA GPU / 无独显**:不在支持范围内(仅测试过 NVIDIA);推理可在 CPU 模式下使用,但**不建议**用于微调和UVR5。

---

### 首次部署

> 双击 **`deploy.bat`**

脚本会依次完成以下步骤:

1. 显示许可信息并进入部署向导，选择要下载的模型组与是否下载 ffmpeg/ffprobe
2. 用内置 Python 3.11 创建虚拟环境 `venv\`
3. 安装 Python 依赖（默认使用 `requirements-gpt-sovits.txt`；传入 `--platform-only` 时仅安装平台工具链 `requirements-platform.txt`）
4. 安装 PyTorch 与 onnxruntime（由 `tools/cli/install-torch.js` 按本机设备自动选择 CUDA / XPU / ROCm / CPU 构建）
5. 使用 `npm ci` 依据 `package-lock.json` 恢复 Node 依赖（`node_modules` 不随分发包提供）
6. 下载所选模型与 ffmpeg/ffprobe，并执行自检

**提示**

- ⏳ 全程耐心等待,首次可能 **20~60 分钟**(取决于网速)。
- 🔁 若中途失败,重跑本脚本即可(支持续跑,已装的会跳过)。
- 🎵 **部署向导可选择下载项目内的 ffmpeg/ffprobe**：人声分离（UVR5）与对外输出 MP3（以及 opus / aac / flac）依赖它；无 ffmpeg 时仅能直接返回 WAV 或使用不经转码的 wav/ogg 流式输出。安装方式见 [FAQ · Q7](./docs/GUIDANCE.md#q7-需要-ffmpeg-吗)。

---

### 启动

> 双击 **`start.bat`**（macOS / Linux 用 `tools/scripts/start.sh`，两者调同一份主体）

- 浏览器会自动打开前端界面（默认 <http://127.0.0.1:9886>，端口被占用时自动改用可用端口）
- 后端与推理引擎在后台运行,**关闭黑窗口不影响它们**。
- 日志位于 `logs\` 下：`startup.log`、`backend.log` / `backend.err.log`，以及每台引擎的 `<引擎id>.log` / `<引擎id>.err.log`（按需由后端启动的引擎同样使用该命名）。

---

### 停止

> 双击 **`stop.bat`**（macOS / Linux 用 `tools/scripts/stop.sh`，两者调同一份主体）

---

## 开发与二次开发

### 开发模式

```bash
# Python 依赖：默认复现 GPT-SoVITS 与训练线所在的根环境（torch + onnxruntime 见 tools/cli/install-torch.js）
pip install --no-deps -r requirements-gpt-sovits.txt
# 只装平台工具链包（uv / packaging / hf_transfer / huggingface_hub / modelscope）：
#   pip install --no-deps -r requirements-platform.txt
# 各引擎的运行依赖安装在各自的环境（如 engines/<id>/.venv），由接入向导或名片声明的安装方式管理
# 改完 requirements-gpt-sovits.txt 后，在开发机重新冻结并提交：
#   pip freeze > requirements-gpt-sovits.txt
#   然后把 freeze 出来的 torch / torchaudio / torchvision 与 onnxruntime-gpu 这几行重新注释掉
#   （由 tools/cli/install-torch.js 单独装：按本机设备选构建 —— NVIDIA→cu121+onnxruntime-gpu、Intel→xpu、AMD/Linux→rocm、其余→CPU 版+onnxruntime）

# Node.js 依赖
npm install

# 环境变量参考 .env.example；后端直接读取进程环境变量，不自动加载 .env 文件

# 启动
start.bat
```

后端运行在 `http://127.0.0.1:9886`（`npm run dev` / `npm start`），前端开发服务器运行在 `http://127.0.0.1:5173`（`npm run web`）。

引擎接入向导使用独立的 Vite 配置：

```bash
cd web
npx vite --config wizard.vite.config.mjs
```

界面地址为 `http://127.0.0.1:5199/`。

### 引擎启动与传输

推理引擎由 `start.bat`（或 `tools/scripts/start.sh`）按 `engines/*/manifest.json` 启动，启动计划由 `lib/engines/engine-launch-plan.cjs` 与 `lib/engines/launchPlan.js` 依据名片计算，不包含具体引擎名称：

- 默认选择 `engines/` 下全部可读名片的引擎；可用 `ENGINE_IDS=<id1>,<id2>` 指定子集，单台的旧写法 `ENGINE_ID=<id>` 继续有效（两者同时设置时 `ENGINE_IDS` 优先）。
- 端口由名片声明的 `default_base_url` 决定；端口冲突由 `lib/system/portChoice.js` 处理，并通过名片声明的 `base_url_env` 注入后端。后端端口由 `BROKER_PORT` 指定，默认 `9886`。
- 引擎接入形态由名片推导（`lib/engines/profile.js` 的 `inferTransport`）：
  - **HTTP 引擎**：引擎自带 HTTP 服务并监听 `default_base_url`；是否预启动由 `lib/engines/residency.js` 判定，按需型引擎在首次合成时由后端监督器启动。
  - **stdio 引擎**：使用通用宿主 `lib/engines/host.py` 且未声明监听地址的引擎，不占用端口；启动脚本不预启动，由后端 `lib/engines/supervisor.js` 在首次合成时拉起，并随后端退出。进程与调用经 `lib/engines/stdioTransport.js` 管道通信。
- 每台引擎日志写入 `logs/<引擎id>.log` 与 `logs/<引擎id>.err.log`。单台引擎启动失败不会影响后端与其余引擎，启动摘要会列出跳过原因。
- `GET /api/engines` 返回名片解析出的引擎列表、传输形态、进程状态与占用信息；`GET /api/health` 返回服务版本、逐台 `engines[]`（`id` / `label` / `base_url` / `online`）、`engine_errors`、ffmpeg 与硬件探测结果。stdio 引擎的 `online` 反映其进程是否由平台运行，而非端口探测。

## 依赖锁定（完全可复现环境）

仓库根目录提供两份逐包精确 `==` pin 的 Python 依赖锁，部署时均以 `--no-deps` 安装，避免解析器在复现时升降版本或报出纸面冲突（如 `accelerate 1.14` 声明要 `torch>2.2` 而锁中为 `torch==2.2.0+cu121`）：

- `requirements-gpt-sovits.txt`：GPT-SoVITS 与训练线的完整 `pip freeze` 快照（含全部传递依赖）。默认 `deploy.bat` / `tools/deploy/bootstrap.js` 将其装入根 `venv`；当前训练线（`lib/training/python.json`）仍指向该环境。
- `requirements-platform.txt`：平台自身工具链包（`uv`、`packaging`、`hf_transfer`、`huggingface_hub`、`modelscope`）。`deploy.bat --platform-only` / `--venv-only` 使用该文件，不安装 torch/CUDA，此模式下训练线不可用。平台后端本身运行在 Node.js 上（`package.json` 仅含 `cors`、`express`、`js-yaml`、`multer`），各引擎依赖安装在各引擎自己的环境（如 `engines/<id>/.venv`）。

> 注：早前 `requirements.in`（意图）+ `lock_requirements.py`（生成器）的 pip-tools 风格双文件已退役；每份锁都是逐包 pin 的快照，不设生成器。

- **安装**：`deploy.bat` / `tools/deploy/bootstrap.js` 用 `uv pip install --no-deps -r <锁文件>`（失败回退 `pip --no-deps`）——**不跑求解器**，逐包按 pin 精确装。`torch` / `torchaudio` / `torchvision` 与 `onnxruntime` 体积大且与设备绑定，不写入锁文件，统一由 `tools/cli/install-torch.js` 单独 `--no-deps` 安装（按本机设备选择：NVIDIA→cu121 + `onnxruntime-gpu`、Intel→xpu、AMD/Linux→rocm、其余→CPU 版 + `onnxruntime`）。
- **改依赖**：在**开发机**上直接 `pip install ...` 将 venv 调到可运行后重新冻结覆盖 `requirements-gpt-sovits.txt`：

  ```bat
  venv\Scripts\python.exe -m pip freeze > requirements-gpt-sovits.txt
  ```

  然后**手动处理 `pip freeze` 会带入、但不该进锁的内容**：
  1. 把 freeze 出来的 `torch` / `torchaudio` / `torchvision` **与 `onnxruntime-gpu`** 这几行**重新注释掉**：它们由 `tools/cli/install-torch.js` 单独安装，写死进锁会绕过设备探测，把无显卡机器强制装入 GPU 包。锁文件中也无需 `--extra-index-url .../cu121`。
  2. `onnxruntime` 的版本 pin（`==1.18.0`，匹配 cuDNN 8；勿升至 1.19+，那会改用 cuDNN 9 并静默关闭 CUDA ExecutionProvider）由 `tools/cli/install-torch.js` 的 `--ort` 参数默认值持有；`requirements-gpt-sovits.txt` 顶部保留注释说明即可。
  - freeze 忠实反映当前 venv：传递依赖一个不少（否则 `--no-deps` 安装会缺包）。**提交这份 `requirements-gpt-sovits.txt`**。

> ⚠️ 因为安装使用 `--no-deps`，`requirements-gpt-sovits.txt` **必须**是完整 freeze；改依赖时不要手工逐行编辑 pin。
> ⚠️ 不要向 `requirements-gpt-sovits.txt` 添加 `--no-binary=...` 等触发源码编译的选项。需要编译的包（`jieba_fast` / `pyopenjtalk` 等）应预编译为 wheel 放入 `tools/wheels`，保证交付机器无需编译器即可安装。

## 训练 Pipeline

> 训练线目前为 GPT-SoVITS 专用实现：`lib/training/pipelineIdentity.js` 固定 `TRAINING_ENGINE_ID = 'gpt-sovits'` 与 `gpt` / `sovits` 两个权重位，训练步骤与 NVIDIA CUDA 绑定；其它引擎如需接入训练需另行通用化。

### 数据流

```
原始音频 → [人声提取] → [切片] → [ASR] → [预处理] → [S1训练] → [S2训练] → 模型
```

### 目录约定

发布（入库）后每个角色在 `assets/{voiceId}/` 下有以下结构：

| 文件/目录 | 说明 |
|-----------|------|
| `meta.json` | 资产元数据（`display_name` / 不可变 id / 语言 / assets 索引）|
| `segments.json` | 参考片段索引 |
| `raw/` | 训练用 raw 音频（启用人声提取时=**分离后的人声**；否则=原始输入）|
| `raw_b4_extraction/` | 提取前的原始混音（仅启用人声提取且保留原始时生成，供审计/重构）|
| `slicer_opt/` | 切片音频 |
| `asr_opt/` | ASR 结果 |
| `models/<引擎id>/<模型位>/` | 该角色在**某台引擎**上的模型。目录名就是引擎 id 和名片里声明的模型位名（例如 `models/gpt-sovits/gpt/`、`models/gpt-sovits/sovits/`）。一台引擎有几个模型位、各叫什么，由名片 `weights` 声明（见 `lib/assets/modelLayout.js`）|
| `references/` | 参考音频 |

> 注：`2-name2text.txt`、`4-cnhubert/`、`5-wav32k/`、`6-name2semantic.tsv`、`logs_s1/`、`logs_s2/`
> 等是**训练过程中的中间产物**，位于训练工作区（staging），发布后即被清理，不属于入库约定。

> 🎙️ **人声提取的 raw 语义**：启用人声分离后，**分离出的人声**才是喂给切片 → ASR → 训练的「训练用 raw」，
> 因此发布到资产时 **`raw/` = 分离后的人声**，而**提取前的原始混音**归档到 **`raw_b4_extraction/`**（便于审计/
> 重构/换参重跑）。未启用人声分离时 `raw/` 仍是原始输入（行为不变）。提取前原始的保留由「人声提取」面板的
> **「保留提取前的原始音频」**复选框控制（默认开），命令行也可用 `UVR5_KEEP_RAW=0` 跳过。工作区侧先在
> `.staging/{taskId}/raw_b4_extraction/` 快照，收尾时随 `raw/` 转入资产；改人声参数重跑该快照随 `denoise/` 一并重建。

### 训练配置

新建任务的内置默认值在 `lib/training/config.js`（**非对称**：S1 早停防过拟合、S2 更久收敛）：

```json
{
  "gpt_epochs": 8,
  "sovits_epochs": 25,
  "s1_save_every_n_epoch": 4,
  "s2_save_every_n_epoch": 5,
  "batch_size": "auto",
  "learning_rate": "default"
}
```

> 保存间隔取 S1=4 / S2=5，保证最终 epoch（8%4=0、25%5=0）必落 checkpoint。
> `batch_size:"auto"` 按显存自适应、`learning_rate:"default"` 用引擎内置 LR；二者与其余 `training.*`/`steps.*.params` 键均可经 `customParams` 逐次覆盖（透传给 `s1_train.py` yaml / `s2_train.py` json）。
> 若存在外部 `data/training_defaults.json`，其值覆盖内置默认；仅影响变更后新建的任务，已有 recipe/历史任务不追溯改写。

> **可调参数面**：S1 侧 `gpt_epochs / batch_size / s1_save_every_n_epoch / precision / gradient_clip / seed / lr / lr_init / lr_end / warmup_steps / decay_steps / max_eval_sample / max_sec / num_workers`，S2 侧 `sovits_epochs / s2_save_every_n_epoch / batch_size / versions[]`（一次多版本），另有**编排级**能力：UVR5 多级链（每级 `model/agg/tta/postprocess/precision`）、按语种 ASR 引擎路由、从第 X 步续跑 / 断点续训。默认对外只暴露上面的简化子集，高级项走 `customParams` 透传。

> **v1.0.7 变更**：`pauseAfterDenoise`（人声提取后暂停试听闸门）后端默认由 `true` 改为 **`false`**——仅影响**直接调 API/CLI 且不带该字段**的调用方。

### API 接口

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/train/start` | 启动训练 |
| GET | `/api/train/status/:id` | 查询状态 |
| POST | `/api/train/cancel/:id` | 取消训练 |
| GET | `/api/train/logs/:id` | 获取日志 |
| GET | `/api/train/tasks` | 获取所有任务 |

## 推理

### 推理服务与引擎形态

推理请求统一经 `lib/services/synthesisService.js`（前端 Generate / Compare Refs 与 Flow）与 `lib/routes/synthesis.js`（`/api/generate`、`/v1/audio/speech`、`/v1/models`）进入，按名片解析目标引擎。引擎接入分为两类：

- **通用宿主引擎**：名片声明 `invocation` 为 `python` 或 `cli` 形态，由 `lib/engines/host.py` 反射调用上游源码。`python` 形态在进程启动时加载并常驻；`cli` 形态每次请求启动新进程。返回形态支持文件、字节、目录与生成器（`returns: "generator"`）。
- **自带 HTTP 服务的引擎**：名片 `runtime` 指定解释器与入口，引擎监听名片声明的 `default_base_url`，平台经 HTTP 调用。

平台与引擎之间的传输由名片推导（`lib/engines/profile.js` 的 `inferTransport`）：`http` 按地址连接；`stdio` 用于声明通用宿主且未设置监听地址的引擎，不占用端口，由 `lib/engines/supervisor.js` 按需拉起并经 `lib/engines/stdioTransport.js` 通信。

仓库内置的 GPT-SoVITS 引擎仍使用专用 HTTP 服务 `lib/inference/infer_server.py`（FastAPI，单 worker 串行，完整 S1+S2 链路，推理运行时位于 `engines/gpt-sovits/infer/`）；该入口尚未迁入引擎目录。前端 Generate / Compare Refs 页直接调用平台合成服务，支持切换权重位、参考音频、语种、逐字读音覆盖与名片声明的参数。

### 原生底模零样本推理（免微调）

无需先微调即可直接用预训练底模推理。项目内置一个**虚拟音色 `Base model`（即底模）**
（id `__base__`，内存态、不落 `voices.json`、无资产目录）：**出现在 Generate 的 Voice
下拉里并默认选中，但不出现在 Assets 管理页**。底模候选由各引擎名片的 `weights` 与
`scan.json` 声明，并按引擎与权重位选择。以内置 GPT-SoVITS 为例，GPT 权重位为
`Base model_s1`，SoVITS 权重位提供 `Base model_v2 / _v2Pro（默认）/ _v2ProPlus`
（磁盘缺失的候选自动从下拉剔除）。虚拟音色语言为 Auto。底模自身无参考音频，勾选
「Use reference from another voice」可借用其它资产的切片 / raw 作为参考。
**Compare Refs** 每行的 VOICE ID 下拉也可选 `Base model`。

### Broker 并发 / 流式 / 模型留驻（v1.0.6）

面向 recipe 分发场景的三项 broker 能力。**平台合成由全局生成锁串行执行**（`_generationMutex`；通用宿主 `host.py` 内部另有推理锁，GPT-SoVITS 的 `infer_server.py` 以单 worker 运行），本组能力在此约束下优化单请求时延、过载保护与参考音频复用，不假设同时驻留多份模型。

- **流式传输（OpenAI 兼容）**：`POST /v1/audio/speech`，`"stream": true`。按块边合成边返回，
  **默认不落盘**（`persist` 缺省 false）；需归档时显式传 `"persist": true`，broker 会一边回流
  一边 tee 存档并写 meta。**流式响应仅支持 `response_format` 为 `wav` / `ogg`**（`mp3` 等需整段转码，不走流式）。
  HTTP 引擎与通用宿主 `python` 形态（`returns: "generator"`）均支持流式；`cli` 形态暂不支持分块流式。
  上游错误收敛为 502；客户端断开即中止上游。
  ```bash
  curl -N http://127.0.0.1:9886/v1/audio/speech \
    -H "Content-Type: application/json" \
    -d '{"model":"<recipe>","input":"你好，这是一段流式示例。","response_format":"wav","stream":true}' \
    --output out.wav
  ```

- **请求内并行（A-1）**：单个请求里被 split 出的多段文本**打包并行推理**（内置 GPT-SoVITS 名片的
  `parallel_infer` / `split_bucket` 默认已开启），只压**单请求时延**、不加显存基线。
  由名片参数 `batch_size` 控制（内置 GPT-SoVITS 名片默认 **4**）。该名片通过 `defaults_env` 将环境变量
  `AURIVOX_TTS_BATCH_SIZE` 绑定到该默认值（范围 1–16）：低显存长文本 OOM 时设为 `1` 关闭；大显存可上调；
  recipe / 高级参数仍可逐次覆盖。

  > **并行发生在哪一层（重要）**：真正的批量并行发生在**单次 `/tts` 调用内**——引擎拿到
  > 整段文本后自己按 `text_split_method` 切成多 chunk、一次前向按 `batch_size` 并行。
  > `POST /v1/audio/speech`（Broker/OpenAI 端点）**整段一次性喂**给引擎，天然吃到这个并行。
  > 但前端 **Generate / Compare Refs** 走 `POST /api/generate`，**默认是 broker 先切段、逐段串行**
  > 发给引擎（保留分段文件），这几段之间**不并行**。若想让它们也并行，勾选
  > **Advanced Settings → `Engine Batch (parallel)` / 引擎批量并行**（`engine_batch:true`）：
  > 整段一次性交给引擎并行批量合成。**代价**：引擎内部拼接，**输出为单个音频、无分段文件**，
  > 且 Node 侧 `concat` / `silence_ms` 不再生效（由引擎 `fragment_interval` 控制间隔）。
  > 单实例引擎串行的本质不变——不要用并发调用去打同一个引擎（会污染模型内部状态）。
  > Compare Refs 有**总开关**（全部行），每行可三态覆盖（继承 / 开 / 关，默认继承）。

- **有界排队 / 过载保护（A-2）**：生成锁改为**有界队列**，排队请求超过上限时立即返回
  **HTTP 503**（body `code: generation_queue_full`）并带 **`Retry-After`** 头，避免无限堆积拖垮。
  `AURIVOX_MAX_QUEUE`（默认 32，`0`=不限＝旧行为）、`AURIVOX_RETRY_AFTER`（默认 3 秒）。

- **模型留驻（同模型换参考音频免重载）**：
  - **权重留驻**：`WeightSwitch` 按名片 `weight_slots` 记住每个权重位已驻留的权重，连续同音色跳过重复的切换请求（v1.0.4 起）。
  - **参考音频留驻**：GPT-SoVITS 推理栈（`engines/gpt-sovits/infer/TTS.py`）内置**带戳参考音频 LRU**，缓存最近 N 个参考音频的
    `prompt_semantic / refer_spec`，命中即恢复、**零重抽零权重重载**。每条缓存戳上当时的
    SoVITS 权重路径 + `is_v2pro`（语义依赖 SoVITS 码本），**切 SoVITS 不清空整表**：不同常驻
    音色的参考音频可同时保持缓存，适配多音色 recipe 轮转。容量 `AURIVOX_REF_CACHE`（默认 8，`0`=关）。

> 环境变量小抄（未特别标注者为平台级）：`AURIVOX_MAX_QUEUE=32` · `AURIVOX_RETRY_AFTER=3`；GPT-SoVITS 名片与推理栈：`AURIVOX_TTS_BATCH_SIZE=4` · `AURIVOX_REF_CACHE=8`。
> 详见 [FAQ · Q14](./docs/GUIDANCE.md#五常见问题faq)。

### 本地 Broker / 可信内网接口加固（v1.0.7）

面向对外/无人值守部署的一组**加性、向后兼容**的 broker 能力（引擎 Python 未动，Web UI 行为不变）：

- **OpenAI 兼容模型列表**：`GET /v1/models`（列出全部 recipe、裸音色 id 与 `__base__`）与 `GET /v1/models/<id>`（单个，未知 → 404）。列出的 `id` 现可**直接**当作 `POST /v1/audio/speech` 的 `model` 字段用（`model` 缺省回退到 broker 原有的 `voice`，两者同时给时 `voice` 优先）。
- **优雅停机**：`SIGINT`/`SIGTERM` 停止收新请求、等 in-flight 生成结束再退出；上限 `AURIVOX_SHUTDOWN_GRACE_MS`（默认 120000）。请求体带 `interrupted:true` 时主动**中止正在进行的引擎请求**（非流式经 `AbortController` 取消上游、流式经 socket 断开），不再干等上游结束。
- **可配置 CORS**：`AURIVOX_CORS_ORIGIN`（默认 `http://127.0.0.1:5173`；逗号分隔多域，或 `*`）。
- **`/api/health` 版本字段**：新增 `version`（取自 `package.json` 的当前版本号）。
- **全局 JSON 错误中间件**：坏 JSON / 未捕获错误统一返回 `application/json` 错误体，不再吐 HTML 错误页。
- **文件日志**：`console.*` 同时写入按天滚动的 `aurivox-<日期>.log`（默认目录为 `lib/server/logs/`，可用 `AURIVOX_LOG_DIR` 覆盖）；`AURIVOX_LOG_FILE=0` 关闭。

> 环境变量小抄（v1.0.7 新增）：`AURIVOX_CORS_ORIGIN=http://127.0.0.1:5173` · `AURIVOX_SHUTDOWN_GRACE_MS=120000` · `AURIVOX_LOG_DIR`（默认 `lib/server/logs/`） · `AURIVOX_LOG_FILE=1`。
> 详见 [FAQ · Q15](./docs/GUIDANCE.md#五常见问题faq)。

## 模型文件

> ⭐ **每台引擎的底模位置由它自己的名片声明**，平台不规定。
> 权威是 `engines/<id>/manifest.json` 的 `runtime.checkpoints`（放在哪）和
> `models.required`（哪几个文件算齐）；可以用 `models.checkpoints_env` 声明的
> 环境变量临时改路径。**下表只是 GPT-SoVITS 一家的实况**，不是平台约定。
> 查任意一台的真实状态：`node tools/dev/check-engine-env.cjs --engine <引擎id>`
> （加 `--deep` 会在引擎自己的解释器里 import 名片点名的模块/类/方法，慢几十秒）。

### GPT-SoVITS（`models/tts/gpt-sovits/`）

底模按版本分目录：`v1/` `v2/` `v2Pro/` `v2ProPlus/`。GPT（S1）底模上游只有两份，
v2 / v2Pro / v2ProPlus 共用 v2 的那一份，因此它位于 `v2/` 下，两个 Pro 目录只放
SoVITS 权重。

| 文件 | 大小 | 说明 |
|------|------|------|
| `v2/s1bert25hz-5kh-*.ckpt` | ~150MB | S1 预训练（v2 / v2Pro / v2ProPlus 共用） |
| `v1/s1bert25hz-2kh-*.ckpt` | ~150MB | S1 预训练（v1） |
| `v2Pro/s2Gv2Pro.pth` | ~680MB | S2 Generator 预训练 |
| `v2Pro/s2Dv2Pro.pth` | ~550MB | S2 Discriminator 预训练 |
| `chinese-hubert-base/` | ~300MB | Hubert 特征提取 |
| `chinese-roberta-wwm-ext-large/` | ~1.3GB | 文本 BERT 特征 |

若本机仍是旧的 `gsv-v2final/` + `v2Pro/` 混放布局，运行
`tools/scripts/Move-BaseModels.ps1` 迁移（默认只预演，加 `-Apply` 才实际移动）。

### 其它引擎

底模位置、必需文件清单与取回命令均以各引擎自己的 `manifest.json` 为准：`runtime.checkpoints`
（或 `models.checkpoints_env` 声明的环境变量）给出目录，`models.required` 给出清单，
`models.source.command` 给出带占位符的取回命令。可运行 `node tools/engine-checkpoints.cjs`
查看全部在册引擎的底模状态与取回命令。

### 训练线共用（与具体 TTS 引擎无关）

| 文件 | 大小 | 说明 |
|------|------|------|
| `models/asr/faster-whisper/large-v3-turbo/` | ~1.6GB | ASR 模型 |
| `models/separation/uvr5/vr\|mdx\|roformer/` | 按需 | 人声分离权重，按架构分目录 |

## 已知限制

1. **S2 训练数据格式**: 需要 `2-name2text-0.txt`（tab 分隔 4 列）
2. **安装路径**: 建议使用纯英文、无空格路径。部署与启动脚本对非 ASCII 路径会发出警告并继续（子进程已强制 UTF-8），但部分 Windows 配置下仍可能导致 Python / ffmpeg 无法启动；如遇启动失败，将整个目录移至纯英文路径后重试
3. **原生库加载顺序**: 部分 Windows 机器上 `torch` 先于 `librosa` 导入会触发原生崩溃
   （0xC0000005 / 退出码 3221225477，日志为空）；已在所有入口强制 librosa 先行修复
4. **音频格式与声道**: 训练素材优先用 **wav（单声道最佳）**。加载层已统一把多声道自动下混为单声道（Python
   `soundfile` + `mean(axis=1)`，**不依赖 ffmpeg**），避免立体声导致 HuBERT 特征提取崩溃；无法读取的压缩格式
   （mp3/m4a/aac）由 ffmpeg 兜底解码。每次预处理结束会打印一行
   `[load_audio] total=.. loaded=.. (downmixed=.. resampled=.. via_ffmpeg=..) failed=..` 统计，便于核对有效条数。
   部署时下载的 `vendor/ffmpeg`，**v1.0.7 起**会对所有 Python 子进程可见（见「环境要求」与 [`CHANGELOG.md`](./docs/CHANGELOG.md)）；仅当自带
   与系统 ffmpeg 均缺失时，这类格式才会被跳过并计入 `failed`。
5. **UVR5 MDX-Net 显存**: MDX-Net 是 UVR5 里最吃显存的模型，长音频 + 大 batch 极易 OOM
   （`cudaErrorMemoryAllocation`）。**默认参数按 4 GB 小显存设计（逐窗 batch=1）**；大显存显卡可自行调大分段/批。
   仍 OOM 时把 MDX 段切到 CPU（`UVR5_MDX_DEVICE=cpu`）。详见 [FAQ · Q10](./docs/GUIDANCE.md#五常见问题faq)。
6. **Roformer 权重与配置配套**: Mel-Band / BS-Roformer 需 `.ckpt` 与其**配套 `.yaml`** 同名成对放入
   `uvr5_weights\`；缺配置时 loader 退回默认配置，会因结构不符报「missing params」而加载失败。见 [FAQ · Q11](./docs/GUIDANCE.md#五常见问题faq)。
7. **FunASR 无置信度**: FunASR/Paraformer 为非自回归结构，默认不输出逐词后验，校对页置信度**如实留空、不着色**
   （非错误）；需置信度高亮请用 Faster Whisper。见 [FAQ · Q8](./docs/GUIDANCE.md#五常见问题faq)。
8. **ONNX 系引擎的设备不由平台选择**: ONNX 的设备开关是运行时（Execution Provider）而非命令行参数，
   平台启动期的设备注入只覆盖 torch 引擎。本机对照三种走法：`onnxruntime` 的 DirectML 后端能在 Intel 卡上跑，
   但比 CPU 慢 1.8 到 5.7 倍（短序列的搬运与调度开销大于计算收益）；它的 OpenVINO 后端在依赖不全时
   **不报错、静默退回 CPU**，只有 `get_providers()` 能看出；OpenVINO 原生 API 才真正快（同一模型 33 ms 对 395 ms），
   但需要平台自带 ONNX 宿主并接管会话创建，不属于名片声明设备的范畴。

## FAQ
详情请查看[`GUIDANCE.md`](./docs/GUIDANCE.md)。

## 变更历史
README 不再内嵌逐版本 changelog。请查看 [`CHANGELOG.md`](./docs/CHANGELOG.md)。
