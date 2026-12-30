---
name: reqsop-apply
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:recover / rpx:review / rpx:commit / rpx:diagnose 等写法时即匹配对应 skill）。需求开发流程第三步——依据 reqsop-design 生成的设计文档（design.md + tasks.md 主索引 + tasks/ 组子文件，存于需求文档仓库 requirements-records）进行编码实现，编码须遵守用户指定的项目规范文档（若配置，必读），业务文档可选。默认只执行自己负责的模块（按 config branch.author 匹配主索引负责人列，未匹配到则交互询问执行范围），也支持全量（显式）/指定组或三段式序号/断点续做等执行方式，每完成一个任务立即勾选子文件并推送文档仓库。当用户要开始开发、实现设计文档、执行任务清单、继续未完成的编码，或指定只做某些组/序号任务时使用此 skill。
allowed-tools: Read,Write,Edit,Bash,Glob,Grep,Agent,AskUserQuestion,TaskCreate,TaskUpdate,TaskList
---

# reqsop-apply（需求编码）

reqsop 套件的执行阶段：**design.md 是做什么的事实来源，tasks.md（主索引）与 tasks/ 组子文件是做哪些的执行清单，编码规范是怎么做的约束**。按任务序号（三段式 `<组号>.<层级号>.<序号>`）逐项实现、逐项勾选（勾选即推送文档仓库），默认只执行自己负责的模块（未匹配到则交互询问），也支持全量（显式）、指定、断点续做等执行方式。

> ⚠️ **铁律：修改任何业务代码之前，必须先 `git branch --show-current` 确认当前分支是需求的功能分支。** 无论编码请求是否由本 skill 命令触发——包括普通对话消息进来的「补充实现」「修复 bug」「加个接口」等——只要要改业务代码，动手前都必须先检查当前分支；发现不在功能分支（被切到 dev/master/test 等）时，**停下来向用户确认**，不得直接改代码，更不得直接提交。提交业务代码必须走 reqsop-commit（含功能分支校验），禁止绕过校验用 `git commit` 直提。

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

  **合并语义**：命中项目级配置（`<项目>/.reqsop/reqsop-config.yaml` 或兼容路径下的项目级配置）即整体替代公共配置，不做字段合并；项目级配置含本地路径等私密信息，**建议加入项目 `.gitignore`**。配置不存在时提示用户复制 skill 仓库根目录的 `reqsop-config.template.yaml` 为 `~/.reqsop/reqsop-config.yaml`（或按需在项目下创建 `.reqsop/reqsop-config.yaml`）并填写，**未配置前不得继续**。
- 本 skill 使用的 config 项：文档仓库路径/远程/主分支（`docRepo`）、工作区根目录（`workspace.root`）、author 与分支命名模板、分支分级（`branch.author` / `branch.namingTemplate` / `branch.classification`）、编码规范配置（`spec.common`）。

## 上下文与读取纪律（省上下文，强制）

- **禁止整文件通读大文档**（design.md / apidoc-*.md / review.md / test-report.md / test-cases.md 等可能上百 KB）：先 `reqsop digest <需求目录>`（`reqsop` 未全局安装时用公共目录副本等价调用：Windows PowerShell `node "$env:USERPROFILE\.reqsop\bin\reqsop.js"`，Git Bash/macOS `node "$HOME/.reqsop/bin/reqsop.js"`） 看摘要与章节目录，再按 `reqsop section <文件> "<标题关键词>"` 或 Grep 标题定位 + Read(offset/limit) 只读目标小程序段；CLI 不可用时用 `sed -n` / PowerShell 切片。
- 本 skill 的读取范围：design.md「用户补充」+「涉及项目清单」+ **仅目标模块的 `### 7.x` 小节**；tasks 仅读主索引与**目标组子文件**；review.md 仅在处理【复查修复】时读对应 R-xx 条目；规范文档按「规范文档解析」要求读取（保留规范必读规则）。**不读**其他组的设计/任务明细、其他支线的报告全文与历轮记录。
- 同一文件的已读片段直接复用，不重复 Read；不把长文档原文回贴到对话，汇报只给结论与文件/步骤指针。
- 需求记忆读取：`docRepo.autoMemory` 为 false 时跳过；优先读最近 2 个 `memory/*.md`（按日期倒序，含其他协作者），更早记忆仅在需要追溯决策时按需读取。
- 收尾必须更新需求目录根下的 `state.md` 交接卡（结构见下「state.md 交接卡」），随当次任务勾选提交一并 commit + push。

