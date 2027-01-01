---
name: reqsop-selftest
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:recover / rpx:review / rpx:selftest / rpx:selftest:dev / rpx:commit / rpx:merge / rpx:qa-submit / rpx:diagnose 等写法时即匹配对应 skill）。需求开发流程质量关卡——开发自测（编码之后、提交/合并/提测之前，通常在 rpx:review 之后、rpx:commit 之前执行；开发自测完成后才走提交/合并与 rpx:qa-submit 提测）：**强制采集 TAPD（story+子需求+字段+附件）与原型渲染截图，AC/预期以 TAPD/原型为第一来源（design 仅补执行细节）**；对所有 P0 用例做 Oracle 反例检查（错误实现会使用例失败）与独立子 Agent 评审；覆盖负面/边界/数据一致性用例；读取需求文档后生成测试用例，后端接口用 curl/HTTP 脚本验证、Web 页面用 Playwright MCP 浏览器自动化执行，涉及写操作前必须向用户确认，产出 test-report.md 测试报告与 test/ 证据目录到需求目录并索引进 README；失败项分级、定案后回写 design.md 与 tasks（插入【测试修复】任务）走 reqsop-apply 修复，修复后再 rpx:selftest 回归；支持首测/回归、指定范围（只测接口/只测 UI/指定用例编号）；用户只给 URL/页面要求打开看看、检查可访问性或登录态时走轻量「冒烟巡检」模式（不写需求文档仓库）；用户说 `/rpx:selftest:dev` / `rpx:selftest:dev` / dev 浏览器自测时只执行 dev 环境模拟点击浏览器自测（跳过本地 8080 接口自测）。当用户说 rpx:selftest、rpx:selftest:dev、rpx:test（旧称，兼容触发）、reqsop-test（旧称，兼容触发）、开发自测、自动测试、生成测试用例并执行、跑一下接口/页面测试、回归测试、冒烟巡检时使用此 skill。
allowed-tools: Read,Write,Edit,Bash,Glob,Grep,Agent,AskUserQuestion,ToolSearch,DeferExecuteTool
---

# reqsop-selftest（开发自测）

编码之后、提交/合并/提测之前执行。流程：探索 → 设计 → 编码 → 复查 → **开发自测** → 提交 → 合并 → 提测（rpx:qa-submit）；失败项走「定案回写 → reqsop-apply 修复 → 回归」。

**边界与红线**
- **不改业务代码**：只生成用例、执行测试、产出 `test-report.md` 与证据；修复走「定案回写 → reqsop-apply」。
- **test-report.md 是唯一事实**：用例结果、缺陷状态、回归轮次以文件为准；文档预期来自 design/apidoc/tasks/review，未写清先问用户，不编造。
- **预期来源独立化（强制）**：**TAPD（story + 子需求 + 字段 + 附件）与原型渲染截图是第一预期来源，design/apidoc 只补接口路径、字段、环境等执行细节**；禁止把 `design.md`/实现代码当唯一预期。需求未写清、或 design/原型/权威枚举/真实数据/其他端互相冲突时，必须 `AskUserQuestion` 请用户裁决并记录，禁止照抄 design 或按实现现状反推预期。
- **Oracle 反例检查（强制）**：每条 P0 用例必须给出独立判定依据、可观察后置条件（状态/落库/副作用/导出文件等，不能只看 HTTP 200/成功提示）与一个**反例**（构造错误实现：错值/0/null/旧字段/错枚举/跳过校验/丢副作用/回调失败时，该用例必须失败）；不能区分错误实现的 Oracle 不得执行。
- **独立子 Agent 评审（强制）**：① 用例评审：执行前由独立上下文的子 Agent 仅依据 TAPD/原型、改动 diff 与 `test-cases.md` 评审漏测/错预期/弱断言/Oracle 不可区分；② 证据复核：报告前由另一个独立子 Agent 仅依据 `test-cases.md`、`test-report.md` 与 `test/` 证据复核结论。结果写入 `test-cases.md`/`test-report.md`「独立评审记录」；不得用同上下文自问自答冒充独立评审。
- **负面与数据一致性（强制）**：每个 AC 至少 1 条负面/异常/边界用例（取消/未付款/无权限/非法入参/不存在/重复提交等）；涉及列表/详情/统计/导出/落库/写操作时必须有跨端或落库一致性断言用例，覆盖自检「数据一致性」不得随意 N/A（N/A 须写明原因）。
- **强断言与数据状态矩阵（强制）**：禁止只断言 `code=0`/HTTP 200/字段存在/类型为 number/`>=0`，禁止条件式自证（「若 xxx>0 则显示」「若存在则展示」）；写操作必须断言最终业务状态与落库；关键状态/资格场景必须在「数据状态矩阵」逐项列出正例+反例+边界并真实覆盖，**缺失/阻塞的数据视为未验证，不得算通过**。
- **阻塞项清零**：存在 P0 阻塞/未执行用例时不得宣称自测通过，也不得进入提交；必须换数据/申请授权造数/请用户确认跳过范围，并把缺口写入「未覆盖/待确认项」；`check-evidence.mjs --forbid-blocked` 有阻塞即失败。
- **安全**：只测 dev/test 等非生产环境；DB 只允许只读（SELECT/SHOW/DESCRIBE/EXPLAIN）；报告/证据/日志不落明文密码/token/手机号/Cookie；写操作前确认。
- 本 skill 负责生成/执行用例与报告；**修复后回归**由重新调用本 skill 完成。

## 按形态懒加载（强制，省上下文与时间）

按「当前是接口形态还是 dev UI 形态」**只读需要的文件**，不要整包读取：

