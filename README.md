# reqsop-skill 开发套件

reqsop 需求流程套件（可通用分发）：以「探索 → 设计 → 编码 → 复查 → 提交 →（提测后）缺陷诊断」覆盖需求开发全流程，全程支持恢复上下文与会话内规范重申，需求记忆随需求跨会话沉淀，流程骨架通用。

## 包含的 skill

| Skill | 缩写调用 | 作用 |
|-------|---------|------|
| reqsop-explore | `rpx:explore` | 需求探索：只调查不落盘，澄清需求、评估可行性与影响范围、识别盲区与外部支援、确定项目范围 |
| reqsop-design | `rpx:design` | 需求设计：生成 design.md / tasks.md（分配看板主索引 + tasks/组号-模块名.md 组子文件）/ 前端对接文档 / 后端对接文档 / README（上线清单）五份文档到需求文档仓库，并沉淀需求记忆 |
| reqsop-apply | `rpx:apply` | 需求编码：按 tasks.md 主索引与 tasks/ 组子文件逐项实现（含自动分支管理、规范文档解析），默认只执行自己负责的模块（按 branch.author 匹配负责人列，未匹配到则交互询问执行范围），也支持「执行组 N」「只做 2.3.1」等指定方式与显式全量，收尾沉淀需求记忆 |
| reqsop-review | `rpx:review` | 需求复查（编码后、提交前的质量关卡）：审查实际编码是否符合需求与规范、tasks 勾选与实际代码是否一致、代码隐患（bug/边界/幂等/性能/安全/一致性/上线清单完备性/兼容回滚），产出 review.md 到需求目录；问题分级（🔴阻断/🟡严重/🟢建议）、逐条采纳或忽略（忽略须留理由且跨轮粘性）、修复方案在 review.md 内迭代定稿后回写 design.md 与 tasks（插入【复查修复】任务）再走 rpx:apply 执行；复审为增量模式，review.md 持久化支持跨会话续审，🔴 阻断清零才提示可提交 |
| reqsop-resume | `rpx:resume` | 轻量规范重申与上下文自检（含 memory/ 自检）：会话内可反复使用——重申 reqsop 必须遵守的点（编码/改设计前重读规范等），反思并补载因对话过长丢失的需求文档上下文 |
| reqsop-recover | `rpx:recover` | 恢复需求上下文：新会话中全量加载某需求的设计/任务/对接约定及 memory/ 跨会话记忆，接续开发、变更与修 bug |
| reqsop-commit | `rpx:commit` | 智能 Git 提交：在需求文档仓库中按分支搜索匹配需求，提交前校验功能分支（不一致时询问是否切换），生成规范 commit message，提交后沉淀需求记忆 |
| reqsop-diagnose | `rpx:diagnose` | 缺陷诊断与定案（提测后的缺陷关卡）：基于 TAPD 拉取需求关联的待解决/重新打开 Bug（支持需求链接、单个 Bug 链接或按需求 README 的 TAPD ID 拉取），以 reqsop 文档（design.md / tasks.md / 变更文件清单）为修复边界基准三分类（✅范围内待修复 / ⚠️需业务确认 / ❌范围外），按三分类批量定案后回写 bug.md 与 tasks（插入【Bug修复】任务）再走 rpx:apply 执行修复；修复完成后再次运行时先同步 TAPD（评论+流转已解决，处理人由 TAPD 工作流规则决定，绝不改处理人）、核对已复现、增量拉取新报 Bug，支持多轮循环；范围外 Bug 只评论建议不修复不流转，bug.md 持久化支持跨会话续诊 |

> skill 全名为 `reqsop-*`，对话中说 `rpx:design` 等缩写即可触发对应 skill（由 AI 语义识别）。
>
> 安装脚本同时会在目标产品的 commands 目录安装 `rpx/` 命令别名，输入 `/rpx:` 即可看到补全提示，`/rpx:design` 回车为确定性触发（推荐）。

## 目录结构

