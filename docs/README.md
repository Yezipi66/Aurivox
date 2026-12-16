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

## 开发规范

- [`ROOT_LAYOUT.md`](./ROOT_LAYOUT.md) — 根目录准入表（`lib/root_layout.node.test.js` 直接读取） — 核对日期见文内
- [`COPY_TONE_GUIDELINE.md`](./COPY_TONE_GUIDELINE.md) — 用户可见文案的语气与用词规范 — 核对日期见文内
- [`COMMENT_GUIDELINE.md`](./COMMENT_GUIDELINE.md) — 代码注释规范 — 核对日期见文内
- [`WIZARD_FIX_PLAN_DCABD.md`](./WIZARD_FIX_PLAN_DCABD.md) — 向导五步修复计划与注释判据（`tools/engine-wizard/test/styleguard.node.test.js` 直接读取） — 核对日期见文内

## 历史

- [`CHANGELOG.md`](./CHANGELOG.md) — 版本变更记录 — 最后核对见文内

## 维护约定

- 根目录活文档在开头标「最后核对」日期；改动相关代码时顺手核对，对不上就改；状态写「已完成 / 待实现」的在结项当天更新。
- `ROOT_LAYOUT.md` 与 `WIZARD_FIX_PLAN_DCABD.md` 是守卫测试的直接判据来源，不搬走、不归档。