| 用途 | 读取时机 | 文件 |
|------|----------|------|
| 环境/登录/预检 | Step 0/2 按需 | `references/env/test-env.md`、`references/env/auth-and-token.md` |
| 通用用例设计 | Step 3 首测/回归新增 | `references/guide/test-case-design.md`、`references/guide/adversarial-review.md` |
| 改动分支×用例矩阵 | Step 2/3 接口与 UI 均必读 | `references/guide/diff-branch-matrix.md` |
| 历史 bug 模式库 | Step 3 首测/回归新增均必读 | `references/guide/bug-patterns.md`（内置种子 BP-01~BP-15；运行时团队库默认 `<docRepo.localPath>/qa/bug-patterns.md` 或 config `selftest.bugPatternsPath`） |
| dev UI 形态补充 | 仅 `/rpx:selftest:dev` | `references/guide/test-case-design-ui.md`、`references/guide/ui-test-checklist.md` |
| 接口形态补充 | 仅 `/rpx:selftest` 接口形态 | `references/guide/test-case-design-api.md` |
| 报告/证据核验 | Step 4/5 | `references/templates/test-report-template.md`、`references/guide/evidence-review.md`、`references/templates/ui-summary.template.json` |
| 脚本 | 按需 | `scripts/preflight-dev.mjs`、`scripts/check-testcases.mjs`、`scripts/check-evidence.mjs`、`scripts/check-bug-coverage.mjs`、`scripts/api-test-runner.mjs`、`scripts/ui-playwright-runner.mjs`、`scripts/report-backfill.mjs`（详见 `references/README.md`） |

- **UI 形态不要读接口 JSON runner 段**（在 `test-case-design-api.md`）；**接口形态不用读 UI checklist**。
- 禁止无 `offset/limit` 整文件 Read 大文档（design.md、test-report.md、test-cases.md 等）：先 `reqsop digest <需求目录>`（未全局安装用公共目录副本：Windows PowerShell `node "$env:USERPROFILE\.reqsop\bin\reqsop.js" digest <需求目录>`，Git Bash/macOS `node "$HOME/.reqsop/bin/reqsop.js" digest <需求目录>`）看摘要/目录，再用 `section` 或 Grep 定位 + 切片读取。
- 同一文件已读片段复用；不要回贴长文档原文。

## 模式与形态判定

| 模式 | 判定 | 产出 |
|------|------|------|
| 需求自测（首测/回归） | 能定位到需求目录（`yyyyMM/{author}/<需求名>/` 有 design.md/test-report.md）或用户给了需求名 | `<需求目录>/test-report.md` + `test/` 证据，走 Step 1~7 |
| 冒烟巡检（无需求） | 仅给 URL/页面/接口且定位不到需求目录 | 对话内简版结论（`references/templates/smoke-test-template.md`），不写文档仓库 |

- **不得为套流程自造需求目录/design.md**。
- 需求自测首测先 `git pull --rebase origin <baseBranch>` 同步文档仓库；有未提交改动不丢弃，冲突则询问用户。
- **入口形态**：`/rpx:selftest` 默认只执行**本地接口自测**（固定 8080，不启动浏览器）；`/rpx:selftest:dev` 只执行**dev 浏览器 UI 自测**（跳过本地接口，不检查/启动 8080、不跑接口脚本）；用户说「接口+UI / 全量」才同时执行两种。未执行的形态在报告注明「由另一入口执行/未执行」。
- **首测 vs 回归**：当前入口形态尚未生成用例/尚无该形态执行结果 → 该形态首测（双入口补测按同一入口形态首测处理，编号接续并更新同一份报告）；已有该形态结果 → 回归（按 `test-cases.md` 执行缺陷关联/受影响/增量用例；用户要求「复测/全量」则全量或指定范围重跑）。
- **测试直播间 ID**：`selftest.zbId`（`zbId`/`liveId`/`lid`/`zid` 同值，默认 `792271987`）；用户指定 `zbid=` 时覆盖。

## Step 0：环境配置（先做）

- 解析 `reqsop-config.yaml`：`REQSOP_CONFIG` → `reqsop config` 子命令（已全局安装直接 `reqsop config`；否则 Windows PowerShell 用 `node "$env:USERPROFILE\.reqsop\bin\reqsop.js" config`，Git Bash/macOS 用 `node "$HOME/.reqsop/bin/reqsop.js" config`，**不要写 `~`，PowerShell 不会展开**；一条命令输出生效配置路径 + `docRepo.localPath`/`workspace.root`/`branch.author` 等关键路径，压缩上下文/恢复后直接用它）→ 从当前目录向上查找 `.reqsop/reqsop-config.yaml` → `~/.reqsop/reqsop-config.yaml` → 兼容旧路径。**禁止用 Glob/Grep/find 递归找配置**。完整规则与 PATH 命令见 `references/env/test-env.md` §七。
- 配置不存在时提示用户复制技能仓库 `reqsop-config.template.yaml` 为 `~/.reqsop/reqsop-config.yaml`（或项目 `.reqsop/`）；未配置不得继续（冒烟巡检可例外，但安全红线不豁免）。
- 关键配置：`docRepo`（localPath/remote/baseBranch）、`workspace.root`、`branch.author`、`docRepo.autoMemory`、`selftest`（`webBaseUrl`/`apiBaseUrl`/`h5BaseUrl`/`h5Entry`/`adminEntry`/`localApiPort`/`zbId`/`confirmWrite`/`browserTool`/`auth`/`login`/`db`/`bugPatternsPath`）。字段说明与页面入口见 `references/env/test-env.md`。
- **入口预检（提速关键）**：在写 `test-cases.md`、读需求文档之前运行：
  ```bash
  node scripts/preflight-dev.mjs --mode dev|api|both
  ```
  - dev：校验 admin `get_token`（有 `securityLiveTicket` 时动态生成 liveticket；无则用静态 accountId 快照，48h 过期）、H5 `get_wx_token`、管理台/H5 页面可达性；api：检查 8080 端口；both：全部。
  - 只输出 `[OK]/[WARN]/[BLOCKED]/[SKIP]`，不打印凭据。存在 `BLOCKED` 立即用 `AskUserQuestion` 请用户处理（如配置原始 `accountId`+`securityLiveTicket` 动态生成 liveticket / 更新静态 ticket / 确认本轮跳过管理台 / 启动服务）或按提示修复后再写用例；不要在写完管理台用例后才遇到凭证过期。
  - 若需人工重试登录：见 `references/env/auth-and-token.md` §八。

## Step 1：定位需求与范围

- 用户给 TAPD 链接先解析 story ID，用 TAPD MCP 或文档仓库 grep 需求 ID/需求名定位目录；无法定位且只给 URL/页面时走「冒烟巡检」。
- 读 README「上线清单 → 发版项目」「文档索引」确认项目、分支、已生成文档与前端子需求归属。
- 默认范围：接口形态覆盖接口验收点；dev 形态覆盖页面/UI 验收点；用户指定 `TC-xxx`/项目/回归时照办。

