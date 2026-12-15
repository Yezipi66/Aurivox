# Aurivox

> 最后核对：2026-12-16

Aurivox 是本地优先（local-first）、全平台兼容（Windows / Linux / macOS）、引擎无关的 TTS 基础平台：通过 `engines/<id>/manifest.json` 名片接入本地或远程 TTS 引擎，统一提供推理合成、试听/参考对比、音色资产、配方、逐字读音校对、五步引擎接入向导、可选 Flow 画布与 OpenAI 兼容 API。平台采用 AGPL-3.0 开源协议。

## 分层

- **平台层**：`server.js`、`lib/`、`web/`，负责资产、配方、合成调度、训练编排、开放接口与通用宿主。
- **引擎层**：`engines/<id>/`，存放各引擎源码/适配、本机运行环境与权重；环境与权重多为本机安装数据。
- **名片**：`engines/<id>/manifest.json`，含 `registration` / `invocation` / `acceptance` 三节，是引擎声明的唯一权威；平台只验不建，`lib/` 不写死具体引擎名。

## 平台能力

- 通用宿主 `lib/engines/host.py` 支持 `python` / `cli` 调用形态，以及 HTTP 自带服务 / stdio 零端口传输。
- 统一合成服务为 Generate、OpenAI 兼容 API 与 Flow 共用；前端控件按名片动态生成。

## 边界

- 训练线（人声提取、切片、ASR、微调等）当前只支持 GPT-SoVITS 引擎，其他引擎的训练/微调功能尚未实现（其他引擎目前只接入推理侧能力）；非 NVIDIA 设备上的训练路径尚未完整验证。
- 平台不限定操作系统或显卡厂商：Windows / Linux / macOS 均有启动、部署与路径支持，设备后端按本机硬件在 CUDA / XPU / ROCm / CPU 间自动选择（macOS 使用 CPU 构建 + MPS）；自动化测试在 Windows 与 Ubuntu 运行，macOS 与部分引擎组合尚未完成真机全量回归。
- 具体引擎可用性取决于本机环境与权重；平台不代装环境、不代下权重，第 5 步真跑才判出得了声。

## 文档入口

- 文档索引：[`README.md`](./README.md)
- 方向与现状：[`ENGINE_ONBOARDING_STATUS.md`](./ENGINE_ONBOARDING_STATUS.md)
- 接入契约：[`ENGINE_ONBOARDING_CONTRACT.md`](./ENGINE_ONBOARDING_CONTRACT.md)
- 接入流程：[`ENGINE_ADOPTION_FLOW.md`](./ENGINE_ADOPTION_FLOW.md)
- 接入进度：[`ONBOARDING_PLAN.md`](./ONBOARDING_PLAN.md)
- 语种与读音台账：[`LANGUAGE_FIELD_LEDGER.md`](./LANGUAGE_FIELD_LEDGER.md)
- 用户指南：[`GUIDANCE.md`](./GUIDANCE.md) · 项目自述：[`../README.md`](../README.md)
