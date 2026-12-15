# Aurivox 文档索引

> 最后核对：2026-12-16

Aurivox 是本地优先（local-first）、跨平台、引擎无关的 TTS 基础平台：以 `engines/<id>/manifest.json` 名片接入本地/远程引擎，统一提供推理合成、试听/参考对比、音色资产、配方、逐字读音校对、五步引擎接入向导与 OpenAI 兼容 API。本目录是项目文档索引。

## 用户与自述

- [`../README.md`](../README.md) — 项目自述：定位、能力、部署、开发与 API — 最后核对：2026-12-16
- [`GUIDANCE.md`](./GUIDANCE.md) — 最终用户指南：环境要求、部署、启停与常见问题 — 最后核对：2026-12-16
- [`IDEA.md`](./IDEA.md) — 项目定位、分层与文档入口 — 最后核对：2026-12-16

## 引擎接入

- [`ENGINE_ONBOARDING_STATUS.md`](./ENGINE_ONBOARDING_STATUS.md) — 引擎接入方向（七条目标）与当前现状、已知边界 — 最后核对：2026-12-16
- [`ENGINE_ADOPTION_FLOW.md`](./ENGINE_ADOPTION_FLOW.md) — 五步接入流程设计（克隆、环境、模型、名片、校验），不记进度 — 核对日期见文内
- [`ENGINE_ONBOARDING_CONTRACT.md`](./ENGINE_ONBOARDING_CONTRACT.md) — 引擎接入契约：已实现行为说明书与字段口径 — 核对日期见文内

## 内部记录

- [`ONBOARDING_PLAN.md`](./ONBOARDING_PLAN.md) — 引擎接入进度台账（进度的唯一真相、下一刀） — 最后核对：2026-11-30（台账自身）
- [`LANGUAGE_FIELD_LEDGER.md`](./LANGUAGE_FIELD_LEDGER.md) — `language` 字段、语种落点与读音投递台账 — 最后核对：未标注（文内最新记录 2026-12-14）
- [`ROOT_LAYOUT.md`](./ROOT_LAYOUT.md) — 根目录准入表（`lib/root_layout.node.test.js` 直接读取） — 核对日期见文内
- [`COPY_TONE_GUIDELINE.md`](./COPY_TONE_GUIDELINE.md) — 用户可见文案的语气与用词规范 — 核对日期见文内
- [`COMMENT_GUIDELINE.md`](./COMMENT_GUIDELINE.md) — 代码注释规范 — 核对日期见文内
- [`WIZARD_FIX_PLAN_DCABD.md`](./WIZARD_FIX_PLAN_DCABD.md) — 向导五步修复计划与注释判据（`tools/engine-wizard/test/styleguard.node.test.js` 直接读取） — 核对日期见文内

其它 Flow 与工作流契约等文档（`WORKFLOW_*.md`、`FLOW-*.md`、`ARTIFACT_AND_RUN_CONTRACT.md`、`NODE_AND_GATE_CONTRACT.md`、`TASK-1-WORKFLOW-CONTRACT.md`、`HEALTH-BASELINE-*.md` 等）仍在 `docs/` 与 `docs/archive/`，不在此逐条展开；已退役文档统一在 `archive/`。

## 历史与归档

- [`CHANGELOG.md`](./CHANGELOG.md) — 版本变更记录（历史归档） — 最后核对见文内
- [`archive/`](./archive/) — 已退役或被取代的历史文档归档（仅供追溯，不作为执行依据）

## 维护约定

- 根目录活文档在开头标「最后核对」日期；改动相关代码时顺手核对，对不上就改；状态写「已完成 / 待实现」的在结项当天更新。
- 过期或被取代的设计文档移入 `archive/`；执行清单类文档做完删除；归档只供追溯，不作执行依据。
- `ROOT_LAYOUT.md` 与 `WIZARD_FIX_PLAN_DCABD.md` 是守卫测试的直接判据来源，不搬走、不归档。
