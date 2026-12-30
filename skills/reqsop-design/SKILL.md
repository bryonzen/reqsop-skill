---
name: reqsop-design
description: reqsop 套件 skill（支持 rpx 缩写：rpx:design / rpx:design:pre / rpx:design:ok 等）。需求开发流程第二步——基于 PRD/用户描述（可承接 reqsop-explore 结论）产出 design.md、tasks.md + tasks/、apidoc-frontend.md、apidoc-backend.md、README.md，输出到需求文档仓库 yyyyMM/{author}/需求名称/；支持分阶段入口：rpx:design 默认一次生成全部五份文档；rpx:design:pre 只生成/更新 design.md 待确认（不生成派生文档）；rpx:design:ok 确认后仅生成/刷新派生文档（tasks/前后端对接/README）；支持多项目设计，关键设计由用户决策。当用户说 rpx:design、rpx:design:pre、rpx:design:ok，或要开始需求设计、生成/调整设计文档、任务清单、前后端对接文档、上线清单时使用此 skill。
allowed-tools: Read,Write,Edit,Bash,Glob,Grep,Agent,AskUserQuestion,WebFetch,Skill
---

# reqsop-design（需求设计）

reqsop 套件的第二步：把需求（可承接 reqsop-explore 的探索结论，也可直接设计）转化为五份持久化文档，作为后续编码（reqsop-apply）与对接的事实来源。提供三个命令入口（见「三种入口」节）：默认 `rpx:design` 一次生成全部五份文档；`rpx:design:pre` 只生成/更新 `design.md` 待确认；`rpx:design:ok` 基于 `design.md` 生成/刷新派生文档。设计是**迭代式**的：文档生成后可在多轮对话中局部调整，用户满意后再进入开发。

**design.md 是 reqsop-apply 编码的主要事实来源，必须写到「独立自明」**：其设计目标是——即使将来在新会话中（没有任何对话上下文），仅凭这份 design.md 就能完全明白最终的代码实现；它同时也是开发者 review 设计的载体。因此设计必须非常详细：接口、Kafka 消费者、Job 的处理流程**伪代码必不可少**；核心功能必须逐步详细说明其流程；涉及模块关系、调用链、数据流时，用 ASCII 图画出来辅助说明（一张好图胜过大段文字）。检验标准：仅通过这份文档，AI 与开发者就能在脑海形成清晰的代码流程。

## 环境配置（Step 0，最先执行）

- 读取 `reqsop-config.yaml`（config），**解析顺序（命中即用）**：`REQSOP_CONFIG` → `reqsop config` 子命令（已全局安装直接 `reqsop config`；否则 Windows PowerShell 用 `node "$env:USERPROFILE\.reqsop\bin\reqsop.js" config`，Git Bash/macOS 用 `node "$HOME/.reqsop/bin/reqsop.js" config`，**不要写 `~`，PowerShell 不会展开**；一条命令输出生效配置路径 + `docRepo.localPath`/`workspace.root`/`branch.author` 等关键路径，压缩上下文/恢复后直接用它，**禁止 Glob/Grep/遍历磁盘搜索**）→ 从 cwd 向上查找 `.reqsop/reqsop-config.yaml` → `~/.reqsop/reqsop-config.yaml` → 兼容旧路径（`.codebuddy/reqsop/`、`reqsop/`、`~/.claude/reqsop/`）。项目级配置整体替代公共配置，不做字段合并（含私密路径，建议加入 `.gitignore`）；**禁止 Glob/Grep/find 递归搜索配置**。配置不存在时提示复制仓库根 `reqsop-config.template.yaml` 为 `~/.reqsop/reqsop-config.yaml`，未配置不得继续。
- 本 skill 使用 config：`docRepo.localPath`/`remote`/`baseBranch`、`branch.author`/`namingTemplate`/`classification`（test+prod 并集即环境分支）、`workspace.root`、`spec.common`（+ 项目级 `reqsop/config.yaml`）、`tapd.enabled`（true 时用 TAPD MCP 核实完整需求 ID）。

## 上下文与读取纪律（省上下文，强制）

