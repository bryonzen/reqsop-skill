---
name: reqsop-recover
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:recover / rpx:review / rpx:selftest / rpx:commit / rpx:diagnose / rpx:merge 等写法时即匹配对应 skill）。恢复需求上下文——从需求文档仓库 requirements-records 以「摘要优先 + 按需切片」方式恢复指定需求（state.md 交接卡、README 要点、design.md「用户补充」+涉及项目清单、tasks.md 主索引与未完成任务、review/test-report/bug 概览与状态、memory/ 最近记忆；不整文件通读、不读取 merge.md），把该需求从 reqsop-explore 到 reqsop-apply / reqsop-review / reqsop-selftest / reqsop-diagnose 的流程状态补充到当前会话，使新会话中的变更、bug 修复也能知道原有设计与必须同步更新的文档。当用户在**新会话**中要继续/变更某个需求、修复某需求的 bug，或说「恢复XX需求上下文」「继续上次的XX需求」「recover」时使用此 skill。
allowed-tools: Read,Bash,Glob,Grep,AskUserQuestion
---

# reqsop-recover（恢复需求上下文）

reqsop 套件的会话恢复入口：开发任务不可能一次性完美完成，后续变更/修 bug 时往往已不在原会话。本 skill 把需求的完整流程记录（设计、任务进度、对接约定、上线清单）加载进当前会话，让 AI 无缝接续；会话内上下文被压缩/丢失时，重新触发对应的 rpx 命令（rpx:apply 断点续做 / rpx:review 续审 / rpx:diagnose 续轮）即可按需补载。

## 环境配置（Step 0，最先执行）

- **上下文压缩/新会话后先跑一条命令（不要搜文件）**：`reqsop config`（已全局安装）或直接运行公共目录副本——Windows PowerShell 用 `node "$env:USERPROFILE\.reqsop\bin\reqsop.js" config`，Git Bash/macOS 用 `node "$HOME/.reqsop/bin/reqsop.js" config`（**不要写 `~`，PowerShell 不会展开**）；一条命令即输出生效配置路径 + `docRepo.localPath`/`workspace.root`/`branch.author` 等关键路径，直接使用，**禁止 Glob/Grep/遍历磁盘找配置文件或需求文档仓库**。
- 读取环境配置文件 `reqsop-config.yaml`（以下简称 config）。**配置解析顺序（命中即用）**：
  1. 环境变量 `REQSOP_CONFIG` 指定了配置文件路径 → 直接使用；
  2. 套件 CLI 可用（已全局安装 `reqsop`，或按上条命令跑公共目录副本 `bin/reqsop.js`）→ 执行 `config` 子命令，输出生效配置路径与 `docRepo.localPath`/`workspace.root`/`branch.author` 等关键路径（`--cat` 连全文一并输出），以它输出的路径为准；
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
- 本文档中的「文档仓库本地路径 / 远程地址 / 主分支」均取自 config `docRepo.localPath` / `docRepo.remote` / `docRepo.baseBranch`。

## 文档仓库

- 本地路径与远程地址以 config 为准；本地不存在时提示用户按 config 中的远程地址 clone（`git clone <config.远程地址> <config.本地路径>`）。

## 工作流程

### Step 1: 定位需求目录

- 开始前 `git pull --rebase origin <config.docRepo.baseBranch>` 同步最新。
- 用户给的是完整目录（如 `202609/yourname/会员积分商城`）则直接使用；只给需求名则在仓库中检索匹配的 `yyyyMM/{author}/<需求名>` 目录（author 取 config `branch.author`；可用 `ls` 或 Glob）；匹配到多个时列出让用户选择。
- 未找到目录时告知用户，并提示：新需求请走 reqsop-explore / reqsop-design。

### Step 2: 分层加载文档（省上下文，禁止全量通读）

> **上下文预算（硬约束）**：恢复阶段读取的文档总量尽量控制在约 30KB（≈8k token）以内；输出给用户的恢复摘要控制在约 40 行以内。**禁止整文件读取** `design.md`、`apidoc-frontend.md`、`apidoc-backend.md`、`review.md`、`test-report.md`、`test-cases.md`、`task/*.md` 全量子文件（这些文件动辄几十到上百 KB，全量读会把上下文吃光）。一切大文档先定位章节/行号，只读需要的片段。

**最优路径：先跑 CLI 摘要（一次调用，约 10~30KB）**

套件 CLI 可用时（`reqsop` 在 PATH 中；通常未全局安装，直接用 `reqsop init` 同步到本机的公共目录副本；以下命令中的 `reqsop` 均可用副本等价替换：Windows PowerShell `node "$env:USERPROFILE\.reqsop\bin\reqsop.js"`，Git Bash/macOS `node "$HOME/.reqsop/bin/reqsop.js"`；**不要写 `~`，PowerShell 不会展开**），优先执行：

