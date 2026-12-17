---
name: reqsop-selftest
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:recover / rpx:review / rpx:selftest / rpx:selftest:dev / rpx:commit / rpx:merge / rpx:qa-submit / rpx:diagnose 等写法时即匹配对应 skill）。需求开发流程质量关卡——开发自测（编码之后、提交/合并/提测之前，通常在 rpx:review 之后、rpx:commit 之前执行；开发自测完成后才走提交/合并与 rpx:qa-submit 提测）：读取需求文档（design.md、apidoc-frontend.md、apidoc-backend.md、tasks.md、README.md）自动提取验收点生成测试用例，后端接口用 curl/HTTP 脚本验证、Web 页面（管理后台/H5）用 Playwright MCP 浏览器自动化执行，涉及写操作前必须向用户确认，产出 test-report.md 测试报告与 test/ 证据目录到需求目录并索引进 README；失败项分级、定案后回写 design.md 与 tasks（插入【测试修复】任务）走 reqsop-apply 修复，修复后再 rpx:selftest 回归；支持首测/回归、指定范围（只测接口/只测 UI/指定用例编号）；用户只给 URL/页面要求打开看看、检查可访问性或登录态时走轻量「冒烟巡检」模式（不写需求文档仓库）；用户说 `/rpx:selftest:dev` / `rpx:selftest:dev` / dev 浏览器自测时只执行 dev 环境模拟点击浏览器自测（跳过本地 8080 接口自测）。当用户说 rpx:selftest、rpx:selftest:dev、rpx:test（旧称，兼容触发）、reqsop-test（旧称，兼容触发）、开发自测、自动测试、生成测试用例并执行、跑一下接口/页面测试、回归测试、冒烟巡检时使用此 skill。
allowed-tools: Read,Write,Edit,Bash,Glob,Grep,Agent,AskUserQuestion,ToolSearch,DeferExecuteTool
---

# reqsop-selftest（开发自测）

reqsop 套件的开发自测环节：**编码之后、提交/合并/提测之前**执行，通常位于 `rpx:review` 之后、`rpx:commit` 之前（也可编码后直接触发）。主线流程：探索 → 设计 → 编码 → 复查 → **开发自测** → 提交 → 合并 → 提测（`rpx:qa-submit`）；自测发现问题后进入支线循环——定案 → 回写 tasks/design → `rpx:apply` 修复 → `rpx:selftest` 回归，直到阻断项清零。**开发自测通过后再走提交/合并与提测（rpx:qa-submit）。**

**定位与边界（先读）**：

- **测试不改业务代码**：本 skill 只生成用例、执行测试、产出 `test-report.md` 与证据文件；修复一律走「定案回写 → reqsop-apply」，自动获得功能分支铁律与编译校验。
- **test-report.md 是测试进度的唯一事实**：用例结果、缺陷状态、回归轮次全部以该文件为准（不凭会话记忆），跨会话续测/回归以文件为准。
- **设计文档是预期结果的依据**：design.md / apidoc-frontend.md / apidoc-backend.md / tasks.md 是断言基准；文档未写清的预期必须先向用户确认，不得自行臆断通过或失败。
- **安全红线**：默认只测 dev/test 等非生产环境；不执行破坏性 SQL；不在报告/脚本/日志中落明文密码、token、手机号等敏感信息；任何写操作前先确认。

## 参考文件与目录索引

> `references/` 分为 `env/`（环境/登录/CI）、`guide/`（用例设计/页面检查/证据核验）、`templates/`（报告/脚本/JSON 模板），完整说明见 `references/README.md`。

| 分类 | 文件 | 用途 |
|------|------|------|
| env | `references/env/test-env.md` | 两种自测形态、本地 8080 启动、测试直播间 ID、`selftest` 配置项、页面入口与证据路径、前端子需求归属 |
| env | `references/env/auth-and-token.md` | 被测端与项目、H5 测试账号、token 获取示例与解析、浏览器自动登录 Cookie、错误识别与凭据脱敏 |
| env | `references/env/ci-integration.md` | 分层套件（Tier0/1/2）、CI 命令、JUnit/artifact、UI Playwright 接入与隔离规范 |
| guide | `references/guide/test-case-design.md` | 验收点提取、改动接口清单（git diff 改动接口全覆盖）、用例设计、完整性门禁、**用户确认门禁**、`test-cases.md` 模板（改动接口清单/覆盖自检/确认记录）、数据造数七要素（基线/隔离/恢复/清理后校验）与接口 JSON 说明 |
| guide | `references/guide/ui-test-checklist.md` | dev 浏览器页面检查清单、定位优先级、截图顺序与证据规范 |
| guide | `references/guide/evidence-review.md` | runId 证据包规范、独立复核/审阅流程、失败分类与 flaky 处理 |
| templates | `references/templates/test-report-template.md` | 需求自测 `test-report.md` 模板 |
| templates | `references/templates/smoke-test-template.md` | 无需求「冒烟巡检」结论模板 |
| templates | `references/templates/api-test-cases.template.json` | 接口用例 JSON 模板（schema/tags/extract/write/cleanup） |
| templates | `references/templates/api-test-script-template.md` | 复杂接口测试脚本骨架、脱敏与断言模板 |
| templates | `references/templates/ui-test-script-template.md` | UI 用例固化 Playwright spec 模板与定位/自动等待规范 |
| templates | `references/templates/ui-evidence.template.json` | UI 浏览器形态结构化证据汇总模板 |
| templates | `references/templates/flaky-ledger.template.json` | Flaky 台账模板（owner/quarantine/到期/恢复记录） |
| scripts | `scripts/api-test-runner.mjs` | 接口测试通用执行器（参数严格校验+别名、token 预热与多级退避重试、expect 模板变量渲染、变量依赖裁剪、baseline 只读基线断言、setup/cleanup 阶段开关与 `--cleanup-only`/`--no-setup`/`--no-cleanup`、`--rerun-failed`、`--allow-write-ids` 细粒度写授权、H5 账号轮换 `$auto`、默认证据目录 `test/<runId>/`、JUnit） |
| scripts | `scripts/check-testcases.mjs` | `test-cases.md` 完整性校验（必备章节/AC↔TC 双向追踪/改动接口清单/预期精确非占位/UI 入口与点击目标/写用例恢复/写数据基线校验清理后校验/六维度覆盖自检/用户确认记录）+ `cases.json` 联动校验（编号存在性、写标记一致性、模板变量 extract 依赖、method/path 完整） |
| scripts | `scripts/validate-skill.mjs` | Skill 静态校验：frontmatter/内部引用/JSON 结构/脚本语法/行数 |
| scripts | `scripts/check-evidence.mjs` | 报告证据完整性校验：引用存在/非空/格式/重复哈希（防误截）/runId/证据核验；深度校验证据 `runId`（属于期望集合或已在报告正文注明历史轮）、`caseId` 与文件名一致、证据 `passed` 与报告结论一致 |
| scripts | `scripts/report-backfill.mjs` | 报告回填辅助：读取 summary JSON 自动回填 `test-report.md` 概览统计与用例表证据列（`--update-result` 同时回填结果）、`test-cases.md` 证据列，`--snippet` 输出回归记录草稿，支持 `--dry-run`/`--json` |
| scripts | `scripts/install-skill.mjs` | 安装/同步脚本：把技能同步到本机 IDE skills 目录（默认 `~/.codebuddy/skills/reqsop-selftest`，`--target` 指定）；同步前跑 `validate-skill.mjs`；`--check` 比对安装副本与仓库是否一致（不一致退出码 1）；`--dry-run` 预览 |
| evals | `evals/evals.json` + `evals/README.md` + `evals/results.template.json` | 技能触发/行为评测集、评测方法、基线结果记录模板 |

## 模式判定（先定模式）

开始前先区分两种模式，再进入对应流程：

| 模式 | 触发条件 | 输入 | 产出 |
|------|----------|------|------|
| 需求自测（首测/回归） | 能定位到需求目录（`yyyyMM/{author}/<需求名>/` 且有 design.md / test-report.md），或用户明确说某需求名/自测/回归 | 需求文档 + 环境/账号 | `<需求目录>/test-report.md` + `test/` 证据，走 Step 1~7 |
| 冒烟巡检（无需求） | 用户只给 URL/页面/接口，或说「打开看看/检查可访问性/登录态/环境冒烟」且定位不到需求目录 | 目标 URL + 登录态 | 对话内简版报告（格式见 `references/templates/smoke-test-template.md`），走「冒烟巡检流程」 |

