---
description: "开发自测（reqsop-selftest 别名）：从需求文档生成测试用例，接口+Web UI 自动化执行，产出 test-report.md，失败项回写 tasks 走 rpx:apply 修复"
argument-hint: "[可选：指定范围，如 全量 / 只测接口 / 只测 UI / 回归 / 只跑 TC-003]"
---

请立即调用 reqsop-selftest skill，对需求文档仓库中匹配的需求执行开发自测（$ARGUMENTS 为空时覆盖需求文档涉及的全部可执行接口与页面验收点；已有 test-report.md 时进入回归模式——只回归已修复缺陷关联用例与受影响/增量范围；涉及写操作前必须先向用户确认，测试后清理/恢复数据；开发自测通过后再走提交/合并与提测 rpx:qa-submit）：

$ARGUMENTS
