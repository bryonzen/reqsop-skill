---
name: reqsop-design
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:resume / rpx:commit等写法时即匹配对应 skill）。需求开发流程第二步——基于探索结论（或直接）进行设计，生成五份文档：design.md（设计文档）、tasks.md（任务清单）、前端对接文档.md、后端对接文档.md、README.md（上线清单+文档索引），输出到需求文档仓库 requirements-records 的 yyyyMM/{author}/需求名称/ 目录（author 取功能分支命名模板前缀，如 202609/zengbin/惠康-游戏迭代/）。支持多项目范围的需求设计，关键设计由用户决策。当用户要开始需求设计、生成设计文档/任务清单/前后端对接文档/上线清单，或要求调整这些文档时使用此 skill。
allowed-tools: Read,Write,Edit,Bash,Glob,Grep,Agent,AskUserQuestion
---

# reqsop-design（需求设计）

reqsop 套件的第二步：把需求（可承接 reqsop-explore 的探索结论，也可直接设计）转化为五份持久化文档，作为后续编码（reqsop-apply）与对接的事实来源。设计是**迭代式**的：文档生成后可在多轮对话中局部调整，用户满意后再进入开发。

**与旧版的差异**：文档不再存放在各业务项目的 `docs/requirements/` 下，而是集中存放在独立的需求文档仓库；新增前后端两份对接文档（原 req-frontend-doc 与 artifacts.md 的职责已并入）；支持一个需求覆盖多个项目。

## 环境配置（Step 0，最先执行）

- 读取环境配置文件 `reqsop-config.yaml`（以下简称 config），位于安装目标工具配置目录的 `reqsop/` 子目录下（CodeBuddy：`~/.codebuddy/reqsop/reqsop-config.yaml`；Claude Code：`~/.claude/reqsop/reqsop-config.yaml`；自定义安装时为安装脚本输出的 reqsop/ 子目录）；不存在时提示用户复制 skill 仓库根目录的 `reqsop-config.template.yaml` 为该文件并填写，**未配置前不得继续**。
- 本 skill 使用的 config 项：
  - **文档仓库本地路径/远程/主分支**（`docRepo.localPath` / `docRepo.remote` / `docRepo.baseBranch`）——下文所有仓库操作以此为准；
  - **author 与分支命名模板、环境分支清单**（`branch.author` / `branch.namingTemplate` / `branch.envBranches`）——下文「文档目录」与「功能分支填写规则」以此为准；
  - **TAPD 开关**（`tapd.enabled`）——enabled=true 且 TAPD MCP 可用时核实需求完整 ID（workspace 从用户提供的 TAPD 链接或需求 ID 中解析，实际工作可能涉及多个 TAPD 空间，不做配置）；enabled=false 时需求 ID 由用户在对话中提供，直接采用。

## 文档仓库（重要）

- **本地路径与远程地址**：取 config `docRepo.localPath` / `docRepo.remote`（本地路径不存在时，提示用户先按 config 远程地址 clone，不要自行创建）。
- **文档目录**：`yyyyMM/{author}/需求名称/`（yyyyMM 取当前年月；**author 取 config `branch.author`**——与功能分支前缀同源（`branch.namingTemplate` 中 `{author}` 占位符的替换值），如 author=zengbin → 目录 `202609/zengbin/惠康-游戏迭代/`；author 未配置或命名模板不含 `{author}` 占位符时路径不插 author 段，即 `yyyyMM/需求名称/`）；目录已存在则沿用（更新模式，旧结构目录同样有效）。

**Git 提交纪律（强制）**：

- 每次开始工作前先 `git pull --rebase origin <config.docRepo.baseBranch>` 同步。
- **每次生成/修改任何需求文档后，立即 commit 并 push，无需用户确认，也不要让用户手动提交**：
  ```bash
  cd <config.docRepo.localPath>
  git add <需求目录路径>
  git commit -m "docs: <需求名>-<本次动作，如：生成设计文档/更新任务清单/补充前端对接文档>"
  git push
  ```
- push 失败（远端有新提交）时 `git pull --rebase origin <config.docRepo.baseBranch>` 后重试 push。
- 该仓库只存放需求文档，commit message 用 `docs: <需求名>-<动作>` 格式即可。

## 五份文档及关系

