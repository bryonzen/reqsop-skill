---
name: reqsop-apply
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:resume / rpx:recover / rpx:commit等写法时即匹配对应 skill）。需求开发流程第三步——依据 reqsop-design 生成的设计文档（design.md + tasks.md，存于需求文档仓库 requirements-records）进行编码实现，编码须遵守用户指定的项目规范文档（若配置，必读），业务文档可选。支持按 tasks.md 序号全量/部分/断点续做，每完成一个任务立即勾选并推送文档仓库。当用户要开始开发、实现设计文档、执行任务清单、继续未完成的编码，或指定只做某些序号任务时使用此 skill。
allowed-tools: Read,Write,Edit,Bash,Glob,Grep,Agent,AskUserQuestion,TaskCreate,TaskUpdate,TaskList
---

# reqsop-apply（需求编码）

reqsop 套件的执行阶段：**design.md 是做什么的事实来源，tasks.md 是做哪些的执行清单，编码规范是怎么做的约束**。按 tasks.md 的任务序号逐项实现、逐项勾选（勾选即推送文档仓库），支持全量、指定序号、断点续做三种执行方式。

## 环境配置（Step 0，最先执行）

- 读取环境配置文件 `reqsop-config.yaml`（以下简称 config），位于安装目标工具配置目录的 `reqsop/` 子目录下（CodeBuddy：`~/.codebuddy/reqsop/reqsop-config.yaml`；Claude Code：`~/.claude/reqsop/reqsop-config.yaml`；自定义安装时为安装脚本输出的 reqsop/ 子目录）；不存在时提示用户复制 skill 仓库根目录的 `reqsop-config.template.yaml` 为该文件并填写，**未配置前不得继续**。
- 本 skill 使用的 config 项：文档仓库路径/远程/主分支（`docRepo`）、工作区根目录（`workspace.root`）、author 与分支命名模板、环境分支清单（`branch.*`）、编码规范配置（`spec.common`）。

## 输入与前置条件

- **需求文档仓库**：本地路径取 config `docRepo.localPath`，需求目录 `yyyyMM/{author}/<需求名>/`（author 取 config `branch.author`，与功能分支前缀同源；历史需求可能是不含 author 段的旧结构 `yyyyMM/<需求名>/`，两种结构都要兼容定位），必须存在 design.md 和 tasks.md；缺失则提示用户先运行 reqsop-design。路径不存在时提示用户按 config 远程地址 clone。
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
2. **工作区通用级**：config `spec.common`（YAML 映射，每条「键=工作区相对路径前缀，值=通用规范文档路径」；路径前缀相对 config `workspace.root`），还原为绝对路径后按项目绝对路径的**前缀匹配**（最长前缀优先）取对应通用规范文档；规范文档路径支持相对工作区根目录的本地路径、绝对路径或 http(s) 网络地址（网络地址时抓取阅读）；
3. **均未命中 → 不读任何规范文档，直接编码**（默认行为；仅提示用户该项目未配置规范）。

> 默认不配置任何规范路径；规范文档由用户在 config 或项目 `reqsop/config.yaml` 中自行指定，文件名不限（推荐小写 `specification.md` / `business.md`）。

## 工作流程

### Step 1: 确定需求与任务范围

- 从用户输入、当前分支或需求名定位需求目录（当前功能分支名的用户名前缀（config `branch.author`）即文档路径的 author 层，可辅助定位；两种目录结构都检索）；开始前 `git pull --rebase origin <config.docRepo.baseBranch>` 同步文档仓库。
- **确认功能分支（每个涉及项目逐个执行）**：编码前先读取需求目录 README.md「上线清单 → 发版项目」表格，拿到该项目的**目标分支**（分支列）与**源分支**（源分支列）。然后按以下顺序检查当前项目（`git branch --show-current` 看当前分支）：

  1. **当前分支已是目标分支** → 通过，进入下一个项目。
  2. **本地已存在目标分支**（`git branch --list <目标分支>` 非空）→ 直接 `git checkout <目标分支>` 切换。
  3. **本地不存在、远程存在**（`git ls-remote --heads origin <目标分支>` 非空）→ `git checkout <目标分支>`（自动建立跟踪）。
  4. **本地与远程都不存在（需新建）**：
     - README「源分支」列有记录 → 直接从源分支创建：`git checkout -b <目标分支> <源分支>`；
     - README「源分支」列为空或缺失 → **阻塞**：用 AskUserQuestion 向用户确认该项目的源分支（提示常见选项：环境分支或沿用其他功能分支），确认后创建分支，**并同步回填 README.md 发版项目表「源分支」列，commit + push 文档仓库**（规则同 reqsop-design 的提交纪律）。
  5. 多项目需求逐个执行上述检查，全部通过后才开始编码；源分支本身是另一条功能分支时同样按记录值拉取即可。新分支命名不符合 config `branch.namingTemplate` 时按模板纠正并同步 README。

- 读取 tasks.md 确定执行范围，三种模式：

  | 模式 | 用户说法示例 | 行为 |
  |------|-------------|------|
  | 全量 | 「开始开发」「按 tasks.md 全部实现」 | 从第一个未完成任务开始，按序执行到底 |
  | 指定序号 | 「只做项目A的 3.1、3.2」 | 只执行指定任务 |
  | 断点续做 | 「继续开发」「接着上次做」 | 跳过所有 `- [x]`，从第一个未完成任务继续 |

- 指定序号的任务若有前置依赖未完成（如 3.1 依赖 1.1 的枚举），先提示用户是否连带执行依赖。

### Step 2: 收集上下文

按优先级依次读取：

