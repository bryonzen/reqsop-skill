# UI 页面测试检查清单（dev 浏览器模拟点击）

> 供 reqsop-selftest / `/rpx:selftest:dev` 使用：先按 `references/guide/test-case-design.md` 设计用例（含**页面入口 + 具体点击目标 + 测试数据来龙去脉/造数方法**），再按本清单逐项检查页面，避免漫无目的点击。环境入口/配置见 `references/env/test-env.md`，登录态与自动注入见 `references/env/auth-and-token.md`。

## 一、执行前检查

- **用户已确认用例与造数计划**：`test-cases.md` 已用 `AskUserQuestion` 向用户确认用例范围/预期/造数计划/写操作授权并写入「用户确认记录」，且 `scripts/check-testcases.mjs` 无 ERROR；未确认不得进入执行。
- **用例已前置设计**：`test-cases.md` 已写清每条 UI 用例的入口 URL/路由、菜单/Tab/按钮/输入框/弹窗标题等点击目标、断言值、测试数据编号与造数（含造数前基线/造数后校验）/恢复（含清理后校验）方法；未写清先补齐再执行。
- **入口**：管理台 `selftest.webBaseUrl` + `adminEntry`；H5 `selftest.h5BaseUrl` + 页面路径（history base/query 从需求文档或前端路由获取）。
- **登录态**：打开页面后按 config `selftest.auth.admin` 注入登录 Cookie：推荐配置（`accountId` 原始 UUID + `securityLiveTicket`）先用 `node scripts/liveticket.mjs --json` 取当前 `liveticket`，再注入 `liveticket`、`UserCookieNew=accountId`（或 `json.userCookieNew`，同值）；兼容旧配置（仅静态 liveticket 快照，48h 过期）直接注入 `liveticket=accountId`；刷新/重新导航目标 URL；其它子域页面同样注入或复用已有会话；失败再请用户手动登录。详见 `references/env/auth-and-token.md` §八。
- **前端归属**：先看 README「发版项目」/design「涉及项目」，若前端由独立子需求负责且不在本次发版范围/未上线，UI 缺口标「阻塞/待前端上线」并注明前端子需求 ID，不当作本次后端缺陷。
- **数据前置**：按 `test-cases.md` 的「测试数据来龙去脉与造数计划」确认数据：先只读确认现状并记录造数前基线；需造数时按已获用户确认的计划调用接口/页面操作（授权仅覆盖已确认范围），造完校验后再执行用例；仍无数据时相关条目断言单独标「阻塞/未执行」并写清缺什么数据。**页面结构缺失判失败时，依赖数据的条目字段仍要单独标「阻塞/未验证」，在验收点覆盖中拆开记录，不能合并成一条失败结论。**
- **工具路径**：Playwright MCP 截图文件只能写当前工作区允许路径（如 `.playwright-mcp/`）；保存后再用 Bash 复制到 `<需求目录>/test/<runId>/`（或给文件名加 `-<runId>`/`-rN` 后缀），报告引用 `test/<runId>/TC-xxx.png`，**不得覆盖历史轮证据**。批量操作后可用 `scripts/check-evidence.mjs` 校验引用存在/非空/重复哈希。

## 二、页面通用检查清单

- **路由与权限**：落地 URL/标题、未登录跳转、无权限拦截/提示。
- **首屏**：页面正常渲染；无阻塞性业务 error；关键接口用 `browser_network_requests` 与 `browser_network_request` 核对**业务 `code`/关键 `dataObj` 字段**（不能只看 HTTP 200 或页面文案）；将接口状态/业务码与关键字段写入 `test/<runId>/ui-summary.json`（模板 `references/templates/ui-summary.template.json`）。
- **加载/空态**：加载占位、空列表文案（如「暂无明细」）、接口失败提示；空数据时区分「页面失败」与「数据未验证」。
- **列表/表格**：列头名称、顺序、新增列是否出现、应删除列是否消失、字段格式（时间/金额/枚举/空值显示）。
- **筛选/分页**：筛选下拉选项是否包含全部枚举（如「过期」）、查询/重置、分页器、总数展示、排序。
- **弹窗/抽屉**：入口按钮、默认选中、单选切换显隐、数量与单位联动、min/max 限制与校验文案、取消不落库、保存成功回显与刷新持久化。
- **统计区**：统计项名称、口径与列表一致（如新增「已过期总数」），数据与列表/接口返回一致。
- **余额区/展示约定**：文档要求不展示的字段（如 `expiredCoin`）不得出现；文档要求展示的字段必须可见。
- **文案**：精确比对需求文档约定文案/提示语（引号、空格、标点）；差异按实际严重度登记，可作建议项。
- **控制台**：`browser_console_messages` 的 error 先分辨业务错误与第三方 SDK/资源/CSP 错误；第三方错误记录来源，不直接登记缺陷。
- **证据**：关键断言截图（写操作前后、弹窗、缺失元素页面），文件名含用例编号；同一批次记录统一 `runId` 并放入 `test/<runId>/`；**截图前先确认状态稳定，截图不得与关闭弹窗/收起下拉/切换页面等改变状态的操作并行执行**（先断言/等待目标状态 → 单独截图 → 再操作下一步；下拉/弹窗等临时态截图要核对图片确实展示该状态，防止截到关闭后的画面）；snapshot 过大时用 `browser_evaluate` 提取可见文本/表头/下拉选项作为断言依据（只读提取；交互点击优先 `browser_find`/`browser_click` 稳定定位，等待用 `browser_wait_for` 或状态断言，不用固定 sleep）。