- **不得为了套用需求自测流程而自造需求目录或 design.md**；找不到需求目录时按冒烟巡检处理（或先问用户需求名）。
- 冒烟巡检仍须执行 Step 0 配置解析与安全红线（只测非生产环境、登录态不伪造、敏感信息脱敏、写操作先确认），但不写文档仓库、不自动 commit/push。
- 冒烟巡检只做只读检查；发现疑似代码缺陷只在报告里列为观察项并建议走需求自测/诊断，不直接修改业务代码。

## 自测形态（两种）

自测按目标分为两种形态（可单独执行，也可组合；均适用于需求自测与冒烟巡检）：

| 形态 | 目标 | 工具 | 登录态 / Token |
|------|------|------|----------------|
| 本地接口自测 | 本地启动的后端服务接口（如 `userlive`、`livepage`、`imliveweb` 等项目的本机接口；端口**固定 `8080`**，`http://127.0.0.1:8080`，config `selftest.localApiPort` 默认 `8080`） | `curl` / HTTP 脚本（`references/templates/api-test-script-template.md`） | 按接口所属端获取 token：admin 接口（`userlive` 项目）用 `selftest.auth.admin` 的 `accountId` 调 `get_token`；H5 接口（`livepage`/`imliveweb` 项目）用 `selftest.auth.h5` 的 `encryptUserId` 调 `get_wx_token` |
| dev 环境模拟点击浏览器自测 | dev 环境页面（管理后台 / H5） | Playwright MCP / `agent-browser` 等模拟点击 | 打开页面自动注入 config `selftest.auth.admin` Cookie（`liveticket=accountId`、`UserCookieNew=userCookieNew`）自动登录；失败再 token 注入或人工扫码 |

- **测试直播间 ID**：`selftest.zbId`（`zbId` / `liveId` / `lid` / `zid` 同值，默认 `792271987`）。
- **命令入口**：**`/rpx:selftest` 默认执行「本地接口自测」**（固定 8080，仅接口用例/接口验收点，不启动浏览器）；**`/rpx:selftest:dev` 执行「dev 环境模拟点击浏览器自测」**（跳过本地接口自测：不检查/启动 8080、不跑接口脚本，仅生成并执行 UI 类型用例或页面交互验收点）。用户显式要求「接口+UI / 全量」时 `/rpx:selftest` 可同时执行两种形态；仅执行一种形态时，另一种形态的验收点/用例在报告中标注「未执行（由另一入口执行）」。若 `/rpx:selftest:dev` 参数是 URL/页面，则按冒烟巡检流程仅做只读浏览器检查。
- **Token 获取细节**（接口地址、请求头/请求体、5 个 H5 测试账号与角色/用户ID）见 `references/env/auth-and-token.md`；环境/页面入口/配置见 `references/env/test-env.md`；token 仅存内存/临时环境变量，禁止落盘、提交或写入报告；获取失败时按 `references/env/auth-and-token.md`「失败处理」询问用户或请用户手动登录，不得伪造登录态。
- 用户可通过入口或参数指定形态：`/rpx:selftest` 默认本地接口自测、`/rpx:selftest:dev` 默认 dev 浏览器自测；参数「接口+UI / 全量」同时执行两种形态，也可显式说「本地接口自测」「dev 浏览器自测」「只测接口」「只测 UI」覆盖默认。

**本地接口自测：8080 端口检查与启动**

- **端口固定 `8080`**：本地接口基地址 `http://127.0.0.1:8080`（config `selftest.localApiPort`，默认 `8080`）；开始前先探测 8080 是否已启动（`curl -sS -o /dev/null -w "%{http_code}" http://127.0.0.1:8080/` 或 Windows `netstat -ano | findstr :8080` / Linux `lsof -i :8080`）。
- **8080 未启动时**：
  1. 根据需求文档/README「上线清单 → 发版项目」与接口所属项目确定需要启动的后端应用（项目/模块），在对应项目中用 Grep 查找 `@SpringBootApplication` 注解类，取得启动类全限定名与模块路径；
  2. 将「8080 未启动 + 需启动的应用（项目/模块 + 启动类）」用 `AskUserQuestion` 告知/询问用户（用户也可自行启动）；
  3. 用户同意或授权自动启动时，运行该 `@SpringBootApplication` 注解类的 `main` 方法（如模块内 `mvn spring-boot:run -pl <module>` / `mvn -f <module>/pom.xml spring-boot:run`，或 IDE/标准启动方式），以后台进程启动并把输出重定向到独立启动日志文件，记录 PID 与日志路径；轮询 8080 或日志中的 `Started <Application>` 就绪后再执行接口用例。**Windows 下若启动日志出现 Nacos YAML 解析的 `MalformedInputException` / `YAMLException`（配置含中文），需给 JVM 加 `-Dfile.encoding=UTF-8`**（如 `mvn spring-boot:run "-Dspring-boot.run.jvmArguments=-Dfile.encoding=UTF-8"`）。
  4. 启动失败或 8080 被其他进程占用时，停下来向用户报告对应应用与端口占用情况，**不要强杀非本 skill 启动的进程**。**启动日志会打印 Nacos 完整配置（可能含 Redis/DB 密码等），禁止把原始启动日志复制到 `test/`、报告或对话中**；只摘取脱敏后的错误摘要（如异常类型与占位符名）。
- **收尾**：本 skill 自动启动的服务在测试结束后按记录的 PID 停止（用户明确要求保留时除外）并清理临时日志；用户自行启动的服务不擅自停止。
- **测试中途服务停止**：每次关键批次/用例执行前或遇到连接拒绝时先确认 8080 仍可访问；若服务中途被停止或启动任务被用户取消，**不要擅自重启**，将剩余用例标为「阻塞/未执行」、在报告中说明原因，并向用户确认是继续启动服务还是先产出部分报告。

## 环境配置（Step 0，最先执行）

- 读取环境配置文件 `reqsop-config.yaml`（以下简称 config）。**配置解析顺序（命中即用）**：
  1. 环境变量 `REQSOP_CONFIG` 指定了配置文件路径 → 直接使用；
  2. 套件 CLI 已全局安装 → 执行 `reqsop config`（输出当前目录生效的配置文件路径；`reqsop config --cat` 连内容一并输出），读取其输出的路径；
  3. CLI 不可用 → 执行固定脚本逐级向上查找（从当前工作目录到文件系统根，越近的 `.reqsop/reqsop-config.yaml` 优先级越高；按平台二选一）：
     - bash/zsh：
     ```bash
     d="$(pwd)"; while :; do [ -f "$d/.reqsop/reqsop-config.yaml" ] && { echo "$d/.reqsop/reqsop-config.yaml"; break; }; [ "$d" = "/" ] && { echo "$HOME/.reqsop/reqsop-config.yaml"; break; }; d="$(dirname "$d")"; done
     ```
     - Windows PowerShell：
     ```powershell
     $d = (Get-Location).Path; while ($true) { $c = Join-Path $d ".reqsop\reqsop-config.yaml"; if (Test-Path $c) { $c; break }; $p = Split-Path $d; if ($p -eq $d) { Join-Path $env:USERPROFILE ".reqsop\reqsop-config.yaml"; break }; $d = $p }
     ```
  4. 兜底：直接读取公共配置 `~/.reqsop/reqsop-config.yaml`（Windows 为 `%USERPROFILE%\.reqsop\reqsop-config.yaml`）。
  5. **兼容旧路径**（仅当前 4 步均未命中时尝试）：当前项目根 `.codebuddy/reqsop/reqsop-config.yaml`、`reqsop/reqsop-config.yaml`，以及全局 `~/.codebuddy/reqsop/reqsop-config.yaml`、`~/.claude/reqsop/reqsop-config.yaml`；命中即用，**禁止用 Glob / grep / find / 递归遍历搜索配置文件**。

  **合并语义**：命中项目级配置（`<项目>/.reqsop/reqsop-config.yaml`）即整体替代公共配置，不做字段合并；项目级配置含本地路径等私密信息，**建议加入项目 `.gitignore`**。配置不存在时提示用户复制 skill 仓库根目录的 `reqsop-config.template.yaml` 为 `~/.reqsop/reqsop-config.yaml`（或按需在项目下创建 `.reqsop/reqsop-config.yaml`）并填写，**未配置前不得继续**（例外：冒烟巡检模式若配置文件不存在，可用用户给出的 URL/参数继续开展只读检查，但安全红线不豁免）。
