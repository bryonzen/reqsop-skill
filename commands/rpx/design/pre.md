---
description: "需求设计-阶段 A（reqsop-design 别名）：只生成/更新 design.md 待确认，不生成 tasks/前后端对接/README 等派生文档；确认设计后用 /rpx:design:ok 生成派生文档"
argument-hint: "[需求名称或描述；仅生成/更新 design.md 用本入口，确认后生成派生文档用 /rpx:design:ok，一次生成全部用 /rpx:design]"
---

请立即调用 reqsop-design skill，本次按**阶段 A（设计定稿，`/rpx:design:pre`）专用入口**执行设计任务（$ARGUMENTS 为空时承接当前对话中已有的探索结论）：

- **只生成/更新 `design.md` + `state.md`（+ `memory/`）**，只读 `references/design-template.md` 并按其章节生成；**不生成、不修改** `tasks.md`、`tasks/`、`apidoc-frontend.md`、`apidoc-backend.md`、`README.md`（即使目录下已存在派生文档也保持不动）。
- 新建走 skill 的 Step 3a，更新走 Step 3b 的阶段 A：只改 `design.md` 受影响章节（完整保留「用户补充」与「探索输入（归档）」）；仍按 Step 2 完成 PRD/原型（蓝本）→ 探索结论（参考）→ 多项目代码调研 → 规范文档解析（强制子步骤）→ 源分支确认 → 操作资格判定表等阶段 A 生成前自检。
- 阶段 A 自检：按 design-template「验收清单」中 design.md 自身条款逐项自检（跨文档三项留到阶段 B），达标后删除 design.md 的「14. 验收清单」章节；`state.md` 当前阶段写「设计定稿（待确认设计）」（更新写「设计更新（第 N 次，待确认）」），下一步写「等待用户确认 design.md 后运行 rpx:design:ok 生成派生文档」。
- 每次生成/修改后立即 commit + push 文档仓库；汇报 design.md 路径、已读规范文档清单（无则写「无规范文档」）、待确认项/遗留问题，请你 review；**必须等待你确认，不得自行生成派生文档或进入 `rpx:apply`**。
- 你确认设计后，提示运行 `/rpx:design:ok` 生成/刷新派生文档；若你此时还要继续调整设计，继续用 `/rpx:design:pre`（每次都只动 design.md）。

$ARGUMENTS