1. **design.md 的「用户补充」章节**——最高优先级需求约束，编码前必读，不得违背。
2. **design.md 全文**——重点是「涉及项目清单」与「详细设计」中本次要实现模块的接口设计、核心流程、数据库/缓存设计。
3. **tasks.md**——按项目分组的任务清单及完成状态。
4. **当前项目的规范文档**（按「规范文档解析」结果；解析出则必读，未配置则跳过）与业务文档（可选）。
5. **相关模块现有代码**——用 Explore agent 或 Grep/Read 摸清同模块既有实现：同类 Controller/Service/Mapper 的写法、可复用的 DTO/VO/枚举/常量/工具类。**新代码风格必须与同模块现有代码一致**（规范文档 + 现有代码双重约束，冲突时以规范文档为准并向用户说明）。

### Step 3: 逐任务实现

对范围内的每个任务：

1. 按 tasks.md 的项目分组确认该任务所属项目与本地路径，切换到对应项目编码。
2. 对照 design.md 详细设计确认实现方案（接口路径、字段、流程）。
3. **优先查找编码提示词技能包（通用约定，有则优先、无则回退）**：编码前先判断当前项目 `.codebuddy/skills/` 下（或工作区 skills 目录）是否存在可用的「编码提示词技能包」，三层判断（缺一即回退到第 5 条，不阻塞）：
   - **存在**：存在编码提示词技能包（含 `SKILL.md`，如 live-expand 生态的「提示词」）；
   - **启用**：其 frontmatter 无 `disable: true`；
   - **适用**：其面向的生态与当前项目匹配；
   - 三层均满足 → 优先按该技能包的 `templates/` + `references/` 生成符合真实骨架的代码，技术选型（数据源/Redis/Kafka/分表等）以 references 清单为准，不凭印象臆测；
   - 任一不满足 → 回退到第 5 条「参考同模块现有代码 + 规范文档」临场生成。
4. 遵守该项目的规范文档（分层、命名、注入方式、常量化、校验、日志、事务与批量方法规范等）。
5. 参考同模块现有代码风格，优先复用既有枚举/BO/工具方法。
6. 完成任务后：**立即在文档仓库把 tasks.md 的 `- [ ]` 改为 `- [x]` 并 commit + push**（不要攒批）：
   ```bash
   cd <config.docRepo.localPath>
   git add <需求目录>/tasks.md
   git commit -m "docs: <需求名>-完成任务<序号>"
   git push
   ```
7. 每完成一个层级（或一批强相关任务）后在对应项目运行 `mvn compile -DskipTests` 验证编译，报错立即修复再继续。

### Step 4: 汇报

- 本次完成的任务序号清单 + 涉及的变更文件（按项目分组）。
- tasks.md 剩余未完成任务（联调、自测类任务不由本 skill 执行，如实汇报留待用户/QA）。
- 编码中发现的设计问题（见规则 1）及其处理结果。

## 执行规则（重要）

1. **design.md 是事实来源**：编码中发现设计遗漏、与现有代码冲突、或需要 design.md 未覆盖的兼容点时，**先停下来向用户说明，同步更新文档仓库中的 design.md（必要时联动 tasks.md、前端/后端对接文档、README.md 上线清单）并 push，再写代码**。
2. **勾选即推送**：每勾选一个任务立即 commit + push 文档仓库，无需用户确认，不让用户手动提交。
3. **不重置完成状态**：已 `- [x]` 的任务保持原样；插入新任务用点号扩展序号（如 3.9 与 4.1 之间插入 3.10 或 3.9.1），不打乱既有序号。
4. **字段与设计对齐**：DTO/VO/枚举的字段名、code 值以 design.md 为准；design.md 与代码现状冲突时以代码现状为准并向用户确认是否改设计。
5. **不擅自提交业务代码**：本 skill 只写代码和勾选任务，业务项目的 commit 由用户通过 reqsop-commit skill 单独触发；文档仓库的 commit + push 是本 skill 的职责。
6. **不执行联调/自测任务**：tasks.md 中前端联调、接口自测类任务保持未勾选，在汇报中列出。
7. **变更最小化**：只改 tasks.md 指定任务涉及的代码；不顺手重构、不添加任务之外的功能、不给未改动的代码补注释。

## 编码红线速查

> 以下仅是通用高频红线提醒；完整规范以「规范文档解析」读到的规范文档为准（未配置规范时仅以下述红线约束）：

- 构造注入：`@RequiredArgsConstructor` + `final` 字段；循环依赖用 `@Lazy`
- 分层依赖：Controller → Service → Mapper，禁止跨层；Controller 不写业务逻辑
- 业务方法默认不加 `@Transactional`（多数据源下 `@DS` 失效）；批量写禁用 IService 自带 saveBatch 等，自建 `XxxNew` 方法 + `REQUIRES_NEW` + `@DS`
- Redis Key / Kafka Topic / 错误码必须常量化，禁止硬编码
- Controller 入参 `@Valid` + DTO 校验注解；接口加 Swagger 注解
- 分表操作用现有分表工具，不要自行拼接表名
- 日期统一 `yyyy-MM-dd HH:mm:ss` + `GMT+8`；比较枚举用 `Objects.equals`
- private 方法：逻辑太简单（不超过 10 行）的不抽成独立方法，直接内联；仅逻辑复杂或复用多处才抽取
- 编译必须通过后才算任务完成

## 完成后告知用户

- 已完成任务的位置（tasks.md 中已勾选的序号区间，已推送文档仓库）。
- 剩余任务清单及归属（哪些需要前端联调、哪些需要自测）。
- 是否有 design.md 层面的补充/修订（说明已同步推送还是待用户确认）。
- 提醒：业务代码确认无误后可用 reqsop-commit skill 提交。
