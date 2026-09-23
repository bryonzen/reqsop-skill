---
description: "需求编码（reqsop-apply 别名）：按 tasks.md 逐项实现，含自动分支管理与规范解析"
argument-hint: "[可选：指定项目与任务序号，如 只做 项目A 的 3.1、3.2]"
---

请立即调用 reqsop-apply skill，按需求文档仓库中的 tasks.md 执行编码任务（$ARGUMENTS 为空时默认只执行自己负责的模块——按 config `branch.author` 匹配主索引负责人列，未匹配到时交互询问执行范围）：

$ARGUMENTS
