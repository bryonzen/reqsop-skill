# 接口形态测试设计（本地接口自测补充规范）

> 读取顺序：先读通用 `references/guide/test-case-design.md`（通用流程/字段/数据七要素/模板/确认门禁），**再读本文件**；不要读取 `references/guide/test-case-design-ui.md`。环境/端口启动见 `references/env/test-env.md`，Token/账号见 `references/env/auth-and-token.md`。

## 一、执行前预检（新增，先做）

写 `test-cases.md` 前可先运行检查（本地接口自测）：

```bash
node scripts/preflight-dev.mjs --mode api
```

- 检查 `http://127.0.0.1:<selftest.localApiPort>`（默认 8080）是否监听；未启动会给出启动提示（`@SpringBootApplication` + Windows `-Dfile.encoding=UTF-8`）。
- 若同时需要 dev 登录态，可用 `--mode both` 一并检查 admin/H5 token。

## 二、代码改动 → 改动接口清单（硬性）

- **必须看代码改动，不能只看需求文档**：用 `git diff --name-only <源分支>...HEAD`（并包含工作区未提交改动 `git diff --name-only`）列出改动文件；逐个定位改动的 Controller/接口（`@RequestMapping/@GetMapping/@PostMapping` 等）以及 DTO/VO/Service/公共组件/Mapper 波及的其它接口。
- 在 `test-cases.md`「改动接口清单」逐行登记每个改动接口：方法 + 路径、改动文件/位置（`:行号`）、改动性质（新增/修改/删除/受公共逻辑波及）、影响范围、关联用例；每个改动接口必须至少关联 1 条 `TC-xxx`；并按 `references/guide/diff-branch-matrix.md` 输出「改动分支×用例矩阵」（分支两侧/枚举值/字段/SQL/公共逻辑调用方 → TC），改动接口必须出现在矩阵中；同时按 `references/guide/bug-patterns.md` 逐项填写 BP-01~BP-15 适用性。
- **本次改动的任意接口都必须有测试用例覆盖**（新增接口测主流程+边界+异常；修改接口覆盖改动点+正向回归；删除接口验证不可用/返回预期错误；被共享 Service/DTO/公共方法影响的已有接口补回归用例）。
- 不得以「文档没写」「不是主流程」为由跳过；确实无法实测（依赖外部环境/无测试数据等）须列入「未覆盖/待确认项」写明原因并经用户确认。
- 本次确实没有任何接口改动（纯文档/纯样式）时，该章节写「无改动接口（原因：...）」。
- 若前端由独立子需求负责，前端页面路由/交互改动仍需在对应形态中补 UI 用例，不得漏测改动接口或页面。

## 三、接口用例覆盖维度

- **鉴权**：无 token、错误 token、缺 `Bearer ` 前缀、无权限角色、过期 token（验证错误码/文案）。
- **入参校验**：必填缺失、类型/长度/范围、边界值（min、max、min-1、max+1）、非法枚举、空值/null、特殊字符。
- **正常与契约**：HTTP 状态码、业务 `code`/`isok`/`msg`/`Msg`、新增/修改出参字段存在性与类型、默认值严格校验（文档要求 `0` 不得接受 `null`）、分页/列表包装结构（如 `PageVO{data,total}` 与文档是否一致）。
- **业务规则**：状态流转、过滤/排序/分页/统计口径、配置生效与缓存刷新、计算口径（金额/时间/有效期/比例）、Job/Kafka/上下游副作用。
- **异常与幂等**：重复提交、重复消费/Job 重复执行、并发、失败回滚、不存在资源、越权访问。
- **数据一致性**：接口返回与列表/统计/DB/缓存/流水是否一致（只读查询）；写操作后恢复并核对。
- **设计问题回归**：`review.md` 已采纳问题对应场景必须有用例防复发；非目标/已忽略问题不得当缺陷。
- **用例最小覆盖**：每个入参接口至少覆盖「正常 + 必填缺失 + 非法/越界 + 未登录/无权限 + 资源不存在（如适用）」；写接口必须含「成功 + 失败校验 + 重复/幂等 + 恢复」；列表/详情必须含空态与分页/筛选/排序边界（不涉及的在覆盖自检说明）。

## 四、接口用例 JSON（供 `scripts/api-test-runner.mjs`）

