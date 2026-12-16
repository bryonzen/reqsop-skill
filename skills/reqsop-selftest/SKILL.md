---
name: reqsop-selftest
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:recover / rpx:review / rpx:selftest / rpx:commit / rpx:merge / rpx:qa-submit / rpx:diagnose 等写法时即匹配对应 skill）。需求开发流程质量关卡——开发自测（编码之后、提交/合并/提测之前，通常在 rpx:review 之后、rpx:commit 之前执行；开发自测完成后才走提交/合并与 rpx:qa-submit 提测）：读取需求文档（design.md、apidoc-frontend.md、apidoc-backend.md、tasks.md、README.md）自动提取验收点生成测试用例，后端接口用 curl/HTTP 脚本验证、Web 页面（管理后台/H5）用 Playwright MCP 浏览器自动化执行，涉及写操作前必须向用户确认，产出 test-report.md 测试报告与 test/ 证据目录到需求目录并索引进 README；失败项分级、定案后回写 design.md 与 tasks（插入【测试修复】任务）走 reqsop-apply 修复，修复后再 rpx:selftest 回归；支持首测/回归、指定范围（只测接口/只测 UI/指定用例编号）。当用户说 rpx:selftest、rpx:test（旧称，兼容触发）、reqsop-test（旧称，兼容触发）、开发自测、自动测试、生成测试用例并执行、跑一下接口/页面测试、回归测试时使用此 skill。
allowed-tools: Read,Write,Edit,Bash,Glob,Grep,Agent,AskUserQuestion
---

# reqsop-selftest（开发自测）

reqsop 套件的开发自测环节：**编码之后、提交/合并/提测之前**执行，通常位于 `rpx:review` 之后、`rpx:commit` 之前（也可编码后直接触发）。主线流程：探索 → 设计 → 编码 → 复查 → **开发自测** → 提交 → 合并 → 提测（`rpx:qa-submit`）；自测发现问题后进入支线循环——定案 → 回写 tasks/design → `rpx:apply` 修复 → `rpx:selftest` 回归，直到阻断项清零。**开发自测通过后再走提交/合并与提测（rpx:qa-submit）。**

**定位与边界（先读）**：

- **测试不改业务代码**：本 skill 只生成用例、执行测试、产出 `test-report.md` 与证据文件；修复一律走「定案回写 → reqsop-apply」，自动获得功能分支铁律与编译校验。
- **test-report.md 是测试进度的唯一事实**：用例结果、缺陷状态、回归轮次全部以该文件为准（不凭会话记忆），跨会话续测/回归以文件为准。
- **设计文档是预期结果的依据**：design.md / apidoc-frontend.md / apidoc-backend.md / tasks.md 是断言基准；文档未写清的预期必须先向用户确认，不得自行臆断通过或失败。
- **安全红线**：默认只测 dev/test 等非生产环境；不执行破坏性 SQL；不在报告/脚本/日志中落明文密码、token、手机号等敏感信息；任何写操作前先确认。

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

  **合并语义**：命中项目级配置（`<项目>/.reqsop/reqsop-config.yaml`）即整体替代公共配置，不做字段合并；项目级配置含本地路径等私密信息，**建议加入项目 `.gitignore`**。配置不存在时提示用户复制 skill 仓库根目录的 `reqsop-config.template.yaml` 为 `~/.reqsop/reqsop-config.yaml`（或按需在项目下创建 `.reqsop/reqsop-config.yaml`）并填写，**未配置前不得继续**。
- 本 skill 使用的 config 项：文档仓库路径/远程/主分支（`docRepo`）、工作区根目录（`workspace.root`）、author（`branch.author`）、需求记忆开关（`docRepo.autoMemory`）、测试配置（`selftest`：环境地址/确认写操作/浏览器工具，均为可选，缺省由执行时交互确认）。

## 输入与前置条件