## state.md 交接卡（收尾必须维护）

`state.md` 是供 `rpx:recover` 快速恢复的轻量快照（≤80 行，**覆盖更新**，不追加历史；不放业务细节，只放状态与指针），每次 apply 收尾时更新并随文档一并 commit + push，固定结构：

```markdown
# 交接卡：<需求名>
> 自动维护（供 rpx:recover / 各 rpx 命令快速恢复）；最后更新：YYYY-MM-DD（rpx:apply）

## 当前阶段
- 阶段：编码（或 复查修复 / 测试修复 / Bug 修复）
- 代码状态：<项目 分支@最新提交；工作区是否干净>
## 任务进度
- 组 N <模块>：<已完成/进行中>（已完成 X/Y）
## 未关闭项
- 复查：<R-xxx 采纳待修复 / 无>
- 测试：<T-xxx 待修复 / 无>
- 缺陷：<D-xxx 待修复 / 无>
## 关键约定/决策（≤10 条，只记文档未覆盖或最关键者）
- ...
## 文档指针
- design.md 目标模块小节（L行号）、review.md / test-report.md / bug.md（按需）
## 下一步
- <建议命令与范围，如 rpx:review 增量复审 / 继续任务 2.4.x>
```

## 输入与前置条件

- **需求文档仓库**：本地路径取 config `docRepo.localPath`，需求目录 `yyyyMM/{author}/<需求名>/`（author 取 config `branch.author`，与功能分支前缀同源），必须存在 design.md 和 tasks.md；缺失则提示用户先运行 reqsop-design。路径不存在时提示用户按 config 远程地址 clone。
- **编码规范（用户指定则必读）**：见下方「规范文档解析」——未指定规范时不读，直接编码；**解析出规范文档的项目，每个开始编码前都必须完整读一遍**（多项目需求各读各的，即使之前读过也要重读，规范会更新）。
- **业务文档（可选）**：仅当用户/项目配置了业务文档且涉及不熟悉的业务域时阅读对应章节。

### 规范文档解析（优先级从高到低）

对每个涉及项目，按以下顺序解析其规范文档，命中即停：

1. **项目级**：项目根目录存在 `reqsop/config.yaml` 时，读取其中 `specification` / `business` 字段指定的文档路径（相对项目根目录），如：
   ```yaml
   specification: docs/specification.md
   business: docs/business.md   # 可选，按需配置
   ```
   字段不存在即视为该项目未指定对应文档；
   > 规范/业务文档路径支持**本地文件路径**与 **http(s) 网络地址**（如 GitHub raw 链接）——网络地址时直接抓取该 URL 内容阅读，不落盘；
2. **工作区通用级**：config `spec.common`（YAML 映射，每条「键=工作区相对路径前缀，值=通用规范文档路径」；路径前缀相对 config `workspace.root`），还原为绝对路径后按项目绝对路径的**前缀匹配**（最长前缀优先）取对应通用规范文档；特殊键 `./` 还原为绝对路径后即 `workspace.root` 本身，是其下所有项目路径的前缀，因此兜底命中工作区根目录下所有项目（作全工作区默认规范，更具体的键仍优先命中）；规范文档路径支持相对工作区根目录的本地路径、绝对路径或 http(s) 网络地址（网络地址时抓取阅读）；
3. **均未命中 → 不读任何规范文档，直接编码**（默认行为；仅提示用户该项目未配置规范）。

> 默认不配置任何规范路径；规范文档由用户在 config 或项目 `reqsop/config.yaml` 中自行指定，文件名不限（推荐小写 `specification.md` / `business.md`）。

## 工作流程

### Step 1: 确定需求与任务范围

