---
name: reqsop-review
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:recover / rpx:review / rpx:commit / rpx:diagnose 等写法时即匹配对应 skill）。需求开发流程第四步——复查（编码之后、提交之前的质量关卡）：重新读取需求文档审查实际编码是否符合需求（design.md/PRD/tasks 勾选与实际代码三方对照）、重新读取规范文档审查 SQL 与代码是否符合规范，并审查代码隐患（正确性 bug、边界、并发、幂等、性能、安全、数据一致性、上线清单完备性、兼容与回滚），产出 review.md 审查报告到需求目录并索引进 README。问题分级（🔴阻断/🟡严重/🟢建议）、逐条采纳或忽略（忽略须留理由且跨轮粘性）、附修复方案并在 review.md 内多轮迭代定稿；定稿后回写 design.md 与 tasks（插入【复查修复】任务）再走 reqsop-apply 执行修复；复审为增量模式（只验证已修复项+扫描增量代码）。review.md 持久化于需求文档仓库，跨会话自动续审。当用户说 rpx:review、复查/审查代码、code review、检查编码是否符合需求、复审上次的审查报告时使用此 skill。
allowed-tools: Read,Write,Edit,Bash,Glob,Grep,Agent,AskUserQuestion
---

# reqsop-review（需求复查）

reqsop 套件的质量关卡：**编码之后、提交之前**执行。主线流程：探索 → 设计 → 编码 → **复查** → 提交；复查发现问题后进入支线循环——采纳 → 定稿回写 → 修复编码（reqsop-apply）→ 增量复审，直到 🔴 阻断清零才提示可提交。

**定位与边界（先读）**：

- **复查是只读动作**：只读需求文档、规范文档与业务代码，产出/更新 review.md 审查报告；**不修改任何业务代码**。修复属于编码行为，必须走「定稿回写 → reqsop-apply」通道（自动获得分支铁律、规范重读、勾选推送、编译校验全套保障），本 skill 不直接改代码。
- **design.md 是唯一事实来源**：review.md 中的修复方案只是迭代草稿，定稿后必须回写 design.md 与 tasks.md；回写之前不得据其编码。
- **review.md 是审查进度的唯一事实**：问题状态、忽略理由、复审轮次全部以 review.md 文件为准（不凭会话记忆），这也是跨会话续审的基础。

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
- 本 skill 使用的 config 项：文档仓库路径/远程/主分支（`docRepo`）、工作区根目录（`workspace.root`）、author（`branch.author`）、编码规范配置（`spec.common`）、需求记忆开关（`docRepo.autoMemory`）。

## 上下文与读取纪律（省上下文，强制）

- **禁止整文件通读大文档**（design.md / apidoc-*.md / 历史 review.md 等可能上百 KB）：先 `reqsop digest <需求目录>`（`reqsop` 未全局安装时用 `node ~/.reqsop/bin/reqsop.js` 等价调用） 看摘要与章节目录，再按 `reqsop section <文件> "<标题关键词>"` 或 Grep 标题定位 + Read(offset/limit) 只读目标小程序段；CLI 不可用时用 `sed -n` / PowerShell 切片。
- 本 skill 的读取范围：design.md「用户补充」+ 关键设计决策/涉及项目清单 + **仅目标模块的详细设计小节**；tasks 主索引 + 范围内组子文件；review.md 的概览、问题状态清单、「用户补充」与最近一轮复审记录，单个问题明细按 R-xx 用 `reqsop section review.md "R-xxx"` 切片读取，**不把问题明细全文与历轮记录整篇塞进上下文**；待审代码按 diff 清单挑重点读。
- 同一文件的已读片段复用，不重复 Read；不把长文档原文回贴到对话，汇报只给结论与文件/问题编号指针。
- 需求记忆读取：`docRepo.autoMemory` 为 false 时跳过；优先读最近 2 个 `memory/*.md`，更早记忆按需再读。
- 收尾必须更新需求目录 `state.md` 交接卡（结构见下），随 review.md 一并 commit + push。