```
reqsop-skill/
├── skills/                     # 各 skill（安装时拷贝到目标产品的 skills 目录）
│   ├── reqsop-explore/  reqsop-design/  reqsop-apply/  reqsop-review/  reqsop-resume/  reqsop-recover/  reqsop-commit/  reqsop-diagnose/
│   ├── reqsop-design/references/       # 五份文档模板
│   ├── reqsop-review/references/       # 审查报告模板（review-template.md）
│   └── reqsop-diagnose/references/     # 缺陷诊断模板（bug-template.md）与 TAPD Bug API 参考（tapd-bug-api.md）
├── commands/                   # 斜杠命令别名（安装时拷贝到目标产品的 commands 目录）
│   └── rpx/                    # /rpx:explore /rpx:design /rpx:apply /rpx:review /rpx:resume /rpx:recover /rpx:commit /rpx:diagnose
├── install/
│   ├── install.sh              # macOS / Linux 安装脚本
│   └── uninstall.sh            # macOS / Linux 卸载脚本
├── bin/
│   └── reqsop.js               # npm 安装器 CLI（reqsop init / uninstall，跨平台）
├── package.json                # npm 包定义（bin: reqsop）
├── reqsop-config.template.yaml # 环境配置模板（YAML，安装时生成到目标产品配置目录的 reqsop/ 子目录）
└── README.md
```

> 需求记忆文件不在本仓库结构内：它们落在**需求文档仓库**的需求目录下（`memory/YYYY-MM-DD-<作者>.md`，见「使用说明」）。

## 安装

### 方式一：npm 安装

通过 npm 安装安装器 CLI（跨平台，Windows / macOS / Linux 一致）：

```bash
npm install -g git+https://git-vz.flycat.tech/skills/reqsop-skill.git
reqsop init
```

或免全局安装直接运行：

```bash
npx -y git+https://git-vz.flycat.tech/skills/reqsop-skill.git init
```

`reqsop` 常用命令：

| 命令 | 作用 |
|------|------|
| `reqsop init` | 安装 skills、`/rpx` 命令别名并生成环境配置（默认命令，重复执行即为更新） |
| `reqsop uninstall` | 卸载 reqsop-\* skills 与 `/rpx` 命令别名（保留配置） |
| `reqsop uninstall --purge` | 彻底卸载，连配置目录一起删除 |

非交互场景同样支持环境变量 `REQSOP_TARGET`（`codebuddy` / `claude` / 自定义 skills 目录绝对路径）。

### 方式二：网络脚本安装

macOS / Linux：

```bash
curl -fsSL https://git-vz.flycat.tech/skills/reqsop-skill/raw/branch/main/install/install.sh | bash
```

### 方式三：clone 后本地执行脚本

```bash
git clone <仓库地址>
cd reqsop-skill
reqsop init                                    # 已 npm 全局安装过 CLI
# 或：bash install/install.sh                  # macOS / Linux
```

### 方式四：纯拷贝 + config 引导

直接把 `skills/` 下的各 skill 目录拷贝到目标产品的 skills 目录（可选：把 `commands/rpx/` 拷到目标产品的 commands 目录以获得 `/rpx:xxx` 命令别名）；首次运行任一 reqsop-* skill 时，AI 会提示复制 `reqsop-config.template.yaml` 为目标产品配置目录 `reqsop/` 子目录下的 `reqsop-config.yaml` 并引导填写。

安装脚本会交互式选择目标产品：

| 选项 | 产品 | skills 目录 | 配置目录 |
|------|------|------------|---------|
| 1（默认） | CodeBuddy Code | `~/.codebuddy/skills` | `~/.codebuddy/reqsop/` |
| 2 | Claude Code | `~/.claude/skills` | `~/.claude/reqsop/` |
| 3 | 自定义目录 | 手动输入 | 所选目录上一级的 `reqsop/` |

非交互场景可用环境变量 `REQSOP_TARGET` 指定（`codebuddy` / `claude` / 自定义目录绝对路径）。

**环境配置交互填入**：首次安装或配置模板更新时，脚本会逐项询问配置——**仅「需求文档仓库主分支」有默认值（`main`），其余项不设默认值**（显示 `[待填写]`，直接回车将留空、需填写实际值，可装完随时编辑 config 补全）；配置模板更新触发的重新填入时，各项预填备份的旧配置供参考（回车保留）。编码规范默认不配置（不读规范直接编码），可稍后编辑 config 的 `spec.common`（配置方法见 config 内注释）。

重装/更新安装时的配置保护策略（模板指纹存于 `reqsop-config.yaml.hash`）：

| 场景 | 行为 |
|------|------|
| 模板未变化 | 保留你的配置，不做任何改动 |
| 旧版本升级（无指纹基线） | 保留你的配置，仅建立指纹基线 |
| 配置模板内容有更新 | 交互重新填入（默认值取自备份的旧配置），原配置备份为 `reqsop-config.yaml.bak+时间戳` |
| 非交互环境（无终端） | 保留/生成模板，提示手动编辑 |

### 卸载

