---
description: "缺陷诊断与定案（reqsop-diagnose 别名）：基于 TAPD 拉取需求 Bug，以 reqsop 文档为边界三分类定案，修复走 reqsop-apply，多轮循环"
argument-hint: "[可选：TAPD 需求链接 / 单个 Bug 链接 / 需求名；无参数时按当前分支匹配需求并读 README 的 TAPD ID 拉取]"
---

请立即调用 reqsop-diagnose skill，对匹配的需求执行缺陷诊断与定案（$ARGUMENTS 为 TAPD 链接或 Bug 链接时按链接处理；为空时按当前分支/用户输入定位需求目录，读 README 的 TAPD 需求 ID 拉取待解决与重新打开的 Bug；需求目录已有 bug.md 时自动进入续轮模式——先同步 TAPD、核对已复现，再增量拉取新报 Bug，已定案的不重新分析；排查要查日志：先用 OperateLog MCP 查操作日志，OperateLog 查不到再用 ywes MCP 查服务日志关键信息）：

$ARGUMENTS
