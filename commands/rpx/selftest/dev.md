---
description: "开发自测-dev浏览器测试（reqsop-selftest 别名）：仅执行 dev 环境模拟点击浏览器自测（Playwright MCP / agent-browser 等），不跑本地 8080 接口自测；产出/更新 test-report.md，写操作前先确认"
argument-hint: "[可选：TAPD 链接/需求名、范围（如只跑 TC-xxx / 回归）；或给一个 dev 页面 URL 做只读冒烟巡检]"
---

请立即调用 reqsop-selftest skill，本次按「dev 环境模拟点击浏览器自测」专用入口执行（`/rpx:selftest` 负责本地接口自测；参数 $ARGUMENTS；为空时按当前需求或需求文档仓库中匹配的需求执行）：

- 只执行 **dev 环境浏览器模拟点击** 形态：跳过本地 8080 接口自测（不检查/启动本地后端、不跑 curl/HTTP 接口脚本）；仅生成并执行 UI 类型用例或页面交互验收点，接口类验收点在报告中标注「本次仅浏览器形态，未执行（由 /rpx:selftest 本地接口自测覆盖）」。
- 首测先用 skill 的 `references/guide/test-case-design.md` 产出/更新 `<需求目录>/test-cases.md`（验收点矩阵 + UI 用例清单，含测试数据来龙去脉七要素：来源/现状/造数前基线/造数方法/造数后校验/恢复清理/清理后校验、页面入口 URL/路由与具体点击路径/元素定位、覆盖自检六维度、用户确认记录），**必须用 `AskUserQuestion` 向用户确认用例范围/关键预期/造数计划/写操作授权并运行 `scripts/check-testcases.mjs --file <需求目录>/test-cases.md` 无 ERROR 后**，再按 `references/guide/ui-test-checklist.md` 逐项执行（定位优先 role/label/文本/testid，避免固定 sleep 与常规 evaluate 点击；关键用例按 `references/templates/ui-test-script-template.md` 固化 Playwright spec——环境具备 Playwright 时优先执行固化脚本并合并 JSON/JUnit 结果，无则用 MCP 执行并注明「未固化脚本」；每批记录 runId/证据）；结果回填 `test-report.md` 的验收点覆盖与用例结果，提交前按 `references/guide/evidence-review.md` 做证据核验并运行 `scripts/check-testcases.mjs` 与 `scripts/check-evidence.mjs`。
- 首测/回归规则、用例编号、test-report.md 更新、README 索引与 commit/push 沿用 reqsop-selftest 约定；用户要求「复测/重跑/再跑一下」时，即使缺陷待确认/未修复也按 `test-cases.md` 复测并插入新一轮回归记录（测试概览更新为最新轮次）；若历史报告缺少 `test-cases.md` 先按原 TC 编号补建，不重新编号；若 $ARGUMENTS 是 URL/页面且定位不到需求目录，则走「冒烟巡检流程」仅做只读浏览器检查，不写文档仓库。
- 浏览器工具按 config `selftest.browserTool` 与 skill 的故障排查顺序（Playwright MCP → agent-browser / IDE 内置浏览器）；**打开 dev 页面后先按 config `selftest.auth.admin` 自动注入登录 Cookie 实现自动登录**：推荐配置（`accountId` 为原始 UUID + `securityLiveTicket`）先用 `node scripts/liveticket.mjs --json` 取当前 `liveticket`（动态生成，48h 内有效），注入 `document.cookie = 'liveticket=' + liveticket + ';path=/;'` 与 `document.cookie = 'UserCookieNew=' + accountId + ';path=/;'`（UserCookieNew 与原始 accountId 同值，无需额外配置 userCookieNew）；兼容旧配置（无 `securityLiveTicket`）时 `liveticket` 取静态 `accountId` 快照（48h 过期，过期走预检提示/用户确认）；注入后刷新或重新打开目标页面；停在 `#/login` 时需重新导航到目标 URL；目标域名不同则在该域名页面重复注入。Cookie/`liveticket.mjs` 输出只注入浏览器，禁止写入报告/证据/命令输出；自动登录失败时再请用户在浏览器窗口手动登录，不得伪造登录态；写操作前必须用 AskUserQuestion 确认（含已确认范围外的造数/写操作），测试后清理/恢复数据并做清理后校验，记录遗留。
- 页面入口与证据：管理台用 `selftest.webBaseUrl` + `adminEntry`；H5 用 `selftest.h5BaseUrl`，具体路径从需求文档/前端项目路由补齐（注意 history 路由 base，如 `/live/m/...` 与 `zbid` 查询参数）。浏览器截图/导出文件先保存到当前工作区允许路径（如 `.playwright-mcp/`），再用 Bash 复制到 `<需求目录>/test/`，报告用 `test/...` 相对路径引用（不要把工作区外的文档仓库绝对路径直接传给 Playwright MCP）。
- 前端范围识别：按 README「发版项目」/design「涉及项目」确认前端是否由独立子需求负责且未上线；若前端不在本次发版范围或尚未部署，相关 UI 缺口标「阻塞/待前端上线」并在缺陷/报告注明前端子需求 ID 与归属，不当作本次后端代码缺陷。
- 测试数据与断言：页面关键接口用 `browser_network_request` 核对业务 code/data，不能只看 HTTP 200/页面文案；snapshot 过大可用 `browser_evaluate` 提取可见文本/表头/下拉选项断言；console error 先区分业务错误与第三方 SDK/资源错误。列表/条目断言依赖数据但测试账号无数据时，优先换有数据账号或经写操作授权造数，否则相关断言单独标「阻塞/未执行」。
- 收尾：按默认约定写入/更新 `test-report.md`、README 索引并推送；文档仓库只暂存当前需求目录，必要时 `git pull --rebase --autostash origin <baseBranch>`；同时按 skill「需求记忆」写入当天 `memory/YYYY-MM-DD-<author>.md` 并提交推送，不得遗漏。
- 测试直播间 ID 默认 `selftest.zbId=792271987`，页面入口与配置见 `references/env/test-env.md`，登录/Cookie 见 `references/env/auth-and-token.md`；敏感信息脱敏，禁止把凭据写入报告/证据（模板/仓库中 Cookie 只写占位符，真实值仅存本地配置）。

$ARGUMENTS