```bash
# 本地仓库执行：
bash install/uninstall.sh

# 网络脚本卸载：
curl -fsSL https://git-vz.flycat.tech/skills/reqsop-skill/raw/branch/main/install/uninstall.sh | bash
```

按仓库 skills/ 名单仅移除套件自带的 skill（不误删其他 skill），交互选择卸载目标产品（同样支持 `REQSOP_TARGET` 非交互）。默认保留配置目录（`~/.codebuddy/reqsop/`，含配置与映射数据）；如需彻底卸载：`bash install/uninstall.sh -purge` 或 `reqsop uninstall --purge` 连配置目录一起删除。Windows 推荐 `reqsop uninstall`；也可手动删除 skills 目录下的 reqsop-* 目录。

## 环境配置（reqsop-config.yaml）

安装后位于目标产品配置目录 `reqsop/` 子目录下的 `reqsop-config.yaml`（YAML 格式，从 `reqsop-config.template.yaml` 生成；重装时仅当模板内容变化才备份重置，否则保留你的实际配置），所有 reqsop-* skill 执行前都会先读取，**未配置前不执行**。全部配置项如下：

| 配置项（YAML 键） | 说明 | 默认行为 |
|------------------|------|---------|
| `docRepo`（localPath / remote / baseBranch） | 五份需求文档集中存放的 git 仓库（本地路径/远程地址/主分支） | 未配置不执行；本地缺失时提示按远程地址 clone |
| `docRepo.autoMemory` | 需求记忆开关：控制各 reqsop skill 是否在需求目录 `memory/` 下保存/读取跨会话记忆 | `true`（未配置即视为开启），由 reqsop-design / reqsop-apply / reqsop-commit 收尾沉淀、reqsop-recover / reqsop-resume 读取；`false` 时既不写入也不读取 |
| `workspace.root` | 业务项目 clone 的父目录，用于反查项目 | 未配置则仅按对话中出现的项目路径工作 |
| `branch.author` | 你的名字：用作功能分支前缀与需求文档目录的 author 层（`yyyyMM/{author}/需求名/`） | 未配置时路径不插 author 段（退回 `yyyyMM/需求名/`） |
| `branch.namingTemplate` | 功能分支命名模板，如 `{author}/{feature\|hotfix}_{yyyyMMdd}_{需求名}`（`{author}` 替换为 `branch.author`） | 按各 skill 默认模板 |
| `branch.envBranches` | 环境分支清单：功能分支不得使用的分支名（如 master、pre、dev、test） | 按各 skill 默认清单 |
| `commit.format` / `commit.types` | reqsop-commit 的 message 规范与 type 枚举（feat/fix/docs/style/refactor/perf/test/chore/revert） | 按各 skill 默认格式 |
| `spec.common` | 见下「编码规范文档」子标题 | **默认不配置，不读规范直接编码**（配置方法见 config 内注释） |
| `tapd.enabled` | enabled=true 时经 TAPD MCP 核实需求完整 ID、拉取 PRD（workspace 从用户提供的链接/ID 中解析，多空间场景不配置），并供 reqsop-diagnose 拉取 Bug 清单与回写评论/状态 | false/未配置时跳过 TAPD，需求 ID/PRD 由用户直接提供；reqsop-diagnose 无法工作 |
| `lang` | 五份需求文档的输出语言 | 中文 |

### 编码规范文档

**默认不配置任何规范——不读规范直接编码。** 由用户自行指定后，指定了的规范必读；业务文档可选。两级解析（优先级从高到低）：

1. **项目级**：项目根目录 `reqsop/config.yaml`（优先）：

   ```yaml
   specification: docs/specification.md   # 编码规范（相对项目根），配置则必读
   business: docs/business.md             # 业务文档（可选），按需阅读
   ```

2. **工作区通用级**：reqsop-config.yaml 的 `spec.common`（YAML 映射）每条配置一个「键=工作区相对路径前缀，值=通用规范文档路径」：键为相对项目工作区根目录（`workspace.root`）的路径前缀，值为规范文档路径（相对工作区根目录的本地路径、绝对路径，或 http(s) 网络地址），按项目路径前缀匹配（最长前缀优先）。例如工作区根目录为 `/Users/xxx/Projects` 时配置 `my-group: https://example.com/specs/specification.md`，则 `/Users/xxx/Projects/my-group` 前缀下所有项目共用这份通用规范。

两级均未命中时不读规范，仅提示用户该项目未配置规范。

规范文档路径支持**本地文件路径**与 **http(s) 网络地址**（如 GitHub raw 链接），网络地址时由 AI 抓取内容阅读，不落盘。