- 模板见 `references/templates/api-test-cases.template.json`；通常保存为 `<需求目录>/test/cases.json`（或临时路径）。
- 用例字段：`id`、`name`、`priority`（P0/P1/P2）、`tags`（如 `smoke`/`regression`）、`type`、`auth`、`account`、`method`、`path`、`query`、`headers`、`body`/`bodyType`、`expect`、`evidence`；H5 的 `account` 可填配置中账号名或 `encryptUserId`。
- 模板变量：`{{zbId}}`、`{{accountId}}`、`{{encryptUserId}}`、`{{h5PageUrl}}`、`{{runId}}` 以及前序用例 `extract` 保存的变量；`expect` 中的字符串/对象值支持模板变量渲染（整值 `{{var}}` 保留原始类型，如 `"equals": "{{createdId}}"` 按数字比较）。
- 运行：`node scripts/api-test-runner.mjs --cases test/cases.json --base-url http://127.0.0.1:8080 [--run-id <runId>] [--evidence-dir <目录>] [--out <summary.json>] [--junit <xml>]`；**不传 `--evidence-dir` 时默认输出到 `test/<runId>/`**（证据、summary `api-summary.json`、JUnit `api-junit.xml` 同目录），不覆盖历史轮证据；可按 `--only TC-001,TC-002`、`--priority P0,P1`、`--tag smoke`、`--zb-id <直播间ID>`（等价 `--zbId`）过滤/覆盖；未知参数/缺少取值/非法取值直接报错退出码 1。每次运行生成 `runId` 写入证据与 summary；失败按 `failureType` 分类（assertion/contract/auth/network/runner）；鉴权响应（`code=400` 验证失败等）先归 `auth` 而非 `contract`；token `nbf` 延迟按 `--auth-retries`（默认 3）与 `--auth-retry-delay`（默认 `2000,4000,8000` 毫秒）退避重试，证据记录 `authRetries`。
- **写操作门禁**：写操作用例必须声明 `"write": true`，runner 仅在显式 `--allow-write`（全部授权，或环境变量 `REQSOP_ALLOW_WRITE=1`）或 `--allow-write-ids <TC-id,CL-id>`（仅授权指定 ID，也可用 `REQSOP_ALLOW_WRITE_IDS`）时才执行，否则退出码 3；写前需先获用户确认并记录原状态/参数用于恢复。用例可通过 `extract: {"createdId":"dataObj.id"}` 把响应字段存入运行上下文供后续/cleanup 使用（如 `{{createdId}}`）。
- **基线断言（baseline）**：顶层可写 `"baseline": [只读用例...]`，最先执行（早于 setup），用于自动核对写操作前基线（原配置值/原余额/记录存在性）；baseline 用例不允许 `write:true`；任一 baseline 失败时 setup 与主用例不执行（主用例标阻塞、退出码 1，cleanup 也不执行），适用于共享配置/存量数据写前校验。
- **阶段控制与重跑**：`--no-setup` 跳过造数、`--no-cleanup` 跳过清理（谨慎，可能遗留数据）、`--cleanup-only` 仅执行 cleanup 用于手工收尾（与 `--no-cleanup` 互斥）；`--rerun-failed <api-summary.json>` 读取上次 summary 仅重跑其中失败/阻塞的主用例，并自动补齐其依赖的 extract 变量提供用例。
- **变量依赖裁剪**：使用 `--only`/`--priority`/`--tag`/`--rerun-failed` 过滤主用例时，runner 会扫描被选中用例引用的 `{{var}}`，自动加入提供该 extract 变量的前序用例（输出 `[DEP] ...`），避免变量未定义；找不到提供者时给出 WARN。
- **账号轮换**：H5 用例 `account` 可写 `"$auto"`（按 config `selftest.auth.h5.accounts` 顺序轮换）或 `["账号1","账号2"]`（按数组轮换），逐用例轮换账号（适用于查重/单账号频控场景），证据记录实际 `account` 名称。
- **造数（setup）与清理（cleanup）**：需要造数/写配置的用例，在 cases JSON 顶层添加 `"setup": [...]`（前置造数用例，id 建议 `S-001`，`write:true`）与 `"cleanup": [...]`（恢复用例，token 可复用、可用 setup/主用例 extract 变量）。执行顺序固定为 setup → 主用例 → cleanup；setup 任一失败时主用例全部标「阻塞」不执行（summary 记 `blocked`、退出码 1），cleanup 仍会执行以清理部分已造数据；cleanup 无论主用例成败都会执行，清理失败同样使退出码为 1 并写入 summary；setup/cleanup 结果记入 summary 的 `setupResults`/`cleanupResults` 与 JUnit；`--only/--priority/--tag` 只过滤主用例，不跳过 setup 与 cleanup。清理结果记入报告「测试数据与恢复」。
- **断言（`expect`）**：`httpStatus`、`jsonPath`、`schema`（JSON Schema 子集：`type`/`required`/`properties`/`items`/`enum`/`minimum`/`maximum`/`additionalProperties:false`）、`bodyContains`、`bodyNotContains`。**强断言门禁**：禁止仅用 `type`/`exists`/`notNull`/`gte: 0`/`minimum: 0` 或仅 `schema` 结构校验作为断言；`jsonPath` 必须包含 `equals`/`notEquals`/`gt`/`gte>0`/`in` 等精确值或明确正下界断言，金额/退款类字段（路径含 `Amount|Money|Refund|Pay`）禁止只做类型断言；弱断言由 `check-testcases.mjs` 联动 `cases.json` 报 ERROR。写操作用例必须断言最终态字段/落库（如 `status=4`、`refundStatus=2`、`orderRefundAmount=1`），不能只断言 `code=0` 或 `dataObj=true`；涉及列表/统计/详情/导出数据一致性时至少一条用例断言两端/多端一致。
- **安全护栏**：默认仅允许 `localhost/127.0.0.1` 及含 `dev/test/pre/uat/sit/staging/sandbox/qa/gray` 的主机，其它 host 拒绝执行；如为其它测试域名需显式 `--allow-host <host>`（额外允许）或 `--allow-non-test-host`（明确非生产），生产环境必须拒绝。
- **缺陷回归用例红→绿**：采纳缺陷对应的回归用例需在修复前实际执行并记录 FAIL（红）证据（断言/响应/截图），修复后记录 PASS（绿）；禁止在未验证失败前直接标通过或放宽断言。
- runner 自动读取 config（`--config`、`REQSOP_CONFIG`、向上 `.reqsop/reqsop-config.yaml`、`~/.reqsop/reqsop-config.yaml`），按需获取并复用 token、处理 `Authorization: Bearer` 与 `nbf` 延迟、脱敏证据后写入 `<证据目录>/<id>-response.json`；JUnit XML 供 CI 展示；分层/CI/UI Playwright 接入见 `references/env/ci-integration.md`；证据核验与独立复核见 `references/guide/evidence-review.md`；flaky 台账见 `references/templates/flaky-ledger.template.json`。

