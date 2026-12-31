# reqsop-selftest references 索引

> 本目录按「环境 / 指南 / 模板」分类；文档内引用统一使用技能根目录相对路径（`references/...`），便于跨文件定位与静态校验。

## env/（环境、登录与 CI）

| 文件 | 用途 |
|------|------|
| `references/env/test-env.md` | 两种自测形态、本地 8080 启动、测试直播间 ID、`selftest` 配置项、页面入口与证据路径、前端子需求归属、config 解析与预检脚本 |
| `references/env/auth-and-token.md` | 被测端与项目、H5 测试账号、token 获取示例与解析、浏览器自动登录 Cookie、错误识别与凭据脱敏、dev 浏览器自动登录实战与常见踩坑 |
| `references/env/ci-integration.md` | 分层套件（Tier0/1/2）、CI 命令与退出码、JUnit/artifact、UI Playwright 接入与隔离规范 |

## guide/（用例设计、页面检查、证据核验）

| 文件 | 用途 |
|------|------|
| `references/guide/test-case-design.md` | 通用用例设计规范：预期来源独立化、设计顺序、用例字段/优先级、强断言规则、六维覆盖自检、数据状态矩阵、完整性门禁、用户确认门禁、数据七要素、`test-cases.md` 通用模板（按形态再读下方 1 份） |
| `references/guide/adversarial-review.md` | 用例互审/对抗审查清单：三联审问、按 bug 类型的必查项（枚举/金额/字段/最终态/导出/分页/样式/资格/多规格/存量数据）、Oracle 反例合同、独立子 Agent 评审、互审门禁 |
| `references/guide/diff-branch-matrix.md` | 改动分支×用例矩阵：从 git diff 提取接口/分支条件/枚举/字段/SQL/公共逻辑调用方/前端交互并映射 TC 的方法与校验规则 |
| `references/guide/bug-patterns.md` | 历史 bug 模式库（内置种子 BP-01~BP-15 + 使用规则）：运行时团队目录默认 `<docRepo.localPath>/qa/bug-patterns.md`（或 config `selftest.bugPatternsPath`），新缺陷模式追加团队库 BP-16+ |
| `references/guide/test-case-design-ui.md` | dev 浏览器 UI 形态补充：预检结果处理、UI 验收点/入口与点击路径、Toast/Vant testid/截图取证、UI 证据 JSON 与校验命令（`--mode ui`） |
| `references/guide/test-case-design-api.md` | 本地接口形态补充：改动接口清单（git diff 改动接口全覆盖）、接口覆盖维度、接口用例 JSON/api-test-runner 参数与写操作门禁（`--mode api`）、接口证据 |
| `references/guide/ui-test-checklist.md` | dev 浏览器页面通用检查清单、定位优先级、截图顺序与证据规范、UI 提效与易坑 |
| `references/guide/evidence-review.md` | runId 证据包规范、独立复核/审阅流程、失败分类与 flaky 处理 |

## templates/（报告、脚本与结构化模板）

| 文件 | 用途 |
|------|------|
| `references/templates/test-report-template.md` | 需求自测 `test-report.md` 模板（验收点覆盖/回归记录/数据恢复/用户补充） |
| `references/templates/smoke-test-template.md` | 无需求「冒烟巡检」结论模板 |
| `references/templates/api-test-cases.template.json` | `scripts/api-test-runner.mjs` 接口用例 JSON 模板（schema/tags/extract/write/setup/cleanup） |
| `references/templates/api-test-script-template.md` | 复杂/特殊接口测试脚本骨架、环境变量、脱敏与断言模板 |
| `references/templates/ui-test-script-template.md` | 关键 UI 用例固化 Playwright spec 模板与定位/自动等待规范 |
| `references/templates/ui-script-runner.template.md` | `scripts/ui-playwright-runner.mjs` 单脚本批量 UI 用例模板（一次脚本跑多条断言并生成 `ui-summary.json`） |
| `references/templates/ui-summary.template.json` | UI 汇总证据（`ui-summary.json`，一份替代逐条手写 TC 证据 JSON；`results[]` 含 id/passed/status/checks/network/screenshots） |
| `references/templates/flaky-ledger.template.json` | Flaky 台账模板（owner/quarantine/到期/恢复记录） |

## 其他目录