### 分支-需求对应

不维护独立映射表。需求文档仓库中各需求目录的 README.md 是唯一事实来源——reqsop-design 生成的「需求简介」开头标注 TAPD 需求 ID、「发版项目」表格记录功能分支名；reqsop-commit 提交时直接在仓库中搜索当前分支名即可匹配需求并读取 ID/名称。

## 使用说明（reqsop 套件）

标准流程：**探索 → 设计 → 编码 → 复查 → 提交**（提测后缺陷走 **rpx:diagnose** 诊断支线）；长对话可随时 `rpx:resume` 重申规范，跨会话用 `rpx:recover` 恢复上下文。

全程按「需求记忆」沉淀跨会话上下文：`rpx:design` / `rpx:apply` / `rpx:review` / `rpx:commit` 收尾时，把会影响未来决策的信息（用户明确纠正/约束、实现取舍的理由、会复发的坑、文档未覆盖的待办、特殊环境约定）写入需求目录下的 `memory/YYYY-MM-DD-<作者>.md`（作者 = config `branch.author`，只写自己的记忆文件）并自动 commit + push 到需求文档仓库；`rpx:recover` / `rpx:resume` 会读取 `memory/*.md` 全部记忆（按日期倒序，含其他协作者的记忆；优先级与 design.md「用户补充」同级）。该机制由配置项 `docRepo.autoMemory` 控制，默认开启，置为 `false` 后各 skill 既不写入也不读取。

1. **`rpx:explore` 需求探索**：探讨一个新需求——澄清目标与边界、调查可行性、分析影响范围、识别盲区与外部支援（分组让用户确认）、比选方案、确定涉及项目范围；只产出对话结论，不落盘。
2. **`rpx:design` 需求设计**：以原始需求文档（PRD）为蓝本、承接探索结论作决策参考（或直接开始），生成五份文档到需求文档仓库（目录 `yyyyMM/{author}/需求名/`，author 即功能分支命名模板前缀）：design.md（设计事实来源）、tasks.md（任务分配看板主索引，任务明细落在 `tasks/<组号>-<模块名>.md` 组子文件，任务序号三段式如 `2.1.1`）、前端对接文档、后端对接文档、README（需求简介 + 上线清单 + 文档索引）；设计过程中会与你确认关键设计决策及各项目功能分支的源分支，全部推送后请你 review；收尾沉淀 memory/ 需求记忆；探索结论全文归档至 design.md「探索输入（归档）」章节。
3. **`rpx:apply` 需求编码**：按 tasks.md 主索引与 tasks/ 组子文件逐任务实现——无参数时默认只执行自己负责的模块（按 config `branch.author` 匹配主索引负责人列，组内从第一个未完成任务继续；未匹配到时交互询问执行范围），也支持「执行组 2」（整组）、「只做 2.3.1」（三段式序号）等指定方式与显式全量（用户明确说「按 tasks.md 全部实现」）；自动检查/创建各项目功能分支（依据 README 的源分支）、读已配置的规范文档、完成一项勾选一项（整组完成时回写主索引状态列）并推送文档仓库；分支信息写入需求 README 供 reqsop-commit 提交时自动匹配；执行【复查修复】任务（来自 rpx:review 定稿回写）完成后同步把 review.md 对应问题状态改为「已修复」；收尾沉淀 memory/ 需求记忆。
4. **`rpx:review` 需求复查**（编码后、提交前的质量关卡）：重新读取需求文档审查实际编码是否符合需求（design/PRD/tasks 勾选与实际代码三方对照）、重新读取规范文档审查 SQL 与代码是否符合规范，并审查代码隐患（正确性、边界、并发、幂等、性能、安全、数据一致性、上线清单完备性、兼容与回滚），产出 review.md 到需求目录并索引进 README；无参数默认只查自己负责的模块，支持「全量」「查组 N」「只查 2.3.1」；问题分级（🔴阻断/🟡严重/🟢建议）由你逐条采纳或忽略（忽略须留理由且跨轮粘性），每个问题附修复方案、在 review.md 内多轮迭代定稿，定稿后回写 design.md 与 tasks/（插入点号扩展序号的【复查修复】任务）再走 `rpx:apply` 执行修复；之后 `rpx:review` 自动进入增量复审（只验证已修复项 + 扫描增量代码），🔴 阻断清零才提示可提交；review.md 持久化在文档仓库，新会话继续 `rpx:review` 即无缝续审。
5. **`rpx:commit` 智能提交**：提交代码时按当前分支在需求文档仓库中搜索匹配需求（搜不到再按历史提交推断），先校验当前分支是否为 README 上线清单记录的功能分支（不一致时询问是否切换），再生成 `<type>: <需求名> #<ID>-<描述>` 格式的 commit message（review.md 有未清零阻断项时提醒建议先复查，不阻塞）；提交后沉淀 memory/ 需求记忆。
6. **`rpx:diagnose` 缺陷诊断与定案**（提测后的缺陷关卡）：基于 TAPD 拉取需求关联的待解决/重新打开 Bug（传 TAPD 需求链接按需求拉全量、传单个 Bug 链接反查需求目录、不传参数按当前分支匹配需求读 README 的 TAPD ID 拉取）；以 reqsop 文档为边界基准（design.md 详细设计 + tasks 勾选范围 + `git diff 源分支...HEAD` 变更文件清单）把 Bug 三分类——✅ 范围内待修复、⚠️ 需业务确认、❌ 范围外（误报/旧逻辑/他需求，只评论建议方向不修复不流转），按三分类批量定案后回写 bug.md（诊断进度的唯一事实，跨会话续诊）并在 tasks 子文件插入点号扩展序号的【Bug修复|D-xx】任务，再走 `rpx:apply` 执行修复编码；apply 完成后 bug.md 记「已修复 + TAPD 待同步」，下次 `rpx:diagnose` 自动先同步 TAPD（修复评论 + 流转已解决，**处理人由 TAPD 工作流规则决定，绝不改处理人**）、核对被测试打回的已复现 Bug、增量拉取新报 Bug，多轮循环直到待修复清零；单个 Bug 反查不到需求目录时询问用户拍板（仅评论分析 / 指定需求目录 / 跳过）。
7. **`rpx:recover` 恢复上下文**：新会话说「恢复XX需求上下文」，全量加载该需求全部文档（含 review.md 审查报告与 bug.md 缺陷诊断）及 memory/ 跨会话记忆，继续开发/需求变更/修 bug/复查与缺陷支线都不会丢失原有设计与文档联动关系。
7. **`rpx:resume` 规范重申（轻量）**：会话过长、担心 AI 上下文丢失时随时使用——重申必须遵守的点（编码/改设计前必须重读规范文档、「用户补充」最高优先级、文档变更立即推送等），并自检 memory/ 记忆与 review.md 状态、补载丢失的需求文档；可反复使用，会话内全程护航。