- **禁止整文件通读大文档**：更新/跨会话恢复先用 `reqsop digest <需求目录>` 看摘要与章节目录，再按 `reqsop section <文件> "<标题关键词>"` 或 Grep 定位 + Read(offset/limit) 只读目标章节；CLI 不可用用 `sed -n`/PowerShell 切片。design.md 更新只读目标 `### 7.x` 与「用户补充」「探索输入（归档）」。同一片段复用不重复 Read；不回贴长文档，汇报只给路径/改动章节/待确认项。
- 需求记忆读取：`docRepo.autoMemory=false` 时跳过；优先最近 2 个 `memory/*.md`。
- 首次生成（阶段 A 的 design.md 或阶段 B 的派生文档）时必须创建 `state.md`；每次修改设计/任务后同步覆盖更新并随文档 commit + push。

## state.md 交接卡（必须维护）

`state.md` 是供 `rpx:recover` 快速恢复的轻量快照（≤80 行，**覆盖更新**，不追加历史），首次生成文档时创建、每次 design 更新后维护，随文档一并 commit + push，固定结构：

```markdown
# 交接卡：<需求名>
> 自动维护（供 rpx:recover / 各 rpx 命令快速恢复）；最后更新：YYYY-MM-DD（rpx:design）

## 当前阶段
- 阶段：设计定稿（待确认设计）/ 设计完成（待编码）/ 设计更新（第 N 次，待确认）
- 代码状态：<各项目 分支；尚未编码或改动已提交说明>
## 任务进度
- 未生成（设计待确认）/ 组 N <模块>：未开始（已完成 0/Y）
## 未关闭项
- 待确认：<设计澄清遗留/待确认项，无则写无>
## 关键约定/决策（≤10 条，只记文档未覆盖或最关键者）
- <如源分支、协作分工、外部依赖确认项>
## 文档指针
- 阶段 A：design.md（阶段 B 生成派生文档后补充 tasks.md / apidoc-* / README 指针）
- 阶段 B：README 上线清单、design.md 模块小节（L行号）、tasks.md 主索引
## 下一步
- <阶段 A：等待用户确认 design.md 后生成派生文档 / 阶段 B：rpx:apply 执行组 N>
```

## PRD/原型获取（含 JS 渲染站点）

链接可能是静态文档或 JS 渲染原型，**不要拿到链接就断言抓不到**。按顺序：① WebFetch 直取；② 失败必须用浏览器自动化（优先 `Skill(playwright-cli)`，否则同类 agent-browser/playwright skill 或 PATH 的 `playwright-cli`），在系统临时目录操作（`/tmp/pw-scratch` 或 `%TEMP%\pw-scratch`）：`open <url>` → 读 `.playwright-cli/page-*.yml` 或 `eval "document.body.innerText"` → 多画布用 `run-code` 逐画布点击取文本 → `close`；需登录时打开浏览器提示用户登录，完成后沿用同一会话继续；③ 仍失败才让用户粘贴关键文案，并把「原型信息缺失」列入遗留问题。第 2 步由主流程亲自执行，在此之前不要向用户索要原型文案。

## 文档仓库（重要）

- **本地路径与远程地址**：取 config `docRepo.localPath` / `docRepo.remote`（本地路径不存在时，提示用户先按 config 远程地址 clone，不要自行创建）。
- **文档目录**：`yyyyMM/{author}/需求名称/`（yyyyMM 取当前年月；**author 取 config `branch.author`**——与功能分支前缀同源（`branch.namingTemplate` 中 `{author}` 占位符的替换值），如 author=yourname → 目录 `202609/yourname/会员积分商城/`；author 未配置或命名模板不含 `{author}` 占位符时路径不插 author 段，即 `yyyyMM/需求名称/`）；目录已存在则沿用（更新模式）。

**Git 提交纪律（强制）**：

- 每次开始工作前先 `git pull --rebase origin <config.docRepo.baseBranch>` 同步。
- **每次生成/修改任何需求文档后，立即 commit 并 push，无需用户确认，也不要让用户手动提交**：
  ```bash
  cd <config.docRepo.localPath>
  git add <需求目录路径>
  git commit -m "docs: <需求名>-<本次动作，如：生成设计文档/更新任务清单/补充前端对接文档>"
  git push origin <config.docRepo.baseBranch>
  ```
- push 失败（远端有新提交）时 `git pull --rebase origin <config.docRepo.baseBranch>` 后重试 push。
- 该仓库只存放需求文档，commit message 用 `docs: <需求名>-<动作>` 格式即可。

## 五份文档及关系