## Step 2：收集上下文与数据前置

- **需求权威来源采集（强制，先于用例生成；不得只读 design/代码）**：
  1. **TAPD 采集**：用 TAPD MCP 拉齐——主 story 详情（`get_story_or_task`）、子需求（`entity_relations`、`get_stories_or_tasks`、`get_sub_workspaces` 按 story 关联）、自定义字段（`get_entity_custom_fields` / `get_stories_fields_info`，重点验收标准/优先级/需求方）、评论（`get_comments`）、附件（`get_entity_attachments`、`get_image`）；story ID 从用户链接或 README 的 TAPD 需求 ID 解析。`tapd.enabled=false`、MCP 不可用或需求确实无 TAPD 时，记录原因并用用户/README 提供的 PRD 原文/链接为来源，仍须 `AskUserQuestion` 确认权威来源，不得静默跳过。
  2. **原型渲染截图**：从 TAPD 描述/评论/附件查找原型链接（Axure/MasterGo/Figma/蓝湖/墨刀/即时设计/HTML 等）或图片附件；JS 渲染站点用 Playwright MCP / `playwright-cli` / 浏览器工具渲染打开，逐页面/画板截图并提取关键文案、交互说明；需登录时用有头浏览器请用户登录。截图与提取文本保存到 `<需求目录>/test/sources/tapd-<storyId>/`（如 `prototype-<page>.png`、`prototype-text.json`），在 `test-cases.md` 用相对路径引用。原型打不开时记录原因并用 `AskUserQuestion` 确认补齐范围，不得编造原型内容。
  3. **落表留痕**：在 `test-cases.md`「需求权威来源（TAPD/原型）采集记录」写清 story ID/链接/标题、采集时间、子需求、关键字段、附件清单、原型页面/画板与截图路径；无 TAPD/无原型时写明原因与用户确认记录。
- 按需读取（不要全量）：1) TAPD/原型采集结果与 `design.md`「用户补充」（最高优先级）→ 2) 目标接口/页面的 TAPD/原型对应项、design 小节（仅执行细节）、`apidoc-frontend.md`/`apidoc-backend.md` 对应接口小节、`tasks.md` 与范围内子文件 → 3) README 上线清单与文档索引 → 4) `review.md` 概览/问题状态/用户补充（不读明细全文）→ 5) 若存在 `bug.md` 必须读取其 D-xxx 清单/状态（其他团队发现的缺陷须回流，见 Step 6/7）→ 6) `memory/` 最近 2 个记忆文件（`docRepo.autoMemory=false` 时跳过）→ 7) 形态专属代码/入口（UI：页面 URL/路由、前端 dev 是否部署；接口：`git diff --name-only <源分支>...HEAD` 及 `git diff --name-only` 列改动文件/改动接口）。
- **独立预期核对（强制）**：关键规则（枚举映射、状态/资格判定、金额/统计口径、导出列、异步最终态、页面字段/文案/交互）先从 TAPD 原文/子需求字段/原型截图提取预期，再用权威枚举、真实数据（只读 DB/SR/接口实测）、其他端或用户确认交叉核对；**design/apidoc 只用来补执行细节，冲突时以 TAPD/原型为准登记并回写 design 或请用户确认**；不得仅引用 design/apidoc 或代码现状作为预期，无法独立确认的写成待确认并用 `AskUserQuestion` 裁决，结果写入 `test-cases.md`「用户确认记录」。
- **数据状态矩阵（强制）**：按需求列出必须真实存在的业务状态/边界（正例、反例、边界、口径），优先复用已有数据；缺失的 P0 状态必须经确认后造数或换账号/直播间，禁止直接记为阻塞后继续收尾。
- UI 形态页面入口优先由用户给出的 `zbid`、config `selftest.webBaseUrl`/`h5BaseUrl` 与前端路由拼接；前端由独立子需求负责且未上线时，缺口标「阻塞/待前端上线」并注明子需求 ID，不判后端缺陷。
- 测试账号/登录态缺失或环境不确定时，集中用 `AskUserQuestion` 确认（一次多问），不得猜测或使用生产账号。登录/Token 获取、H5 自动登录、易坑见 `references/env/auth-and-token.md`。

## Step 3：生成/更新用例与确认门禁