## 三、点击路径与元素定位（防盲目）

- 每条 UI 步骤写清「从哪个页面 → 点哪个菜单/Tab/按钮 → 进入哪个弹窗/区域 → 读哪个字段」，不要写「打开页面看看/点一下筛选」。
- 定位优先顺序：role/name（`getByRole`/`browser_find` 语义）→ label/placeholder → 稳定文案（按钮/Tab/列头/选项文本）→ data-testid → 稳定短 CSS/class（如 `.tab-sidebar .tab-item`、`input[placeholder="全部"]`、`.el-dialog`）；避免长链 CSS/XPath/`nth-child`。
- 交互优先 `browser_find`/`browser_click`/`browser_fill` 等正常点击/输入（以 snapshot ref 或稳定选择器定位，ref 失效先重新 snapshot），`browser_evaluate` 点击仅作最后兜底并记录原因；等待用 `browser_wait_for`/状态断言，禁止用固定 sleep 代替页面状态等待，操作后校验 URL/文案/弹窗/接口响应。
- 记录实际点击后的页面反馈（URL/标题/弹窗标题/接口请求），避免误点或未切中目标。
- 参考示例：`打开 .../admin/index.html?zbid=792271987#/Marketing/CoinMall/Index → 点击「基础设置」Tab → 点击「编辑」按钮 → 弹窗 .el-dialog 出现「金币有效期」→ 选择「每笔金币获取」radio → 读取 input[role=spinbutton] 与单位下拉 options`。
- 执行结果中把实际定位到的入口/元素/数据前置写入需求 `memory/`，供回归直接复用。
- **固化回归脚本**：关键 UI 用例首测通过/确认选择器后，按 `references/templates/ui-test-script-template.md` 固化到 `<需求目录>/test/ui/*.spec.ts`（Playwright web-first assertions、role/label 定位、trace/screenshot on failure），回归直接执行脚本；无法引入 Playwright 时至少固化点击路径与 selector 到 `test-cases.md`。截图/trace/storageState 含 Cookie 的产物不得提交文档仓库。

## 四、高效执行顺序

1. `P0` 主链路：打开入口 → 核对首屏/统计/列表核心字段 → 关键弹窗/筛选；
2. `P1` 交互与边界：切换选项、min/max/非法输入、取消、刷新回显、筛选组合；
3. `P2` 文案/体验与回归影响；
4. 发现缺陷立即记录：用例编号、位置、复现步骤、预期（含出处）、实际（含证据路径）、分级；
5. 写操作前必须 `AskUserQuestion` 获取确认（已确认范围外的写操作/造数项需再次确认），执行后清理/恢复并做清理后校验，在报告「测试数据与恢复」记录结果与遗留数据。

## 五、常见检查项速查

| 维度 | 最小断言 |
|------|----------|
| 配置读取 | 接口返回字段与页面展示一致；默认配置/默认值正确 |
| 配置保存 | 选项切换、范围限制/校验文案、保存后回显、刷新持久化、取消不生效 |
| 明细列表 | 新增列存在、删除列消失、筛选枚举完整、总数/统计口径一致 |
| 详情/弹窗 | 打开/关闭、联动、保存/取消、异常提示 |
| H5 页面 | 路由/登录态、Tab/筛选、空态、展示字段、不展示字段不出现 |
| 回归 | 复用 `test-cases.md`，只重跑已修复缺陷关联用例 + 受影响/增量范围 |