## state.md 交接卡（收尾必须维护）

`state.md` 是供 `rpx:recover` 快速恢复的轻量快照（≤80 行，**覆盖更新**，不追加历史），每次 review 收尾时更新并随 review.md 一并 commit + push，固定结构：

```markdown
# 交接卡：<需求名>
> 自动维护（供 rpx:recover / 各 rpx 命令快速恢复）；最后更新：YYYY-MM-DD（rpx:review 第 N 轮）

## 当前阶段
- 阶段：复查（第 N 轮：首审/续审）
- 代码状态：<项目 分支@最新提交；工作区是否干净>
## 任务进度
- 组 N <模块>：<已完成/进行中>（已完成 X/Y）
## 未关闭项
- 复查：<采纳待修复 R-xxx 列表 / 无；阻断是否清零>
- 测试：<T-xxx 待修复 / 无>
- 缺陷：<D-xxx 待修复 / 无>
## 关键约定/决策（≤10 条）
- <忽略问题的取舍理由、用户审查偏好等关键项>
## 文档指针
- review.md 概览与第 N 轮复审记录、design.md 目标小节（L行号）
## 下一步
- <如 rpx:apply 执行【复查修复】R-xxx / rpx:commit>
```

## 输入与前置条件

- **需求文档仓库**：本地路径取 config `docRepo.localPath`，需求目录 `yyyyMM/{author}/<需求名>/`（author 取 config `branch.author`），必须存在 design.md 和 tasks.md；缺失则提示先运行 reqsop-design。路径不存在时提示用户按 config 远程地址 clone。
- **编码规范（用户指定则必读）**：解析规则与 reqsop-apply 完全一致（项目级 `<项目>/reqsop/config.yaml` 的 `specification` → 工作区通用级 config `spec.common` 前缀匹配，命中即停；支持本地路径与 http(s) 网络地址；均未命中则不读，仅提示该项目未配置规范）。解析出规范文档的项目，**审查前必须完整读一遍**（多项目各读各的，即使之前读过也要重读）。
- **业务文档（可选）**：涉及不熟悉的业务域时按需阅读。

## 工作流程

### Step 1: 定位需求、范围与模式

- 从用户输入、当前分支或需求名定位需求目录；开始前 `git pull --rebase origin <config.docRepo.baseBranch>` 同步文档仓库。
- **确定审查模式**（进入需求目录后第一件事）：
  - **首审模式**：无 review.md → 按下方 Step 2~4 全量审查，生成报告；
  - **续审模式**：已有 review.md（可能由其他会话生成——review.md 持久化在文档仓库，这就是跨会话续审的载体）→ 先读概览、问题状态清单、忽略理由、「用户补充」章节与最近一轮复审记录（**不需要整文件通读问题明细**，具体问题按 R-xx 用 `reqsop section review.md "R-xxx"` 切片读取），然后按 Step 7 增量复审，**不重新全量审查**。
- **确定审查范围**（首审时）：
  - 无参数默认只查自己负责的模块：按 config `branch.author` 匹配 tasks.md 主索引负责人列，只审匹配到的组（与 reqsop-apply 默认模式同语义）；
  - 支持「全量」（显式）、「查组 N」「只查 2.3.1」等指定方式；未匹配到负责人时用 AskUserQuestion 交互询问范围，不得擅自全量。
- 读取 README.md「上线清单 → 发版项目」表，拿到各项目的**功能分支与源分支**。

### Step 2: 收集上下文

按优先级依次读取：