- **需求文档仓库**：本地路径取 config `docRepo.localPath`，需求目录 `yyyyMM/{author}/<需求名>/`（author 取 config `branch.author`），必须存在 design.md；建议同时有 tasks.md、前后端对接文档与 README.md，缺失时按现有文档降级并在报告中注明。
- **测试范围**：默认覆盖 README「上线清单 → 发版项目」中的项目与需求文档涉及的接口/页面；可通过参数限定（如「只测接口」「只测 UI」「只跑 TC-003」「回归」）。
- **测试环境与账号**：优先读 config `selftest` 与 README/design.md 中记录的环境地址；测试账号、登录态（Cookie/Token/验证码）缺失时必须向用户确认，**不得猜测或使用生产账号**。
- **浏览器自动化工具**：Web UI 测试优先使用 Playwright MCP（`browser_navigate`/`browser_snapshot`/`browser_click`/`browser_evaluate`/`browser_take_screenshot`/`browser_network_requests` 等）；按 config `selftest.browserTool` 可指定 `playwright-mcp` / `agent-browser`；工具不可用时降级为接口测试并明确告知用户 UI 用例未执行，不得标记为通过。
- **写操作授权**：config `selftest.confirmWrite` 默认 `true`；为 `true` 时，任何会改变业务数据的操作（新增/修改/删除/提交订单/兑换/退款/发放/配置保存等）执行前必须用 `AskUserQuestion` 获得用户确认并记录授权范围；用户在某次会话中明确「允许修改数据」时，仅对该范围/该环境有效，仍须遵守数据清理与恢复要求。

## 工作流程

### Step 1: 定位需求、确定模式与范围

- 从用户输入、当前分支或需求名定位需求目录；开始前 `git pull --rebase origin <config.docRepo.baseBranch>` 同步文档仓库。
- **确定模式**（进入需求目录后第一件事）：
  - **首测模式**：无 `test-report.md` → 按 Step 2~5 生成用例、全量执行、产出报告；
  - **回归模式**：已有 `test-report.md` → 先完整读取它（用例结果、缺陷状态、用户补充、最近回归记录），只回归「已修复缺陷关联用例 + 受影响范围 + 增量变更涉及用例」，不重新全量执行；用户明确要求全量回归时除外。
- **确定范围**：
  - 无参数默认覆盖全部可执行的接口与 UI 验收点（按 README 发版项目与需求文档范围）；
  - 支持「只测接口」「只测 UI」「只跑 TC-003」「只测项目 X」「全量回归」等指定方式。
- 读取 README.md「上线清单 → 发版项目」表拿到各项目的功能分支与源分支，以及「文档索引」中已生成的文档清单。

### Step 2: 收集上下文与测试环境

按优先级依次读取：