- 本 skill 使用的 config 项：文档仓库路径/远程/主分支（`docRepo`）、工作区根目录（`workspace.root`）、author（`branch.author`）、需求记忆开关（`docRepo.autoMemory`）、测试配置（`selftest`：环境地址 `webBaseUrl`/`apiBaseUrl`、H5 域名与入口 `h5BaseUrl`/`h5Entry`、本地接口端口 `localApiPort`（默认 `8080`）、管理后台入口 `adminEntry`、测试直播间 ID `zbId`（默认 `792271987`）、确认写操作 `confirmWrite`、浏览器工具 `browserTool`、token 获取 `auth`（admin `accountId` / H5 `encryptUserId` 与测试账号）、登录态引用 `login`（方式/凭证环境变量名/登录态文件/脱敏账号提示）、只读查库 `db`，均为可选，缺省由执行时交互确认或取默认值；**冒烟巡检模式不需要 `docRepo`**）。

## 上下文与读取纪律（省上下文，强制）

- **禁止整文件通读大文档**（design.md / apidoc-frontend.md / review.md / test-report.md / test-cases.md 可能上百 KB）：先 `reqsop digest <需求目录>`（`reqsop` 未全局安装时用 `node ~/.reqsop/bin/reqsop.js` 等价调用） 看摘要与章节目录，再按 `reqsop section <文件> "<标题关键词>"` 或 Grep 标题定位 + Read(offset/limit) 只读目标接口/页面相关小节；CLI 不可用时用 `sed -n` / PowerShell 切片。生成用例需要覆盖接口时，用 `apidoc` 的章节目录（`reqsop index`）定位接口标题后逐接口切片，不整篇读对接文档。
- 本 skill 的读取范围：design.md「用户补充」+ 关键设计决策/边界；目标接口/页面对应的 design 小节与 apidoc 接口小节；review.md 仅概览 + 状态清单（不读明细全文）；test-report.md 仅概览/缺陷/未覆盖项 + 最近回归记录（不读全部用例明细表）；tasks 主索引 + 范围内组子文件。
- 同一文件已读片段复用，不重复 Read；不把长文档原文回贴到对话；回复只给结论、证据路径与缺陷编号。
- 需求记忆读取：`docRepo.autoMemory` 为 false 时跳过；优先读最近 2 个 `memory/*.md`，更早记忆按需再读。
- 收尾必须更新需求目录 `state.md` 交接卡（结构见下），随 test-report.md 一并 commit + push。

## state.md 交接卡（收尾必须维护）

`state.md` 是供 `rpx:recover` 快速恢复的轻量快照（≤80 行，**覆盖更新**，不追加历史），每次 selftest 收尾时更新并随报告一并 commit + push，固定结构：

```markdown
# 交接卡：<需求名>
> 自动维护（供 rpx:recover / 各 rpx 命令快速恢复）；最后更新：YYYY-MM-DD（rpx:selftest 第 N 轮）

## 当前阶段
- 阶段：开发自测（第 N 轮：首测/回归；形态：接口/UI）
- 代码状态：<项目 分支@最新提交；工作区是否干净>
## 任务进度
- 组 N <模块>：<已完成/进行中>（已完成 X/Y）
## 未关闭项
- 复查：<R-xxx 采纳待修复 / 无>
- 测试：<T-xxx 待修复 / 无；未覆盖/待确认项摘要>
- 缺陷：<D-xxx 待修复 / 无>
## 关键约定/决策（≤10 条：测试环境、测试直播间、账号、写操作遗留）
- ...
## 文档指针
- test-report.md（runId、概览）、test-cases.md、未覆盖项
## 下一步
- <如 rpx:apply 执行【测试修复】T-xxx / rpx:selftest 回归 / rpx:commit>
```

## 输入与前置条件

- **需求文档仓库**（仅需求自测模式需要）：本地路径取 config `docRepo.localPath`，需求目录 `yyyyMM/{author}/<需求名>/`（author 取 config `branch.author`），必须存在 design.md；建议同时有 tasks.md、前后端对接文档与 README.md，缺失时按现有文档降级并在报告中注明。**只给 URL/页面且无需求目录时走「冒烟巡检流程」，不要求需求文档。**
- **测试范围**：默认覆盖 README「上线清单 → 发版项目」中的项目与需求文档涉及的接口/页面；可通过参数限定（如「只测接口」「只测 UI」「只跑 TC-003」「回归」）。
- **测试环境与账号**：优先读 config `selftest` 与 README/design.md 中记录的环境地址；测试账号、登录态（Cookie/Token/验证码）缺失时必须向用户确认，**不得猜测或使用生产账号**；登录态引用优先读 config `selftest.login`（方式/凭证环境变量名/登录态文件/脱敏账号提示）。
- **浏览器自动化工具**：Web UI 测试优先使用 Playwright MCP（工具名形如 `mcp__Playwright__browser_navigate`/`browser_snapshot`/`browser_click`/`browser_evaluate`/`browser_take_screenshot`/`browser_console_messages`/`browser_network_requests`；在部分客户端为延迟加载工具，需先 `ToolSearch` 再 `DeferExecuteTool`）；按 config `selftest.browserTool` 可指定 `playwright-mcp`（默认）/ `agent-browser`（支持 `--headed` 有头模式供人工登录）/ `ide-browser`（IDE 内置浏览器 `BrowserNavigate`/`BrowserSnapshot`/`BrowserTakeScreenshot`/`BrowserConsole`/`BrowserNetwork`，客户端提供时可用）/ `none`；工具不可用或启动失败时按 Step 4B「浏览器工具与登录态」排查与切换，全部不可用时降级为接口/HTTP 检查并明确告知用户 UI 用例未执行，不得标记为通过。
- **写操作授权**：config `selftest.confirmWrite` 默认 `true`；为 `true` 时，任何会改变业务数据的操作（新增/修改/删除/提交订单/兑换/退款/发放/配置保存等）执行前必须用 `AskUserQuestion` 获得用户确认并记录授权范围；用户在某次会话中明确「允许修改数据」时，仅对该范围/该环境有效，仍须遵守数据清理与恢复要求。**无论 `confirmWrite` 取值如何，`test-cases.md` 的用例范围/预期/造数计划/写操作授权都必须先经 `AskUserQuestion` 确认（见 Step 3 用户确认门禁）**。

## 工作流程

### Step 1: 定位需求、确定模式与范围

- 从用户输入、当前分支或需求名定位需求目录：用户给 TAPD 链接时先解析 `tapd_fe/<workspace_id>/story/detail/<story_id>`（或 `prong/stories/view/<id>`），用 TAPD MCP（`get_stories_or_tasks`）或链接中的 story_id 在 `docRepo` 中 grep 需求 ID/需求名定位需求目录。需求自测模式开始前同步文档仓库（`git pull --rebase origin <config.docRepo.baseBranch>`）；**若文档仓库有未提交改动或本地落后，切勿丢弃/覆盖未提交改动**，可先 `git fetch origin <config.docRepo.baseBranch>` 核对当前需求目录是否与远端一致，一致则继续并在报告中注明未拉取原因，不一致再请用户处理。**若用户只给 URL/页面/接口且定位不到需求目录（无 design.md），不要自造需求目录，直接走「冒烟巡检流程」。**
- **确定模式**（进入需求目录后第一件事）：
  - **首测模式**：当前入口形态尚未生成用例或尚无可执行结果 → 按 Step 2~5 生成该形态用例、执行、产出报告；
  - **回归模式**：已有 `test-report.md` 且当前入口形态已有执行结果 → 先读概览、缺陷清单、未覆盖项、用户补充、最近回归记录（**不整文件通读全部用例明细表**，目标用例按 TC 编号 Grep 定位），只回归「已修复缺陷关联用例 + 受影响范围 + 增量变更涉及用例」，不重新全量执行；用户明确要求全量回归时除外；
  - **双入口补测**：同一需求首测可能先用 `/rpx:selftest` 做本地接口自测、再用 `/rpx:selftest:dev` 做 dev 浏览器自测（或反向）。已有 `test-report.md` 但**当前入口形态尚未生成用例/全部为「未执行」**时，按该形态首测处理（生成用例、用例编号接续、执行并更新同一份报告），不要误判为只回归已修复缺陷；两个入口都执行完成后才是完整首测报告。
- **确定范围**：
  - `/rpx:selftest` 无参数默认覆盖需求文档涉及的**接口验收点**（只执行接口形态）；`/rpx:selftest:dev` 无参数默认覆盖**页面/UI 验收点**（只执行浏览器形态）；
  - 用户显式要求「接口+UI」「全量」时覆盖接口与 UI 两种形态的验收点；
  - 支持「只跑 TC-003」「只测项目 X」「回归」等指定方式。
