# 证据包与独立核验（Evidence Review）

> 供 reqsop-selftest 使用：确保测试结论可追溯、可复核，避免“同一模型既生成结论又自证通过”，也避免把未验证项混进通过或失败。

## 一、runId 与证据绑定

- 每次测试执行（接口 runner / 浏览器 / 混合）生成唯一 `runId`：
  - `scripts/api-test-runner.mjs` 默认自动生成并写入每条 `test/<runId>/<TC-id>-response.json` 与 `test/<runId>/api-summary.json`（可用 `--run-id` 指定；默认证据目录 `test/<runId>/`，`--evidence-dir` 可显式覆盖）；
  - 浏览器测试可在文件名或报告「回归记录」中记录 `runId`（如 `20261216-1148`），同一批次所有证据共用。
- 单条用例证据建议包含：
  - **标识**：`runId`、用例编号/名称、关联验收点、优先级、时间；
  - **接口**：请求摘要（方法/URL/脱敏参数）、HTTP 状态、业务 code/msg、关键响应字段、断言明细（含 schema/字段路径与期望/实际）、`failureType`（`assertion/auth/network/contract/runner`）；
  - **UI**：页面 URL/标题、关键截图（`test/TC-xxx.png`）、可见文本/表头/下拉选项摘要、关键接口网络请求状态与业务 code、控制台 error 摘要（区分第三方/业务）；优先将多条 UI 用例汇总为一个 `test/<runId>/ui-summary.json`（格式见 `references/templates/ui-summary.template.json`，`results[]` 含 `id/passed/status/checks/screenshots/evidence`），替代逐条手写 `TC-xxx-ui-evidence.json`；在报告证据列或执行说明中引用它即可被 `check-evidence.mjs` 逐条深度校验（文件在 `test/<runId>/` 目录内时若报告只引用该汇总文件，也按 `runId`/文件名校验）；
  - **结论与未验证项**：通过/失败/阻塞/未验证原因（缺什么数据、需什么授权）。

## 二、独立复核流程（写入报告前执行）

1. **证据对照验收点**：逐行核对 `test-cases.md` / `test-report.md` 验收点覆盖矩阵：每个 AC 是否有关联 TC；每个通过结论是否有证据路径；`阻塞/未验证` 是否单独列出原因与数据编号。
2. **抽查 P0 证据**：
   - 打开关键证据文件/截图，核对实际值 vs 预期值（不能只读 AI 写的总结）；
   - 通过用例同时检查**反向断言**（应删除列不存在、不展示字段不可见），防止只验证了一半；
   - 失败用例确认失败原因分类（断言失败 vs 鉴权/网络/契约/环境），不要把环境失败误报为业务缺陷。
3. **独立复跑与自动化检查**：对 P0 只读关键断言至少用另一种方式复跑/复核一次（如接口 `api-test-runner.mjs --only <ids>` 重跑一次、或独立 `browser_evaluate`/页面重新导航核对）。提交报告前运行：
   ```bash
   node <skill目录>/scripts/check-evidence.mjs --report <需求目录>/test-report.md --expect-run-id <runId>[,<runId>...] --forbid-blocked
   ```
   校验报告引用的 `test/...` 证据存在、非空、图片/JSON 格式有效、不同证据文件内容哈希不得完全相同（防止下拉/弹窗已关闭仍当展开截图或复制错图），且深度校验 runner 证据 JSON：`runId` 必须属于 `--expect-run-id` 集合或该 runId 已在报告正文中注明（合法历史轮证据），`caseId` 与文件名一致，证据 `passed` 与报告用例结果表「通过/失败/阻塞」结论一致（报告写通过但证据失败、报告写失败但证据通过均报 ERROR）；对 `ui-summary.json`（或旧 `ui-evidence.json` 的 `cases[]`）逐条校验 `id/caseId` 在报告结果表存在且 `passed` 与结果列一致（空数组、重复用例、缺失 `passed` 均报 ERROR）；`--forbid-blocked` 要求报告/当前轮 summary 的阻塞/未执行/未验证数量为 0，否则 ERROR（阻塞项必须清零或按用户确认移出范围）；多 runId 用逗号分隔传入（也可重复 `--expect-run-id`），未知参数/缺少取值直接报错退出码 1；任何 ERROR 必须修复后再提交报告。回归轮只重跑部分用例时，历史证据仍引用旧 runId，应确保对应历史 runId 已在报告回归记录中注明，或将其一并传入 `--expect-run-id`。存在 `bug.md` 时同时运行 `scripts/check-bug-coverage.mjs` 校验 D-xxx 回归映射与红绿证据。
