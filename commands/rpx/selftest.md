---
description: "开发自测-本地接口测试（reqsop-selftest 别名）：默认执行本地接口自测（固定 8080）；dev 环境模拟点击浏览器测试用 /rpx:selftest:dev"
argument-hint: "[可选：TAPD 链接/需求名、范围（如 回归 / 只跑 TC-003 / 接口+UI）；或给一个 URL 做只读冒烟巡检；浏览器测试请用 /rpx:selftest:dev]"
---

请立即调用 reqsop-selftest skill，对需求文档仓库中匹配的需求执行**本地接口自测**（默认仅执行接口形态：本地 8080 端口 + 接口断言，不启动浏览器；如需 dev 环境模拟点击浏览器测试请使用 `/rpx:selftest:dev`；仅当用户明确要求「接口+UI / 全量」时才同时执行浏览器形态。**首测先用 skill 的 `references/guide/test-case-design.md` 产出 `<需求目录>/test-cases.md`（验收点矩阵 `AC-xxx` + 用例清单 `TC-xxx`），再按用例清单执行；接口用例优先写成 JSON（模板 `references/templates/api-test-cases.template.json`，支持 schema/cleanup/tags）并用 `scripts/api-test-runner.mjs` 批量执行（自动读取 config、复用 token、严格断言、schema/契约校验、生成 runId/failureType、脱敏存证、默认拒绝非 dev/test/pre 主机、主用例后强制执行 cleanup、write:true 需显式 --allow-write、支持 --only/--priority/--tag/--junit 与 extract/{{runId}}）；提交报告前按 `references/guide/evidence-review.md` 做证据核验并记录 runId/核验结论；结果回填 `test-report.md` 并同步更新 README 文档索引。** $ARGUMENTS 为空时覆盖需求文档涉及的可执行接口验收点；已有该形态 test-report.md 时进入回归模式——按 `test-cases.md` 只回归已修复缺陷关联用例与受影响/增量范围；本地接口端口固定 8080，未启动时定位对应后端项目/@SpringBootApplication 启动类并提示用户或自动运行其 main 方法后再测；测试直播间 ID 默认 `selftest.zbId=792271987`，admin/H5 token 按 `selftest.auth` 获取（token/账号细则见 `references/env/auth-and-token.md`，环境/入口见 `references/env/test-env.md`）；涉及写操作前必须先向用户确认，测试后清理/恢复数据；开发自测通过后再走提交/合并与提测 rpx:qa-submit）。若 $ARGUMENTS 是 URL/页面且定位不到对应需求目录，则按 reqsop-selftest 的「冒烟巡检流程」执行只读界面检查并在对话内输出结论（不创建需求目录、不写文档仓库、不自动 commit/push；登录态/写操作/敏感信息红线同样适用）：

$ARGUMENTS