- `scripts/preflight-dev.mjs`：执行前环境预检（admin/H5 token 是否过期、dev 页面可达性、`playwrightRunner` 是否可用、本地 8080 端口；`--mode dev|api|both`，只输出状态不打印凭据；存在阻塞退出码 1；配置 `securityLiveTicket` 时动态生成 liveticket；缺失 playwright-core 时默认自动安装到 `~/.reqsop/playwright`，`--no-auto-install` 可禁用）。
- `scripts/liveticket.mjs`（配套 `scripts/lib/liveticket.mjs`）：按 vzan-live-service `LoginBapiServiceImpl#setLoginCookie` 规则生成当前可用 `liveticket`（`AES/ECB/PKCS5Padding(accountId+"/"+毫秒, securityLiveTicket)` Base64；`--json`/`--masked`/`--config`）；输出敏感凭据，仅用于浏览器 Cookie 注入或调试，禁止写入报告/证据。
- `scripts/api-test-runner.mjs`：接口测试通用执行器（参数严格校验+别名、token 预热与多级退避重试、expect 模板变量渲染、schema/字段断言、runId/脱敏证据、默认证据目录 `test/<runId>/`、setup 前置造数 + cleanup 恢复、write 门禁、主机护栏、JUnit）。
- `scripts/check-testcases.mjs`：`test-cases.md` 完整性校验（必备章节/AC↔TC 双向追踪/改动接口清单每个改动接口关联 TC/预期精确非占位/**强断言门禁**（弱断言、条件式自证、写用例缺最终态报 ERROR）/**需求权威来源（TAPD/原型）采集记录**（story/子需求/字段/附件/原型渲染截图与证据路径存在性）/**验收点权威来源列**/**预期来源核对（TAPD/原型第一来源）**/**数据状态矩阵**（缺失/阻塞/未验证报 ERROR，资格场景须正例+反例）/**改动分支×用例矩阵**（每个改动分支/条件/字段/SQL/调用方/前端交互映射 TC，改动接口须在矩阵出现）/**历史 bug 模式库适用性检查**（内置 BP-01~BP-15 + `--bug-patterns <file>` 团队库全部 BP 项逐项判定，适用关联 TC、不适用写原因）/**Oracle 反例检查**（P0 全覆盖、判定依据/后置条件/反例/能区分错误实现=是）/**独立评审记录**（用例评审+证据复核、降级须原因+用户确认）/**每个 AC 负面/边界用例**/**数据一致性覆盖**/UI 入口与点击/写用例恢复/写数据基线校验清理后校验/六维度覆盖自检/用户确认记录/`cases.json` 弱断言审计；参数严格校验）；支持 `--mode ui`（不要求改动接口清单）、`--fix`/`--scaffold`（旧版缺节自动补骨架）、`--strict`（关闭旧版 WARN 兼容）；`cases.json` 联动校验（TC 编号存在性、写标记一致性、模板变量 extract 依赖、method/path、jsonPath 金额字段/整体弱断言）。
- `scripts/check-evidence.mjs`：报告证据完整性校验（引用存在/非空/格式/重复哈希/runId/证据核验；深度校验 runner/单用例证据 runId（属于期望集合或已在报告正文注明历史轮）、caseId 与文件名一致、证据 passed 与报告结论一致；支持 `ui-summary.json` 的 results[]/旧 ui-evidence cases[] 逐条校验 id 存在性、重复与 passed；多 runId 逗号分隔；**`--forbid-blocked`**：报告仍有阻塞/未执行/未验证用例或当前轮 summary blocked/notExecuted>0 时报 ERROR，要求阻塞项清零）。
- `scripts/check-bug-coverage.mjs`：**缺陷回流与回归覆盖校验**（存在 `bug.md` 时强制）：解析 `### D-xxx` 清单，要求 `test-cases.md`「缺陷回归映射（bug.md → TC）」为每个 D-xxx 登记回归 TC、修复前证据（红）、修复后证据（绿）、强回归断言与状态；引用证据文件须存在非空、红绿不得同文件、已修复须红绿齐全、忽略须写原因；支持 `--fix` 自动补映射骨架、`--report` 提醒同步回归记录。
- `scripts/report-backfill.mjs`：按 api-summary.json / ui-summary.json 回填报告：概览统计（优先按回填后的报告结果表统计）、结果表证据/结果列（支持多证据与缺失行按 test-cases.md 自动追加）、回归记录（自动推断/指定轮次倒序插入或替换，已有更详细同轮记录保留）、test-cases 证据规划列、state.md（最后更新/阶段轮次/未关闭项测试结果）；新增 `--defects <defects.json>` 批量 upsert 缺陷块并按缺陷清单自动重算缺陷汇总表、`--task-spec <task.json> --tasks <tasks.md>` 幂等回写任务索引与子文件（保留已勾选）；`--update-result`/`--round`/`--skip-round-record`/`--force-round-record`/`--skip-state`/`--snippet`/`--dry-run`/`--json`。
- `scripts/ui-playwright-runner.mjs`（配套 `scripts/lib/playwright-detect.mjs`、`scripts/lib/xlsx-lite.mjs`）：`playwright-core` 单脚本 UI 执行器（一次执行多条用例并输出 `test/<runId>/ui-summary.json` 与截图；自动探测项目本地/全局/NODE_PATH/@playwright/cli 等依赖位置，找不到时自动 `npm install playwright-core` 到 `~/.reqsop/playwright`（仅 npm 包，不下载浏览器；`REQSOP_PLAYWRIGHT_DIR` 可改目录、`--no-auto-install`/`REQSOP_PLAYWRIGHT_AUTO_INSTALL=0` 禁用），`--project` 可指定优先目录；支持 `--cdp` 连接本机 Chrome / `--executable-path`；依赖不可用且自动安装失败退出码 3 → 降级 Playwright MCP）。ctx 提供 `auth.loginAdmin()/loginH5()/h5Accounts()`、`runCase()`（失败隔离 + 异常自动截图）、`waitForApi()/watchApi()`、`tableRows()/getText()/waitForText()`、**`downloadAndParse()`（下载并解析 xlsx/csv/json 导出内容）、`nextPage()`（翻页前后数据比对）、`getComputedStyle()/verifyStyle()`（样式/类名/可见性/disabled）、`pollUntil()`（异步最终态轮询）**。
- `scripts/validate-skill.mjs`：技能静态校验（frontmatter/行数/内部引用/JSON/脚本语法）。
- `scripts/install-skill.mjs`：安装/同步到本机 IDE skills 目录（默认 `~/.codebuddy/skills/reqsop-selftest`，`--target`/`--check`/`--dry-run`/`--json`；同步前自动跑 `validate-skill.mjs`）。
- `evals/evals.json`、`evals/README.md`、`evals/results.template.json`：触发/行为评测集、评测方法与基线结果模板。

