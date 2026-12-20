# 引擎接入：方向与现状

> 最后核对：2026-12-20
>
> 分工：方向与当前现状（本文）· 已实现行为 [`ENGINE_ONBOARDING_CONTRACT.md`](./ENGINE_ONBOARDING_CONTRACT.md) · 流程 [`ENGINE_ADOPTION_FLOW.md`](./ENGINE_ADOPTION_FLOW.md)。

**一句话目标：加一台引擎 = 一个目录 + 一张名片，平台只验不建。** `engines/<id>/manifest.json` 是唯一权威，磁盘结构为 `registration` / `invocation` / `acceptance` 三节（现行 `contract_version` 为 4，兼容旧版 v3 等既有名片）。平台运行时不主动装环境、不下载权重；环境安装与模型下载由接入向导按用户操作执行。

## 七条方向与当前现状

1. **不改上游源码**
   - 现状：注册表目录即注册（扫 `engines/*/manifest.json`），平台代码不写死具体引擎名；通用宿主 `lib/engines/host.py` 同时支持 `python` 与 `cli` 两种调用形态，按名片反射/绑定或拼装命令行。`[读码]`
   - 现状：`[实测]` GPT-SoVITS 推理侧已切到通用宿主形态，入口为 `lib/engines/host.py`，适配器与配置留在 `engines/gpt-sovits/`；平台侧 `lib/inference/` 已删除，不再保留单台引擎的常驻 HTTP 服务。远程无 GPU Debian 上经向导第 5 步 A 级真跑通过，产出 4.06 秒 32kHz WAV，`acceptance.status` 为 `pass`。
   - 边界：上游需在引擎目录内提供可调用入口或适配器（如 `python` 形态的模块/类/方法、`cli` 入口）；平台不修改上游源码，也不为单台引擎在 `lib/` 写分支。

2. **源码 / 环境 / 权重分离**
   - 现状：一台引擎一个 `engines/<id>/` 目录；运行环境按名片约定落在引擎目录的 `.venv`（`registration.environment.python` 可声明，解释器由平台按当前操作系统推导）；权重落点由 `lib/engines/checkpoints.js` 的 `resolveWeightsLocation` 统一解析：下载记录（`engines/<id>/wizard.json`）> 名片遗留声明（`runtime.checkpoints`）> 约定兜底 `engines/<id>/checkpoints`，名片声明的 `models.checkpoints_env` 对应环境变量可优先覆盖。`[读码]`
   - 现状：平台根 `venv` 只按 `requirements-platform.txt` 安装工具链；原先的根环境完整冻结锁 `requirements-gpt-sovits.txt` 已退役，引擎与训练线依赖由接入向导第 2 步安装到各自 `.venv`。`[读码]`
   - 边界：引擎环境与权重多为本机安装数据，通常不进版本库；平台只验不建，缺权重时报告缺失并给出名片声明的取回命令；训练线 GPT-SoVITS 的权重不迁。

3. **配置草稿与校验**
   - 现状：名片 `parameters[]` 单一声明由 `lib/engines/parameterDeclaration.js` 派生多份视图；`tools/scaffold-params.cjs`、`lib/engines/reflect_params.py` 与向导 `tools/engine-wizard/core/paramsFromReflect.js` 从源码反射生成参数草稿；向导还会从上游 README、依赖清单与入口文件嗅探/预填下载条目、环境安装计划与名片字段；`tools/engine-wizard/core/validate.js` 与 `lib/engines/profile.js` 在保存前与解析期做结构与调用一致性校验。`[读码]`
   - 边界：反射只能给出参数名、签名、默认值等线索，`min` / `max` / 选项值 / 中英文标签等仍需人核对；草稿与校验通过不等于真机出声正确。

4. **人工确认语义绑定**
   - 现状：平台词到引擎方言的映射由名片 `maps` 声明，语义槽位由 `call.bind`（及多方法 `methods[].bind`）声明；语种落点与读音投递能力由名片 `language` / `pron` 声明，平台只按声明投递。`[读码]`
   - 现状：第 4 步由接入者核对并保存名片；解析/保存前校验会提示缺口，合成时平台已知的名片声明缺口以 `platform_warnings` 随 `/api/generate` 结果返回。`[读码]`
   - 边界：语义绑定是否正确最终由真实合成出声检验，平台不替作者猜测或补全字段；OpenAI 兼容口返回纯音频字节，警告响应头尚未接线。`[读码]`