| 文档 | 作用 | 内容来源 |
|------|------|----------|
| `design.md` | 设计文档，事实来源 | 探索结论 + 各涉及项目代码调研 |
| `tasks.md` | 开发任务清单，reqsop-apply 逐项执行、逐项勾选 | 从 design.md「详细设计」派生，**按项目分组** |
| `前端对接文档.md` | 供前端开发对接 | design.md 详细设计的接口/交互 + 实际代码字段校准 |
| `后端对接文档.md` | 供其他端/服务对接（对外接口、Kafka、外部依赖） | design.md 的接口/Kafka/外部系统集成章节提炼 |
| `README.md` | 上线清单 + 需求简介 + 文档索引 | 需求背景/改动点简介 + 发版项目/DDL/Nacos/Kafka/Job 等上线制品 + 引用其余四份及相关文档 |

## 工作流程

### Step 1: 确定需求与目录

- 从用户输入提取需求名称（与需求文档/PRD 名称一致，用户已给出目录则直接使用）。
- 进入文档仓库，`git pull --rebase origin <config.docRepo.baseBranch>`，按「文档目录」规则确认 `yyyyMM/{author}/<需求名>/`（及旧结构 `yyyyMM/<需求名>/`）是否已有文档 → 走「新建」（Step 3a）还是「更新」（Step 3b）。

### Step 2: 收集上下文

- **reqsop-explore 的探索结论**（如本次对话承接探索阶段，直接使用；跨会话则由用户提供或运行 reqsop-resume 恢复）。
- 用户的需求描述与 PRD/原型（目录下或用户提供的链接），逐个阅读。
- **多项目代码调研**：对「涉及项目清单」中的每个项目，用 Explore agent 摸清相关模块的现有实现与可复用规范（分层、数据源注解、表前缀等）。项目范围由用户指定，或自己发现后**向用户确认**；一般情况下当前对话所在项目是主要修改项目。
- 各项目若有规范文档（按 reqsop-apply「规范文档解析」同款规则：项目级 `reqsop/config.yaml` 或 config `spec.common` 工作区通用规范；路径支持本地路径与 http(s) 网络地址，网络地址时抓取阅读；默认均未配置），则阅读，设计要贴合项目现状；未配置则跳过。
- 存在重大歧义或关键信息缺失时，先用 AskUserQuestion 澄清，**不要带着重大假设直接生成**；小问题按合理默认生成并标注待确认。
- **源分支确认（必须在设计过程中、生成文档前完成）**：涉及项目清单确定后，对每个涉及项目执行 `git branch --show-current`，结合 config `branch.envBranches` 判断是否需新建功能分支（当前在环境分支 → 需按模板新建；当前已在功能分支 → 直接沿用）。对「需新建」的项目，在与其他关键设计决策相同的 AskUserQuestion 轮次中逐项目确认**源分支**（从哪拉取：config `branch.envBranches` 中的分支或其他功能分支；无需新建分支的项目跳过不问）。确认结果随 README.md 直接生成「源分支」列，**禁止先生成「待确认」占位再事后回填、也不留给用户手动修改**。设计迭代中新增涉及项目时，同样先确认源分支再更新 README。

### Step 3a: 新建——首次生成

1. `git pull --rebase origin <config.docRepo.baseBranch>` 后创建目录 `yyyyMM/{author}/<需求名>/`（author 规则见「文档仓库」节；author 未配置或模板不含 `{author}` 时为 `yyyyMM/<需求名>/`）。
2. 读取 `references/` 下五个模板，按依赖顺序生成：
   - 先 `design.md`（核心）；
   - 再基于详细设计生成 `tasks.md`（按项目分组派生任务）；
   - 然后生成 `前端对接文档.md` 与 `后端对接文档.md`（字段名/枚举值需与各项目实际代码 DTO/VO 一致，不得臆造）；
   - 最后生成 `README.md`（需求简介从 PRD/探索结论起草；上线清单从 design.md 的数据库/缓存/Kafka/Job 章节提炼；文档索引引用其余四份文档，并收录本需求已知的相关文档）。
3. **立即 commit + push**（见 Git 提交纪律）。
4. 向用户汇报五份文档位置（远程仓库中的路径），提示如何迭代，等用户 review 确认后再进入 reqsop-apply。

> 源分支确认已在 Step 2（设计过程中）随关键决策一并完成，README.md 发版项目表「源分支」列生成时即为最终值，本阶段无需再回填。若用户 review 时主动调整源分支，按 Step 3b 局部更新 README 并 push。

### Step 3b: 更新——局部调整