4. **独立审阅（推荐；有子 Agent/第二模型时优先执行）**：让独立审阅者**只读取** `test-cases.md`、`test-report.md`、证据文件/截图与验收点，不读取原 Agent 的思路，按 rubric 判断「通过/失败/阻塞/未验证」是否与证据一致；记录 reviewer、结论与发现的异常。无独立环境时在报告注明「单 Agent 自检」。可复用提示词：
   > 你是独立测试审阅者。仅根据提供的 test-cases.md、test-report.md 与 test/ 下证据文件（不看对话历史），逐条核对 P0 验收点：① 通过项是否有对应证据且断言值匹配；② 反向断言（应删除列/不展示字段）是否真的核对；③ 阻塞/未验证项是否单独标注原因；④ 截图是否展示断言描述的状态（如下拉已展开）；⑤ 是否存在明显伪造/复制同一证据。输出：每条 TC 的复核结论（一致/不一致/证据不足）与理由，以及是否允许提交。
5. **记录核验结论**：在 `test-report.md` 测试概览或本轮回归记录写明：`证据核验：runId=...；已核对 P0 证据 X 条/截图 Y 张；check-evidence 结果；独立复核结论（或单 Agent 自检）；未验证项已单独标注`。

## 三、失败分类与 Flaky 处理

| failureType | 含义 | 处理 |
|-------------|------|------|
| `assertion` | 业务断言/数值/文案/页面断言失败 | 记缺陷，保存证据，按级别定案 |
| `contract` | schema/字段类型/分页包装/契约不一致 | 记缺陷或文档口径问题，请用户确认改哪边 |
| `auth` | 未登录/权限不足/token 失效/权限校验失败 | 检查登录态/账号权限，不判业务缺陷；补登录态后重跑 |
| `network` | 超时/连接拒绝/DNS 等 | 记环境阻塞/重试；不得标通过；初始化失败优先排查服务/网络 |
| `runner` | 用例 JSON/配置/脚本自身问题 | 修用例/脚本，不写入业务缺陷 |
| `selector`（UI） | 元素未找到/选择器失效 | 重新 snapshot/查 DOM 修定位器，不直接判业务失败 |
| `blocked`（数据/前端） | 缺测试数据未授权造数或前端子需求未上线 | 标阻塞/待前端上线，注明缺什么/子需求 ID |

- 重试只针对明确的瞬时环境/鉴权时钟问题（如 token `nbf` 偏差）；runner 内置按 `--auth-retries`（默认 3）与 `--auth-retry-delay`（默认 `2000,4000,8000` 毫秒）逐级退避，证据记录 `authRetries`，单次等待上限 20s；**不得为了变绿反复重跑**。回归时可用 `--rerun-failed <api-summary.json>` 定向重跑上次失败/阻塞用例（自动补齐依赖的 extract 变量提供用例），并用 `--cleanup-only` 收尾可能遗留的测试数据。
- 重试后通过的用例在证据/报告中注明 `flake`，不直接算稳定通过；同一用例跨轮反复 flake 应登记为测试稳定性问题。
- 清理（cleanup/teardown）失败必须记录且使整体退出码非 0；清理失败不得掩盖主用例原始失败结果。