- 首测/回归新增用例前先读 `references/guide/test-case-design.md`（通用）、`references/guide/adversarial-review.md`（Oracle 反例与互审清单）、`references/guide/diff-branch-matrix.md`（改动分支矩阵）、`references/guide/bug-patterns.md`（历史 bug 模式库），再**只读对应形态**：dev UI → `references/guide/test-case-design-ui.md`；接口 → `references/guide/test-case-design-api.md`。按模板产出/更新 `<需求目录>/test-cases.md`（**需求权威来源采集记录、验收点矩阵含权威来源列**、预期来源核对、测试用例清单、改动接口清单[接口必填/UI 可省]、**改动分支×用例矩阵**、测试数据来龙去脉、数据状态矩阵、**历史 bug 模式库适用性检查（BP-01~BP-15）**、**Oracle 反例检查**、覆盖自检、UI 入口、写操作恢复计划、**独立评审记录**、用户确认记录、未覆盖项）。
- **改动分支×用例矩阵（强制）**：按 git diff（已提交 `<源分支>...HEAD` + 工作区未提交）提取本次改动的接口/分支条件（if/else/switch/三元/stream 过滤）/枚举值/字段/DTO/SQL 条件/公共逻辑调用方/配置缓存/前端条件渲染与事件，逐项写入「改动分支×用例矩阵」并映射 TC：条件两侧（true/false）、枚举各值、默认/空/旧数据分支、受影响调用方回归都要有 TC；改动接口清单中每个接口必须在矩阵出现；无法覆盖须写明原因并列入「未覆盖/待确认项」经用户确认。
- **历史 bug 模式库（强制）**：读 `references/guide/bug-patterns.md`（内置种子 BP-01~BP-15）。**团队模式库路径解析**：团队仓库地址见 config `selftest.bugPatternsRepo`（`https://git-vz.flycat.tech/live-java/bug-records.git`）；`selftest.bugPatternsPath` 非空 → 相对 `docRepo.localPath`/绝对路径/`~/.reqsop/...`；为空 → `<docRepo.localPath>/qa/bug-patterns.md`。团队文件不存在时用 skill 种子初始化（复制到该路径后 `git add qa/bug-patterns.md && git commit -m "docs: 初始化 QA bug 模式库" && git push origin <baseBranch>`，失败先 pull --rebase 重试）；文档仓库不可用/无写权限时用内置种子并在 `test-report.md` 注明「使用内置种子，未同步团队模式库」。读取团队库全部 `BP-xx`（含 `BP-16+`），在「历史 bug 模式库适用性检查」表逐项判定是否适用：适用必须关联强断言 TC（含反例/边界），不适用写明原因；存在 `bug.md`/`review.md` 或 TAPD 历史 Bug 时优先纳入同类模式；新发现可复用模式追加到**团队库** `BP-16` 起（编号不重排、不改既有编号）。
- **预期来源以 TAPD/原型为准（强制）**：AC 与预期结果优先逐条取自 TAPD 原文/子需求字段/原型截图（在「验收点矩阵→权威来源」标注 TAPD 字段/子需求/原型页面/截图路径）；设计文档（design/apidoc）只用于接口路径、字段名、环境与执行细节，**不得只凭 design/代码写预期**；在「预期来源核对」逐行记录 TAPD/原型预期、权威独立核对来源（权威枚举/真实数据/其他端/接口实测）、design 现状与核对结论；TAPD/原型与 design/实现冲突时按 TAPD/原型为准记录并 `AskUserQuestion` 确认、回写 design。
- **Oracle 反例检查（强制）**：对每条 P0 用例在「Oracle 反例检查」表填写：独立判定依据（TAPD/原型/权威规则，禁止用被测实现计算预期）、可观察后置条件（业务状态/落库/副作用/导出内容/接口与页面一致性，不能只看 HTTP 200/toast）、**反例**（构造一种错误实现——错值/0/null/旧字段/错枚举/跳过校验/丢副作用/回调失败——该用例必须断言失败）、能区分错误实现（是/否）。出现「否」或反例写不出，不得执行该用例，须补强断言/用例。
- **独立子 Agent 评审（强制，执行前）**：用例定稿后、执行前调用 `Agent` 启动**独立上下文**子 Agent，仅提供 TAPD/原型摘要与截图路径、git diff/改动接口清单、`test-cases.md`（不提供原 AI 的设计推理与结论），要求其按 `adversarial-review.md` 与 Oracle 规则输出：漏测场景、错误预期、弱断言/条件自证、Oracle 无法区分实现、反例不足、需求冲突清单；原 AI 逐条采纳补强，不采纳须写理由；结果写入 `test-cases.md`「独立评审记录」（评审阶段=用例评审、评审者=独立子 Agent、输入材料、发现与处理、结论=通过/已补强/不通过）。结论不通过时按下方「独立评审不通过自动补强循环」自动修复并重新评审，**不得停下来询问用户**；`Agent` 工具不可用时记录降级原因并经 `AskUserQuestion` 确认，显式标注「单 Agent 自检（非独立评审）」，不得伪造独立评审。
- **负面与数据一致性用例（强制）**：每个 AC 至少 1 条负面/异常/边界用例（未登录/无权限/非法入参/越界/取消/未付款/已关闭/已删除/不存在/重复提交等，确不适用须在「未覆盖/待确认项」写明并经用户确认）；涉及列表/详情/统计/导出/落库/写操作时必须有用例断言跨端或落库一致性（列表=统计=导出=详情=DB/回读），写操作须有最终态与副作用断言；覆盖自检「数据一致性」不得随意 N/A。
- **强断言门禁（强制）**：预期结果必须包含精确值、固定文案、明确数量关系或跨端一致性关系（如 `字段=值`、`>0` 且实际样本非零、列表合计=统计合计、导出文件行内容）；禁止仅 `code=0`/HTTP 200/字段存在/`type: number`/`minimum: 0`/`≥0` 的弱断言；禁止「若 `xxx>0` 则展示」等条件式自证；写操作必须断言最终业务状态与落库/回读；导出必须校验导出文件内容；UI 必须校验可交互控件状态/动作/样式类（必要时），不能只看 DOM 文本。
- **数据状态矩阵（强制）**：在「数据状态矩阵」表逐行列出正例/反例/边界/口径场景、数据编号、预期、覆盖 TC、校验状态；存在资格/状态判定时必须包含正例与至少一个拒绝态反例；矩阵中校验状态为「阻塞/缺失/未验证/待补充」时不得执行/提交报告。
- 回归复用既有用例资产：新增用例接续编号，不重复设计；历史报告缺 `test-cases.md` 时先补建并沿用原 TC 编号。
- **用户确认门禁（强制）**：生成/更新 `test-cases.md` 后必须用 `AskUserQuestion` 确认：① AC/TC 范围与优先级；② 关键预期与出处（TAPD/原型 vs design/实现的冲突项、独立预期核对结论、待确认项）；③ 造数计划与数据状态矩阵（对象/接口/入参/可逆性/恢复/遗留）；④ 写操作授权范围（仅该范围/环境/会话有效）。用户说「直接跑」也不豁免，可一次多问。确认结果写入 `test-cases.md`「用户确认记录」与 `test-report.md`；执行中新增写操作/造数或需改预期须再次确认。
- **完整性门禁**：执行前与提交前运行（旧版缺节自动 WARN 兼容，`--fix`/`--scaffold` 可补骨架，`--strict` 严格）：
  ```bash
  node scripts/check-testcases.mjs --file <需求目录>/test-cases.md --mode ui|api --bug-patterns <团队模式库路径>
  ```
  有任何 ERROR 不得执行/提交（含 TAPD/原型采集记录、权威来源列、改动分支×用例矩阵、历史 bug 模式库全部 BP 行、Oracle 反例检查、独立评审记录、负面/数据一致性等新增强制项）。
