# CI 接入与分层执行

> 供 reqsop-selftest 使用：把已有用例资产（`test-cases.md` / `cases.json` / `test/ui/*.spec.ts`）接入本地或 CI 的确定性命令入口，形成分层快速反馈；测试报告仍是人读事实源，机器报告供 CI 展示与门禁。

## 一、命令入口

```bash
# 0) 技能静态校验（修改 skill 后必跑；零依赖）
node skills/reqsop-selftest/scripts/validate-skill.mjs

# 0.5) 用例完整性校验（执行前/提交报告前必跑；需先经用户确认写入「用户确认记录」；自动联动校验同目录 test/cases.json）
node skills/reqsop-selftest/scripts/check-testcases.mjs --file <需求目录>/test-cases.md [--cases <需求目录>/test/cases.json]

# 0.6) 修改技能后同步到本机 IDE skills 目录（默认 ~/.codebuddy/skills/reqsop-selftest；--check 仅校验一致性）
node skills/reqsop-selftest/scripts/install-skill.mjs [--target <dir>] [--check] [--dry-run]

# 1) 接口测试执行（本地 8080 或指定非生产环境；默认拒绝非 dev/test/pre/localhost）
#    cases.json 顶层可带 setup 前置造数用例（先执行，失败则主用例标阻塞）与 cleanup 恢复用例（无论成败都执行）
#    不传 --evidence-dir 时默认输出到 <需求目录>/test/<runId>/（证据、api-summary.json、api-junit.xml 同目录）
node skills/reqsop-selftest/scripts/api-test-runner.mjs \
  --cases <需求目录>/test/cases.json \
  --evidence-dir <需求目录>/test/<runId> \
  --out <需求目录>/test/<runId>/api-summary.json \
  --junit <需求目录>/test/<runId>/api-junit.xml \
  --run-id "$RUN_ID"

# 2) 写操作用例（造数/改配置，含 setup/cleanup 中的 write:true）：必须先获用户确认，再显式允许
node skills/reqsop-selftest/scripts/api-test-runner.mjs \
  --cases <需求目录>/test/cases.json --allow-write --run-id "$RUN_ID" ...
#    细粒度授权：--allow-write-ids TC-013,CL-001（仅授权指定 ID，其余写用例仍退出码 3）
#    其它阶段选项：--no-setup / --no-cleanup / --cleanup-only（仅清理收尾）；--rerun-failed <上次 api-summary.json>（仅重跑失败/阻塞用例并自动补齐变量依赖）

# 3) 报告证据完整性校验（提交前必跑；失败不得提交报告）
node skills/reqsop-selftest/scripts/check-evidence.mjs \
  --report <需求目录>/test-report.md --expect-run-id "$RUN_ID"
#    多轮/多 runId 用逗号分隔或重复 --expect-run-id；历史轮证据的 runId 已在报告正文注明时视为合法

# 3.5) 可选：按 summary 回填报告统计/证据列并生成回归记录草稿
node skills/reqsop-selftest/scripts/report-backfill.mjs \
  --summary <需求目录>/test/<runId>/api-summary.json \
  --report <需求目录>/test-report.md --test-cases <需求目录>/test-cases.md \
  [--update-result] [--round N] [--snippet] [--dry-run]

# 4) UI 固化脚本（项目/环境具备 @playwright/test 时）
RUN_ID="$RUN_ID" \
SELFTEST_BASE_URL="https://live-dev.vzan.com" \
SELFTEST_ZB_ID="792271987" \
SELFTEST_STORAGE_STATE="/tmp/reqsop-selftest-state.json" \
npx playwright test <需求目录>/test/ui \
  --trace retain-on-failure --screenshot only-on-failure \
  --reporter=json,line \
  --output <需求目录>/test/ui-results
```