## report-backfill 批量回写 JSON 结构

`--defects <defects.json>`（数组或 `{ "defects": [...] }`；字段可用英文键或中文标签，已存在缺陷按字段合并更新，不改未提供的字段）：

```json
[
  {
    "id": "T-002",
    "title": "批量退款弹窗订单号列为空白",
    "level": "🔴 阻断",
    "cases": "TC-040",
    "owner": "userlive 前端",
    "location": "BatchRefundDialog.vue",
    "steps": "...",
    "expected": "...",
    "actual": "...",
    "evidence": "test/<runId>/ui-summary.json（TC-040）",
    "impact": "...",
    "suggestion": "...",
    "status": "采纳（待修复）"
  }
]
```

状态关键字决定缺陷汇总表归类：含「已修复」→已修复；含「忽略」→忽略；含「待确认」→待确认；其余（如「采纳（待修复）」）→采纳（待修复）。级别关键字：阻断 / 严重 / 建议 / ⚠️环境待确认。

`--task-spec <task.json> --tasks <tasks.md>`（按 `group` 更新 tasks.md 索引行，按 `file` 更新/创建子文件；已存在的条目保留 `[x]` 勾选状态）：

```json
{
  "group": "4",
  "module": "售后投诉前端缺陷修复",
  "project": "userlive",
  "owner": "ouyiqiang",
  "effort": "1",
  "dependencies": "无",
  "status": "未开始",
  "file": "tasks/4-前端缺陷修复.md",
  "title": "售后投诉前端缺陷修复",
  "intro": "> 任务来自测试缺陷定案...",
  "section": "1. 售后投诉页面缺陷修复",
  "items": [
    { "id": "4.1.1", "tag": "【测试修复|T-002】", "text": "修复批量退款弹窗订单号列空白..." }
  ]
}
```