| 文档 | 作用 | 内容来源 |
|------|------|----------|
| `design.md` | 设计文档，事实来源 | **原始需求文档（PRD）为蓝本** + 各涉及项目代码调研；探索结论仅作决策参考 |
| `tasks.md`（+ `tasks/` 子文件） | 任务分配看板（主索引）+ 各模块任务子文件，reqsop-apply 按组执行、逐项勾选 | 从 design.md「详细设计」派生，**按模块分组**（两层结构，规范见「文档规范 §tasks.md」） |
| `apidoc-frontend.md` | 供前端开发对接 | design.md 详细设计的接口/交互 + 实际代码字段校准 |
| `apidoc-backend.md` | 供其他端/服务对接（鉴权说明、提供给外部调用的接口、Kafka、外部依赖） | design.md 的接口/Kafka/外部系统集成章节提炼；**接口只取跨服务/对外部分**，不含自家前端接口 |
| `README.md` | 上线清单 + 需求简介 + 文档索引 | 需求背景/改动点简介 + 发版项目/DDL/Nacos/Kafka/Job 等上线制品 + 引用其余四份及相关文档 |

## 三种入口（按命令入口执行，不自行猜测）

`design.md` 之外的派生文档（`tasks.md` + `tasks/`、`apidoc-frontend.md`、`apidoc-backend.md`、`README.md`）是否生成，由用户使用的命令入口决定：

| 入口 | 行为 | 产出 |
|------|------|------|
| `rpx:design`（默认全量） | 新建：走 Step 3a 生成 design.md，随后**直接继续** Step 3a-2 生成派生文档（不等待确认）；更新：走 Step 3b，同时更新 design.md 与受影响的派生文档 | 五份文档齐全（design.md、tasks.md + tasks/、apidoc-frontend.md、apidoc-backend.md、README.md）+ state.md |
| `rpx:design:pre`（阶段 A：设计定稿） | 新建走 Step 3a、更新走 Step 3b 的阶段 A：**只生成/更新 `design.md` + `state.md`（+ memory/）**，不生成/不修改任何派生文档；推送后请用户 review 并**等待确认，不得自行继续生成派生文档** | 仅 design.md（+ state.md） |
| `rpx:design:ok`（阶段 B：派生文档） | 读取现有 `design.md`（不存在则停止并提示先运行 `rpx:design:pre`，不得自造 design.md），走 Step 3a-2：生成或按受影响范围刷新全部派生文档 | tasks.md + tasks/、apidoc-frontend.md、apidoc-backend.md、README.md，并更新 state.md |

- **设计反复调整推荐流程**：`rpx:design:pre`（多轮调整设计都只改 design.md）→ 用户确认 → `rpx:design:ok`（一次刷新派生文档）。
- 阶段 A（`rpx:design:pre`）只读 `references/design-template.md`；阶段 B（`rpx:design:ok`，及 `rpx:design` 的后半段）才读 references 下 tasks / frontend-doc / backend-doc / readme 四个模板。
- `rpx:design`（全量）更新时联动全部受影响的派生文档；`rpx:design:pre` 更新时只改 `design.md`，派生文档保持原样留给 `rpx:design:ok` 刷新；`rpx:design:ok` 不修改 `design.md`（只按其当前内容刷新派生文档）。
- `state.md` 的「当前阶段」区分：`rpx:design:pre` 后写「设计定稿（待确认设计）」；`rpx:design` / `rpx:design:ok` 后写「设计完成（待编码）」；pre 更新后写「设计更新（第 N 次，待确认）」。

## 工作流程

### Step 1: 确定需求与目录

- 从用户输入提取需求名称（与需求文档/PRD 名称一致，用户已给出目录则直接使用）。
- 进入文档仓库，`git pull --rebase origin <config.docRepo.baseBranch>`，按「文档目录」规则确认 `yyyyMM/{author}/<需求名>/` 是否已有文档 → 走「新建」还是「更新」。
- **入口分流（按用户使用的命令入口执行，见「三种入口」节）**：`rpx:design:pre` → 仅阶段 A（新建走 Step 3a，更新走 Step 3b 的阶段 A）；`rpx:design:ok` → 仅阶段 B（走 Step 3a-2，基于现有 design.md 生成/刷新派生文档）；`rpx:design`（或无 :pre/:ok 后缀）→ 全量（新建走 Step 3a → Step 3a-2；更新走 Step 3b 同时更新 design.md 与派生文档）。

### Step 2: 收集上下文