- **资格/状态前提类用例派生（强制，不限于退款/扣款）**：凡 AC/TC 涉及「可/不可操作、可勾选/可提交/可编辑/可删除/可审核/可流转、资格/权限/状态前提」（如勾选、提交、审核、撤回、核销、上架、导出、删除等），必须按 `design.md` 的《操作资格判定表》派生：① 每个状态维度至少 1 个允许态正例 + 每个拒绝类别至少 1 个拒绝态反例（取消/未付款/待支付/已关闭/过期/删除/冻结/撤销/无权限/关联对象不存在/查询失败/重复提交等）；② 正样本 `D-xxx` 必须注明满足判定表全部维度（不能只看某个字段返回 true）；③ 先核对 design.md 是否存在判定表与完整状态枚举，缺失/只抄 PRD 字段/未确认状态时**先用 AskUserQuestion 确认并回写 design**，禁止按实现现状或默认假设写预期；④ 不能只验证前端透传字段与后端一致，需对业务资格判定本身做正反断言。用例文件「覆盖自检」补齐「操作资格/状态前提」维度并写明正反例 TC。

## 独立评审不通过自动补强循环（强制，用户已授权后自动执行）

独立子 Agent 用例评审或证据复核结论为「不通过/需补强」时，**不得停下来询问用户**，自动执行以下循环（最多 3 轮，避免无限循环）：

1. **解析阻塞清单**：P0 必须全部修复，P1/P2 按其成本修复或在报告注明；逐项归类为「用例预期/证据问题」「测试脚本/校验脚本问题」「测试数据问题」「需求/原型与实现冲突」「范围/旧断言过期」。
2. **自动补强**（不得用放宽断言、删除用例、伪造证据来过审）：
   - 用例问题：按 TAPD/原型（第一来源）更正预期、补强精确断言/反例、补负面/边界/数据一致性用例，更新 Oracle 反例表、改动分支矩阵与覆盖自检；
   - 脚本/校验问题：修改 `test/scripts` 或 skill `scripts`（如真正解析导出 xlsx 表头/列数、校验响应字段、读取正确路径/请求体），保证断言能失败也能通过；
   - 数据问题：复用既有数据或按既有授权造数/换账号/换直播间；不可准备时按阻塞/未覆盖记录，不得伪造通过；
   - 需求/原型冲突或实现与原型不一致：按用户已确认第一来源（TAPD/原型）落预期，登记缺陷/待确认并保留证据；不得再停下来提问用户；无法从原型判断的细节沿用用户已确认结论并在报告注明。
3. **重新独立评审**：更新 `test-cases.md`「独立评审记录」（保留历轮结论，新增本轮补强清单与采纳情况），再调用**新的独立上下文子 Agent** 复审（仍只给输入材料、不给原 AI 推理），不得复用上一轮评审结论冒充复审。
4. **出口**：复审通过后进入执行；3 轮仍未通过则停止执行，列出剩余阻塞清单与未修原因，最终汇报明确「独立评审未通过，未执行/未提交」，不得判定通过。
5. **证据复核不通过时同理**：自动补强/重跑失败用例证据（在既有写授权范围内），更新独立评审记录，再调用新的独立子 Agent 复核（≤3 轮）；仍需业务代码修复的登记缺陷阻断，不自行改业务代码，也不停下询问用户（除生产环境风险/权限凭证缺失等安全阻塞外）。

## Step 4：执行测试

### A. 本地接口形态（`/rpx:selftest`）

- 先确认本地端口（默认 8080）可用；未启动时按 `references/env/test-env.md` §二决定启动方式（需用户同意/自行启动，`@SpringBootApplication`，Windows 加 `-Dfile.encoding=UTF-8`；启动日志可能含 Nacos 密码，禁止整段复制；不要强杀非本 skill 进程）。
- 主执行器：把用例写成 JSON（模板 `references/templates/api-test-cases.template.json`，建议 `test/cases.json`），运行 `node scripts/api-test-runner.mjs --cases test/cases.json --base-url http://127.0.0.1:8080 --run-id <runId>`；参数、断言、setup/cleanup、写操作门禁、变量裁剪、重试等细节**见 `references/guide/test-case-design-api.md` §四**。
- 特殊/复杂接口可用 curl/临时脚本；token 按被测端获取（admin/H5 均取 `dataObj.token`，请求头 `Authorization: Bearer <token>`，`nbf` 延迟遇 400 等 4~5s 重试），只存内存/临时变量。
- 写操作必须获得用户确认授权；写前记录基线，setup 造数 + cleanup 恢复（失败也执行 cleanup），清理结果记入报告。

### B. dev 浏览器 UI 形态（`/rpx:selftest:dev`）