- 退出码约定：`api-test-runner.mjs`：`0` 全部通过（含 setup/cleanup）；`1` 存在用例失败/错误/阻塞或 setup/清理失败，以及参数错误（未知参数/缺少取值/非法取值，与 `check-testcases.mjs`/`check-evidence.mjs`/`report-backfill.mjs` 一致）；`2` 主机安全护栏拒绝；`3` 写操作未 `--allow-write` 授权拒绝（setup/cleanup 的 write:true 同样受控）。
- 输出：默认 `<证据目录>` 为 `test/<runId>/`，`--out` JSON（`<证据目录>/api-summary.json`，含 runId/结果/blocked/failureType/authRetries/baseline/setup/cleanup 与对应结果数组/options 阶段与写授权记录/证据相对路径）、`--junit` XML（`<证据目录>/api-junit.xml`，CI 展示，含 baseline/setup/blocked/cleanup 用例）、证据 `<证据目录>/<TC-id>-response.json`（H5 轮换账号时含 `account`）；`--priority` / `--tag` / `--only` / `--rerun-failed` 支持分层与回归筛选（只过滤主用例，并自动补齐依赖的 extract 变量提供用例；setup 与 cleanup 始终执行，除非显式 `--no-setup`/`--no-cleanup`/`--cleanup-only`）；`--zb-id <直播间ID>` 覆盖 config `selftest.zbId`（别名 `--zbId`）；`--auth-retries`（默认 3）与 `--auth-retry-delay`（默认 `2000,4000,8000`）控制 token 校验失败退避重试。

## 二、分层套件建议

| 层级 | 范围 | 触发时机 | 建议命令 |
|------|------|----------|----------|
| Tier0 Smoke | `P0` 主链路 + `tag: smoke` | 每次改动/PR | `api-test-runner.mjs ... --priority P0 --tag smoke --junit ...`；UI 用 `--grep @smoke` 或在用例 `tags` 中记录 |
| Tier1 Core | `P0` + `P1`、修复缺陷关联用例、UI 核心流程 | 合并到测试分支前 | `--priority P0,P1`；回归 `--only TC-001,TC-003`；UI 执行 `test/ui` 全量核心 spec |
| Tier2 Extended | `P2`、边界组合、Job/Kafka/导出等长链路 | 夜间/发版前 | 全量 `cases.json`；UI 扩展 spec；记录耗时与 flake |

## 三、证据与 artifact

- 任何层级的 CI 都应：**始终上传报告/证据目录**（至少失败时保留）；失败时保留失败截图、DOM、console/network 摘要、trace（若可生成）；保留期建议 7~14 天，日志/截图先脱敏。
- 证据文件必须与 `runId` 一致：`api-summary.json`、`api-junit.xml`、`<TC-id>-response.json`、UI 截图/结果目录共用同一 `RUN_ID`；runner 默认按 run 建独立目录 `test/<runId>/`（也可用 `--evidence-dir` 显式指定），不覆盖历史轮证据；不得把两次运行的证据拼接成一个结论。`check-evidence.mjs` 会拒绝不同证据文件内容完全相同（防状态误截/复制错图），并深度校验证据 `runId`（须属于 `--expect-run-id` 集合或已在报告正文注明历史轮）、`caseId` 与文件名一致、证据 `passed` 与报告结论一致。
- `storageState`、trace、含 Cookie 的 Playwright 输出只存测试环境临时目录，**不得提交文档仓库**；报告仅引用脱敏后的摘要或必要截图。

## 四、UI Playwright 接入规则

1. 先确认项目或执行环境是否有 Playwright（`npx playwright --version` / devDependencies 有 `@playwright/test`）；
2. 有：按 `references/templates/ui-test-script-template.md` 在 `<需求目录>/test/ui/` 固化关键 spec；登录态用 `storageState`（由 config/环境变量在运行时生成，不入库）或页面 `addCookies`；`--trace retain-on-failure` + `--screenshot only-on-failure`；将 JSON/JUnit 结果与截图证据回填 `test-report.md`；
3. 无：不强行安装；用 Playwright MCP 执行并保留点击路径/截图，同时在报告中注明「UI 未固化脚本，仅 MCP 执行」，待环境具备后再固化 spec；
4. Playwright MCP 用于 CI/自动化时必须隔离：使用独立 profile 或 `--isolated`，不要复用个人浏览器 profile；登录态通过 `--storage-state`/按 `references/env/auth-and-token.md` 注入，失败证据同 `runId` 绑定。

## 五、缺陷与 Flaky 门禁

- 采纳缺陷必须有回归用例与「修复前 FAIL（红）→ 修复后 PASS（绿）」证据；CI 回归用 `--only <ids>` 定向执行；
- 同一缺陷修复尝试超过 3 轮仍失败必须停下交人（失败摘要：症状、复现命令、预期/实际、已排除假设、轮次）；
- flake 用例按 `references/templates/flaky-ledger.template.json` 记录并隔离（owner/到期日），不得通过无限重跑变绿；CI 对 quarantined 用例只告警/不阻塞，但到期必须处理。
- 禁止为了门禁通过放宽/删除业务断言；仅定位器/超时修复可自动调整，预期/文案/业务语义变化必须人工确认。