- 从用户输入、当前分支或需求名定位需求目录（当前功能分支名的用户名前缀（config `branch.author`）即文档路径的 author 层，可辅助定位）；开始前 `git pull --rebase origin <config.docRepo.baseBranch>` 同步文档仓库。
- **确认功能分支（每个涉及项目逐个执行）**：编码前先读取需求目录 README.md「上线清单 → 发版项目」表格，拿到该项目的**目标分支**（分支列）与**源分支**（源分支列）。然后按以下顺序检查当前项目（`git branch --show-current` 看当前分支）。**注意：这是编码的前置硬门槛——每个涉及项目在第一次动代码前、以及每次重新开始编码/改代码前，都要重新执行 `git branch --show-current` 复核，确认仍在功能分支上；中途被切换到其他分支（如用户手动 checkout 到 dev）时，未重新确认前不得继续改代码或提交。**

  1. **当前分支已是目标分支** → 通过，进入下一个项目。
  2. **本地已存在目标分支**（`git branch --list <目标分支>` 非空）→ 直接 `git checkout <目标分支>` 切换。
  3. **本地不存在、远程存在**（`git ls-remote --heads origin <目标分支>` 非空）→ `git checkout <目标分支>`（自动建立跟踪）。
  4. **本地与远程都不存在（需新建）**：
     - README「源分支」列有记录 → 直接从源分支创建：`git checkout -b <目标分支> <源分支> --no-track`；
     - README「源分支」列为空或缺失 → **阻塞**：用 AskUserQuestion 向用户确认该项目的源分支（提示常见选项：环境分支或沿用其他功能分支），确认后按上一行同样的命令创建（**必须带 `--no-track`**），**并同步回填 README.md 发版项目表「源分支」列，commit + push 文档仓库**（规则同 reqsop-design 的提交纪律）。
     - ⚠️ **`--no-track` 不可省略**：源分支通常是 `origin/*`，而 git 默认 `branch.autoSetupMerge=true` 会把「起点是 remote-tracking 分支」的新分支 upstream 自动设成该源分支；此后 `git push` 或 IDE 的 Push 会按 upstream 把功能代码推到源分支（**已发生过把功能分支直推 master 的事故**）。所以创建后必须立即校验 `git config --get branch.<目标分支>.merge`——结果非空且不等于 `refs/heads/<目标分支>` 时，先 `git branch --unset-upstream <目标分支>` 纠正，再继续。
  5. 多项目需求逐个执行上述检查，全部通过后才开始编码；源分支本身是另一条功能分支时同样按记录值拉取即可。新分支命名不符合 config `branch.namingTemplate` 时按模板纠正并同步 README。

- 读取主索引 `tasks.md`（分配看板，索引表列：组 | 模块 | 所属项目 | 负责人 | 工时(人天) | 依赖 | 状态 | 子文件）确定执行范围；各组任务明细在其子文件 `tasks/<组号>-<模块名>.md` 中，任务序号为三段式 `<组号>.<层级号>.<序号>`（如 `2.1.1`）。

- **默认模式（无参数时）——只执行自己负责的模块**：`rpx:apply` 无参数时，按 config `branch.author` 匹配主索引负责人列，只执行匹配到的组（组内断点续做：从第一个未完成任务继续）。这与用户说「执行我负责的」同一语义。
- **未匹配兜底**：默认模式下未匹配到可执行内容——负责人列中没有当前 `branch.author`，或匹配到的组已全部完成——**不得擅自全量**，用 AskUserQuestion 交互询问执行范围（执行全部 / 指定组 / 指定序号），按用户选择执行。

  其他模式（均需显式触发）：

  | 模式 | 用户说法示例 | 行为 |
  |------|-------------|------|
  | 全量（显式） | 「按 tasks.md 全部实现」 | 仅用户明确要求全部实现时使用。按主索引表顺序遍历所有组，逐组执行（组内按任务序） |
  | 指定 | 「执行组 2」（整组）/「只做 2.3.1」（具体任务，三段式序号）；负责人名与当前 `branch.author` 不一致的协作者，直接用「执行组 N」指定 | 只执行指定的组或任务。**负责人留空的组任何人可执行**（认领）：执行时在首次把该组状态回写为「进行中」的那次 commit 中，顺带把主索引该组负责人填为当前 `branch.author`（认领回填） |
  | 断点续做 | 「继续开发」「接着上次做」 | 扫描所有子文件的未完成任务，结合索引「依赖」列，从第一个可执行（依赖已满足）的任务继续 |

  > 注意：**负责人留空的组不参与默认模式的匹配**（留空 = 待认领，不会仅因默认执行而被「自动归到」任何人名下）；要执行留空组需显式指定（如「执行组 N」），执行时按上述认领回填规则把负责人回填为当前 `branch.author`。

