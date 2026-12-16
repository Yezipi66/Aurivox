# 引擎目录

每台引擎在本目录下占一个子目录，例如 `engines/<id>/`，并以 `engines/<id>/manifest.json` 名片声明身份、环境、调用方式与能力。

本目录不随仓库分发具体引擎的源码、运行环境与权重；这些内容属于本机安装数据，已由 `.gitignore` 排除。接入新引擎请使用引擎接入向导（`tools/engine-wizard/`），字段口径见 `docs/ENGINE_ONBOARDING_CONTRACT.md`。