5. **严格校验与真机合成**
   - 现状：`lib/engines/envCheck.js` 做浅层查盘与深层 import 校验；`lib/engines/verifyAudio.js` / `verify_audio.py` 做 B 级（宿主合法响应）与 A 级（真跑合成，WAV 可解析且有帧）校验；向导第 5 步分开显示安装、启动、权重、合成等结果，互不作为前置；A 级结论写入名片 `acceptance` 节，`freshness` 读取时按契约指纹现算。`[读码]`
   - 边界：A 级只判「非空且可解析的 WAV」，不判读音/语义是否正确；ASR 回读延后；具体引擎能否出声必须在第 5 步真跑才能判定，缺环境、权重或网络会在该步失败。

6. **前端按名片动态生成**
   - 现状：`GET /api/engines` 返回名片解析出的参数表、映射键、权重位、语种/读音能力、可选输入与音素输入声明；生成页、配方/Broker 面板与向导表单按这些声明动态生成内容与控件，平台前端不写死引擎名。`[读码]`
   - 边界：名片未声明的能力，界面不显示、请求不发送；新增引擎能力需先进入名片声明与平台通用链路，不靠前端特例。

7. **Workbench / API / Flow 共用一条调用**
   - 现状：`/api/generate` 与 `/v1/audio/speech` 共用 `lib/services/synthesisService.js`；Flow 的 `io.engine` 节点经 `lib/flowgraph/adapter.js` 调同一合成服务，强制 `engine_id` 与音色，只转发名片声明的参数。`[读码]`
   - 现状：引擎通道支持 HTTP 自带服务与 stdio 零端口传输；`lib/engines/stdioTransport.js` 支持 chunked 流式响应，宿主对 `returns = "generator"` 且名片声明流式的请求按块写 WAV，已接通 stdio 宿主流式输出与 `/v1/audio/speech` 的 OpenAI 兼容流式。`[读码]` / `[实测]`（见 `ONBOARDING_PLAN.md` A163 记录）
   - 边界：Flow 默认关闭，需 `FLOWGRAPH_ENABLED=1`；训练线不在这一调用模型内（当前只支持 GPT-SoVITS 引擎）。

## 已知边界

- 训练线（人声提取、切片、ASR、微调等）当前只支持 GPT-SoVITS 引擎，其他引擎的训练/微调功能尚未实现（目前只接入推理侧能力）；非 NVIDIA 设备上的训练路径尚未完整验证。
- 平台不将 Windows 或 NVIDIA CUDA 作为运行前提：Windows / Linux / macOS 均有启动、部署与路径分支，设备后端按本机硬件在 CUDA / XPU / ROCm / CPU 间自动选择（macOS 使用 CPU 构建 + MPS）。当前开发与校验环境为 Windows + Intel XPU / CPU（无 NVIDIA GPU），自动化测试在 Windows 与 Ubuntu 上运行；macOS 与部分引擎组合尚未完成真机全量回归。
- 具体引擎需要本机环境与权重；引擎环境/权重多为本机安装数据，不进版本库。
- 平台只验不建；第 5 步真跑才能判出得了声，A 级只检查非空可解析 WAV，不判读音内容。
- stdio 宿主流式与 OpenAI API 流式已接通；流式能力仍取决于具体引擎名片声明与底层支持。

## 文档分工

| 想知道 | 读哪 |
| --- | --- |
| 方向与当前现状（本文） | [`ENGINE_ONBOARDING_STATUS.md`](./ENGINE_ONBOARDING_STATUS.md) |
| 已实现行为与原因 | [`ENGINE_ONBOARDING_CONTRACT.md`](./ENGINE_ONBOARDING_CONTRACT.md) |
| 五步流程设计 | [`ENGINE_ADOPTION_FLOW.md`](./ENGINE_ADOPTION_FLOW.md) |
