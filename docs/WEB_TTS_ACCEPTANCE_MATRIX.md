# Web TTS 接受能力验收矩阵

> 最后核对：2026-12-21
>
> 用途：以 `edge-tts` 为探针，验证平台对 Web TTS 这类无本地权重、以远端服务合成、可流式返回的引擎是否具备完整接受能力。
>
> 本矩阵只记录判据、证据来源和当前状态。待复验项不得写成通过，人工绕过项不得写成平台能力。

## 口径

- 真实上游：`rany2/edge-tts`。该仓库提供 CLI 与 Python API，是平台应接的来源。
- 非目标：`travisvn/openai-edge-tts` 一类把 Edge TTS 包装成 HTTP 端口的项目。它没有提供新的 TTS 能力，不进入本矩阵。
- 平台原则：所有引擎走同一个入口；平台核心不写具体引擎名；参数、能力、落点只由名片声明；适配器差异留在引擎目录。
- 状态标记：
  - `已具备[读码]`：链路在代码中存在，尚未在本轮实测。
  - `已具备[实测]`：判据已在本轮按真实链路执行，并留下可复核的读数。
  - `待实测`：判据明确，但本轮尚未执行。
  - `缺口`：当前流程不能原生完成，需要人工绕过或后续补齐。
  - `不适用[读码]`：代码明确不支持，且不应支持。

## 矩阵