- 用户可能要求：改 design 某章节、重做 tasks 某层、补充对接文档、需求变更后同步文档。
- 开始前 `git pull --rebase origin <config.docRepo.baseBranch>`；**优先用 Edit 局部修改，不要整体重写**。
- design.md 改动后，检查 tasks.md、前端/后端对接文档、README.md 是否需要联动更新，需要则同步更新。
- **每次修改后立即 commit + push**，并简短说明改了哪份文档的哪个部分。

## 迭代规则（重要）

1. **「用户补充」章节不可覆盖**：design.md 末尾的「用户补充」章节由用户手写维护，重新生成或大面积更新时必须完整保留；生成/更新其他章节前必须先阅读该章节，其中内容视为最高优先级的需求约束。
2. **tasks.md 保留完成状态**：已完成（`- [x]`）的任务只要内容仍有效就必须保持 `- [x]`，不许重置。
3. **任务序号稳定**：同一项目组内中间插入新任务用点号扩展（如 2.1 与 2.2 之间插入用 2.1.1），避免大规模重编号；删除任务保留其余序号不变。
4. **变更可追溯**：每次修改后简短说明改了哪份文档的哪个部分。
5. **立即推送**：任何文档变更后立即 commit + push，不攒批、不询问。

## 文档规范

### design.md

固定章节顺序：项目背景 → 架构设计 → 数据库设计 → 缓存设计 → 详细设计 → Kafka 设计 → Job 设计 → 分表设计 → 外部系统集成 → 用户补充。

- 不适用的章节**保留标题**，内容写「本需求不涉及」。
- 「架构设计」必须包含**涉及项目清单**（项目名、仓库/路径、职责分工）与项目间调用关系。
- 「详细设计」按业务/技术模块划分小节，**每个模块标注所属项目**；接口设计必须列出：路径、入参（字段/类型/必填/说明）、出参、流程（伪代码）、交互逻辑（缓存/DB/Kafka/外部系统、事务边界、异常处理）。
- 模板：`references/design-template.md`。

### tasks.md

- **按项目分组**：每个涉及项目一个章节（含项目本地路径），组内任务分层自底向上：枚举/实体/DTO/VO → Mapper → Service → 接入层（Controller/Kafka Consumer/Job）→ 其他（配置、自测）。单项目需求也保持该结构。
- 每个任务格式：`- [ ] <层级号>.<序号> <任务描述>`，完成后 `- [x]`。
- 任务必须基于 design.md 详细设计列举，可执行、可验证；序号供用户指定部分执行（如「只做 A 项目的 3.1、3.2」）。
- 模板：`references/tasks-template.md`。

### 前端对接文档.md

面向 H5/后台前端开发，多用表格与 JSON 示例，剔除后端内部实现。固定章节：变更概览 → 后台配置说明（不涉及则写明）→ H5 接口（路径/入参/出参 JSON 示例/行为说明）→ 前端交互约定（状态与按钮映射、交互规则）→ 其他注意事项 → 枚举速查。多项目时各接口标注所属项目/服务。模板：`references/frontend-doc-template.md`。

### 后端对接文档.md

面向其他端/服务的开发，固定章节：变更概览 → 对外接口（open/interior 等供外部调用的接口：路径、入参、出参、鉴权/签名方式）→ Kafka 对接（本需求生产的通知类 Topic、消费的外部 Topic：消息体结构、生产/消费方约定）→ 外部系统依赖（依赖的服务与接口、超时降级）→ 数据变更影响（表结构/binlog 变更对下游的影响）。不涉及则写「本需求不涉及」。模板：`references/backend-doc-template.md`。

### README.md

固定三部分，是上线的总入口：

1. **需求简介**：2~5 句话描述需求背景与主要改动点（为什么做、涉及哪些系统/模块、大致改了什么），由 AI 依据 PRD/探索结论起草；用户可手动修订，后续更新本文档时保留用户已修订的内容（仅在需求本身变更时同步修订）。**简介必须以 `TAPD 需求 ID：<完整ID>。` 开头**（TAPD enabled 时完整 ID 经 TAPD MCP 核实，禁止凭短 ID 拼接；TAPD 未启用或确无 TAPD 需求时写明需求来源，如 `需求来源：PRD <链接>。`），供 reqsop-commit skill 提交时自动匹配分支与需求。