- 按 `references/guide/ui-test-checklist.md` 逐项检查；先看预检结果，再打开目标页面核对登录态（管理台：配置 `securityLiveTicket` 时先用 `node scripts/liveticket.mjs --json` 取当前 `liveticket`，再注入 `liveticket`+`UserCookieNew`；旧配置直接 `liveticket=accountId`；H5 用 `zbvz_userid` Cookie+localStorage，详见 `references/env/auth-and-token.md` §五、§八）。
- 路径：打开 URL → 确认路由/标题 → 读取首屏/关键元素（可一次 `browser_evaluate` 批量取 testid/文本/disabled）→ 按用例点击/输入/切页 → 抓包核对关键接口业务 `code`/`dataObj`（`browser_network_request`，不只看 HTTP 200/文案）→ 关键稳定态截图存 `.playwright-mcp/` 后复制到 `test/<runId>/`。
- 提速与易坑：
  - **优先单脚本执行**：先跑 `preflight-dev.mjs --mode dev` 看 `playwrightRunner` 是否为 `[OK]`（runner 会自动探测项目本地/全局/NODE_PATH/@playwright/cli 等位置；**完全找不到时会自动 `npm install playwright-core` 到 `~/.reqsop/playwright`**，仅装 npm 包不下载浏览器，使用本机 Chrome；可用 `--no-auto-install` 或 `REQSOP_PLAYWRIGHT_AUTO_INSTALL=0` 禁用）；可用时按 `references/templates/ui-script-runner.template.md` 写一个脚本一次跑完多条用例/断言，运行 `node scripts/ui-playwright-runner.mjs --script <spec> --out <需求目录>/test/<runId>/ui-summary.json --evidence-dir <需求目录>/test/<runId> --evidence-prefix test/<runId> --run-id <runId>`（退出码 3 = 依赖不可用且自动安装失败，降级 MCP）。一次脚本执行替代数十次 MCP 往返。脚本可直接用 `ctx.auth.loginAdmin()/loginH5()`、`ctx.runCase()`（失败隔离+异常自动截图）、`ctx.waitForApi()/watchApi()`、`ctx.tableRows()/getText()/waitForText()`、**`ctx.downloadAndParse()`（导出下载并解析 xlsx/csv/json 内容）、`ctx.nextPage()`（分页翻页并返回前后数据）、`ctx.verifyStyle()`（computed style/class/颜色/可见性）、`ctx.pollUntil()`（异步退款/回调/最终态轮询）**。导出用例必须调用 `downloadAndParse` 校验文件内容，不能只断言「导出中」提示；分页用例必须翻页核对数据变化；UI 状态/标签用例必须核对按钮/动作/样式类，不仅读文本。
  - 无依赖时用 Playwright MCP：交互优先正常点击/输入（`browser_click`/`browser_type`/`browser_fill_form`，明确 ref/稳定 selector）；大 snapshot 用 `browser_evaluate` 提取文本/数组做断言，不逐断言反复 snapshot。
  - **Toast 一律读 `.van-toast` DOM 文本**（`browser_evaluate`）写入证据，不逐 Toast 截图（停留短常截不到）；只截关键稳定态。
  - Vant 表单的 `data-testid` 常在外层 `div`，输入定位其后代 `textarea`/`input`；H5 表单可能被 `getLastRecord` 预填姓名/电话；重复投诉可能在前端订单弹窗确认时前置拦弹（`topicHasCompaint`），按实际行为记录。
  - **证据汇总**：多条 UI 用例优先只写一份 `test/<runId>/ui-summary.json`（`results[]` 含 `id/passed/status/checks/network/screenshots/evidence`，模板 `references/templates/ui-summary.template.json`），替代逐条手写 JSON；报告引用该文件后 `check-evidence.mjs` 会逐条校验 `runId/passed` 与报告结果表一致。
  - 截图不得与关闭弹窗/切页并行；同一批证据用统一 `runId` 放 `test/<runId>/`，不覆盖历史轮。有 Playwright spec 时按 `references/templates/ui-test-script-template.md` 固化；无则注明「未固化脚本」并把入口/selector/点击路径写回 `test-cases.md`。工具不可用时降级 HTTP 只读检查并标明 UI 未验证，不标通过。
- 写操作（提交/撤销/退款等）先经用户确认；按确认范围执行并清理/撤销（记录不可逆遗留）；发现需新增写操作或超出授权，立即 `AskUserQuestion`。

### C. 执行纪律与证据核验

- 每条用例记录 `通过` / `失败` / `阻塞（原因）` / `未执行`；**无证据不得标通过**；失败保留复现与证据并按级别登记缺陷 `T-001`…。
- 环境/登录阻塞立即询问用户；中途中断先保存已执行结果与剩余阻塞原因，再汇报。
- **阻塞/未执行处理（强制）**：P0 用例/数据状态矩阵条目标「阻塞/未执行」时不得继续宣称本轮通过或进入提交；须按 `AskUserQuestion` 申请授权造数/换账号/换直播间/请用户确认跳过；用户确认跳过的范围写入「未覆盖/待确认项」并在报告结论中明确列出。禁止把可准备的阻塞项留到下一轮。
- **独立证据复核（强制，报告前）**：调用 `Agent` 启动第二个**独立上下文**子 Agent（不复用用例评审子 Agent），只提供 `test-cases.md`、`test-report.md`、TAPD/原型来源摘要与 `test/` 证据文件（不给原 AI 推理过程），逐条核对 P0 验收点：证据是否存在且匹配断言值、是否覆盖反例/边界/一致性、阻塞与未验证是否单列、结论与证据是否一致；输出逐项一致/不一致/证据不足及是否允许提交。结果写入 `test-cases.md`/`test-report.md`「独立评审记录（证据复核）」；不一致项须修复或降级为未通过；子 Agent 不可用时按降级规则记录原因并经用户确认，标注「单 Agent 自检（非独立评审）」。
- 提交报告前按 `references/guide/evidence-review.md` 做证据核验，并运行：
  ```bash
  node scripts/check-evidence.mjs --report <需求目录>/test-report.md --expect-run-id <runId>[,<runId>...] --forbid-blocked
  ```
  核对证据引用存在/非空/格式/不同哈希/`runId`/`caseId` 与报告结论一致（含 `ui-summary.json` 的 `results[]` 逐条校验）；`--forbid-blocked` 要求当前轮 `blocked=0、notExecuted=0`（有阻塞即失败）。测试概览记录 runId、证据核验结论（独立复核或「单 Agent 自检」）与 runner JUnit/JSON 路径。

## Step 5：生成/更新 test-report.md 并推送

