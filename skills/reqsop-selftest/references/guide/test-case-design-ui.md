# UI 形态测试设计（dev 浏览器自测补充规范）

> 读取顺序：先读通用 `references/guide/test-case-design.md`（通用流程/字段/数据七要素/模板/确认门禁），**再读本文件**；不要读取 `references/guide/test-case-design-api.md` 与接口 JSON 说明。页面执行细则见 `references/guide/ui-test-checklist.md`，登录/易坑见 `references/env/auth-and-token.md` §八。

## 一、执行前预检（新增，先做）

写 `test-cases.md` 之前先运行预检，避免写完管理台用例才发现 token 过期/页面不可达：

```bash
node scripts/preflight-dev.mjs --mode dev
```

- 输出 `[OK]/[WARN]/[BLOCKED]` 状态（不打印 token）；有 `BLOCKED` 时先按提示处理：
  - `adminToken: ...凭证已过期` → 优先检查是否已配置 `selftest.auth.admin.accountId`（原始 UUID）+ `securityLiveTicket`（dev 密钥）以动态生成 liveticket；未配置时旧版静态 liveticket 快照 48h 过期，用 `AskUserQuestion` 请用户更新本地配置（推荐动态密钥方式）或确认「本轮跳过管理台」；**不要反复注入/重试旧 Cookie**。
  - `h5Token` 失败 → 向用户确认 H5 测试账号 `encryptUserId`。
  - 页面不可达/入口 404 → 向用户确认部署状态或用 `--admin-url`/`--h5-url` 指定具体页面。
  - `playwrightRunner` 为 `[OK]` 时优先用单脚本 runner 执行（缺失 playwright-core 会自动安装到 `~/.reqsop/playwright`）；`[WARN]` 表示自动安装失败/已禁用，将降级 Playwright MCP（可手动 `npm i -g playwright-core` 或设 NODE_PATH/--project）。
- 若用户选择跳过管理台，管理台相关 UI 用例统一标「阻塞/未执行（原因）」，仅执行 H5 用例；不需要为管理台页面写大量无法执行的断言后再返工。
- 预检结果（`[OK]/[BLOCKED]` 摘要）写入 `test-cases.md` 前置条件/确认记录或 `test-report.md` 测试环境说明。

## 二、UI 验收点与用例覆盖维度

除通用六维度外，页面验收点需覆盖：

- **入口与权限**：页面 URL/路由可达、标题、登录拦截/跳转、无权限提示、账号角色差异。
- **展示**：加载态/空态/错误态、标题文案、表格列头与顺序、字段格式（时间/金额/枚举/空值）、新增列展示、应删除列移除、不展示字段不可见。
- **筛选与列表**：下拉选项枚举完整、查询/重置、分页、排序、总数、空数据表现、筛选联动统计/指标。
- **交互**：弹窗/抽屉打开与关闭（取消不落库）、选项切换、数量/单位联动、min/max 限制/校验文案、保存后回显、刷新后持久化、禁用/启用态（如不可勾选行、按钮禁用条件）。
- **接口与错误**：关键接口业务 `code`/`dataObj` 核对（`browser_network_request`），不能只看 HTTP 200/页面文案；console error 先区分第三方 SDK/资源与业务错误。
- **数据前置**：列表/详情依赖测试数据时先确认测试账号有数据；无数据时换有数据账号或经授权造数，否则相关断言单独标「阻塞/未执行」并写缺什么。
- **前端归属**：前端由独立子需求负责且未上线时，UI 缺口标「阻塞/待前端上线」并注明子需求 ID，不当作本次后端缺陷。
- **混合结果拆分**：主断言失败且依赖数据的子断言无法验证时，在验收点矩阵/覆盖表中分别标「失败」与「阻塞/未验证」，不得混成一条。

## 三、页面入口与点击路径（硬性）