- **用户的需求描述与 PRD/原型（目录下或用户提供的链接）——设计蓝本**，逐个阅读（JS 渲染的原型站点按「PRD/原型获取」渲染抓取，WebFetch 失败不等于读不到）；设计内容以原始需求文档为准，不得以探索结论的转述替代对需求原文的阅读。
- **reqsop-explore 的探索结论**（决策参考：可行性、关键决策、影响范围与盲区；如本次对话承接探索阶段直接使用，跨会话则由用户提供或运行 reqsop-recover 恢复）。
- **多项目代码调研**：对「涉及项目清单」中的每个项目，用 Explore agent 摸清相关模块的现有实现与可复用惯例（分层、数据源注解、表前缀等）。项目范围由用户指定，或自己发现后**向用户确认**；一般情况下当前对话所在项目是主要修改项目。**注意：agent 从代码反推的惯例不能替代下一条「规范文档解析」——规范阅读是独立必做步骤，由主流程亲自完成，不得下放给 agent。**
- **规范文档解析（强制子步骤，跳过必须留痕）**：对「涉及项目清单」中的每个项目，**由主流程亲自依次执行**以下检查动作——「检查是否存在」本身是必做动作，不得以「默认未配置」为理由跳过检查；两处均无配置才允许跳过阅读，且必须在最终汇报中对该项目明确写「无规范文档」：
  1. 检查项目级 `<项目本地路径>/reqsop/config.yaml` 是否存在；存在则按其 `specification` 字段读取编码规范文档（路径相对项目根；`business` 业务文档按需阅读）。
  2. 检查 config `spec.common` 中匹配该项目路径前缀的条目（键为相对 `workspace.root` 的项目路径前缀，值为规范文档路径；特殊键 `./` 还原后即 `workspace.root` 本身，兜底命中其下所有项目）；有则读取该文档。
  3. 两处路径均支持本地路径（相对/绝对）与 http(s) 网络地址，网络地址用 WebFetch 抓取阅读；读取后提取与本次设计相关的条款（命名/分层/异常与错误码/日志/注释/灰度配置等），design.md 中的代码级实现（方法命名、异常写法、日志格式、配置结构）必须与这些条款对齐，无法对齐处注明偏离原因。
- **需求信息交叉对照**：承接探索阶段时，将探索结论与原始需求文档交叉对照，识别需求侧缺口——探索结论与 PRD 是否一致、用户约束是否完整、关键代码事实是否有模块/接口级出处、影响范围与盲区是否有确认结论。发现缺口时**先补齐再生设计**：需求侧缺口用 AskUserQuestion 定向澄清，代码侧缺口用 Explore agent 补扫描；**不得以探索结论简略为由按默认假设生成**。
- **状态枚举与操作资格交叉核对（强制，不限于退款/扣款）**：设计里凡出现「可/不可操作、可勾选/可提交/可编辑/可删除/可审核/可流转、资格/权限/状态前提、仅…可…」的判定（涵盖退款、扣款、勾选、提交、审核、撤回、核销、发货、导出、上架、删除、分享等**任何业务动作**），必须：
  1. 从涉及项目的代码枚举/DB/接口中列出**全部关联对象及其完整状态枚举**（自身 + 关联实体，如投诉单 + 订单 + 支付 + 活动 + 商品 + 门店 + 用户/权限等），不能只抄 PRD 提到的字段；
  2. 对每个状态逐项归类为「允许 / 拒绝 / 待确认」，并明确组合条件、默认策略（优先**白名单 + 默认拒绝**，未知/空值/查询失败时拒绝：列表降级 false、提交阻断）；
  3. 必须列出**反例样例**（取消/未付款/关闭/过期/删除/冻结/撤销/无权限/重复提交/关联对象不存在/外部查询失败等）；
  4. 关联对象的某状态在文档与代码中找不到归属、或 PRD 未覆盖但系统存在该状态时，**不得静默放行或按默认假设忽略**，必须用 AskUserQuestion 确认并写入 design.md（未确认前标「待确认」）。