- 按 `references/templates/test-report-template.md` 写 `<需求目录>/test-report.md`（测试概览/**TAPD 与原型来源采集摘要**/用例结果与验收点覆盖/缺陷清单/回归记录/**Oracle 反例与独立评审结论**/测试数据与恢复/用户补充）；首次同时把 `test-cases.md`、`test-report.md` 加入 README 文档索引（保留用户已有内容）。
- **预期与数据缺口落报告**：测试概览需注明独立预期核对结论、数据状态矩阵覆盖情况、阻塞/未执行原因；未覆盖/阻塞项须在「未覆盖/待确认项」逐条列出，不能只在对话中说明。
- 回归：用例证据列更新为最新 `test/<runId>/...`（历史证据保留）；本轮回归记录**倒序插入最前**；测试概览更新为最新轮次/日期/统计/结论；完整保留「用户补充」与既有排版。
- **自动回填（减少手改 Edit）**：`node scripts/report-backfill.mjs --summary <test/<runId>/ui-summary.json 或 api-summary.json> --report <test-report.md> --test-cases <test-cases.md> [--state <state.md>] [--update-result] [--round <N>] [--evidence-prefix test/<runId>] [--dry-run]`：自动更新概览统计（按回填后的报告结果表统计）、结果表证据/结果列并追加缺失用例行、倒序插入/替换本轮回归记录（已有更详细同轮记录会保留，`--force-round-record` 强制覆盖）、更新 `state.md`（最后更新/阶段轮次/未关闭项测试结果；存在或 `--state` 指定）。批量写缺陷/任务同样用它：`--defects <defects.json>` 批量新增/更新缺陷块并按缺陷清单自动重算「缺陷级别」汇总表；`--task-spec <task.json> --tasks <tasks.md>` 幂等回写任务索引行与任务子文件 `- [ ] <id> 【测试修复|T-xxx】...`（保留已勾选状态）。JSON 结构见 `references/README.md` 脚本说明；只改缺陷/任务时用 `--skip-round-record` 避免动回归记录。先 `--dry-run` 预览再执行，提交前复跑 `check-testcases.mjs` 与 `check-evidence.mjs`；用户补充/排版保持完整。
- 需求自测新增/更新当天记忆 `memory/YYYY-MM-DD-<branch.author>.md`（只写可复用环境/定位/踩坑/约定，不写用例流水；敏感凭证只写获取方式）。
- **收尾同步**：覆盖更新 `<需求目录>/state.md` 交接卡（≤80 行），连同 `test-cases.md`、`test-report.md`、`README.md`、`test/`、`memory/` 一并 commit + push（仅 `git add <需求目录>/...`，不 STAGE 其他改动；`git pull --rebase --autostash origin <baseBranch>` 冲突时停下问用户）：
  ```bash
  git add <需求目录>/test-cases.md <需求目录>/test-report.md <需求目录>/README.md <需求目录>/state.md <需求目录>/test <需求目录>/memory
  git commit -m "docs: <需求名>-测试报告<（第 N 轮回归）>"
  git pull --rebase --autostash origin <baseBranch>
  git push origin <baseBranch>
  ```

## Step 6：缺陷定案与修复回写

- 先向用户汇报概览（总数/通过/失败/阻塞/未执行、缺陷分级、遗留数据），再用 `AskUserQuestion` 让用户定案缺陷：`待确认 → 采纳（待修复）/ 忽略（留理由，跨轮粘性）/ 已修复`。用户也可直接改 `test-report.md` 缺陷状态后说「继续」。
- **失败归因反查资格判定**：若失败源于「操作资格放行了实际不可行/不应执行的操作」（如未付款/取消交易/0 元订单仍可勾选退款、已关闭/已删除记录仍可提交），**不得仅归因为测试数据问题忽略**；必须回查 `design.md`《操作资格判定表》与用例预期，按设计/代码缺口登记缺陷并回写 design/tasks，同时更新负向用例与测试数据。
- 分级：🔴 阻断（功能错误/需求未实现/数据不一致/核心流程不可用）/ 🟡 严重（边界、权限、幂等、性能、异常提示）/ 🟢 建议（文案/交互/优化）/ ⚠️ 环境或预期待确认（非代码缺陷）。
- 采纳后回写：设计级改动先按 reqsop-design 更新 design.md 对应小节（注明来源 T-xx）；其余在对应 tasks 组子文件插入修复任务（沿用点号扩展序号，格式 `- [ ] 2.1.1.1 【测试修复|T-001】<描述>`），可用 `report-backfill.mjs --task-spec <task.json> --tasks <tasks.md>` 一次回写；commit `docs: <需求名>-测试修复设计回写（T-001…）`。然后提示用 `rpx:apply` 执行修复。
- 每个采纳缺陷关联/新增永久回归 `TC-xxx` 并保持红→绿证据：修复前至少有一次 FAIL 记录（断言/响应/截图），修复后 `--only <ids>` 回归 PASS；禁止放宽/删除断言或未复现就标已修复。修复尝试 >3 轮仍失败停止并交用户决策；flake 用例注明并按 `references/templates/flaky-ledger.template.json` 登记。
- **bug 模式库沉淀**：新缺陷定案后，若属于可复用的通用模式（团队库现有 BP 未覆盖），追加到**团队模式库**（`<docRepo.localPath>/qa/bug-patterns.md` 或 config `selftest.bugPatternsPath`）的「历史缺陷模式补充」表：`BP-16` 起、编号不重排、不改既有编号，写清模式、典型症状/必查问题、最小断言要求与来源（需求名/D-xxx/日期）；单独 `git add qa/bug-patterns.md && git commit -m "docs: 更新 QA bug 模式库（BP-xx）" && git push origin <baseBranch>`（失败先 pull --rebase）。文档仓库不可用时先把待沉淀模式记到需求目录 `memory/` 并在报告注明待同步；不要只写入 skill 内置种子文件（更新 skill 会被覆盖）。

## Step 7：回归模式（续测）

- 只做三件事：① 重跑已修复缺陷关联用例；② 执行受影响范围 + 增量变更用例；③ 记录新缺陷（编号接续）。用户要求「复测/重跑」时即使缺陷待确认/未修复也按 `test-cases.md` 全量或指定范围复测并新增轮次记录，不强制只跑已修复项。
- **缺陷回流强制**：若需求目录存在 `bug.md`（诊断/其他团队发现的 Bug），必须运行 `references/README.md` 中的 `scripts/check-bug-coverage.mjs --bug <需求目录>/bug.md --test-cases <需求目录>/test-cases.md --report <需求目录>/test-report.md [--fix]`；每个 D-xxx 必须在 `test-cases.md`「缺陷回归映射」登记回归 TC 与修复前红/修复后绿证据（不适用项需写明原因）；缺失项先用 `--fix` 生成骨架并补全回归用例（包括精确数据/断言），未覆盖不得提交报告或宣称本轮通过。
- 轮次：首测第 1 轮，之后第 2、3… 轮；`test-report.md` 回归记录倒序插入、概览更新最新轮次。修复后仍失败 → 缺陷状态改回「采纳（待修复）」并继续支线。
- **出口判定**：🔴 阻断缺陷清零、无阻塞/未执行遗漏且 `check-evidence --forbid-blocked` 通过 → 明确告知「测试通过，可以提交（rpx:commit）」；否则列出剩余阻断缺陷、阻塞/未执行与未覆盖项，**不得判定通过或提交**。

