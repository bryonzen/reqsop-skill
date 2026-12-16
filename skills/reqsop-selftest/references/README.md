# reqsop-selftest references 索引

> 本目录按「环境 / 指南 / 模板」分类；文档内引用统一使用技能根目录相对路径（`references/...`），便于跨文件定位与静态校验。

## env/（环境、登录与 CI）

| 文件 | 用途 |
|------|------|
| `references/env/test-env.md` | 两种自测形态、本地 8080 启动、测试直播间 ID、`selftest` 配置项、页面入口与证据路径、前端子需求归属 |
| `references/env/auth-and-token.md` | 被测端与项目、H5 测试账号、token 获取示例与解析、浏览器自动登录 Cookie、错误识别与凭据脱敏 |
| `references/env/ci-integration.md` | 分层套件（Tier0/1/2）、CI 命令与退出码、JUnit/artifact、UI Playwright 接入与隔离规范 |

## guide/（用例设计、页面检查、证据核验）

| 文件 | 用途 |
|------|------|
| `references/guide/test-case-design.md` | 验收点提取、用例设计、`test-cases.md` 模板、数据来龙去脉/造数、UI 点击路径、接口用例 JSON 说明 |
| `references/guide/ui-test-checklist.md` | dev 浏览器页面通用检查清单、定位优先级、截图顺序与证据规范 |
| `references/guide/evidence-review.md` | runId 证据包规范、独立复核/审阅流程、失败分类与 flaky 处理 |

## templates/（报告、脚本与结构化模板）

| 文件 | 用途 |
|------|------|
| `references/templates/test-report-template.md` | 需求自测 `test-report.md` 模板（验收点覆盖/回归记录/数据恢复/用户补充） |
| `references/templates/smoke-test-template.md` | 无需求「冒烟巡检」结论模板 |
| `references/templates/api-test-cases.template.json` | `scripts/api-test-runner.mjs` 接口用例 JSON 模板（schema/tags/extract/write/cleanup） |
| `references/templates/api-test-script-template.md` | 复杂/特殊接口测试脚本骨架、环境变量、脱敏与断言模板 |
| `references/templates/ui-test-script-template.md` | 关键 UI 用例固化 Playwright spec 模板与定位/自动等待规范 |
| `references/templates/ui-evidence.template.json` | UI 浏览器形态结构化证据汇总模板（`test/<runId>/ui-evidence.json`） |
| `references/templates/flaky-ledger.template.json` | Flaky 台账模板（owner/quarantine/到期/恢复记录） |

## 其他目录

- `scripts/api-test-runner.mjs`：接口测试通用执行器（token 复用、schema/字段断言、runId/脱敏证据、cleanup、write 门禁、主机护栏、JUnit）。
- `scripts/check-evidence.mjs`：报告证据完整性校验（引用存在/非空/格式/重复哈希/runId/证据核验）。
- `scripts/validate-skill.mjs`：技能静态校验（frontmatter/行数/内部引用/JSON/脚本语法）。
- `evals/evals.json`、`evals/README.md`、`evals/results.template.json`：触发/行为评测集、评测方法与基线结果模板。