| 编号 | 能力项 | 通过判据 | 证据来源 | 当前状态 |
|---|---|---|---|---|
| W1 | 真实上游来源 | 名片指向 `rany2/edge-tts`；`upstream.commit` 为空时写明原因；不把 HTTP wrapper 当上游 | `engines/edge-tts/manifest.json` 的 `registration.upstream` | 已具备[读码] |
| W2 | 统一入口 | 名片 `registration.environment.entry` 指向 `lib/engines/host.py`；`invocation.kind` 只取 `python` 或 `cli`；没有 `base_url` 专用管线 | `engines/edge-tts/manifest.json`、`lib/engines/hostProfile.js` | 已具备[读码] |
| W3 | Python 调用形态 | `invocation.python` 声明模块、类、方法、`bind.text`、`returns=generator`、`generator_item=tuple_sr_audio` | `engines/edge-tts/manifest.json`、`lib/engines/host.py` | 已具备[读码] |
| W4 | 上游适配层 | 引擎目录内存在薄适配器，把上游 Python API 的返回翻译成宿主认的采样率与音频帧；平台核心不含该翻译逻辑 | `engines/edge-tts/edge_tts_engine.py` | 已具备[读码] |
| W5 | 适配器可复现 | 向导能收纳适配器源码；源码随引擎目录保存，平台核心重建后名片指向的模块仍存在 | `tools/engine-wizard/core/adapterSource.js`、`/wizard/adapter-source`、向导第 1 步界面 | 已具备[实测] |
| W6 | 无本地权重 | `models.required: []` 且不声明 `environment.checkpoints`；第 3 步明确显示无需本地权重，而不是空清单或缺失告警 | `engines/edge-tts/manifest.json`、`/wizard/download-entries`、`/wizard/verify/checks` | 已具备[实测] |
| W7 | 第 1 步来源 | 向导能声明 PyPI-only、本地适配器、无仓库源码来源；git clone 不是唯一入口 | `tools/engine-wizard/core/pypiSource.js`、`/wizard/pypi-source`、向导第 1 步界面 | 已具备[实测] |
| W8 | 参数单一事实 | `speaker`、`rate`、`volume`、`pitch` 只写在 `invocation.python.parameters[]`；投影后进入 `param_schema`、`param_keys`、`payload_keys`；`lib/` 与 9886 前端没有这些参数名 | `lib/engines/contract.js`、`lib/engines/parameterDeclaration.js`、`lib/engines/profile/paramSchema.js` | 已具备[读码] |
| W9 | 引擎描述透出 | `/api/engines` 返回 `param_schema`、`streaming`、`input_modes`、`mapped_keys`、`language`、`pron` 等描述，前端据此决定控件是否出现 | `lib/routes/engines.js` 的 `describeEngine()` | 已具备[读码] |
| W10 | 9886 动态面板 | 合成页按 `param_schema` 渲染常用与高级参数，按 `choices`、`source`、`allow_custom`、`only_when` 决定控件行为；没有写死引擎参数名 | `web/src/lib/engines.js`、9886 真实界面 | 已具备[实测] |
| W11 | 请求参数透传 | `engine_params.<engine_id>` 进入 `synthesisService`，经 `assembleEnginePayload()` 按名片拼请求体；同名格子与平铺值采用同一口径 | `lib/services/synthesisService.js`、`lib/engines/payload.js` | 已具备[读码] |
| W12 | 透明请求 | 界面发出的最终请求体来自实际组装结果，Web TTS 的自定义参数能在请求体中出现 | 9886 实际网络请求、生成记录 | 已具备[实测] |
| W13 | broker 流式入口 | `/v1/audio/speech` 接受 `stream=true`；流式只支持引擎原生 `wav` 或 `ogg`；响应按块转发，不先合成完整文件 | `lib/routes/synthesis.js` | 已具备[读码] |
| W14 | 流式与参数共存 | 同一次 `/v1/audio/speech` 请求同时带 `engine_id`、`stream=true`、`engine_params.<engine_id>`，引擎收到的参数与 9886 一致 | `lib/routes/synthesis.js`、`lib/services/synthesisService.js`、参数差分请求 | 已具备[实测] |
| W15 | A 级真跑 | 第 5 步以 A 级真合成验收，生成可解析 WAV；结果写入 `acceptance`，不是只检查命令退出码 | `tools/engine-wizard/core/verify.js`、`lib/engines/acceptance.js`、`/wizard/verify/checks` | 已具备[实测] |
| W16 | A 级请求语义 | Web TTS 不要求参考音频；请求只包含平台文本与名片声明的调用参数；适配器不把云端调用伪装成本地推理 | `engines/edge-tts/manifest.json`、`lib/engines/verifyAudio.js`、A 级验收请求 | 已具备[实测] |
| W17 | 无引擎名泄漏 | `lib/`、`server.js`、`web/` 不出现具体引擎名或私有参数名；守卫测试能拦住回退 | `web/src/components/broker/noHardcodedEngine.node.test.js`、`web/src/components/generate/paramPanelFromManifest.node.test.js` | 已具备[读码] |
| W18 | 不引入 HTTP 专用形态 | 平台 `call.kind` 仍只有 `python` 与 `cli`；没有为 Web TTS 新增 `http` 形态或 `base_url` 专线 | `lib/engines/hostProfile.js`、`lib/engines/contract.js` | 不适用[读码] |
| W19 | 能力泛化边界 | 参数声明和 9886 控件层不绑定音频；结果取回层若接图片或 chat/completion，需要补输出类型，但不应改参数与控件抽象 | `lib/engines/profile/paramSchema.js`、`web/src/lib/engines.js`、`lib/engines/host.py` | 已具备[读码] |

## 第二步复验记录

