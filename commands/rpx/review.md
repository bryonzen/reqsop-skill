---
description: "需求复查（reqsop-review 别名）：审查需求符合性、规范符合性与代码隐患，产出 review.md，支持采纳/忽略、定稿回写与跨会话续审"
argument-hint: "[可选：指定范围，如 全量 / 查组 2 / 只查 2.3.1；已有 review.md 时自动进入续审]"
---

请立即调用 reqsop-review skill，对需求文档仓库中匹配的需求执行复查（$ARGUMENTS 为空时默认只查自己负责的模块——按 config `branch.author` 匹配主索引负责人列，未匹配到时交互询问范围；需求目录已有 review.md 时进入续审模式——只验证已修复项与增量代码，已忽略问题不重提）：

$ARGUMENTS