## 冒烟巡检流程（无需求模式）

适用：仅给 URL/页面/接口要求「打开看看/检查可访问性/登录态/环境冒烟」或定位不到需求目录。无需 design.md/README/test-report.md，**不写文档仓库、不自造需求目录、不 commit/push**。
1. 确定检查项：目标 URL（用户给出或 config 拼接）；默认只读：HTTP 状态、是否跳转登录页与登录方式、首屏元素/文案、console error、首屏接口状态码/脱敏返回、登录态有效性。
2. 环境准备：Step 0 配置解析（可缺省，用用户 URL）；登录态按 `references/env/auth-and-token.md` 获取；缺失时一次 `AskUserQuestion` 确认。
3. 执行：浏览器工具按 Step 4B 选择与降级；只读点击/切页，不点提交/保存/删除，不执行写接口；证据默认临时/对话内，不写入需求目录（用户要求保存除外）。
4. 输出：按 `references/templates/smoke-test-template.md` 在对话内给结论表（目标/环境/结果/阻塞/证据/建议）；遇登录拦截或工具不可用如实标「阻塞/未验证」，不标通过。
5. 发现疑似缺陷只列观察项，建议走需求自测或 `rpx:diagnose`，不改业务代码。

## 执行规则（速记）

1. 不改业务代码；不臆造预期；写操作与造数计划先经 `AskUserQuestion` 确认；只测非生产环境。
2. 敏感信息强制脱敏：报告/证据/脚本不出现明文密码、token、key、手机号、身份证、邮箱、内网 IP；Cookie/Token 只写占位/引用方式；启动日志含 Nacos 密码禁止整段复制。
3. `test-report.md` 唯一事实；更新时保留既有排版与「用户补充」（表格长单元格用 `<br>`，回归倒序，分点引导语加粗）。
4. 证据先行：无证据不标通过；关键接口用 `browser_network_request`/响应 JSON 核对业务码与字段，不只 HTTP 200。
5. 数据不残留：测试结束清理/恢复并做清理后校验，不可恢复的列入报告遗留。
6. 完整性门禁与用户确认门禁不可绕过；`check-testcases --mode api|ui` 与 `check-evidence --forbid-blocked` 有 ERROR 不提交；存在 `bug.md` 时 `check-bug-coverage` 有缺口不提交。
7. 范围克制：🟢 建议只针对本次变更/需求范围；不借测试扩散重构。
8. TAPD/原型优先：强制采集 TAPD（story/子需求/字段/附件/原型渲染截图）并入 `test-cases.md`「需求权威来源采集记录」；AC/预期以 TAPD/原型为第一来源，design 仅补执行细节，冲突/缺失须 `AskUserQuestion` 确认并回写。
9. Oracle 反例与独立评审：每条 P0 用例必须有能判错误实现失败的反例；执行前独立子 Agent 评审用例、报告前独立子 Agent 复核证据，结果写入「独立评审记录」；**评审不通过时按「独立评审不通过自动补强循环」自动补强用例/脚本并重新独立评审（≤3 轮），不得停下询问用户**；最终仍不通过不得判定通过。
10. 负面与数据一致性：每个 AC 至少 1 条负面/异常/边界用例；涉及列表/详情/统计/导出/落库/写操作必须有一致性/最终态断言；`check-testcases.mjs` 新增强制字段/章节，ERROR 不得执行或提交。
11. 改动分支×用例矩阵：每个改动接口/分支条件/枚举值/字段/SQL/公共逻辑调用方/前端交互都要在矩阵登记并映射 TC，条件两侧与受影响调用方必须覆盖；`check-testcases` 校验改动接口都在矩阵中。
12. 历史 bug 模式库：运行时读团队库（默认 `<docRepo.localPath>/qa/bug-patterns.md` 或 config `selftest.bugPatternsPath`；缺失时用 skill 种子初始化），`bug-patterns.md` 种子仅含 BP-01~BP-15；团队库全部 BP 项须逐项填表（适用关联 TC、不适用写原因）；新确认的可复用缺陷模式追加到团队库 `BP-16` 起（编号不重排、不改既有编号）。

## `state.md` 交接卡（收尾必须覆盖更新，≤80 行）

```markdown
# 交接卡：<需求名>
> 自动维护；最后更新：YYYY-MM-DD（rpx:selftest 第 N 轮）

## 当前阶段
- 阶段：开发自测（第 N 轮：首测/回归；形态：接口/UI）
- 代码状态：<项目 分支@提交；工作区是否干净>
## 任务进度
- 组 N <模块>：<已完成/进行中>（已完成 X/Y）
## 未关闭项
- 复查：<R-xxx 待修复 / 无>
- 测试：<T-xxx 待修复 / 无；未覆盖/待确认摘要>
- 缺陷：<D-xxx 待修复 / 无>
## 关键约定/决策（≤10 条：测试环境、测试直播间、账号、写操作遗留）
## 文档指针
- test-report.md（runId/概览）、test-cases.md、未覆盖项
## 下一步
- <rpx:apply 执行测试修复 / rpx:selftest 回归 / rpx:commit>
```

## 需求记忆（memory/）

- 受 `docRepo.autoMemory` 控制（默认开启）；文件 `YYYY-MM-DD-<branch.author>.md`，只写自己的记忆文件，保留既有内容。
- 值得写：测试环境约定与测试数据 ID、可复用定位/操作技巧与易坑、清理恢复坑、用户对范围/确认/数据修改的持续偏好（敏感凭证只写获取方式）。不写：用例清单、执行流水、已修复偶发问题、与文档重复的信息。
- 写后随报告一起 commit + push（仅 `git add <需求目录>/memory`）。

## 完成后告知用户

- 首测：报告路径、用例统计（通过/失败/阻塞/未执行）、缺陷分级与需定案清单、遗留数据；回归：本轮结果、已修复验证、新缺陷、阻断是否清零；冒烟：对话内结论表。
- 出口提醒：🔴 阻断清零且无阻塞遗漏 → 提示可 `rpx:commit`；否则列剩余阻断缺陷与未执行/阻塞用例。
- 定案后：回写位置/修复任务序号及用 `rpx:apply` 执行方式。