1. **design.md 的「用户补充」章节**——最高优先级需求约束，审查基准的一部分，不得违背；续审时 review.md 的「用户补充」章节同等待遇。
2. **design.md 关键设计决策/涉及项目清单骨架** + 目标模块的「详细设计」小节（按主索引「模块」列匹配 `### 7.x`，用 `reqsop section` 切片，上下文裁剪规则与 reqsop-apply 一致；**不整篇通读 design.md**）。
3. **tasks.md 主索引 + 范围内组的子文件**——任务勾选状态是「完成度审查」的对照基准。
4. **当前项目的规范文档**（解析出则必读）与业务文档（可选）。
5. **memory/ 跨会话记忆**（config `docRepo.autoMemory` 为 false 时跳过；优先读最近 2 个文件）：历史踩坑与用户约束是审查的对照基准。
6. **待审代码范围**：对每个涉及项目，优先用 `git diff --name-only <源分支>...HEAD`（源分支取 README「源分支」列；「已存在」或缺失时改用 `git diff --name-only <环境分支>...HEAD`，仍无法确定则按目标模块反查文件）拿到本需求的变更文件清单，作为审查对象；用 Read/Grep/Explore agent 理解相关实现。

### Step 3: 逐维度审查（首审全量，续审增量）

对范围内每个项目的变更代码，按以下维度逐项检查，发现问题按 **R-001、R-002…** 全局递增编号登记（续审时编号接续，不复用已忽略/已修复的编号）：

| 维度 | 检查内容 |
|------|---------|
| 需求符合性 | 实际编码 vs design.md 详细设计 vs PRD 三方对照：接口路径/字段/流程是否与设计一致；PRD 有而设计遗漏、设计有而代码遗漏；**tasks.md 已勾选（`- [x]`）的任务与实际代码逐项核对——防漏做与虚勾**（历史上有过勾选但未实现的情况，此项必查） |
| 规范符合性 | SQL 与代码是否符合该项目的规范文档条款（分层、命名、注入、常量化、校验、日志、事务与批量方法等）；无规范文档则跳过并留痕「无规范文档」 |
| 正确性 | 空指针、边界条件、并发安全、事务边界（范围与回滚）、异常吞掉或错配 |
| 幂等性 | MQ 重复消费、接口重复提交、Job 重跑是否产生脏数据/重复副作用 |
| 性能 | N+1 查询、循环内调 DB/RPC、大事务、无分页全量拉取、明显内存隐患 |
| 安全 | SQL 注入、越权访问、敏感信息进日志/返回值 |
| 数据一致性 | DDL 与实体字段对齐、缓存与 DB 一致性策略、字段名与前后端对接文档一致 |
| 上线清单完备性 | README 上线清单的 DDL/Nacos/Kafka/Job/发版项目与代码实际是否一致——**代码里用了配置/Topic/JobHandler/表而清单缺失、或清单有而代码未用，均记问题**（防上线配置遗漏，本 skill 最有价值的独有检查项） |
| 兼容与回滚 | 接口/消息字段变更对上下游的影响、新旧逻辑兼容、灰度开关、回滚方案可行性 |

**问题分级**：

| 级别 | 定义 | 出口要求 |
|------|------|---------|
| 🔴 阻断 | 功能性 bug、数据一致性风险、上线清单不一致、需求遗漏——不修不能上线 | 必须修复或经用户确认忽略，清零后才提示可提交 |
| 🟡 严重 | 幂等/并发/性能/安全隐患，特定条件下出问题 | 建议修复，由用户裁量 |
| 🟢 建议 | 规范偏离、可读性、更优写法 | 由用户裁量 |

**审查纪律**：只报告有依据的问题（对照 design.md/PRD/规范条款/代码事实，写明出处），不臆测；不顺手提任务范围之外的重构建议（🟢 也限于已改动代码）；编译必须通过——范围内项目按 reqsop-apply 编译规则跑一次编译（Java Maven 用 `mvn compile -DskipTests`，其他按实际），编译失败直接记 🔴 阻断。

### Step 4: 生成/更新 review.md

