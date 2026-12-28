---
description: "需求设计-全量（reqsop-design 别名）：一次生成 design/tasks/前后端对接/README 五份文档到需求文档仓库；只生成 design.md 用 /rpx:design:pre，确认后生成派生文档用 /rpx:design:ok"
argument-hint: "[需求名称或描述；分阶段设计请用 /rpx:design:pre（只出 design.md）与 /rpx:design:ok（生成派生文档）]"
---

请立即调用 reqsop-design skill，处理以下设计任务（$ARGUMENTS 为空时承接当前对话中已有的探索结论）。

本次按**默认全量入口（`rpx:design`）**执行：一次生成/更新全部五份文档到需求文档仓库（`design.md` → `tasks.md` + `tasks/` → `apidoc-frontend.md` / `apidoc-backend.md` → `README.md`），不等待中间确认；新建走 Step 3a → Step 3a-2 连续完成，更新走 Step 3b 同时联动更新 `design.md` 与受影响的派生文档。

> 若只想先生成/更新 `design.md` 待确认，请改用 `/rpx:design:pre`；确认后再用 `/rpx:design:ok` 生成/刷新派生文档。

$ARGUMENTS