典型对话示例：

```text
rpx:explore 直播间新增弹幕抽奖功能
rpx:design                        # 承接探索结论，生成设计文档
rpx:apply                          # 默认只做我负责的模块（也可「执行组 1」「只做 1.2.1」或「按 tasks.md 全部实现」）
rpx:review                        # 复查：产出 review.md，逐条采纳/忽略，方案定稿回写后 rpx:apply 执行修复
rpx:review                        # 修复完成后增量复审，阻断清零后再提交
rpx:commit                        # 或直接说「提交代码，完成xx」
rpx:diagnose                      # 提测后：拉取 TAPD bug 三分类定案，回写任务后 rpx:apply 修复
rpx:diagnose                      # 修复完成后：自动同步 TAPD（评论+流转已解决），增量诊断新报 bug
rpx:resume                        # 对话很长后重申规范 + 自检补载丢失的上下文
rpx:recover 抽奖功能               # 新会话恢复上下文
```

以上缩写由 AI 依据 skill description 语义识别触发；也可使用斜杠命令形式获得补全提示与确定性触发：

```text
/rpx:explore 直播间新增弹幕抽奖功能
/rpx:design
/rpx:apply                         # 默认只做我负责的模块
/rpx:review                        # 复查（已有 review.md 时自动增量续审）
/rpx:commit
/rpx:diagnose                      # 缺陷诊断（已有 bug.md 时自动续轮：先同步 TAPD 再增量）
/rpx:resume
/rpx:recover 抽奖功能
```

任务执行约定：tasks/ 组子文件中已完成的任务（`- [x]`）不会重做；联调/自测类任务不由 AI 执行，会在编码汇报中列出；编码中发现设计问题会先停下来同步设计文档再继续；复查支线循环为「采纳 → 定稿回写 → rpx:apply 修复 → rpx:review 增量复审」，🔴 阻断清零后才提交；缺陷支线循环为「拉取 → 三分类定案 → 回写 tasks → rpx:apply 修复 → rpx:diagnose 同步 TAPD 与增量续诊」，✅ 待修复清零即闭环，全程不修改 TAPD 处理人。