1. **design.md 的「用户补充」章节**——最高优先级约束，测试预期不得违背；回归时 test-report.md 的「用户补充」章节同等待遇。
2. **design.md**（背景、关键设计决策、详细设计）+ **apidoc-frontend.md**（页面/接口/文案/交互约定）+ **apidoc-backend.md**（接口入参出参、错误码、上下游、Kafka/Job）+ **tasks.md** 及范围内组子文件。
3. **README.md**：上线清单（发版项目/DDL/Nacos/Kafka/Job）与文档索引；确认测试对象所在环境。
4. **review.md**（存在时）：已修复/已忽略问题与用户补充，避免把已忽略项误判为缺陷。
5. **memory/**（config `docRepo.autoMemory` 为 false 时跳过）：历史踩坑、测试账号/环境约定、易错点。
6. **代码与变更范围**：按需阅读接口 Controller/DTO/VO/Service 实现、前端页面代码，确认接口路径/字段/文案；用 `git diff --name-only <源分支>...HEAD` 了解本次改动范围以评估影响面。

**环境信息收集**：整理测试所需的环境地址（接口基地址、管理后台/H5 入口）、测试账号/登录态、测试数据（租户 ID、商品/活动 ID、测试用户等）。缺失项集中用 `AskUserQuestion` 向用户确认（可一次多问），拿到后再执行；**登录态优先由用户提供 Cookie/Token 或由用户手动登录，不得在报告中记录明文凭证**。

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
- 写操作用例单独标记 `[写]`，并注明数据恢复方式；
- 首测生成用例后写入 `test-report.md` 的「测试用例与执行结果」章节；用例清单较多时保持表格结构，不省略字段。

### Step 4: 执行测试

**A. 接口测试**

- 使用 `curl` / 脚本（Python/Node/Shell 均可）调用测试环境接口；认证方式按接口要求（Header token / Cookie / 签名 / 开放平台签名等），脚本中凭证从环境变量或临时变量读取，**不写死、不入库**。
- 断言：HTTP 状态码、业务 `code`/`isok`/`msg`、关键 `dataObj` 字段、列表/分页结构、副作用（订单/流水/库存/配置等，只读查询验证）。
- 保存关键请求/响应证据（脱敏后）到 `test/` 目录，文件名体现用例编号（如 `test/TC-003-response.json`）。
- 需要查库验证时仅执行只读 SQL（SELECT/SHOW/DESCRIBE/EXPLAIN），禁止 UPDATE/DELETE/DDL。

**B. Web UI 测试（Playwright MCP）**

- 打开目标页面 → 先 `browser_snapshot` 分析页面结构与 refs → 再交互（`browser_click`/`browser_evaluate` 等）；每步关键操作后截图（`browser_take_screenshot` 保存到 `test/` 目录，命名含用例编号）。
- 页面跳转/弹窗/接口调用通过 `browser_network_requests` 与 `browser_network_request` 核对实际请求参数与返回；关键接口（如详情、拦截判定、提交订单）必须抓包断言，不能只看页面文案。
- 元素点击不稳定（被弹窗/浮层/链接干扰）时，先检查 `browser_snapshot` 与 DOM，再使用稳定定位或 `browser_evaluate` 触发目标元素点击；操作后必须校验页面实际状态（URL/文案/弹窗/接口响应），防止误点跳转。
- 登录要求：未登录跳转登录页时停下来，按 Step 2 约定请用户提供 Cookie/Token 或让用户手动登录；登录成功后再继续，不得伪造登录态。
- 测试数据修改：`[写]` 用例执行前必须已获用户确认；执行后按用例注明的恢复方式清理/恢复（配置改回、测试关联移除、测试订单撤销/取消等），并在报告中记录恢复结果；无法恢复的须明确列出遗留数据。

**C. 执行纪律**

- 逐条用例记录结果：`通过` / `失败` / `阻塞`（环境/账号/依赖缺失）/ `未执行`；**没有证据不得标通过**。
- 用例失败时保留实际结果、复现步骤、请求响应/截图证据，登记为缺陷 `T-001`、`T-002`…（与 review.md 的 R-xxx、bug.md 的 Bug 分开编号）。
- 遇到环境不可用、登录缺失、预期与文档冲突、需要写操作授权等阻塞点，立即用 `AskUserQuestion` 向用户确认，不擅自跳过或改写预期。
- 全部用例执行完后核对测试数据恢复情况；遗留数据写入报告「测试数据与恢复」章节。

### Step 5: 生成/更新 test-report.md 并推送

- **首测**：按 `references/test-report-template.md` 生成 `<需求目录>/test-report.md`，章节包括：测试概览 / 测试用例与执行结果 / 缺陷清单 / 回归记录 / 测试数据与恢复 / 用户补充；**并同步在 README.md「文档索引 → 生成文档」追加一行** `- 测试报告：[test-report.md](test-report.md)`（保留用户已修订内容）。
- **回归**：用 Edit 更新——本轮回归记录**插入「回归记录」节最前（倒序）**、更新用例结果与缺陷状态、新增用例接续编号；**「用户补充」章节与既有排版必须完整保留**。
- 证据文件放入 `<需求目录>/test/`（截图、录像、脱敏响应/日志），报告中用相对路径引用；避免提交过大的二进制文件，保留关键证据即可。
- **立即 commit + push**（无需用户确认）：
  ```bash
  cd <config.docRepo.localPath>
  git add <需求目录>/test-report.md <需求目录>/README.md <需求目录>/test
  git commit -m "docs: <需求名>-测试报告<（第 N 轮回归时注明）>"
  git push origin <config.docRepo.baseBranch>
  ```
  push 失败先 `git pull --rebase origin <config.docRepo.baseBranch>` 再重试。

### Step 6: 缺陷定案与修复回写

- 汇报测试结论总览（用例总数/通过/失败/阻塞/未执行、缺陷分级统计、遗留数据），然后逐条（或分批）用 `AskUserQuestion` 让用户定案，**用户也可直接手改 test-report.md 的缺陷状态后说「继续」**（与 review.md 惯例一致，手改结果视为最终决定）。
- 缺陷分级：🔴 阻断（功能错误、需求未实现、数据不一致、核心流程不可用）/ 🟡 严重（边界/权限/幂等/性能/异常提示问题）/ 🟢 建议（文案/交互细节/优化项）/ ⚠️ 环境或预期待确认（非代码缺陷，需用户澄清）。
- 缺陷状态机：`待确认 → 采纳（待修复）/ 忽略（附理由）/ 已修复 / 已失效`；忽略须留理由且跨轮粘性（后续回归不得重新提出，除非用户主动翻案）。
- **定稿回写**（用户采纳后执行，一次性完成并 commit + push）：
  1. 若属设计级改动（改流程/接口/表结构），先按 reqsop-design 更新模式并入 design.md 对应小节（注明来源缺陷编号 T-xx）；普通代码缺陷写入对应 tasks 组子文件即可；
  2. 在对应组 tasks 子文件插入修复任务，**沿用点号扩展序号（如 2.1.1.1），格式**：`- [ ] 2.1.1.1 【测试修复|T-001】<任务描述>`；
  3. 提交信息：`docs: <需求名>-测试修复设计回写（T-001、T-002）`。
- **回写后提示**：用 reqsop-apply 执行修复（如「rpx:apply 只做 2.1.1.1」或「执行测试修复任务」）；apply 完成【测试修复】任务后会把 test-report.md 对应缺陷状态改为「已修复」（与 review 修复机制一致）。

### Step 7: 回归模式（续测）

修复编码完成后再次 `rpx:selftest`（或 `rpx:selftest 回归`）时：

- **只做三件事**：① 重跑「采纳且已修复」缺陷关联用例；② 执行受影响范围与上次回归后的增量变更用例；③ 记录新发现缺陷（编号接续）。
- 不重新全量生成用例与执行无关用例（用户明确要求全量回归时除外）。
- 重跑仍失败 → 缺陷状态改回「采纳（待修复）」并注明原因，重新进入支线循环。
- **出口判定**：🔴 阻断缺陷清零、用例无阻塞遗漏 → 明确告知「测试通过，可以提交（rpx:commit）」；提交/合并后走 `rpx:qa-submit` 提测；未清零 → 列出剩余阻断缺陷与未执行/阻塞用例。

## 执行规则（重要）

1. **不改业务代码**：本 skill 只测试并产出报告/证据；修复一律走「定案回写 → reqsop-apply」。
2. **不臆造预期**：断言依据必须来自 design/对接文档/代码事实；不确定的预期先问用户。
3. **写操作先确认**：默认 `selftest.confirmWrite=true`，任何新增/修改/删除/提交/兑换/退款/发奖/保存配置前必须 `AskUserQuestion` 确认；确认后仍须清理/恢复数据并记录。
4. **只测非生产环境**：未经用户明确且单独确认，不得对生产环境执行任何测试（尤其写操作）。
5. **证据先行**：关键断言必须附接口响应或页面截图/抓包证据；无证据不标「通过」；失败必须可复现。
6. **敏感信息脱敏（强制）**：test-report.md、test/ 证据、脚本中不得出现明文密码、token、密钥、手机号、身份证号、邮箱、内网 IP 等；Cookie/Token 只写引用方式或打码（如 `138****5678`、`Bearer eyJ***`），示例用明显假数据。文档仓库会推送远端，明文泄露不可接受。
7. **test-report.md 是唯一事实**：用例结果、缺陷状态、回归轮次以文件为准；更新时保留既有排版与「用户补充」章节。
8. **排版基线**：遵循套件 README「文档排版基线」——表格长单元格用 `<br>` 分行、行首「<短语>：」加粗、回归记录倒序、bullet 一事一条；不把既有分行内容合并成整段。
9. **范围克制**：不借测试扩散重构建议；🟢 建议只针对本次变更或需求范围内功能。
10. **不留下脏数据**：测试结束前核对并恢复配置/关联/订单/库存等变更；确实无法恢复的（如已核销、不可取消订单）在报告「测试数据与恢复」章节明确列出。

## 需求记忆（memory/）

> **开关**：受 config `docRepo.autoMemory` 控制（**默认 true，未配置即视为开启**）；为 false 时跳过本节全部记忆保存动作。

本需求在需求目录下维护 `memory/` 子目录，按「日期 + 作者」命名 `YYYY-MM-DD-<branch.author>.md`。**只写自己的记忆文件**（作者 = config `branch.author`）；**读取时读 `memory/*.md` 全部**（按日期倒序，含其他协作者）。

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
