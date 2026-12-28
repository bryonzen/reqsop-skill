---
description: "需求设计-阶段 B（reqsop-design 别名）：基于已确认的 design.md 生成/刷新派生文档（tasks.md + tasks/、apidoc-frontend.md、apidoc-backend.md、README.md）；不生成/不修改 design.md"
argument-hint: "[需求名称或描述；仅改 design.md 用 /rpx:design:pre，一次生成全部用 /rpx:design]"
---

请立即调用 reqsop-design skill，本次按**阶段 B（派生文档展开，`/rpx:design:ok`）专用入口**执行设计任务（$ARGUMENTS 为空时按当前对话或需求文档仓库中的需求目录定位）：

- **不修改 `design.md`**，只基于现有 `design.md` 生成或按受影响范围刷新派生文档：`tasks.md` + `tasks/<组号>-<模块名>.md`、`apidoc-frontend.md`、`apidoc-backend.md`、`README.md`（走 skill 的 Step 3a-2 / Step 3b 的阶段 B）。
- 若需求目录下不存在 `design.md`（或定位不到需求目录）：**停止并提示先运行 `/rpx:design:pre`（或 `/rpx:design`）**，不得自造 design.md，不得跳过 design.md 直接生成派生文档。
- 生成前先读 `design.md`「用户补充」（最高优先级约束）、接口/表/Kafka/Job 等受影响章节，以及 references 下 tasks / frontend-doc / backend-doc / readme 四个模板；按 skill 的 Step 3a-2 完成阶段 B 生成前自检（开发安排/负责人/分组/工时/依赖、模板已读、apidoc-backend 接口范围红线）。
- 生成后按四个派生模板末尾「验收清单」逐项自检，并补核 design-template 验收清单中的跨文档三项（tasks 分组、对接文档字段、README 上线清单与源分支最终值）；未达标先补齐，达标后删除各派生文档「验收清单」章节。
- 已有派生文档时按受影响范围局部更新（优先 Edit，不整体重写）：**已勾选任务 `- [x]` 不重置、三段式序号稳定（插入用点号扩展如 `2.1.1.1`）、模块组号稳定**；README 保留用户已有修改，`review.md`/`bug.md`/`merge.md` 索引不预留。
- 更新 `state.md`：当前阶段写「设计完成（待编码）」，任务进度按 `tasks.md` 主索引填入，文档指针补全 design.md / tasks.md / apidoc-* / README，下一步写 `rpx:apply`；commit + push 文档仓库（仅暂存当前需求目录）。
- 汇报五份文档位置（design.md、tasks.md + tasks/、apidoc-frontend.md、apidoc-backend.md、README.md）与自检结果；提示可继续 `rpx:apply`（指定组/序号）编码，若还需调整设计则先 `/rpx:design:pre` 再 `/rpx:design:ok`。

$ARGUMENTS