- W6：`/wizard/download-entries?id=edge-tts` 返回 `entries: []`；`/wizard/verify/checks?id=edge-tts` 的权重项返回 `ready=true`、`no_local_weights=true`，提示为「该引擎不使用本地权重，无需检查。」
- W10：9886 真实界面切换到 Edge TTS 后，Common 区显示 `VOICE` 下拉，当前值为 `zh-CN-XiaoxiaoNeural`；Advanced 区显示 `Rate`、`Volume`、`Pitch` 三个输入框，默认值分别为 `+0%`、`+0%`、`+0Hz`。控件由名片参数声明生成，界面未写死这些参数名。
- W12：在 9886 修改 `Rate` 为 `+25%` 后执行合成，捕获到的 `/api/generate` 请求体同时包含 `engine_params.edge-tts.rate="+25%"` 与顶层 `rate="+25%"`。生成记录沿用同一请求体，可用于复现。
- W14：修复前，同一次 `/v1/audio/speech` 请求中的分格参数被静默丢弃。差分验证中，默认响应与分格 `rate="+40%"` 响应字节一致；顶层 `rate="+40%"` 与分格 `speaker="en-US-AriaNeural"` 则分别产生不同音频。修复后，顶层与分格两种写法产生相同响应：默认 187820 字节，`rate="+40%"` 134828 字节，`speaker="en-US-AriaNeural"` 102572 字节；响应头均为 `Transfer-Encoding: chunked` 与 `X-Streaming: true`。修复落在提交 `aac2eeb5`。
- W15：第 5 步 A 级真跑通过，生成 123308 字节 WAV，24000 Hz、单声道、16 位、2.568 秒，宿主与探针读到的 WAV 头一致；`acceptance.status=pass`。
- W16：A 级请求键为 `text`、`speaker`、`rate`、`volume`、`pitch`，权重摘要为空；没有参考音频，也没有把云端合成伪装成本地推理的字段。

## 第三步复验记录

- W7：向导第 1 步新增 `PyPI 依赖` 来源。填入 `package-name==1.2.3` 与目录名后，端点写入 `engines/<id>/requirements.txt`，第 1 步完成状态由 install-state 判为已完成；来源标记、依赖声明与目录名进入持久段。非法链接、`git+` 地址、本地路径、pip 选项与多行声明均被拒绝。真实界面完成一次准备后，文件内容与请求声明一致。修复落在提交 `c6d4d0de`。
- W5：PyPI 依赖与本地目录来源共用适配器文件收纳入口。选择 `.py` 文件后，端点写入 `engines/<id>/`，文件名进入持久段；已有不同源码不静默覆盖。真实界面收纳 `engine_adapter.py` 后，文件按原字节保存，包含原始换行。模块名与调用形态仍在第 4 步声明，平台核心不持有适配器翻译逻辑。修复落在提交 `de28fbd9`。
- 两项修复均补了纯函数测试、界面渲染测试与端点注册守卫；文案、注释、样式守卫共 40 条全绿。

## 当前结论

- 平台核心链路具备接受 Web TTS 的抽象能力：统一入口、名片参数、9886 动态面板、请求透传、broker 流式转发、A 级验收均已完成实测。
- W14 是本轮发现的真实缺口：`/v1/audio/speech` 裸音色路径过去只读配方中的参数格子，请求自身的 `engine_params` 被丢弃。该缺口已修复并补回归测试。
- 接入流程产品化缺口已补齐：第 1 步具备 PyPI-only 与本地适配器来源，适配器源码可由向导收纳并随引擎目录搬运。
- 适配器源码的模块名、类名与调用形态仍由第 4 步按名片契约声明。这是平台边界，不是人工绕过。

## 复验输入

复验使用同一组输入，便于逐项对照：

- 引擎：`edge-tts`
- 文本：短中文句子与短英文句子各一条
- 参数：`speaker`、`rate`、`volume`、`pitch` 各取一张名片声明的默认值
- API：`/v1/audio/speech`，`stream=true`，`response_format=wav`
- 判据：响应为分块传输，音频可解析为 WAV，请求体中的 Web TTS 自定义参数与 9886 所选值一致

## 不接受的替代路径

- 接 `travisvn/openai-edge-tts` 一类 HTTP wrapper，再让平台暴露 `http` 形态。
- 为 `edge-tts` 在 `lib/`、`server.js`、`web/` 中写死参数名或分支。
- 用 9886 前端流式代替 broker 层流式验收。
- 以“命令执行完成”或“测试通过”代替第 5 步 A 级真跑。