- 读取 README.md「上线清单 → 发版项目」表拿到各项目的功能分支与源分支，以及「文档索引」中已生成的文档清单。

### Step 2: 收集上下文与测试环境

按优先级依次读取：

1. **design.md 的「用户补充」章节**——最高优先级约束，测试预期不得违背；回归时 test-report.md 的「用户补充」章节同等待遇。
2. **design.md**（关键设计决策/边界 + 目标接口/页面对应小节，用 `reqsop section` 切片）+ **apidoc-frontend.md**（目标页面/接口/文案/交互约定，按接口标题切片）+ **apidoc-backend.md**（目标接口入参出参、错误码、上下游、Kafka/Job）+ **tasks.md** 及范围内组子文件。
3. **README.md**：上线清单（发版项目/DDL/Nacos/Kafka/Job）与文档索引；确认测试对象所在环境。
4. **review.md**（存在时）：概览 + 问题状态清单 + 用户补充，避免把已忽略项误判为缺陷（不读明细全文）。
5. **memory/**（config `docRepo.autoMemory` 为 false 时跳过；优先读最近 2 个文件）：历史踩坑、测试账号/环境约定、易错点。
6. **代码与变更范围（本地接口自测必做）**：按需阅读接口 Controller/DTO/VO/Service 实现、前端页面代码，确认接口路径/字段/文案；用 `git diff --name-only <源分支>...HEAD` **加工作区未提交改动 `git diff --name-only`** 列出全部改动文件，逐个定位改动的 Controller/接口（`@RequestMapping/@GetMapping/@PostMapping` 等），并评估 DTO/VO/Service/公共组件/Mapper 改动波及的其它接口，形成**改动接口清单**（方法+路径、改动文件:行号、改动性质：新增/修改/删除/受公共逻辑波及、影响范围、关联用例）；**本次改动的任意接口都必须有测试用例覆盖**（不能只测 design/apidoc 写到的接口；修改接口覆盖改动点+正向回归，删除接口验证不可用/返回预期错误，共享逻辑波及接口补回归用例；确实无法实测须列入未覆盖项写明原因并经用户确认）。

**环境信息收集**：整理测试所需的环境地址（接口基地址、管理后台/H5 入口）、测试直播间 ID（`selftest.zbId`，默认 `792271987`）、测试账号/登录态、测试数据（租户 ID、商品/活动 ID、测试用户等）。缺失项集中用 `AskUserQuestion` 向用户确认（可一次多问），拿到后再执行；**登录态优先按 `references/env/auth-and-token.md` 用 `selftest.auth` 运行时获取 token（admin 接口/userlive 用 `get_token`，H5 接口/livepage/imliveweb 用 `get_wx_token`；token 仅存内存/临时环境变量，不写入报告），或由用户提供 Cookie/Token/手动登录，不得在报告中记录明文凭证**。

**页面入口与前端范围识别**：管理台入口取 `selftest.webBaseUrl` + `adminEntry`；H5 入口取 `selftest.h5BaseUrl`（与管理台域名可能不同），具体路径从需求文档/前端项目路由补齐（注意 history 路由 base 如 `/live/m/...` 与查询参数如 `zbid`）。同时按 README「发版项目」/design「涉及项目」确认前端子需求是否在本次发版范围、是否已在 dev 部署：若前端由独立子需求负责且未上线，UI 缺口/失败要在报告与缺陷中注明前端子需求 ID 与归属（可按「阻塞/待前端上线」处理），避免误判为本次后端代码缺陷。

### Step 3: 自动生成测试用例

从需求文档提取验收点，生成用例（全局递增编号 `TC-001`、`TC-002`…，回归新增用例接续编号，不复用已删除编号），覆盖维度：

| 维度 | 说明 |
|------|------|
| 正常流程 | 主流程/核心接口/核心页面交互的预期结果 |
| 边界与校验 | 空值、最小值/最大值、越界值、格式校验、状态边界、数量上限等 |
| 异常与权限 | 未登录/无权限/分类不满足/参数非法/重复操作/超限拦截的提示与状态 |
| 数据一致性 | 接口返回与页面展示、DB/缓存/流水/库存等是否一致（只读校验） |
| 回归影响 | 本次改动可能波及的既有功能（关联接口、页面、上下游） |
| 幂等/并发（如适用） | 重复提交、重复消费、并发扣减等（仅在需求涉及且可安全构造时） |

**用例必备字段**：编号、类型（接口/UI/数据校验）、关联需求/接口/页面、前置条件、步骤、预期结果、测试数据、是否写操作、执行方式。

**用例生成规则**：
- 预期结果必须来自需求文档或代码事实（写明出处），文档未明确处标注「待确认」并先问用户，不得自行编造；
- 用例必须可执行、可断言，避免「页面正常」「功能可用」这类模糊描述；文案/错误码/字段值写准确；
- **数值/默认值字段严格断言**：文档要求默认 `0`、非空或固定值的出参，实际返回 `null`/缺省/类型不符必须判失败，不得用真值判断放过；
- **分页出参按文档断言并核对实际包装**：项目统一分页可能为 `PageVO{data,total}` 而非文档写的 `list,total`；按文档预期判定，若实际字段名/结构不一致则登记为「文档与实现不一致」缺陷并请用户确认改文档还是改代码；
- **数据前置核查**：列表/详情页面用例需先确认测试账号是否有数据；无数据时优先换有数据测试账号，需造数必须先获写操作授权；仍无法准备数据的条目断言标「阻塞/未执行」并单独说明，不能把「页面级失败」与「数据缺失未验证」混为一谈；
- 写操作用例单独标记 `[写]`，并注明数据恢复方式；造数必须记录造数前基线、造数后校验、清理后校验（见 `references/guide/test-case-design.md` 第四节）；
- **先设计、后执行**：首测按 `references/guide/test-case-design.md` 先产出 `<需求目录>/test-cases.md`（验收点矩阵 `AC-001…` + 用例清单 `TC-001…` + **改动接口清单**，含优先级 `P0/P1/P2`、关联验收点、精确预期、写操作恢复与证据规划、覆盖自检表、用户确认记录），再开始执行；**验收点必须同时来自需求文档、设计问题与代码改动**（design 的关键设计决策/非目标/边界/异常回滚/兼容、review.md 已采纳问题需防复发、已忽略写原因、待确认先问用户、git diff 改动接口逐一登记并关联用例）；**改动接口必测（本地接口自测硬性）**：每个改动接口至少关联 1 条 TC（新增测主流程+边界+异常；修改测改动点+正向回归；删除验证不可用/预期错误；公共 Service/DTO/Mapper 波及接口补回归）；无接口改动时在「改动接口清单」写「无改动接口（原因：...）」；**必须写清测试数据来龙去脉与造数计划**（来源/现状确认方式/造数前基线/造数操作或复用已有/造后校验/恢复清理/清理后校验，写操作造数前先确认授权）；**UI 用例必须写清页面入口 URL/路由与具体点击路径**（菜单/Tab/按钮/输入框/弹窗标题/选项文案，必要时附 selector），不得只写「打开页面/点击筛选」；**覆盖自检表必须逐项填写六维度**（正常流程/边界与校验/异常与权限/数据一致性/回归影响/幂等并发），不涉及须写 `N/A（原因：...）`；执行时先 P0 主链路，再 P1 边界/异常/兼容，最后 P2 建议；
- **用户确认门禁（强制，未确认不得执行）**：生成或更新 `test-cases.md` 后（首测及回归新增用例/新增造数项），**必须**用 `AskUserQuestion` 向用户确认：① 验收点/用例范围与优先级、未覆盖/待确认项处理意见；② 关键预期结果与出处（含文档与实现不一致/文档未写清项）；③ 造数与写操作计划（每个写数据项的变更对象/接口/入参/是否可逆/恢复方式/预估遗留）；④ 写操作授权范围（仅对该范围/环境/本次会话有效）。用户说「直接跑」也不豁免确认，可合并一次多问但必须有确认动作；用户调整意见先回写 `test-cases.md` 再执行；确认时间/方式/范围/授权/调整写入 `test-cases.md`「用户确认记录」并同步 `test-report.md`。执行中发现需新增写操作/造数项、修改预期或无法覆盖验收点时，必须再次 `AskUserQuestion` 确认；
- **完整性门禁**：进入执行前及提交报告前必须运行 `node <skill目录>/scripts/check-testcases.mjs --file <需求目录>/test-cases.md`，确保 AC↔TC 双向覆盖、**改动接口清单每个接口均关联 TC**、预期精确无占位、UI 用例有入口与点击目标、`[写]` 用例有恢复登记、写数据有基线/造数后校验/清理后校验、覆盖自检六维齐全、有用户确认记录；存在 ERROR 不得执行或提交；覆盖/预期/数据计划有缺口时先补齐并请用户确认；
- **报告回填**：执行结果按 `references/templates/test-report-template.md` 写入 `<需求目录>/test-report.md`（含验收点覆盖与用例结果）；回归复用 `test-cases.md`，按缺陷/受影响范围筛选执行并接续编号，不重新全盘设计（新增用例/新增造数项仍须用户确认与完整性校验）。

### Step 4: 执行测试

**A. 接口测试**

- **优先使用通用执行器**：把接口用例写成 JSON（模板 `references/templates/api-test-cases.template.json`，建议保存为 `<需求目录>/test/cases.json`），运行：
  `node <skill目录>/scripts/api-test-runner.mjs --cases <cases.json> --base-url http://127.0.0.1:<localApiPort> [--run-id <runId>]`
  执行器默认把证据与产物写入 `test/<runId>/`（`<TC-id>-response.json`、`api-summary.json`、`api-junit.xml`；`--evidence-dir <目录>` 显式指定目录时按该目录输出，`--out`/`--junit` 可分别覆盖）；自动读取 config `selftest`、按需获取并复用 admin/H5 token（token 预热 + `nbf` 延迟按 `--auth-retries`（默认 3）与 `--auth-retry-delay`（默认 `2000,4000,8000` 毫秒）逐级退避重试，单次最长等待 20s，证据记录 `authRetries` 与 `failureType`）、按 `expect` 严格断言（`httpStatus`/`jsonPath`/`schema`（支持 `additionalProperties:false` 严格字段）/`bodyContains`，`expect` 中的字符串/对象值支持模板变量渲染，整值 `{{var}}` 保留原始类型）；支持 `--only <ids>`、`--priority P0,P1`、`--tag smoke`、`--zb-id <直播间ID>`（覆盖 config `selftest.zbId`）、`--config`、`--junit <file>`；过滤主用例时自动补齐被选中用例依赖的 extract 变量提供用例（变量依赖裁剪）；用例文件顶层可写 `baseline` 只读基线断言（先于 setup 执行，失败则 setup/主用例不执行，不允许 `write:true`）；`--no-setup`/`--no-cleanup`/`--cleanup-only` 控制阶段（`--cleanup-only` 仅执行 cleanup 用于收尾，与 `--no-cleanup` 互斥）；`--rerun-failed <summary.json>` 仅重跑上次失败/阻塞用例（自动补齐变量依赖）；H5 `account` 支持 `"$auto"` 或数组按用例轮换账号（证据记录 `account`）；模板变量支持 `{{zbId}}`/`{{accountId}}`/`{{encryptUserId}}`/`{{h5PageUrl}}`/`{{runId}}`，用例可用 `extract: {"变量名":"响应路径"}` 把响应字段存入运行上下文供后续/cleanup 用（如 `{{createdId}}`）；用例可声明 `"write": true`，runner 在未显式 `--allow-write`（或 `REQSOP_ALLOW_WRITE=1`）时会拒绝执行并退出码 3，写授权可细化为 `--allow-write-ids <TC-id,CL-id>`（只授权指定 ID，未授权写用例仍退出码 3；也可用 `REQSOP_ALLOW_WRITE_IDS`）；用例文件顶层可写 `setup` 造数用例与 `cleanup` 用例数组，无论主用例成败都会执行（清理失败同样退出码 1；baseline 失败时不执行 setup/main/cleanup）；默认仅允许 localhost/dev/test/pre/uat/sit/staging 等非生产主机，其他 host 需显式 `--allow-host <host>` 或确认后用 `--allow-non-test-host`。**所有参数均严格校验（支持 kebab-case 与 camelCase 别名，如 `--zbId` 等价 `--zb-id`）：未知参数、缺少取值、非法取值直接报错并退出码 1，不再静默忽略**。执行器不支持的复杂场景再用下方临时脚本补测。详见 `references/env/ci-integration.md`。
- **测试数据写操作清理**：凡造数/改配置的用例，必须在 cases JSON 顶层 `setup` 写前置造数用例（`write:true`）并在 `cleanup` 中写恢复用例（或等价 teardown），保证失败也会执行；`setup` 失败时主用例标阻塞不执行、`cleanup` 仍执行；清理结果与清理后校验记入 `test-report.md`「测试数据与恢复」，清理失败不得掩盖主用例原始结果。造数与写操作必须先经用户确认（见 Step 3 用户确认门禁）并记录基线。
- **特殊/复杂接口用例**：使用 `curl` / 脚本（Python/Node/Shell 均可）调用测试环境接口；认证方式按接口要求（Header token / Cookie / 签名 / 开放平台签名等），脚本中凭证从环境变量或临时变量读取，**不写死、不入库**；本地接口自测基地址为 `http://127.0.0.1:8080`，调用前先按「本地接口自测：8080 端口检查与启动」确认 8080 已就绪；本地接口自测或 dev 接口调用前按被测端从 `selftest.auth` 获取 token（admin 接口/userlive → `POST {auth.baseUrl}{auth.admin.tokenPath}`；H5 接口/livepage/imliveweb → `POST {auth.baseUrl}{auth.h5.tokenPath}`，请求头/体与测试账号见 `references/env/auth-and-token.md`），token 仅存内存/临时环境变量，从响应 **`dataObj.token`** 解析且不打印全文；请求头通常为 **`Authorization: Bearer <token>`**（裸 token 或缺前缀会报「暂未登录~」，无效 token 可能返回 `code=400/抱歉,验证失败！`；token `nbf` 可能比本机时间晚数秒，首次 400 可等 4~5s 重试一次再判失败）；脚本结构、脱敏与断言写法参考 `references/templates/api-test-script-template.md`。
- 断言：HTTP 状态码、业务 `code`/`isok`/`msg`（注意成功可能为 `isok=true, code=0, dataObj`，失败可能为 `code=1 + msg/Msg` 或 `code=400`）、关键 `dataObj` 字段、列表/分页结构（核对 `PageVO` 的 `data`+`total`，与文档不一致按缺陷记录）、副作用（订单/流水/库存/配置等，只读查询验证）；**数值/默认值字段严格校验 `null/0/缺省`**，不能把 `null` 当作默认值 0 放过。
- 保存关键请求/响应证据（脱敏后）到 `test/` 目录，文件名体现用例编号（如 `test/TC-003-response.json`）。
- 需要查库验证时仅执行只读 SQL（SELECT/SHOW/DESCRIBE/EXPLAIN），禁止 UPDATE/DELETE/DDL。查库工具优先读 config `selftest.db`：`tool=mysql-mcp` 时经 `ToolSearch` + `DeferExecuteTool` 调用 MySQL MCP（仅查询类工具）；`mysql-cli` 时从环境变量取只读连接串；**未配置或连接不可用时向用户确认，不自行猜测连接信息/找库**；查询结果脱敏后存入证据。

**B. Web UI 测试（Playwright MCP / 浏览器工具）**

- 页面用例设计与执行先按 `references/guide/test-case-design.md` 与 `references/guide/ui-test-checklist.md` 逐项检查（入口/登录、首屏、列头/筛选、弹窗/回显、空态、控制台），避免无目的点击；执行前确认 `test-cases.md` 已写清页面入口与具体点击目标（菜单/Tab/按钮/输入框/弹窗标题/selector）以及数据前置/造数步骤。
- 打开目标页面 → 先 `browser_snapshot` 分析页面结构与 refs → 再交互（`browser_click`/`browser_fill`，大页面用 `browser_find` 缩小范围，等待状态用 `browser_wait_for`/状态断言，不用固定 sleep）；snapshot 过大时改用 `browser_evaluate` 提取可见文本/表头/下拉选项等只读断言依据；**截图不得与关闭弹窗/收起下拉/切换页面等改变状态的操作并行执行**：先断言目标状态已稳定 → 单独执行截图 → 再执行后续点击；每轮证据放入 `test/<runId>/`（或文件名带 `-<runId>`/`-rN` 后缀），不得覆盖历史轮证据。**Playwright MCP 的 `browser_take_screenshot` 只能写当前工作区允许路径（如 `.playwright-mcp/` 或工作区内相对路径），直接把文档仓库绝对路径传入会被拒绝（`File access denied: outside allowed roots`）**：先保存到工作区临时路径，再用 Bash 复制到 `<需求目录>/test/<runId>/`（文件名含用例编号），报告中用相对路径引用。
- 页面跳转/弹窗/接口调用通过 `browser_network_requests` 与 `browser_network_request` 核对实际请求参数与返回；**关键接口（如详情、拦截判定、提交订单、配置读取/统计）必须用 `browser_network_request`/本地数据核对业务 `code`/`isok`/关键 `dataObj`，不能只看 HTTP 200 或页面文案**；浏览器形态建议按 `references/templates/ui-evidence.template.json` 写 `test/<runId>/ui-evidence.json`（记录断言/网络业务 code/截图路径）。
- **控制台错误甄别**：读取 `browser_console_messages` 的 error 时先分辨业务错误与第三方 SDK/资源/CSP 错误（记录来源域名/文件）；第三方错误不直接登记为缺陷，业务错误须附证据并记入报告。
- 元素点击不稳定（被弹窗/浮层/链接干扰）时，先检查 `browser_snapshot` 或 `browser_find` 缩小范围，再使用稳定定位（role/name → label → placeholder → text → testid → 稳定短 CSS）；`browser_evaluate` 点击仅作最后兜底并记录原因，不用固定 `waitForTimeout/sleep`；操作后必须校验页面实际状态（URL/文案/弹窗/接口响应），防止误点跳转。
- **UI 固化与 runId**：首测确认过的关键 UI 用例按 `references/templates/ui-test-script-template.md` 固化到 `<需求目录>/test/ui/*.spec.ts`；若项目/环境具备 Playwright（`npx playwright --version` 可用），回归优先执行固化脚本并按 `references/env/ci-integration.md` 合并 JSON/JUnit 结果，无 Playwright 时再用 MCP 执行并注明「未固化脚本」；无依赖时先固化点击路径到 `test-cases.md`。同一批次浏览器/接口证据记录统一 `runId`（报告回归记录/证据摘要注明），写操作用例的造数/恢复要在失败时也执行清理；Playwright MCP 用于自动化/CI 时必须使用隔离 profile 或 `--isolated`，不复用个人浏览器 profile。
- **浏览器工具与登录态**：
  - **工具加载**：MCP 工具在部分客户端是延迟加载工具，先用 `ToolSearch` 查找（如 `browser_navigate`），再用 `DeferExecuteTool` 调用；实际工具名可能带前缀（如 `mcp__Playwright__browser_navigate`），以当前会话加载到的 schema 为准，不要假设裸名可直接调用。Playwright MCP 不可用时回退 `agent-browser`（需人工登录时用 `--headed`）或客户端提供的 IDE 内置浏览器（`BrowserNavigate`/`BrowserSnapshot`/`BrowserTakeScreenshot`/`BrowserConsole`/`BrowserNetwork`）。
  - **启动失败排查**：报 `Browser is already in use for ...profile, use --isolated to run multiple instances` 等 profile 占用错误时，先确认是否有残留浏览器/MCP 实例占用该 profile，让用户关闭或改用 `--isolated`/独立 profile，或切换 `agent-browser`/IDE 内置浏览器；**不要强行结束用户正在使用的普通 Chrome**。所有浏览器工具均不可用时，按「工具不可用」降级为 HTTP/接口只读检查，并在报告/结论中明确标注「页面未验证、仅 HTTP/接口响应」，不得把 UI 用例记为通过。
  - **登录拦截**：未登录跳转登录页（账号密码/验证码/微信扫码/SSO）时停下来，记录跳转结果与登录方式；请用户在浏览器窗口中手动完成登录（扫码页可截图给用户），或按下方注入方式提供登录态。**不得伪造登录态、不得猜测或使用生产账号**。
  - **登录态注入**：用户提供 Cookie/Token 时优先经环境变量/临时变量传入，不写入仓库、报告、脚本：前端 localStorage/sessionStorage 的 token 用 `browser_evaluate` 写入后刷新校验；Header Token（如 `Authorization`）用 HTTP 脚本/带 Header 的请求验证接口并单独标注页面断言未执行；**HttpOnly Cookie 无法用 `document.cookie` 注入**，请用户在该浏览器实例内手动登录或由客户端用 storageState 配置复用。扫码登录页提示用户扫码完成，不自动绕过。
  - **dev 页面自动登录 Cookie（优先）**：执行 `/rpx:selftest:dev` 打开 dev 页面后用 `browser_evaluate` 注入 config `selftest.auth.admin` 的登录 Cookie：`document.cookie = 'liveticket=' + accountId + ';path=/;'`、`document.cookie = 'UserCookieNew=' + userCookieNew + ';path=/;'`（`accountId` 取 `auth.admin.accountId`，`userCookieNew` 取 `auth.admin.userCookieNew`），注入后刷新或重新打开目标页面（停在 `#/login` 时需重新导航到目标 URL）；若页面在其它子域（如 H5 的 `wx-dev.vzan.com`），在该子域页面同样注入；Cookie 值只写入浏览器，禁止打印/写入报告与证据；仍跳转登录页时再走手动登录。
  - **登录态复用**：登录态文件路径/凭证环境变量名可登记在 config `selftest.login`；回归或再次执行前先校验登录态是否仍有效，失效再请用户重新登录，不在报告/日志打印 Cookie/Token 明文。
- 测试数据修改：`[写]` 用例执行前必须已获用户确认；执行后按用例注明的恢复方式清理/恢复（配置改回、测试关联移除、测试订单撤销/取消等），并在报告中记录恢复结果；无法恢复的须明确列出遗留数据。

**C. 执行纪律**

- 逐条用例记录结果：`通过` / `失败` / `阻塞`（环境/账号/依赖缺失）/ `未执行`；**没有证据不得标通过**。
- 用例失败时保留实际结果、复现步骤、请求响应/截图证据，登记为缺陷 `T-001`、`T-002`…（与 review.md 的 R-xxx、bug.md 的 Bug 分开编号）。
- 遇到环境不可用、登录缺失、预期与文档冲突、需要写操作授权等阻塞点，立即用 `AskUserQuestion` 向用户确认，不擅自跳过或改写预期。
- 全部用例执行完后核对测试数据恢复情况；遗留数据写入报告「测试数据与恢复」章节。
- **中途中断处理**：测试中途因服务被停止、启动任务被取消、环境不可用等中断时，先如实保存已执行结果与剩余用例的「阻塞/未执行」原因到 `test-report.md`（已发现的缺陷照常登记），再向用户汇报，不得把未执行用例当作通过。
- **证据核验与失败分类**：提交报告前按 `references/guide/evidence-review.md` 做证据核验——抽查 P0 证据文件/截图与正反向断言、对关键只读断言独立复跑/复核、核对 AC→TC→证据覆盖；**提交前运行 `node <skill目录>/scripts/check-evidence.mjs --report <需求目录>/test-report.md --expect-run-id <runId>`**（多个 runId 可用逗号分隔），检查报告引用证据存在/非空/格式正确/不同文件哈希不相同（防下拉/弹窗状态误截或复制错图）/runId 一致：证据 JSON 的 `runId` 必须属于期望集合或已在报告正文注明（历史轮证据），`caseId` 与文件名一致，证据 `passed` 与报告结果表「通过/失败/阻塞」结论一致；在测试概览记录 `runId`、证据核验结论（有子 Agent/第二模型时优先让独立审阅者只看证据与验收点复核并记录结论；无法独立审阅时注明「单 Agent 自检」）以及接口 JUnit/JSON 产物路径（默认 `test/<runId>/api-summary.json` / `test/<runId>/api-junit.xml`，CI 接入见 `references/env/ci-integration.md`）。可用 `node <skill目录>/scripts/report-backfill.mjs --summary <api-summary.json> --report <test-report.md> --test-cases <test-cases.md> [--update-result] [--round N] [--snippet]` 自动回填概览统计与用例表证据/结果列并生成回归记录草稿（不覆盖「用户补充」）。失败按 `failureType`（assertion/contract/auth/network/runner/selector/blocked）分类；不得为了变绿反复重试，重试后通过的 flake 用例需注明并登记 flaky 台账，不计为稳定通过。

### Step 5: 生成/更新 test-report.md 并推送

- **首测**：先按 `references/guide/test-case-design.md` 产出/更新 `<需求目录>/test-cases.md`（验收点矩阵 + 用例清单 + 数据计划 + 覆盖自检 + 用户确认记录），**经用户确认并运行 `check-testcases.mjs` 无 ERROR** 后再按 `references/templates/test-report-template.md` 生成 `<需求目录>/test-report.md`，章节包括：测试概览 / 测试用例与执行结果（含验收点覆盖）/ 缺陷清单 / 回归记录 / 测试数据与恢复 / 用户补充；**并同步在 README.md「文档索引 → 生成文档」追加** `- 测试用例：[test-cases.md](test-cases.md)` 与 `- 测试报告：[test-report.md](test-report.md)`（保留用户已修订内容）。
- **回归**：更新 `test-cases.md`（新增用例接续编号）；用 Edit 更新 `test-report.md`——本轮回归记录**插入「回归记录」节最前（倒序）**、更新用例结果与缺陷状态；**用例结果表的证据路径更新为最新轮 `test/<runId>/...`（历史轮证据保留不覆盖，回归记录注明 runId）**；**「用户补充」章节与既有排版必须完整保留**。
- 提交前必须运行 `node <skill目录>/scripts/check-testcases.mjs --file <需求目录>/test-cases.md`（自动联动校验同目录 `test/cases.json`：编号存在性、写标记一致性、模板变量依赖，可用 `--cases` 指定）与 `node <skill目录>/scripts/check-evidence.mjs --report <需求目录>/test-report.md --expect-run-id <runId[,runId...]>`（多轮/多 runId 用逗号分隔，或确保历史轮 runId 已在报告正文注明），任一有 ERROR 不得提交报告。
- 修改技能后可用 `node <skill目录>/scripts/install-skill.mjs` 同步到本机 IDE skills 目录（默认 `~/.codebuddy/skills/reqsop-selftest`），`--check` 校验安装副本是否与仓库一致。
- 证据文件放入 `<需求目录>/test/`（截图、录像、脱敏响应/日志），报告中用相对路径引用；避免提交过大的二进制文件，保留关键证据即可。**浏览器工具只允许写当前工作区路径时，先存工作区临时路径（如 `.playwright-mcp/`）再用 Bash 复制到 `<需求目录>/test/`**。
- **立即 commit + push**（无需用户确认）：
  ```bash
  cd <config.docRepo.localPath>
  git add <需求目录>/test-cases.md <需求目录>/test-report.md <需求目录>/README.md <需求目录>/state.md <需求目录>/test
  git commit -m "docs: <需求名>-测试报告<（第 N 轮回归时注明）>"
  git pull --rebase --autostash origin <config.docRepo.baseBranch>
  git push origin <config.docRepo.baseBranch>
  ```
  **只暂存当前需求目录**，不要带入文档仓库中其他无关未提交改动；本地落后远端或存在他人未提交改动时用 `git pull --rebase --autostash origin <baseBranch>` 同步后再推送；如遇冲突停下来告知用户，不强行覆盖。
- **收尾同步需求记忆**：测试报告提交后，按下方「需求记忆」把本次可复用信息（页面入口/登录态获取方式/定位技巧/易坑/范围约定，敏感凭证只写获取方式不写明文）写入当天 `memory/YYYY-MM-DD-<branch.author>.md` 并同样 commit + push（只暂存该 memory 文件），不得遗漏。

### Step 6: 缺陷定案与修复回写

- 汇报测试结论总览（用例总数/通过/失败/阻塞/未执行、缺陷分级统计、遗留数据），然后逐条（或分批）用 `AskUserQuestion` 让用户定案，**用户也可直接手改 test-report.md 的缺陷状态后说「继续」**（与 review.md 惯例一致，手改结果视为最终决定）。
- 缺陷分级：🔴 阻断（功能错误、需求未实现、数据不一致、核心流程不可用）/ 🟡 严重（边界/权限/幂等/性能/异常提示问题）/ 🟢 建议（文案/交互细节/优化项）/ ⚠️ 环境或预期待确认（非代码缺陷，需用户澄清）。
- 缺陷状态机：`待确认 → 采纳（待修复）/ 忽略（附理由）/ 已修复 / 已失效`；忽略须留理由且跨轮粘性（后续回归不得重新提出，除非用户主动翻案）。
- **定稿回写**（用户采纳后执行，一次性完成并 commit + push）：
  1. 若属设计级改动（改流程/接口/表结构），先按 reqsop-design 更新模式并入 design.md 对应小节（注明来源缺陷编号 T-xx）；普通代码缺陷写入对应 tasks 组子文件即可；
  2. 在对应组 tasks 子文件插入修复任务，**沿用点号扩展序号（如 2.1.1.1），格式**：`- [ ] 2.1.1.1 【测试修复|T-001】<任务描述>`；
  3. 提交信息：`docs: <需求名>-测试修复设计回写（T-001、T-002）`。
- **回写后提示**：用 reqsop-apply 执行修复（如「rpx:apply 只做 2.1.1.1」或「执行测试修复任务」）；apply 完成【测试修复】任务后会把 test-report.md 对应缺陷状态改为「已修复」。
- **缺陷回归沉淀与红→绿证据**：每个采纳缺陷必须关联或新增永久回归用例 `TC-xxx`（在 `test-cases.md` 与 `cases.json` 同步，关联缺陷编号/负责人）；缺陷修复前须有用例实际复现 FAIL 的记录（红，含失败断言/响应/截图证据），修复后用 `--only <ids>` 回归 PASS（绿）并保留红→绿证据；修前无法复现的缺陷标「待确认/无法复现」，不得直接标已修复。**禁止为了让测试通过而放宽/删除原断言**；确需调整预期时须先向用户确认并记录依据。
- **修复止损与 Flaky 台账**：同一缺陷修复尝试超过 3 轮仍失败时停止循环，交用户决策（附失败摘要：症状、复现命令、预期/实际、已排除假设、轮次 x/3）。重试后通过的用例注明 flake，并按 `references/templates/flaky-ledger.template.json` 记录（owner/首次/最近/失败类型/quarantine 状态/到期日）；quarantine 用例仍执行并记录，不得静默 skip 或无限重跑变绿。

### Step 7: 回归模式（续测）

修复编码完成后再次 `rpx:selftest`（或 `rpx:selftest 回归`）时：

- **只做三件事**：① 重跑「采纳且已修复」缺陷关联用例；② 执行受影响范围与上次回归后的增量变更用例；③ 记录新发现缺陷（编号接续）；先更新 `test-cases.md`（新增用例接续编号）并按其 `TC-xxx` 关联验收点定向执行，接口用例优先用 `scripts/api-test-runner.mjs --only <ids>` 批量重跑。
- **用户要求「复测 / 重跑 / 再跑一下」**：即使缺陷仍为「待确认 / 未修复」，也按现有 `test-cases.md` 对当前入口形态全量或指定范围复测（典型用于确认 dev 环境新部署）；仍失败则缺陷保持原状态（如「待确认」）并在回归记录注明复测日期/轮次/原因，不要强制只跑已修复项或拒绝复测。
- **轮次编号与概览**：首测=第 1 轮；之后每次复测/回归=第 2、3… 轮，`test-report.md` 回归记录倒序插入 `### 第 N 轮（日期，原因）`，历史轮次摘要保留；同时把「测试概览」更新为最新轮次/日期/统计/结论。
- **历史报告缺 test-cases.md 时先补建**：若已有 `test-report.md` 但需求目录尚无 `test-cases.md`，先补齐 `test-cases.md`——沿用历史报告中的 TC 编号与原范围，不重新编号；补充 `AC-xxx`、`D-xxx` 测试数据来龙去脉/造数计划（含基线与清理后校验）、页面入口/点击路径、覆盖自检与用户确认记录，在 README 文档索引补 `- 测试用例：[test-cases.md](test-cases.md)`，经 `check-testcases.mjs` 通过后再执行复测。
- **回归新增用例/造数项同样须确认**：回归中补充的新用例（接续编号）、新造数/写操作项必须先写入 `test-cases.md` 并用 `AskUserQuestion` 向用户确认范围、预期与造数授权，再执行；用户要求「复测/重跑」沿用既有已确认用例与数据计划时无需重复确认，除非超出原授权范围。
- **同用例混合结果拆分**：一条用例可能同时“主断言失败 + 依赖数据的子断言阻塞”（如页面缺少过期列判失败，同时测试账号无明细使条目字段无法验证）；验收点覆盖矩阵中必须按验收点拆开标注（如 AC-005 失败、AC-006 阻塞/未验证），不得用「失败」吞掉未验证项，也不得把阻塞记为通过。
- 不重新全量生成用例与执行无关用例（用户明确要求全量回归时除外）。
- 重跑仍失败 → 缺陷状态改回「采纳（待修复）」并注明原因，重新进入支线循环。
- **出口判定**：🔴 阻断缺陷清零、用例无阻塞遗漏 → 明确告知「测试通过，可以提交（rpx:commit）」；提交/合并后走 `rpx:qa-submit` 提测；未清零 → 列出剩余阻断缺陷与未执行/阻塞用例。

## 冒烟巡检流程（无需求模式）

适用：用户只给 URL/页面/接口要求「打开看看/检查可访问性/登录态/环境冒烟」，或定位不到需求目录时。不需要 design.md / README / test-report.md，**不创建需求目录、不写文档仓库、不自动 commit/push**。

1. **确定检查项**：目标 URL（用户给的，或 config `selftest.webBaseUrl` + `adminEntry` 拼接）；默认只读检查：HTTP 状态、是否跳转登录页与登录方式、首屏元素/文案、控制台是否有 error、首屏接口状态码与返回结构（脱敏）、登录态是否有效；用户要求测写操作时按「写操作先确认」处理。
2. **环境准备**：执行 Step 0；登录态/token 按 Step 4B「浏览器工具与登录态」及 `references/env/auth-and-token.md` 从 config `selftest.auth`/`login`/用户提供获取（admin 端用 `accountId` 调 `get_token`，H5 端用 `encryptUserId` 调 `get_wx_token`，默认 `zbId=792271987`）；缺失时用 `AskUserQuestion` 一次性确认（目标环境、登录方式/凭证引用、是否需要保存证据）。
3. **执行**：
   - 浏览器工具按 Step 4B 选择与排查（Playwright MCP → agent-browser/IDE 内置浏览器 → 降级 HTTP）；若做本地接口检查，先按「本地接口自测：8080 端口检查与启动」确认 8080 就绪；
   - 打开 URL → snapshot/截图 → 检查 console/network → 需要时只读点击/切页面；以实际页面状态与网络响应为准；
   - 只做只读检查，不点击提交/保存/删除等会改数据的按钮，不执行写接口；
   - 证据（截图/响应）默认放临时目录或对话内描述；仅在用户要求保存时写入指定路径（不得写入文档仓库需求目录）。
4. **输出**：按 `references/templates/smoke-test-template.md` 的格式在对话内给出结论（目标/环境/结果/阻塞/证据/建议）；遇到登录拦截或工具不可用要如实写「阻塞/未验证」及原因，不得标通过。
5. **后续**：冒烟发现疑似缺陷只列观察项，提示用户提供需求名走需求自测（Step 1~7）或 `rpx:diagnose`；不修改业务代码、不写 test-report.md。

## 执行规则（重要）

1. **不改业务代码**：本 skill 只测试并产出报告/证据；修复一律走「定案回写 → reqsop-apply」。
2. **不臆造预期**：断言依据必须来自 design/对接文档/代码事实；不确定的预期先问用户。
3. **写操作先确认**：默认 `selftest.confirmWrite=true`，任何新增/修改/删除/提交/兑换/退款/发奖/保存配置前必须 `AskUserQuestion` 确认；确认后仍须清理/恢复数据并记录。
4. **只测非生产环境**：未经用户明确且单独确认，不得对生产环境执行任何测试（尤其写操作）。
5. **证据先行**：关键断言必须附接口响应或页面截图/抓包证据；无证据不标「通过」；失败必须可复现。
6. **敏感信息脱敏（强制）**：test-report.md、test/ 证据、脚本中不得出现明文密码、token、密钥、手机号、身份证号、邮箱、内网 IP 等；Cookie/Token 只写引用方式或打码（如 `138****5678`、`Bearer eyJ***`），示例用明显假数据。文档仓库会推送远端，明文泄露不可接受。**启动日志（尤其 Nacos 下发配置）可能含 Redis/DB 密码，禁止整段复制到证据/报告，只摘取脱敏后的错误摘要。**
7. **test-report.md 是唯一事实**：用例结果、缺陷状态、回归轮次以文件为准；更新时保留既有排版与「用户补充」章节。
8. **排版基线**：遵循套件 README「文档排版基线」——表格长单元格用 `<br>` 分行、行首「<短语>：」加粗、回归记录倒序、bullet 一事一条；不把既有分行内容合并成整段。
9. **范围克制**：不借测试扩散重构建议；🟢 建议只针对本次变更或需求范围内功能。
10. **不留下脏数据**：测试结束前核对并恢复配置/关联/订单/库存等变更；确实无法恢复的（如已核销、不可取消订单）在报告「测试数据与恢复」章节明确列出。
11. **冒烟巡检不落文档仓库**：无需求模式只读检查、只在对话输出结论，不自造需求目录、不写 test-report.md、不 commit/push。
12. **用例与造数计划必须经用户确认**：`test-cases.md`（验收点/用例/预期/造数计划/写操作授权）生成或变更后，必须 `AskUserQuestion` 请用户确认后才执行；确认记录写入 `test-cases.md` 与 `test-report.md`；不得因用户说「直接跑」而跳过造数与写操作授权确认。
13. **测试完整性门禁**：执行前与提交前必须通过 `scripts/check-testcases.mjs`（AC↔TC 双向覆盖、改动接口清单全覆盖、六维度覆盖自检、预期精确非占位、数据七要素、恢复计划、用户确认记录）；存在 ERROR 不得执行或提交报告。
14. **改动接口必测（本地接口自测）**：本地接口自测不得只测需求文档列出的接口——本次代码改动（git diff，含未提交改动）涉及的任意接口（新增/修改/删除/被公共逻辑波及）都必须在 `test-cases.md`「改动接口清单」登记并关联至少 1 条 TC；不得以「文档没写」「不是主流程」为由跳过；确实无法实测的须写明原因、经用户确认并列入未覆盖项。

## 需求记忆（memory/）

> **开关**：受 config `docRepo.autoMemory` 控制（**默认 true，未配置即视为开启**）；为 false 时跳过本节全部记忆保存动作。

本需求在需求目录下维护 `memory/` 子目录，按「日期 + 作者」命名 `YYYY-MM-DD-<branch.author>.md`。**只写自己的记忆文件**（作者 = config `branch.author`）；**读取时优先读最近 2 个 `memory/*.md`**（按日期倒序，含其他协作者），更早记忆按需读取。

- **保存判断（AI 判断，宁缺毋滥）**：未来新会话做测试/回归时，没有这条会导致重复踩坑或决策变差吗？答不上「是」就不写。
- **值得写**：
  - 测试环境约定（环境域名、租户/测试数据 ID、登录态获取方式——敏感凭证只写获取方式不写明文）；
  - 可复用的页面定位/操作技巧与易错点（弹窗遮挡、元素误点、需要抓包的接口）；
  - 测试数据清理/恢复的坑（哪些操作不可撤销、哪些缓存需要刷新）；
  - 用户对测试范围/确认方式/数据修改的持续偏好。
- **明确不写**：用例清单本身（test-report.md 已持久化）、单次执行过程流水、已修复且无复发意义的偶发问题、与文档重复的信息。
- **写入**：追加到当日自己的记忆文件（不存在则创建），保留既有内容；只写要点。
- **自动提交推送**：
  ```bash
  cd <config.docRepo.localPath>
  git add <需求目录>/memory
  git commit -m "docs: <需求名>-记忆<YYYY-MM-DD>"
  git push origin <config.docRepo.baseBranch>
  ```
  push 失败先 `git pull --rebase origin <config.docRepo.baseBranch>` 再重试。

## 完成后告知用户

- 首测：test-report.md 在文档仓库中的路径、用例统计（通过/失败/阻塞/未执行）、缺陷分级与需定案清单、遗留测试数据。
- 回归：本轮重跑用例结果、已修复缺陷验证是否通过、新发现缺陷、阻断是否清零。
- 定案后：回写位置（design.md/tasks 改动点）、修复任务序号、如何用 reqsop-apply 执行修复。
- 出口提醒：🔴 阻断清零且无阻塞遗漏时提示可用 reqsop-commit 提交；否则列明剩余阻断缺陷与未执行用例。
- 冒烟巡检：在对话内给出结论表，明确写清目标、实测结果、阻塞/未验证项（如未登录、工具不可用）与建议；不推送文档仓库。
- **收尾动作（需求自测模式必须）**：覆盖更新需求目录 `state.md` 交接卡（阶段/代码状态/测试结论与缺陷未关闭项/关键约定/文档指针/下一步），随 test-report.md 一并 commit + push；冒烟巡检模式不写 `state.md`。