- 存在重大歧义或关键信息缺失时，先用 AskUserQuestion 澄清，**不要带着重大假设直接生成**；小问题按合理默认生成并标注待确认——**但凡属于原始需求文档与探索结论均未明确覆盖的需求侧信息（用户约束、边界、决策理由），不适用"按默认生成"，必须澄清或补查**。
- **源分支确认（必须在设计过程中、生成文档前完成）**：涉及项目清单确定后，对每个涉及项目执行 `git branch --show-current`，结合 config `branch.classification`（`test`+`prod` 清单并集）判断是否需新建功能分支（当前在环境分支 → 需按模板新建；当前已在功能分支 → 直接沿用）。对「需新建」的项目，在与其他关键设计决策相同的 AskUserQuestion 轮次中逐项目确认**源分支**（从哪拉取：`classification` 分级内的环境分支或其他功能分支；无需新建分支的项目跳过不问）。确认结果随 README.md 直接生成「源分支」列，**禁止先生成「待确认」占位再事后回填、也不留给用户手动修改**。设计迭代中新增涉及项目时，同样先确认源分支再更新 README。

### Step 3a: 新建——阶段 A（只生成 design.md）

> 触发：`rpx:design:pre`（只做本步并等待确认），或 `rpx:design`（全量，完成本步后直接继续 Step 3a-2）。

1. `git pull --rebase origin <config.docRepo.baseBranch>` 后创建目录 `yyyyMM/{author}/<需求名>/`（author 规则见「文档仓库」节；author 未配置或模板不含 `{author}` 时为 `yyyyMM/<需求名>/`）。
2. **阶段 A 生成前自检（逐项确认，任一项未通过不得生成 design.md）**：
   - □ 每个涉及项目均已执行 Step 2「规范文档解析」，已读规范文档的路径有记录；两处均无配置的项目记「无规范文档」，不许留空；
   - □ 本次设计涉及的代码级写法（命名/异常与错误码/日志格式/配置结构）已与规范条款核对，无法对齐处将在文档中注明偏离原因；
   - □ 源分支已全部确认（阶段 B 生成 README「源分支」列时直接使用最终值，无「待确认」等占位符）；
   - □ 探索结论已全文归档至「探索输入（归档）」章节（用户约束原话、关键代码事实无遗漏）；跳过探索时已写明「本次未经过探索阶段」；
   - □ **状态枚举与操作资格核对完成**：所有「可/不可操作、可勾选/可提交/可编辑/可删除/可审核/可流转、资格/权限/状态前提」判定均已在 design.md 产出《操作资格判定表》（不限于退款/扣款）：关联对象完整状态枚举逐项归类、白名单/默认拒绝、未知态/空值/查询失败兜底、反例样例齐全；PRD/文档未覆盖状态已归类或经 AskUserQuestion 澄清；
   - □ 有实质取舍的设计决策已按三段式（决策/理由/替代方案）登记入「关键设计决策」章节，探索阶段用户拍板的决策无遗漏；
   - □ 已实际读取 `references/design-template.md`，design.md 按模板章节生成。
3. 读取 `references/design-template.md`，只生成 `design.md`（核心，详细度遵循「独立自明」）。**本阶段不生成 `tasks.md`、`tasks/`、`apidoc-frontend.md`、`apidoc-backend.md`、`README.md`**。
4. **阶段 A 自检（强制）**：按 design-template「验收清单」中 design.md 自身条款逐项自检（跨文档三项——tasks / 对接文档 / README——留到阶段 B）；未达标先补齐；达标后删除 design.md 的「14. 验收清单」章节，创建/覆盖更新 `state.md`（当前阶段写「设计定稿（待确认设计）」，下一步写「等待用户确认 design.md 后生成派生文档」），commit + push。
5. 向用户汇报 design.md 路径、已读规范文档清单、待确认项/遗留问题。若入口为 `rpx:design:pre`：请用户 review 并**等待确认，不得生成派生文档或进入 reqsop-apply**；若入口为 `rpx:design`（全量）：直接继续 Step 3a-2，无需等待确认。

### Step 3a-2: 阶段 B——生成派生文档（基于已确认的 design.md）

> 触发：`rpx:design:ok`（用户确认设计后单独执行），或 `rpx:design`（全量）在 Step 3a 之后直接进入。

1. 读取现有 `design.md` 的「用户补充」并确认其存在；`rpx:design:ok` 入口下若 design.md 不存在，**停止并提示先运行 `rpx:design:pre`（或 `rpx:design`）**，不得自造 design.md。`rpx:design:ok` 不修改 design.md，仅按当前内容生成/刷新派生文档。
2. **阶段 B 生成前自检（逐项确认，任一项未通过不得生成派生文档）**：
   - □ 开发安排已确认（人数/名单），负责人已按回填规则填写（或按规则留空），任务已按模块分组并完成分配，工时已按 0.5 天粒度评估（口径：AI 编码+人工审核），跨模块依赖已标注；
   - □ **已实际读取 `references/` 下 tasks / frontend-doc / backend-doc / readme 四个模板，派生文档按对应模板章节生成**；
   - □ apidoc-backend 的「接口文档」范围已按模板边界核对——纯面向自家 H5/管理台前端的接口不得进入后端对接文档，本需求无跨服务/对外接口时该章节写「本需求不涉及」。
