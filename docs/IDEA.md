# Aurivox

> 最后核对：2026-12-16

Aurivox 是本地优先（local-first）、跨平台、引擎无关的 TTS 基础平台：通过 `engines/<id>/manifest.json` 名片接入本地或远程 TTS 引擎，统一提供推理合成、试听/参考对比、音色资产、配方、逐字读音校对、五步引擎接入向导、可选 Flow 画布与 OpenAI 兼容 API。

## 分层

- **平台层**：`server.js`、`lib/`、`web/`，负责资产、配方、合成调度、训练编排、开放接口与通用宿主。
- **引擎层**：`engines/<id>/`，存放各引擎源码/适配、本机运行环境与权重；环境与权重多为本机安装数据。
- **名片**：`engines/<id>/manifest.json`，含 `registration` / `invocation` / `acceptance` 三节，是引擎声明的唯一权威；平台只验不建，`lib/` 不写死具体引擎名。

## 平台能力

- 通用宿主 `lib/engines/host.py` 支持 `python` / `cli` 调用形态，以及 HTTP 自带服务 / stdio 零端口传输。
- 统一合成服务为 Generate、OpenAI 兼容 API 与 Flow 共用；前端控件按名片动态生成。

## 边界

- 训练线（人声提取、切片、ASR、微调等）当前仍绑定 GPT-SoVITS 与 NVIDIA CUDA，尚未通用化到其它引擎。
- 正式回归以 Windows + NVIDIA CUDA 为主；macOS / Linux 已有启动与路径分支，但尚未完整回归。
- 具体引擎可用性取决于本机环境与权重；平台不代装环境、不代下权重，第 5 步真跑才判出得了声。

## 文档入口

- 文档索引：[`README.md`](./README.md)
- 方向与现状：[`ENGINE_ONBOARDING_STATUS.md`](./ENGINE_ONBOARDING_STATUS.md)
- 接入契约：[`ENGINE_ONBOARDING_CONTRACT.md`](./ENGINE_ONBOARDING_CONTRACT.md)
- 接入流程：[`ENGINE_ADOPTION_FLOW.md`](./ENGINE_ADOPTION_FLOW.md)
- 接入进度：[`ONBOARDING_PLAN.md`](./ONBOARDING_PLAN.md)
- 语种与读音台账：[`LANGUAGE_FIELD_LEDGER.md`](./LANGUAGE_FIELD_LEDGER.md)
- 用户指南：[`GUIDANCE.md`](./GUIDANCE.md) · 项目自述：[`../README.md`](../README.md)