```bash
reqsop digest <实际需求目录路径>
# 未全局安装时（按当前 shell 二选一）：
node "$HOME/.reqsop/bin/reqsop.js" digest <实际需求目录路径>          # Git Bash / macOS
node "$env:USERPROFILE\.reqsop\bin\reqsop.js" digest <实际需求目录路径>  # PowerShell
```

`digest` 自动汇总：文件体量与行数、`state.md` 交接卡、README 要点（需求简介/发版项目/其他配置）、design 文档章节目录 + 涉及项目清单 + **「用户补充」**、`tasks.md` 主索引 + 各子文件完成/待办统计与未完成任务清单、`review.md` 概览与问题状态、`test-report.md` 概览/缺陷/未覆盖项、`bug.md` 状态条目、apidoc 章节目录、`memory/` 最近 2 个文件全文与更早文件清单。**拿到 digest 输出即完成恢复加载**，只有用户接下来的具体意图涉及某细节时，再按需切片读取（见下方「按需切片」）。

指令/脚本都不可用时，按下方「手动分层读取」逐项读取相同范围（同样禁止全文读大文件）。

**A. 必读（先读这些，足以恢复上下文）**

| 文档 | 读什么 | 方式 |
|------|--------|------|
| `state.md`（存在时） | 交接卡：当前阶段、分支/提交、任务进度、未关闭项、关键约定、下一步（≤80 行） | 直接 Read |
| `design.md`「用户补充」章节 | 最高优先级约束，**必须最先读** | `reqsop section design.md 用户补充`，或 Grep 标题定位后局部 Read |
| `design.md`「涉及项目清单」 | 项目本地路径与职责分工 | `reqsop section design.md 涉及项目清单` |
| `README.md` | 需求简介、上线清单（发版项目/DDL/Nacos/Kafka/Job）、文档索引 | 只读对应章节，不读全文 |
| `tasks.md` 主索引 | 组 \| 模块 \| 所属项目 \| 负责人 \| 工时 \| 依赖 \| 状态 \| 子文件 | 直接 Read（通常 < 3KB）；子文件只统计勾选/读未完成项，不逐个通读 |
| `memory/` 跨会话记忆 | **最近 2 个记忆文件**全文（按日期倒序，含其他协作者）；更早文件只记文件名，需要追溯时再读 | 先列 `memory/*.md` 文件名（`ls`/Glob），只 Read 最新 2 个 |
| 涉及项目本地路径 | 逐个确认目录可访问（不可访问时提示用户） | `ls`/`test -d` 即可，不读代码 |

**B. 按需切片（用户明确意图涉及某支线时才加载，且只读相关小节）**

| 场景 | 只读这些 | 方式 |
|------|---------|------|
| 继续开发 / 做某组任务 | design.md 目标模块对应 `### 7.x` 小节 + 目标组 `tasks/<组号>-<模块>.md` 未完成项 | `reqsop section design.md "<模块名或小节号>"`；子文件只读目标组 |
| 复查支线 | `review.md` 审查结论总览 + 问题状态汇总（采纳待修复项）+ 用户补充；**不读问题明细全文与历轮记录**，需要时按 R-xx 用 `reqsop section review.md "R-xxx"` | `reqsop digest` 已含概览与状态；明细按需 |
| 自测/回归支线 | `test-report.md` 概览/缺陷/未覆盖项 + `test-cases.md` 相关用例段；**不读全部用例明细表与历轮回归记录** | digest 已含概览；用例按需 Grep TC 编号定位 |
| 缺陷诊断支线 | `bug.md` 概览 + 各 Bug 状态 + 用户补充；明细按 D-xx 切片 | `reqsop digest` 已含；明细按需 |
| 对接/改接口 | `apidoc-frontend.md` / `apidoc-backend.md` 中目标接口小节 | `reqsop section apidoc-frontend.md "<接口路径>"` 或 `reqsop index` 查目录后切片 |
| 需求变更 / 新增功能 | design.md 目标模块小节 + 联动文档相关章节 | 按上方方式逐节读取 |

**手动分层等价规则（CLI 不可用时）**：
- 用 Grep `^#{1,4} ` 拿到大文件标题行号，再用 Read 的 `offset` + `limit` 只取需要的行区间；或直接用 `sed -n 'a,bp' file` / PowerShell `Select-Object -Skip/-First` 提取。
- 需要某小节时只读该小节到下一个同级标题前，不要顺手读完整篇。
- 绝不使用无 `offset/limit` 的 Read 打开 design.md / apidoc-frontend.md / review.md / test-report.md / test-cases.md。

> **不读取 merge.md**：合并记录由 reqsop-merge（rpx:merge）自己按需续并加载，恢复会话不读取它，以减少会话内容；用户要做合并时直接运行 rpx:merge 即可。