- 指定执行的任务若有前置依赖未完成（依赖显式记录在主索引「依赖」列与组内任务上下文，如 2.3.1 依赖 1.1.2 的枚举），先提示用户是否连带执行依赖。

### Step 2: 收集上下文

按优先级依次读取：

1. **design.md 的「用户补充」章节**——最高优先级需求约束，编码前必读，不得违背。
2. **design.md 的「涉及项目清单」章节**——确认各项目本地路径与职责分工。
3. **上下文裁剪规则（本流程的核心纪律）**：执行某组时，design.md 的**「详细设计」只读目标模块对应的小节**（按主索引表「模块」列匹配 `### 7.x` 小节，用 `reqsop section design.md "<模块名或小节号>"` 切片），**tasks 只加载目标组的子文件** `tasks/<组号>-<模块名>.md`——**不加载全部子文件，也不重读索引全表**（索引只在 Step 1 解析执行范围时读一次）。动机：多组需求全量加载会把大量与当前任务无关的设计与任务明细塞进上下文，既撑爆上下文窗口又稀释注意力，裁剪到「当前组 + 当前模块小节」才能控制上下文大小、保障编码质量。
4. **当前项目的规范文档**（按「规范文档解析」结果；解析出则必读，未配置则跳过）与业务文档（可选）。
5. **相关模块现有代码**——用 Explore agent 或 Grep/Read 摸清同模块既有实现：同类 Controller/Service/Mapper 的写法、可复用的 DTO/VO/枚举/常量/工具类。**新代码风格必须与同模块现有代码一致**（规范文档 + 现有代码双重约束，冲突时以规范文档为准并向用户说明）。

> ⚠️ **设计不具体时的兜底（禁止擅自猜测）**：编码过程中无论何时发现 design.md 对当前任务的流程描述不够具体——缺伪代码、逻辑分叉未说明、边界条件未定义、与代码现状对不上等——**不得按自己的猜测实现**。此时用 AskUserQuestion 让用户二选一：① 由用户直接确认具体方案；② 重读原始需求文档（PRD，链接见需求目录 README.md 的「相关文档」区）寻找答案后再实现。需求文档也无答案时，回到①请用户拍板；仍不明确的记入遗留问题，并在最终汇报中列出。确认/查得的结果中若有跨会话价值的关键决策，按「需求记忆（memory/）」机制沉淀。

### Step 3: 逐任务实现

对范围内的每个任务：

1. 按主索引 `tasks.md` 的「所属项目」列确认该任务所属项目与本地路径，切换到对应项目编码。
2. 对照 design.md 详细设计确认实现方案（接口路径、字段、流程）。
3. **优先查找编码提示词技能包（通用约定，有则优先、无则回退）**：编码前先判断当前项目 `.codebuddy/skills/` 下（或工作区 skills 目录）是否存在可用的「编码提示词技能包」，三层判断（缺一即回退，不阻塞）：
   - **存在**：存在编码提示词技能包（含 `SKILL.md`，如 live-expand 生态的「提示词」）；
   - **启用**：其 frontmatter 无 `disable: true`；
   - **适用**：其面向的生态与当前项目匹配；
   - 三层均满足 → 优先按该技能包的 `templates/` + `references/` 生成符合真实骨架的代码，技术选型（数据源/Redis/Kafka/分表等）以 references 清单为准，不凭印象臆测；
   - 任一不满足 → 回退到第 5 条「参考同模块现有代码 + 规范文档」临场生成。
4. 遵守该项目的规范文档（分层、命名、注入方式、常量化、校验、日志、事务与批量方法规范等）。
5. 参考同模块现有代码风格，优先复用既有枚举/BO/工具方法。
6. 完成任务后：**立即在文档仓库把该组子文件中对应任务的 `- [ ]` 改为 `- [x]` 并 commit + push**（不要攒批）：
   ```bash
   cd <config.docRepo.localPath>
   git add <需求目录>/tasks/<组号>-<模块名>.md
   git commit -m "docs: <需求名>-完成任务<组号.层级号.序号>"
   git push origin <config.docRepo.baseBranch>
   ```
   **状态回写**：**整组完成时**把主索引 `tasks.md` 中该组的状态列改为「已完成」（进行中→已完成）；该组状态还是「未开始」而本组产生了第一个勾选（开始执行该组）时，在完成该任务的那次 commit 中顺带把状态改为「进行中」（未开始→进行中），**同一次 commit 中若主索引该组负责人列为空，一并填为当前 config `branch.author`（认领回填，只填空值，不覆盖已有负责人）**——两次回写均与当次子文件勾选一并 commit + push（不额外增加提交次数）；**涉及主索引回写的那次提交，`git add` 必须同时加入主索引 `tasks.md`**（即 `git add <需求目录>/tasks/<组号>-<模块名>.md <需求目录>/tasks.md`，只加子文件会遗漏主索引、导致状态回写滞留本地不推送）；其余**单个任务完成时不动主索引**，降低多人协作冲突。