3. 按依赖顺序生成：tasks 两层结构（模块对齐 design.md `### 7.x`，分组/负责人/工时/序号规则见「文档规范·tasks.md」）→ `apidoc-frontend.md` / `apidoc-backend.md`（字段与代码 DTO/VO 一致，接口范围不重叠）→ `README.md`（需求简介+上线清单+文档索引）。
4. **阶段 B 自检（强制）**：按 tasks / frontend-doc / backend-doc / readme 四个模板末尾「验收清单」逐项自检，并补核 design-template 验收清单中的跨文档三项（tasks 分组、对接文档字段、README 上线清单与源分支最终值）；未达标先补齐，达标后删除各派生文档「验收清单」章节，更新 `state.md`（当前阶段改「设计完成（待编码）」，任务进度按 tasks 主索引填入，文档指针补全，下一步 `rpx:apply`），commit + push（不推送未达标文档）。
5. 向用户汇报五份文档位置（design.md、tasks.md + tasks/、apidoc-frontend.md、apidoc-backend.md、README.md）与已读规范文档清单，提示如何迭代，等用户 review 确认后再进入 reqsop-apply。

### Step 3b: 更新——局部调整

- 先 `git pull --rebase origin <config.docRepo.baseBranch>`；**优先 Edit 局部修改，不整体重写**；每次修改立即 commit + push，并简短说明改动章节。
- **`rpx:design:pre`（阶段 A）**：只更新 `design.md` 受影响章节（完整保留「用户补充」与「探索输入（归档）」）+ 更新 `state.md`（当前阶段「设计更新（第 N 次，待确认）」），**派生文档暂不动**，等待用户确认后由用户执行 `rpx:design:ok` 刷新。
- **`rpx:design:ok`（阶段 B）**：不修改 `design.md`，只按受影响范围刷新派生文档（`tasks/` 子文件、`tasks.md` 主索引、`apidoc-frontend.md`、`apidoc-backend.md`、`README.md`），更新 `state.md` 后 commit + push；design.md 不存在时提示先运行 `rpx:design:pre`；已勾选任务与序号按迭代规则保持稳定。
- **`rpx:design`（全量）**：同时更新 `design.md` 与受影响的派生文档（tasks 子文件、主索引、前后端对接文档、README），并更新 `state.md` 后一并 commit + push；若目录下尚无派生文档（此前仅走过 `rpx:design:pre`），按 Step 3a 补齐全部五份（走 Step 3a → Step 3a-2）。
- 派生文档自身的小改动（用户直接要求改任务清单/对接文档某字段）可不必改 design.md，直接局部修改并 commit + push。

## 迭代规则（重要）

1. **「用户补充」不可覆盖**：design.md 末尾「用户补充」由用户手写，视为最高优先级需求约束，生成/更新前必读，重新生成时完整保留。
2. **「探索输入（归档）」全文归档**：首次生成时全文归档 reqsop-explore 结论（禁止压缩），重新生成/更新时完整保留；跳过探索写「本次未经过探索阶段」；旧文档缺该章节时按模板补建。
3. **任务状态/序号稳定**：已完成 `- [x]` 且内容仍有效的任务保持勾选；三段式序号全局唯一，中间插入用点号扩展（如 `2.1.1.1`），删除任务不重编号。
4. **模块组稳定**：新增模块组新增子文件 + 主索引加行，不打乱既有组号。
5. **排版基线**：遵循套件 README「文档排版基线」——分段、表格长单元格 `<br>` 分行、行首「短语：」加粗、长标识符反引号；更新时保留既有排版，不合并分行内容。
6. **敏感信息脱敏（强制）**：秘钥/密码/token 只写引用方式，手机号/身份证打码（如 `138****5678`），示例用假数据；不得明文入库。
7. **变更可追溯 + 立即推送**：每次改动说明改哪份哪部分并立即 commit + push，不攒批不询问。
8. **入口决定联动范围**：`rpx:design:pre` 只改 `design.md`（+ `state.md`），派生文档不动；`rpx:design:ok` 基于现有 `design.md` 刷新派生文档；`rpx:design`（全量）同时更新 `design.md` 与受影响的派生文档。