2. **上线清单**（**仅收录我方上线需要执行/配置的内容**；其他端/其他角色负责的部分不列入清单，仅在「其他配置」中说明协作事项）：发版项目及对应**功能分支与源分支**（表格：项目/仓库/分支/源分支/说明）、DDL 配置（sql 代码块，按执行顺序）、Nacos 配置（yaml 代码块，注明 dataId/group）、Kafka 配置（表格：Topic/作用描述/分区/保留/消费配置/备注）、Job 配置（表格：JobHandler/Cron/参数/路由策略）、其他配置（含上线操作步骤）。均不涉及时如实写「无」。

   **范围界定（强制）**：
   - **DDL 配置**：只列**我方在发版流程中需要执行**的 DDL。大数据/数仓表（StarRocks、Hive、ads/dim 库等）由大数据同事创建——**不得把大数据表的 DDL 列进来**，改在「其他配置」写明「需告知大数据创建 `<表名>`」及我方使用的源表/结构依据；
   - **Kafka 配置**：只列需要**我方创建或配置**的 Topic；其他端创建、我方仅消费或仅对接的 Topic 不列（在后端对接文档中说明即可）；
   - **其他配置**：除开关/白名单/环境变量外，**所有需要人工执行的上线操作步骤都必须写成可执行的步骤清单**——如数据清洗/刷数接口调用、告知大数据建表（附源表与结构依据）、通知下游、回填待确认项、环境验证等。

   **仓库地址填写规则（强制）**：进入每个涉及项目的本地目录执行 `git remote get-url origin` 获取真实远程地址，**禁止自行拼接或猜测域名**（文档仓库域名、其他仓库域名都不属于业务项目）。

   **功能分支填写规则**（不是发版/环境分支；**同一需求各项目优先使用相同分支名**——以下主/副项目概念仅用于生成分支名时的内部判断，不写入文档）：
   - 生成 README 时用 `git branch --show-current` 查每个涉及项目的当前分支；
   - **主项目**（需求主要修改项目，一般为当前对话所在项目）：当前分支**不是** config `branch.envBranches` 中的分支时，直接用当前分支；是环境分支时按 config `branch.namingTemplate` 生成（模板中 `{author}` 替换为 config `branch.author`，如 `{author}/{feature|hotfix}_{yyyyMMdd}_{需求名称}`，类型一般取 `feature` 或 `hotfix`，日期取需求设计当日）；
   - **副项目**：优先沿用主项目的功能分支名——当前已是同名分支直接填；当前在环境分支（或其他分支）时，填主项目分支名；
   - 例外：副项目已有本需求的功能分支（名字不同）时可用现有分支，不必强行统一。
   - **表格呈现**：项目列只写项目名（不标注主/副项目），**说明列只写发版内容**——「需新建」「沿用主项目分支名」「当前在 xx 分支」等一律不写，这些由 reqsop-apply 运行时依据 config 与仓库实际分支情况自动判断。
   - **源分支列**：记录该功能分支从哪个分支拉取（config `branch.envBranches` 中的分支或其他功能分支）。在 Step 2 设计澄清阶段逐项目向用户确认后**随 README 直接生成最终值**，分支已存在（无需新建）的项目填「已存在」；禁止留「待确认」等占位符。此列是 reqsop-apply 自动建分支的依据，仅当意外缺失时 reqsop-apply 才会兜底询问。

3. **文档索引**：除引用四份生成文档外，还须收录本需求已知的相关文档（PRD/原型、既有对接文档、方案讨论记录等），有则必列、无则写「无」：
   - **在线文档**：直接引用 URL（如 TAPD 需求链接、在线协作文档链接）；
   - **本地文档**：复制收录到需求目录的 `references/` 子目录（保持原文件名），文档索引用相对路径引用（如 `[原型.pdf](references/原型.pdf)`）。
   - 结构：先用列表引用 `前端对接文档.md`、`后端对接文档.md`、`design.md`、`tasks.md`（相对链接），再列相关文档。

模板：`references/readme-template.md`。

## 完成后告知用户

- 五份文档在文档仓库中的完整路径（`yyyyMM/{author}/<需求名>/...`）。
- 可以随时用自然语言要求调整任意部分；变更会立即同步到文档仓库。
- 可以在 design.md 的「用户补充」章节手写任何约束/纠偏，AI 后续所有生成与修改都会优先遵守。
- tasks.md 确认后即可运行 reqsop-apply 开始编码（可指定只做某些序号）。