7. 每完成一个层级（或一批强相关任务）后，按下方「编译校验」小节运行编译命令验证，报错立即修复再继续。

### Step 4: 汇报

- 本次完成的任务序号（三段式）清单 + 涉及的变更文件（按项目分组）。
- 剩余未完成任务（按各组子文件勾选与主索引状态汇总；历史残留的联调/人工验证类任务在汇报中注明留待用户/QA，不阻塞组状态回写）。
- 编码中发现的设计问题（见规则 1）及其处理结果。

## 执行规则（重要）

1. **design.md 是事实来源**：编码中发现设计遗漏、与现有代码冲突、或需要 design.md 未覆盖的兼容点时，**先停下来向用户说明，同步更新文档仓库中的 design.md（必要时联动 tasks.md 主索引与对应子文件、前端/后端对接文档、README.md 上线清单）并 push，再写代码**。
2. **勾选即推送**：每勾选一个任务立即 commit + push 文档仓库，无需用户确认，不让用户手动提交。
3. **不重置完成状态**：已 `- [x]` 的任务保持原样；插入新任务写入所属组的子文件，用点号扩展序号（如 2.1.1 与 2.1.2 之间插入用 2.1.1.1），不打乱既有序号。
4. **字段与设计对齐**：DTO/VO/枚举的字段名、code 值以 design.md 为准；design.md 与代码现状冲突时以代码现状为准并向用户确认是否改设计。
5. **不擅自提交业务代码**：本 skill 只写代码和勾选任务，业务项目的 commit 由用户通过 reqsop-commit skill 单独触发；文档仓库的 commit + push 是本 skill 的职责。
6. **任务清单不含人工验证类任务**：tasks 子文件不应包含联调/人工验证/自测类任务（由 reqsop-design 侧保证，任务范围仅限 AI 可独立完成的编码工作）；历史子文件若残留此类任务，**不阻塞组状态回写**——组内其余 AI 可执行任务全部完成后，照常把主索引状态回写为「已完成」，并在汇报中注明该类任务留待人工。
7. **变更最小化**：只改指定任务涉及的代码；不顺手重构、不添加任务之外的功能、不给未改动的代码补注释。
8. **【复查修复】任务完成后回写 review.md**：任务描述带 `【复查修复|R-xx】` 标记的任务来自 reqsop-review 的定稿回写，执行方式与普通任务完全一致（分支校验、规范重读、编译校验均照常）；区别仅在完成后——除正常勾选推送外，**同步把需求目录 review.md 中对应问题（按 R-xx 编号）的状态改为「已修复」并一并 commit + push 文档仓库**，形成复查支线闭环。全部范围内的【复查修复】任务完成后，提示用户运行 reqsop-review（rpx:review）做增量复审。
9. **【Bug修复】任务完成后回写 bug.md**：任务描述带 `【Bug修复|D-xx】` 标记的任务来自 reqsop-diagnose 的定案回写，执行方式与普通任务完全一致（分支校验、规范重读、编译校验均照常）；区别仅在完成后——除正常勾选推送外，**同步把需求目录 bug.md 中对应条目（按 D-xx 编号）的状态改为「已修复」、TAPD 同步记「待同步」、并把实际变更文件清单写回该条目的「变更文件」项**，一并 commit + push 文档仓库（TAPD 的评论与状态流转由下次 rpx:diagnose 统一执行）。全部范围内的【Bug修复】任务完成后，提示用户运行 reqsop-diagnose（rpx:diagnose）做 TAPD 回写与增量诊断。
10. **【测试修复】任务完成后回写 test-report.md**：任务描述带 `【测试修复|T-xx】` 标记的任务来自 reqsop-selftest 的定案回写，执行方式与普通任务完全一致（分支校验、规范重读、编译校验均照常）；区别仅在完成后——除正常勾选推送外，**同步把需求目录 test-report.md 中对应缺陷（按 T-xx 编号）的状态改为「已修复」并一并 commit + push 文档仓库**，形成测试支线闭环。全部范围内的【测试修复】任务完成后，提示用户运行 reqsop-selftest（rpx:selftest）做回归测试。