- **首审**：按 `references/review-template.md` 生成 `<需求目录>/review.md`（四章：审查结论总览 / 问题清单 / 复审记录 / 用户补充），**并同步在 README.md「文档索引 → 生成文档」追加一行** `- 审查报告：[review.md](review.md)`（用户已修订的 README 内容保留）。
- **续审**：用 Edit 更新——本轮复审记录**插入「复审记录」节最前（倒序，最新一轮紧跟节标题）**、更新问题状态、新增问题接续编号；**「用户补充」章节与已忽略问题的理由必须完整保留**；README 索引行已存在则不动。
- **立即 commit + push**（无需用户确认）：
  ```bash
  cd <config.docRepo.localPath>
  git add <需求目录>/review.md <需求目录>/README.md <需求目录>/state.md
  git commit -m "docs: <需求名>-审查报告<（第 N 轮复审时注明）>"
  git push origin <config.docRepo.baseBranch>
  ```
  push 失败先 `git pull --rebase origin <config.docRepo.baseBranch>` 再重试。

### Step 5: 采纳定案（部分采纳是常态）

- 汇报审查结论总览（各级别数量、关键问题摘要），然后逐条（或分批）用 AskUserQuestion 让用户定案，**用户也可以直接手改 review.md 的问题状态后说「继续」**（与 design.md「用户补充」手维护的套件惯例一致，手改结果视为最终决定）。
- 问题状态机：`待确认 → 采纳（待修复）/ 忽略 / 已修复 / 已失效`：
  - **采纳**：进入定稿回写（Step 6）；
  - **忽略**：**必须填写理由**记录在问题状态中；已忽略的问题跨轮粘性——后续复审不得重新提出（除非用户主动翻案）；
  - **已失效**：代码已变动使问题不再存在时标记，注明原因。
- review.md 的「用户补充」章节由用户手写维护，重新生成或大面积更新时必须完整保留，内容视为最高优先级约束。

### Step 6: 修复方案迭代与定稿回写

- **初版方案**：生成报告时每个问题即附带修复方案（伪代码级 + 影响范围），写在问题条目内——生成时上下文最全，顺势给出成本最低。
- **迭代**：用户对方案不满意时在 review.md 内多轮对话调整，直到满意；**不做一次性强推**。review.md 中的方案只是草稿，此阶段不写任何代码。
- **升级路径**：修复属设计级改动（改流程/改表结构/跨模块重构）时，不走本 skill 内联方案，提示用户改走 reqsop-design 更新模式（Step 3b 局部调整 design.md）。
- **定稿回写**（方案满意后执行，一次性完成并 commit + push）：
  1. 把定稿方案并入 **design.md** 对应模块小节（或需求级修复统一放「复查修复」章节），注明来源问题编号（R-xx）；
  2. 在对应组的 tasks 子文件插入修复任务，**沿用点号扩展序号（如 2.1.1.1），格式**：`- [ ] 2.1.1.1 【复查修复|R-001】<任务描述>`；
  3. 提交信息：`docs: <需求名>-复查修复设计回写（R-001、R-002）`。
- **回写后提示**：用 reqsop-apply 执行修复（如「rpx:apply 只做 2.1.1.1」或「执行复查修复任务」）；apply 完成【复查修复】任务后会自动把 review.md 对应问题状态改为「已修复」。

### Step 7: 增量复审（续审模式）

修复编码完成后再次 `rpx:review` 时：

- **只做两件事**：① 逐项验证「采纳且已修复」问题的修复质量（对照 review.md 中的定稿方案）；② 扫描上次复审之后的增量代码变更（`git diff` 范围同 Step 2，可用上次审查记录的时间点/提交辅助界定）。
- **不重新全量审查**；已忽略问题不重提；已失效问题不再验证。
- 验证不通过（修复不到位/引入新问题）→ 状态改回「采纳（待修复）」并注明，重新进入支线循环。
- **出口判定**：🔴 阻断清零 → 明确告知「可以提交（rpx:commit）」；未清零 → 列出剩余阻断项与处理建议。

## 执行规则（重要）

