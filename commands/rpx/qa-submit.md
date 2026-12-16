---
description: "提测（reqsop-qa-submit 别名）：按 17 行提测模板生成提测表格与邮件，默认写入阿里邮箱草稿箱，/rpx:qa-submit:send 才直接发送"
argument-hint: "[可选：TAPD 链接/需求名，或补充 人员/制品/测试地址；加 :send 直接发送]"
---

请立即调用 reqsop-qa-submit skill，为当前会话或指定 TAPD 需求生成 17 行提测表格与邮件（$ARGUMENTS 为空时按会话上下文或需求文档目录自动定位需求；默认把邮件写入阿里邮箱草稿箱，仅当用户明确要求发送或使用 `/rpx:qa-submit:send` 时才直接发送，发送前任何字段不确定必须先向用户确认）：

$ARGUMENTS