## 编译校验

- **编译必须通过后才算任务完成**：每完成一个任务/层级后运行编译命令验证，报错立即修复再继续（**仅 Java Maven 项目使用 `mvn compile -DskipTests`；其他项目/框架按实际情况选用对应编译命令**）。

> 具体编码规范（命名、分层、注入方式、异常与日志、事务与批量方法、常量化、校验注解等）由「规范文档解析」读到的用户指定规范文档约束；本 skill 是通用工具，不内置具体编码红线。

## 需求记忆（memory/）

> **开关**：本机制受 config `docRepo.autoMemory` 控制（**默认 true，未配置即视为开启**）；为 false 时跳过本节全部记忆保存动作。

本需求在需求目录下维护 `memory/` 子目录，按「日期 + 作者」命名记忆文件 `YYYY-MM-DD-<branch.author>.md`（如 `memory/2026-09-17-yourname.md`），沉淀跨会话的关键上下文，供后续 reqsop 会话（尤其 reqsop-recover）参考。**只写自己的记忆文件**（作者 = config `branch.author`），不写其他协作者的记忆文件；**读取时优先读最近 2 个 `memory/*.md`**（按日期倒序，含其他协作者），更早记忆需要时再按需读取。

- **保存判断（AI 判断，宁缺毋滥）**：本 skill 结束时，对候选信息逐条做「未来决策测试」——**未来新会话做决策时，没有这条会导致决策变差或重复踩坑吗？** 答不上「是」就不写。
- **明确不写（过程性噪音，对未来决策毫无帮助）**：
  - 任务执行流水账：改了哪些文件、执行了哪些步骤（git log 与 tasks 已有）；
  - 已修复且无复发意义的一次性错误：编译错误、语法笔误、多写/漏写括号分号等；
  - 正常操作结果：git 自动合并无冲突、push 成功、编译通过、分支创建等；
  - 与 design.md / tasks / 对接文档 / README 已记录内容重复的信息；
  - 与本需求无关的对话：穿插的其他话题、无关答疑、闲聊等，一律不写入本需求记忆。
- **值得写（会影响未来决策）**：
  - 用户明确纠正/约束：会持续生效的偏好、红线、特殊要求；
  - 实现取舍的「理由」：代码/文档只写了结论时，补充为什么这么做（绕开既有限制、复用取舍的原因）；
  - 会复发的坑与规避方式：依赖版本 bug、隐蔽的既有逻辑限制、环境陷阱——一次性笔误不算；
  - 文档未覆盖的遗留问题、风险与待办；
  - 与一般惯例不同的特殊环境/流程约定。
- **写入**：追加到当日自己的记忆文件 `memory/YYYY-MM-DD-<branch.author>.md`（不存在则创建），保留既有内容，按日期聚合；只写自己的文件，不碰其他协作者的记忆文件；只写要点，不整段复述 design.md/tasks 已记录的内容。
- **自动提交推送（用户无感知）**：
  ```bash
  cd <config.docRepo.localPath>
  git add <需求目录>/memory
  git commit -m "docs: <需求名>-记忆<YYYY-MM-DD>"
  git push origin <config.docRepo.baseBranch>
  ```
  push 失败先 `git pull --rebase origin <config.docRepo.baseBranch>` 再重试。

## 完成后告知用户

- 已完成任务的位置（对应组子文件中已勾选的三段式序号，整组完成已回写主索引状态列，已推送文档仓库）。
- 剩余任务清单（历史残留的联调/人工验证类任务注明留待人工，不影响已回写的组完成状态）。
- 是否有 design.md 层面的补充/修订（说明已同步推送还是待用户确认）。
- 提醒：业务代码确认无误后可用 reqsop-commit skill 提交。
- **收尾动作（必须）**：覆盖更新需求目录 `state.md` 交接卡（当前阶段/代码状态/任务进度/未关闭项/关键约定/文档指针/下一步），与本次勾选或记忆一并 commit + push 文档仓库（commit message 可沿用当次 `docs: <需求名>-...`）。