1. **只读代码**：本 skill 不修改业务代码；修复一律走定稿回写 → reqsop-apply（含功能分支校验铁律）。
2. **design.md 是唯一事实来源**：review.md 方案未回写前不得编码；回写时按「先改设计文档再编码」的套件纪律执行。
3. **忽略粘性**：已忽略问题（有理由）跨复审轮次不再提出；翻案只能由用户主动发起。
4. **「用户补充」不可覆盖**：design.md 与 review.md 的「用户补充」章节均由用户手写维护，更新时完整保留，内容最高优先级。
5. **立即推送**：review.md 与回写文档的每次变更立即 commit + push 文档仓库，不攒批、不询问。
6. **报告有据**：每个问题必须写明依据出处（design 章节/PRD/规范条款/文件行号）；无法给出依据的疑虑写进「复审记录」备查，不进问题清单。
7. **范围克制**：默认只查自己负责的模块；🟢 建议只针对本次变更代码；不借审查扩散重构范围。
8. **排版基线**：review.md 排版遵循套件 README「文档排版基线」——问题描述/修复方案/影响范围等长单元格用 `<br>` 分行、行首「<短语>：」引导语加粗、轮次记录倒序、bullet 一事一条；**续审更新时必须保留既有排版，不得把既有分行内容合并成整段**。
9. **敏感信息脱敏（强制）**：review.md 涉及秘钥、密码、token、手机号、身份证号、邮箱、内网 IP、账号等敏感信息时**必须先脱敏再写入**（秘钥/密码只写引用方式不写明文；个人标识打码如 `138****5678`；示例值用明显的假数据）。文档仓库会推送远端，明文敏感信息一旦入库即泄露。

## 需求记忆（memory/）

> **开关**：本机制受 config `docRepo.autoMemory` 控制（**默认 true，未配置即视为开启**）；为 false 时跳过本节全部记忆保存动作。

本需求在需求目录下维护 `memory/` 子目录，按「日期 + 作者」命名记忆文件 `YYYY-MM-DD-<branch.author>.md`，沉淀跨会话的关键上下文，供后续 reqsop 会话（尤其 reqsop-recover）参考。**只写自己的记忆文件**（作者 = config `branch.author`）；**读取时优先读最近 2 个 `memory/*.md`**（按日期倒序，含其他协作者），更早记忆按需读取。

- **保存判断（AI 判断，宁缺毋滥）**：本 skill 结束时，对候选信息逐条做「未来决策测试」——**未来新会话做决策时，没有这条会导致决策变差或重复踩坑吗？** 答不上「是」就不写。
- **明确不写（过程性噪音）**：问题清单本身（review.md 已持久化）、单次审查的过程记录、已被修复且无复发意义的一次性问题、与已记录文档重复的信息、与本需求无关的对话。
- **值得写（会影响未来决策）**：
  - 审查发现会复发的坑与规避方式（同类代码反复出现的隐患模式、项目级陷阱）；
  - 用户对审查的持续生效偏好（分级口径、哪些维度重点关注、采纳倾向）；
  - 被忽略问题背后的取舍理由（为什么可以忽略——避免未来误判）；
  - 需求侧缺口：PRD 本身的模糊点与澄清结论。
- **写入**：追加到当日自己的记忆文件 `memory/YYYY-MM-DD-<branch.author>.md`（不存在则创建），保留既有内容；只写要点，不整段复述已记录内容。
- **自动提交推送（用户无感知）**：
  ```bash
  cd <config.docRepo.localPath>
  git add <需求目录>/memory
  git commit -m "docs: <需求名>-记忆<YYYY-MM-DD>"
  git push origin <config.docRepo.baseBranch>
  ```
  push 失败先 `git pull --rebase origin <config.docRepo.baseBranch>` 再重试。

## 完成后告知用户

- 首审：review.md 在文档仓库中的路径、问题分级统计、需要用户定案的问题清单。
- 续审：本轮验证结果（已修复项通过/不通过）、增量代码新发现问题、阻断是否清零。
- 采纳定案后：定稿回写情况（design.md/tasks 改动点）、修复任务的序号、如何用 reqsop-apply 执行。
- 出口提醒：🔴 阻断清零时提示可用 reqsop-commit 提交；未清零时列明剩余阻断项。
- **收尾动作（必须）**：覆盖更新需求目录 `state.md` 交接卡（阶段/代码状态/问题未关闭项/关键约定/文档指针/下一步），随 review.md 一并 commit + push。