**memory 读取规则**：`docRepo.autoMemory`（默认 true；未配置视为开启）为 false 时跳过读取。读取时按日期倒序优先读最近 2 个文件（含其他协作者的）；更早记忆如与当前决策相关再按需补读。

**用户补充的优先级**：design.md / review.md / test-report.md / bug.md 的「用户补充」章节均为最高优先级约束（design 必读；其余支线按需读）。

### Step 3: 输出恢复摘要

向用户输出结构化摘要，完成上下文恢复：

```
## 需求上下文已恢复：<需求名>（<实际需求目录路径>）

**需求背景**：<一两句话>
**涉及项目**：
  - <项目A>（<路径>）—— <职责>
**设计方案要点**：<核心架构/关键决策，含「用户补充」中的约束>
**任务进度**：
  - 已完成：<所属项目 | 组/模块及其三段式序号列表>
  - 待办：<所属项目 | 组/模块及其三段式序号列表>（历史残留的联调/人工验证类任务单列注明，不阻塞 rpx:apply 完成状态回写；无则不写）
**上线清单要点**：<发版项目/DDL/配置的关键项>
**对接约定要点**：<前后端对接的关键约定>
**跨会话记忆要点**：<memory/ 中未反映在需求文档里的关键决策/约束/待办；无记忆文件或无可补充内容时写「无」>
```

### Step 4: 指导后续工作

根据用户意图给出行动指引：

- **继续开发** → 运行 reqsop-apply（断点续做模式）。
- **复查/继续复查支线** → 运行 reqsop-review（rpx:review，已有 review.md 时自动增量复审）；review.md 中有「采纳（待修复）」问题且已回写任务时，也可先运行 reqsop-apply 执行【复查修复】任务。
- **开发自测/回归测试** → 运行 reqsop-selftest（rpx:selftest，已有 test-report.md 时自动进入回归模式；测试涉及的写操作需先确认，修复走定案回写 → rpx:apply 执行【测试修复】任务；开发自测通过后再走提交/合并与提测 rpx:qa-submit）。
- **需求变更 / 新增功能** → 按 reqsop-design 更新模式修改文档后编码，并同步联动：
  | 变更内容 | 必须同步更新的文档 |
  |---------|------------------|
  | 接口/字段/交互变化 | design.md、apidoc-frontend.md、apidoc-backend.md |
  | 新增/修改表、Nacos、Kafka、Job、发版项目 | design.md、README.md 上线清单 |
  | 新增开发任务 | tasks/ 组子文件（三段式序号，点号扩展） |
  | 业务规则/约束变化 | design.md（「用户补充」由用户手写，其余章节可更新） |
- **修 bug** → 提测后的 TAPD 缺陷走 reqsop-diagnose（rpx:diagnose，已有 bug.md 时自动续轮）；零散修复（不走 TAPD）时定位问题后：若是设计缺陷，先更新 design.md 相关章节再修复；修复涉及接口/行为变化时同步对应对接文档。
- **合并分支** → 运行 reqsop-merge（rpx:merge，如 `rpx:merge dev 推送`）；合并进度以需求目录 merge.md 为准（恢复会话不加载它，由 merge skill 自行续并）。
- **提测/发提测邮件** → 运行 reqsop-qa-submit（rpx:qa-submit，按 17 行模板生成提测表格并写入阿里邮箱草稿箱，`/rpx:qa-submit:send` 才直接发送；配置读 reqsop-config 的 `qa` 段）；开发自测（rpx:selftest）通过后执行。

**任何文档更新后立即 commit + push（无需用户确认）**：

```bash
cd <config.docRepo.localPath>
git add <需求目录>/
git commit -m "docs: <需求名>-<本次变更说明>"
git push origin <config.docRepo.baseBranch>
```

push 失败时 `git pull --rebase origin <config.docRepo.baseBranch>` 后重试。

## 规则

1. 本 skill **只读加载 + 恢复上下文**，不修改业务代码、不修改需求文档（`state.md` 由各生产型 rpx 命令维护）；文档同步更新发生在用户确认变更方向之后。
2. 恢复时必须先读 design.md「用户补充」章节，其中内容视为最高优先级约束。
3. 主索引 `tasks.md` 与 `tasks/` 组子文件的勾选状态是唯一进度事实（子文件勾选为明细、主索引状态列为其聚合），不要凭记忆或 git log 推断进度。
4. 涉及项目的本地路径以 design.md「涉及项目清单」为准，路径失效时向用户确认新路径。
5. **上下文纪律**：优先使用 `reqsop digest`；禁止无 `offset/limit` 整文件 Read 大文档；恢复摘要只输出结论与指针（需要细节时提示用户运行对应 rpx 命令按需加载），不要回贴文档原文；同一文件已读部分不重复读取。