- 每条 UI 用例必须写清**页面入口**（完整 URL/路由，含 `zbId`/`zbid` 等 query；管理台给 hash 路由，H5 给域名 + history route）；`test-cases.md` 另有「UI 页面入口与点击路径」表。
- 每条步骤写到**可定位的点击目标**：菜单/Tab 路径、按钮文案、输入框 placeholder/标签、弹窗标题、下拉选项文案；必要时附稳定 selector（testid、`.el-dialog` 等），定位优先 role/label/文本/testid，避免长链 CSS/nth-child。
- 示例步骤：`打开管理台 https://live-dev.vzan.com/admin/index.html?zbid=792271987#/Asset/AfterSalesComplaint → 勾选列表 id=410 行 → 点击「批量退款」（[data-testid="complaint-batch-refund-btn"]） → 读取弹窗标题与回复区按钮状态`。
- 未登录按 `references/env/auth-and-token.md` 注入 Cookie/H5 `zbvz_userid`；无法自动登录时写清需用户手动登录，不得伪造登录态。
- 关键交互建议一次 `browser_evaluate` 批量读多个 DOM 值（文本/属性/按钮 disabled），减少逐项 snapshot/截图轮次；验证性 Toast 用 `.van-toast` DOM 文本断言并写入证据 JSON。
- 关键状态截图保存到工作区 `.playwright-mcp/`，再统一复制到 `<需求目录>/test/<runId>/`；报告中用相对路径引用。
- **强断言补充（强制）**：导出用例必须下载并解析导出文件校验内容（`ctx.downloadAndParse` / Playwright download），不能只断言「数据导出中」提示；分页用例必须翻页并核对前后数据变化（`ctx.nextPage` / 点击分页后断言行内容/总数变化），不能只断言分页器存在；标签/按钮/动作用例必须核对按钮/链接存在可点、disabled、弹窗关闭、标签颜色/类名（`ctx.verifyStyle` / computed style），不能只看 DOM 文本；异步/提交类写用例必须使用最终态轮询（`ctx.pollUntil` 或循环查询接口/DB）断言业务终态与落库，不只断言 toast。
- **互审与输入来源**：UI 预期/页面字段/文案/交互必须来自 TAPD/原型（含原型渲染截图）并用真实页面抓包/权威规则交叉核对，design/apidoc 仅补执行细节；按 `references/guide/diff-branch-matrix.md` 登记前端条件渲染/事件/权限/路由/字段绑定/样式类改动并映射 TC，按 `references/guide/bug-patterns.md` 逐项完成 BP-01~BP-15 适用性检查；按 `references/guide/adversarial-review.md` 对每条 P0 UI 用例做 Oracle 反例检查、配合独立子 Agent 用例评审，检查错误字段绑定、空/零值、错误枚举、弹窗/分页/样式/按钮动作/异步最终态是否会被漏掉；命中缺陷类型必须补充用例或断言。

## 四、UI 证据规划与校验命令

- 证据规划写到 `test/<runId>/TC-xxx-*.png|json`；多条 UI 用例优先只在 `test/<runId>/ui-summary.json` 汇总（`results[]` 含 `id/passed/status/checks/network/screenshots/evidence`，模板 `references/templates/ui-summary.template.json`），替代逐条手写证据 JSON；报告证据列/执行说明引用该汇总文件即可被 `check-evidence.mjs` 深度校验。兼容旧的逐条 `TC-xxx-ui-evidence.json`。
- 关键用例固化：`test/ui/*.spec.ts` 模板见 `references/templates/ui-test-script-template.md`；**`preflight-dev --mode dev` 显示 `playwrightRunner` 为 OK 时优先单脚本执行**（runner 自动探测项目/全局/NODE_PATH 等 playwright-core，`ctx.auth.loginAdmin/loginH5` 自动注入登录态、`ctx.runCase` 单用例失败隔离与异常截图、`ctx.waitForApi/watchApi` 抓包断言、`ctx.tableRows/getText` 读取断言；一次脚本跑多条用例生成 `ui-summary.json` + 截图，模板见 `references/templates/ui-script-runner.template.md`），避免数十次 MCP 往返；不可用时再用 Playwright MCP 执行并汇总同一 `ui-summary.json`，报告注明「未固化脚本」，同时把 selector/点击路径写回 `test-cases.md`。
- 校验命令：
  ```bash
  node scripts/check-testcases.mjs --file <需求目录>/test-cases.md --mode ui
  node scripts/check-evidence.mjs --report <需求目录>/test-report.md --expect-run-id <runId>
  ```
- **证据哈希/截图注意**：截图前先确认状态稳定再单独截图；Toast 易消失，不把 Toast 截图当必选证据（用 DOM 文本断言代替）；避免重复截图同一画面导致哈希校验冲突或误判。

## 五、UI 形态专属检查清单

- 登录失败/凭证过期属环境阻塞，不登记代码缺陷；在报告「未覆盖/待确认项」写清原因与待补动作（如「提供新 accountId 后补测管理台」）。
- 页面未展示文档字段时先查对接文档表述是否「必须展示」：不明确或实现与前端子需求有关时，按 `AskUserQuestion` 请用户确认是否记缺陷/观察项，不得擅自判缺陷。
- 模板/字段较多页面（表格列、弹窗区域）使用 `browser_evaluate` 一次读取数组（列头数组、行文本数组、按钮 disabled 数组），再逐项断言；不要在每条断言前重新 snapshot。