## 五、接口形态校验与证据

- 执行前与提交报告前运行：
  ```bash
  node scripts/check-testcases.mjs --file <需求目录>/test-cases.md --mode api
  node scripts/check-evidence.mjs --report <需求目录>/test-report.md --expect-run-id <runId>[,<runId>...] --forbid-blocked
  node scripts/check-bug-coverage.mjs --bug <需求目录>/bug.md --test-cases <需求目录>/test-cases.md --report <需求目录>/test-report.md  # 存在 bug.md 时强制
  ```
  第一个校验完整性、AC↔TC 追踪、改动接口清单全覆盖、**需求权威来源（TAPD/原型）采集记录、验收点权威来源、预期来源核对（TAPD/原型第一来源）、强断言、Oracle 反例检查、独立评审记录、负面/数据一致性覆盖、数据状态矩阵（阻塞/缺失项 ERROR）**、造数与恢复计划、覆盖自检、用户确认记录，并自动联动校验同目录 `test/cases.json`（用例编号存在、写用例 `write:true`、模板变量、method/path、弱断言）；第二个校验报告引用证据存在/非空/格式/重复哈希/`runId`/`caseId` 与结论一致，`--forbid-blocked` 要求阻塞/未执行清零；第三个校验 bug.md 的 D-xxx 是否都有回归 TC 与红绿证据。
- 可用 `node scripts/report-backfill.mjs --summary <api-summary.json> --report <test-report.md> --test-cases <test-cases.md> [--update-result] [--snippet]` 按 summary 自动回填概览统计与证据列（不覆盖历史轮记录与「用户补充」）。
- 证据放 `test/<runId>/`；报告/证据/日志中 token/账号/手机号等敏感信息脱敏（如 `Bearer eyJ***`、`138****5678`）。