## 六、提效与易错（dev 浏览器自测）

- **先预检再写用例**：`node scripts/preflight-dev.mjs --mode dev` 一次确认管理台/H5 token 与页面可达性；管理台 `accountId` 过期立即用 `AskUserQuestion` 请用户处理或跳过，不要反复注入/重试旧 Cookie。
- **H5 自动登录/切账号**：Cookie `zbvz_userid=<encryptUserId>` + `localStorage.zbvz_userid`，清 `localStorage.Authorization` 与 `sessionStorage.myUserInfo` 后重载；具体见 `references/env/auth-and-token.md` §八。
- **少读源码多读 DOM**：先用一次 `browser_evaluate` 批量获取 `[data-testid]`、`input/textarea` 的 placeholder/parent testid 与按钮文案，再决定定位；只对不确定的业务逻辑切片查前端代码，不 `git show` 整包 SFC。
- **批量只读断言**：同一页面多个只读断言合并到一次 `browser_evaluate`（返回文本/属性数组）；关键状态才截图。
- **Toast 断言**：Vant Toast 消失很快，用 `browser_evaluate` 读 `.van-toast` innerText 记录到 `ui-summary.json`，不在每条 Toast 后单独截图（常截不到且浪费轮次）。
- **Vant 表单 testid 在外层**：`[data-testid="..."]` 可能是 `van-field` 外层 div，输入请定位后代 `textarea`/`input`（如 `[data-testid="xxx"] textarea`）。
- **预填与前置校验**：H5 表单可能被 `getLastRecord` 预填姓名/手机号；重复投诉可能在订单弹窗确认时由 `topicHasCompaint` 前置拦弹（不一定到提交接口 `code=12`）。按实际页面行为记录观察，别误判缺陷。
- **证据文件轻量**：多条 UI 用例优先汇总为一个 `test/<runId>/ui-summary.json`（格式见 `references/templates/ui-summary.template.json`；含 `runId`、`results[]` 及每条 `id/passed/status/checks/network/screenshots/evidence`），替代逐条手写 `TC-xxx-ui-evidence.json`；报告证据列或执行说明引用该文件后由 `scripts/check-evidence.mjs` 逐条校验 `runId/passed` 与报告结论一致。截图保存到工作区 `.playwright-mcp/` 后统一复制到 `test/<runId>/`，避免多次往返。
- **有 `playwright-core` 时优先单脚本执行**：先跑 `preflight-dev.mjs --mode dev`，`playwrightRunner` 为 `[OK]` 即用（runner 自动探测项目/全局/NODE_PATH/@playwright/cli 等位置；均找不到时自动 `npm install playwright-core` 到 `~/.reqsop/playwright`，仅 npm 包不下载浏览器）。按 `references/templates/ui-script-runner.template.md` 写一个脚本（`ctx.auth.loginAdmin/loginH5` 注入登录态，`ctx.runCase` 隔离单用例失败并自动截图，`ctx.waitForApi/watchApi` 抓接口断言，`ctx.tableRows/getText/waitForText` 读 DOM，**`ctx.downloadAndParse` 下载并解析 xlsx/csv/json 导出内容、`ctx.nextPage` 翻页前后数据比对、`ctx.getComputedStyle/verifyStyle` 校验颜色/类名/可见性/disabled、`ctx.pollUntil` 轮询异步最终态**），运行：
  ```bash
  node scripts/ui-playwright-runner.mjs --script <需求目录>/test/ui/<spec>.mjs \
    --out <需求目录>/test/<runId>/ui-summary.json --evidence-dir <需求目录>/test/<runId> \
    --evidence-prefix test/<runId> --run-id <runId> [--cdp http://127.0.0.1:9222 | --executable-path <chrome>]
  ```
  一次脚本执行替代数十次 MCP 往返（退出码 3 = 无 playwright-core，降级 Playwright MCP）。无 playwright-core 时用 MCP 执行并按同一 `ui-summary.json` 结构汇总结果。
- **导出/分页/样式/最终态必查（P1 强制）**：导出用例必须下载并解析文件断言行内容（列/状态文案/商品信息）；分页用例必须翻到第二页断言数据变化、不能只断言分页器可见；标签/按钮/动作必须断言可见性、可点性、disabled、弹窗关闭、颜色/类名；写操作/退款/回调必须用 `ctx.pollUntil` 轮询接口/页面/DB 断言最终态（如 `status=4`、`refundStatus=2`、金额回写），不能只断言 toast/接口 code=0。