## 文档规范

### design.md

固定章节顺序：项目背景 → 关键设计决策 → 架构设计 → 数据库设计 → 缓存设计 → 详细设计 → Kafka 设计 → Job 设计 → 分表设计 → 外部系统集成 → 探索输入（归档） → 用户补充；不适用章节保留标题写「本需求不涉及」。

- **关键设计决策**：有实质取舍的决策用加粗标题行 + 三段式（决策/理由/替代方案）；探索阶段用户拍板决策必须登记，常规细节不写，无则写「无」。
- **架构设计**：必须含涉及项目清单（项目/仓库路径/职责分工）与项目间调用关系。
- **详细设计**：按业务/技术模块分小节并标注所属项目；先给接口一览表，**每个接口单独展开四要素**：入参（字段/类型/必填/说明）、出参、流程伪代码、交互逻辑（DB/缓存/Kafka·外部/事务边界/异常/错误码）。简单接口也要写（可简短）；**禁止「同上/略/复用现有逻辑」，复杂接口伪代码必须覆盖完整链路（鉴权→校验→缓存→DB→业务→事务/幂等→异常→返回）**；Kafka 消费与 Job 也必须有处理流程伪代码。
- **操作资格判定表（强制，不限于资金）**：凡涉及「可/不可操作、可勾选/可提交/可编辑/可删除/可审核/可流转、资格/权限/状态前提」，必须按模板输出《操作资格判定表》：动作与入口（前端禁用+后端拦截）、主体及全部关联对象、**完整状态枚举**逐项归类允许/拒绝、组合伪代码、兜底（白名单/默认拒绝；未知态·空值·查询失败→拒绝）、反例样例。禁止只写黑名单补丁或只抄 PRD 字段；未覆盖状态须归类或标待确认。
- 模板：`references/design-template.md`。

### tasks.md 与 tasks/ 子文件（两层结构）

- 主索引 `tasks.md`（看板：`组 | 模块 | 所属项目 | 负责人 | 工时(人天) | 依赖 | 状态 | 子文件`，状态 未开始/进行中/已完成）+ 各模块子文件 `tasks/<组号>-<模块名>.md`；单人开发也是两层（多人模式单人版）。
- 按模块分组对齐 design.md `### 7.x`，模块尽量独立可编译；有依赖在主索引「依赖」列标明并按依赖排序；组内自底向上：枚举/实体 → Mapper → Service → 接入层（Controller/Kafka/Job）。
- 任务序号三段式 `<组>.<层>.<序>`（全局唯一），格式 `- [ ] 2.1.1 <描述>`；完成改 `- [x]`；工时 0.5 天粒度（口径 AI 编码+人工审核），组工时=组内合计。
- 负责人 = 协作者分支前缀（`branch.author`）；指定名单按名单回填，仅指定人数/未指定时当前开发登记、其余留空待认领；用户明确当前人员不参与则全部留空。
- **任务范围（强制）**：每条必须是 AI 可独立完成的编码/改代码/编译校验/一致性核对；**禁止生成需启动服务、环境验证、联调、人工自测的任务**（验证要点写 design.md）；全部勾选完即整组完成。
- 模板：`references/tasks-template.md`。

### apidoc-frontend.md

面向 H5/后台前端：多用表格与 JSON 示例，剔除后端内部实现。固定章节：变更概览 → 服务域名前缀（每个服务一行，优先 dev，无则测试环境/第一个，无则不展示）→ 接口文档（按终端分组，标注【新增】/【修改】与所属项目/服务，含路径/请求类型/请求数据类型/行为说明/入参出参表/JSON 示例，修改接口列字段级变更）→ 前端交互约定（状态与按钮映射、交互规则）→ 其他注意事项 → 枚举速查。模板：`references/frontend-doc-template.md`。

### apidoc-backend.md

面向**自家前端之外的对接方**（其他后端/第三方/大数据）开发：固定章节 变更概览 → 鉴权说明 → 接口文档（仅本需求**提供给对接方调用**的 open/跨服务/回调接口，标注【新增】/【修改】与所属项目、四要素齐全）→ Kafka 对接（每个 Topic 一节：生产/消费方与用途、消息体表逐层列字段+JSON 示例+幂等/重试/顺序约定）→ 外部系统依赖（接口/超时/降级）→ 数据变更影响（表结构/binlog）。不涉及写「本需求不涉及」。
- **范围红线**：纯自家 H5/管理台前端接口一律不放本文档（只进 apidoc-frontend，两份接口范围不重叠）；无对外接口时「接口文档」写「本需求不涉及」，价值在 Kafka/外部依赖/数据变更三章。
- 模板：`references/backend-doc-template.md`（生成前必须阅读）。

### README.md

固定三部分（模板 `references/readme-template.md`）：

1. **需求简介**：2~5 句背景+改动点（AI 起草，保留用户修订）；**以 `TAPD 需求 ID：<完整ID>。` 开头**（TAPD enabled 经 MCP 核实完整 ID，禁止短 ID 拼接；无 TAPD 写 `需求来源：PRD <链接>。`）。
2. **上线清单**（仅我方需执行/配置项；他端协作写「其他配置」）：发版项目表（项目/仓库/分支/源分支/说明）、DDL、Nacos、Kafka、Job、其他配置（可执行上线步骤清单；不涉及写「无」）。
   - **仓库地址**：进入项目执行 `git remote get-url origin` 获取真实地址，禁止猜测/拼接。
   - **功能分支**：按当前分支与 config `branch.classification`/`branch.namingTemplate` 生成（主项目取当前功能分支或按模板生成；副项目优先沿用主项目分支名，已有本需求分支可用现有名）；表内项目列只写项目名，说明列只写发版内容（30 字内），不写「需新建/沿用主项目」等。
   - **源分支**：Step 2 逐项目向用户确认后直接生成最终值（已存在填「已存在」，禁止待确认占位）；已合并分支列可选、由 rpx:merge 回填。
   - **DDL**：只列我方需执行的 DDL；大数据表（StarRocks/Hive 等）不列 DDL，在「其他配置」写告知大数据创建及依据。
   - **Kafka**：只列我方需创建/配置的 Topic；其他端 Topic 不列。
3. **文档索引**：先引用 `apidoc-frontend.md`、`apidoc-backend.md`、`design.md`、`tasks.md`，再列相关文档（在线文档给 URL；本地文档复制到需求目录 `references/` 后相对路径引用）；`review.md`/`bug.md`/`merge.md` 由对应 skill 追加，不预留。

## 需求记忆（memory/）

受 `docRepo.autoMemory` 控制（默认开启，false 跳过）。需求目录 `memory/YYYY-MM-DD-<branch.author>.md`（只写自己的文件），追加保存、保留既有内容。

- **判断标准**：未来新会话缺这条会导致决策变差/重复踩坑才写（宁缺毋滥）。
- **不写**：执行流水、一次性笔误/编译错、正常操作结果、与 design/tasks/对接文档重复内容、无关对话。
- **值得写**：用户持续生效的纠正/约束原话、设计决策未覆盖的取舍理由、会复发的坑与环境陷阱、文档未覆盖的遗留/风险/待办、特殊环境流程约定。
- **自动提交**：`git add <需求目录>/memory` → `git commit -m "docs: <需求名>-记忆<YYYY-MM-DD>"` → `git push origin <config.docRepo.baseBranch>`（失败先 pull --rebase 再重试）。

## 完成后告知用户

- **`rpx:design:pre`（阶段 A）**：design.md 在文档仓库的路径（`yyyyMM/{author}/<需求名>/design.md`）、已读规范文档清单（均无配置写「无规范文档」）及采纳的关键约束、待确认项/遗留问题；提示可直接修订 design.md 或用自然语言继续调整（继续用 `rpx:design:pre` 只改 design.md），确认设计后运行 `rpx:design:ok` 生成派生文档（tasks / 前后端对接文档 / README）。
- **`rpx:design:ok`（阶段 B）**：五份文档在文档仓库的路径（`yyyyMM/{author}/<需求名>/...`）；可随时用自然语言调整任意部分（设计调整先用 `rpx:design:pre`，确认后再 `rpx:design:ok` 刷新派生文档）；`tasks.md` 确认后可 `rpx:apply`（支持指定组/序号）。
- **`rpx:design`（全量）**：五份文档路径、已读规范文档清单及采纳的关键约束；可随时用自然语言调整任意部分（立即同步文档）；`design.md`「用户补充」可手写最高优先级约束；`tasks.md` 确认后可 `rpx:apply`（支持指定组/序号）。
- 已生成/更新 `state.md` 交接卡（供 `rpx:recover` 恢复）。
