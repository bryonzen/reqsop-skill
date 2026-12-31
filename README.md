# reqsop-skill 开发套件

reqsop（**Requirement Development SOP，需求开发标准流程**）需求流程套件：以「探索 → 设计 → 编码 → 复查 → 测试 → 提交 → 合并 → 提测 →（提测后）缺陷诊断」覆盖需求开发全流程，全程支持恢复上下文与会话内规范重申，需求记忆随需求跨会话沉淀，流程骨架通用。

## reqsop 是什么

reqsop 是一套面向 AI 编程工具的需求开发流程 skill 套件，把一次需求的完整生命周期拆成十个可单独触发的环节，各环节的产物（设计文档、任务清单、审查报告、测试报告、提测邮件、缺陷定案、合并记录）统一沉淀在独立的需求文档仓库（或邮箱草稿箱），让需求不依赖某个会话、不依赖某个人的记忆，可随时跨会话接续。

**核心特点**：

- **文档与项目分离**：需求文档不再散落在各业务项目的 `docs/` 下，而是统一沉淀在独立的需求文档仓库，与业务代码解耦，是需求唯一的「事实来源」。
- **自动识别需求涉及的项目**：从需求出发主动发现可能波及的前端、管理后台、上下游微服务等项目，逐一向你确认后纳入范围，一个需求可覆盖多项目。
- **定案后全程无监督自动化作业**：关键决策由你定案后，自动创建功能分支、一键按规范提交 git、一键合并所有项目、自动同步 TAPD 等，全程无需人工干预。
- **跨会话记忆**：关键决策理由、用户约束、踩坑结论写入 `memory/`，新会话用 `rpx:recover` 一键恢复。
- **任务看板驱动编码**：`tasks.md` 主索引 + `tasks/` 组子文件两层结构，逐任务实现、逐项勾选、勾选即推送。
- **质量关卡前置**：提交前有复查（`rpx:review`）与开发自测（`rpx:selftest`），开发自测通过后走提交/合并与提测（`rpx:qa-submit`），提测后有缺陷诊断（`rpx:diagnose`），范围外问题不越界动手。
- **分支分级安全合并**：多项目合并按测试/线上分支分级定冲突策略，线上冲突一律挂起待人，全程禁止 force push。
- **规范可选必读**：编码规范默认不配置，一旦配置则必读；支持项目级 + 工作区级两级解析。

### 工作流示意

```
                         提测后缺陷支线
┌───────────────────────────────────────────────────────────┐
│ rpx:diagnose：拉取 TAPD Bug → 三分类定案 → 回写 tasks →        │
│               rpx:apply 修复 → 同步 TAPD（多轮循环）            │
└───────────────────────────┬───────────────────────────────┘
                            ▼
  探索 ──► 设计 ──► 编码 ──► 复查 ──► 开发自测 ──► 提交 ──► 合并 ──► 提测
rpx:explore rpx:design rpx:apply rpx:review rpx:selftest rpx:commit rpx:merge rpx:qa-submit
              ▲            ▲          ▲
              │            │          ├─ 复查支线：发现问题 → 定稿回写 → apply 修复 → 增量复审（🔴 清零后提交）
              │            │          └─ 自测支线：自动生成用例 → 接口/UI 执行 → test-report.md → 定案回写 → apply 修复 → 回归
              │            └───────────── 需求变更支线：任意阶段需求变更，回 rpx:design 更新文档后再编码
              └────────────────────────── 跨会话恢复 rpx:recover
```

### 命令一览

| 命令 | 缩写调用 | 一句话功能 |
|------|---------|-----------|
| 需求探索 | `rpx:explore` | 只调查不落盘：澄清需求、评估可行性与影响范围、识别盲区、比选方案、确定涉及项目 |
| 需求设计 | `rpx:design` | 默认一次生成 design.md / tasks.md / 前后端对接文档 / README 五份文档到需求文档仓库，并沉淀需求记忆 |
| 需求设计（仅 design.md） | `rpx:design:pre` | 分阶段入口：只生成/更新 design.md 待确认（设计反复调整期用，不生成派生文档） |
| 需求设计（派生文档） | `rpx:design:ok` | 分阶段入口：基于已确认的 design.md 生成/刷新 tasks、前后端对接文档与 README |
| 需求编码 | `rpx:apply` | 按 tasks.md 主索引与 tasks/ 组子文件逐项实现，默认只执行自己负责的模块 |
| 需求复查 | `rpx:review` | 编码后、提交前的质量关卡：三方对照审查，产出 review.md，🔴 阻断清零才可提交 |
| 开发自测（本地接口） | `rpx:selftest` | 本地接口自测：从需求文档生成用例并执行本地 8080 接口断言，产出 test-report.md，失败项回写 tasks 走 apply 修复；通过后再提交/合并/提测 |
| 开发自测（dev 浏览器） | `rpx:selftest:dev` | 专用入口：仅执行 dev 环境模拟点击浏览器自测（跳过本地 8080 接口自测），同样产出/更新 test-report.md |
| 智能提交 | `rpx:commit` | 按分支匹配需求、校验功能分支、生成规范 commit message 后提交 |
| 分支合并 | `rpx:merge` | 多项目功能分支合并到环境分支，五段流程，冲突分级处理，全程禁止 force push |
| 提测 | `rpx:qa-submit` | 按 17 行提测模板生成表格与邮件，默认写入阿里邮箱草稿箱，`/rpx:qa-submit:send` 才直接发送 |
| 缺陷诊断 | `rpx:diagnose` | 提测后基于 TAPD 拉取 Bug 三分类定案，回写 tasks 走 apply 修复，修复后同步 TAPD |
| 恢复上下文 | `rpx:recover` | 新会话中按「摘要优先 + 按需切片」恢复某需求状态（`state.md` 交接卡 / 设计要点 / 任务进度 / 跨会话记忆），不整文件通读大文档 |

> skill 全名为 `reqsop-*`，对话中说 `rpx:design` 等缩写即可触发对应 skill（由 AI 语义识别）。安装脚本同时会在目标产品的 commands 目录安装 `rpx/` 命令别名，输入 `/rpx:` 即可看到补全提示，`/rpx:design` 回车为确定性触发（推荐）。

## 快速开始

### 前置要求

- Node.js ≥ 16.7（仅 npm 安装需要）。
- 一个 AI 编程工具：CodeBuddy Code / Claude Code / WorkBuddy / Codex / DeepSeek Harness（或任意自定义 skills 目录）。
- 一个 git 仓库用于存放需求文档（下文称「需求文档仓库」）。

### 安装

**方式一：npm 安装（推荐，跨平台）**

```bash
# GitHub 主地址
npm install -g git+https://github.com/bryonzen/reqsop-skill.git
reqsop init
```

备用地址：

```bash
npm install -g git+https://git.flycat.tech/bryonz/reqsop-skill.git
```

或免全局安装直接运行：

```bash
npx -y git+https://github.com/bryonzen/reqsop-skill.git init
```

**方式二：clone 后本地安装**

```bash
git clone https://github.com/bryonzen/reqsop-skill.git
cd reqsop-skill
npm install -g .          # 全局安装 CLI（也可 npm link）
reqsop init
```

**方式三：纯拷贝 + config 引导**

把 `skills/` 下的各 skill 目录拷贝到目标产品的 skills 目录（可选：把 `commands/rpx/` 拷到目标产品的 commands 目录以获得 `/rpx:xxx` 命令别名）；首次运行任一 reqsop-* skill 时，AI 会提示复制 `reqsop-config.template.yaml` 为公共配置 `~/.reqsop/reqsop-config.yaml` 并引导填写。

`reqsop` CLI 常用命令：

| 命令 | 作用 |
|------|------|
| `reqsop init` | 安装 skills、`/rpx` 命令别名并生成公共配置（默认命令，重复执行即为更新） |
| `reqsop config [dir] [--cat]` | 输出 dir（缺省当前目录）生效的配置文件路径 + 关键路径（`docRepo.localPath`/`docRepo.remote`/`docRepo.baseBranch`/`workspace.root`/`branch.author`/`branch.namingTemplate`/`tapd.enabled`/`lang`；项目级 `.reqsop/` 优先）；`--cat` 改为输出配置全文 |
| `reqsop digest <需求目录或需求名> [--max N]` | 输出需求上下文精简摘要（文件体量、`state.md`、README 要点、design 目录+用户补充+涉及项目、tasks 进度与未完成任务、review/test/bug 概览与状态、apidoc 目录、memory 最近 2 个文件），供 `rpx:recover` 与各 skill 省上下文使用 |
| `reqsop section <文件> <标题关键词>` | 按标题提取文档片段（标题行到下一个同级/更高级标题前），避免整文件读取大文档 |
| `reqsop index <文件> [--level N]` | 输出文档标题目录与行号，便于定位切片 |
| `reqsop uninstall` | 卸载 reqsop-* skills 与 `/rpx` 命令别名（保留公共配置） |

安装脚本会交互式选择目标产品（配置与产品解耦，所有产品共用 `~/.reqsop/` 公共配置）：

| 选项 | 产品 | skills 目录 |
|------|------|------------|
| 1（默认） | CodeBuddy Code | `~/.codebuddy/skills` |
| 2 | Claude Code | `~/.claude/skills` |
| 3 | WorkBuddy | `~/.workbuddy/skills` |
| 4 | Codex | `~/.codex/skills` |
| 5 | DeepSeek Harness | `~/.dsh/skills` |
| 6 | 自定义目录 | 手动输入 |

非交互场景可用环境变量 `REQSOP_TARGET` 指定（`codebuddy` / `claude` / `workbuddy` / `codex` / `dsh`（或 `deepseek`）/ 自定义目录绝对路径）。

### 环境配置（仅核心）

`reqsop init` 会引导逐项填写公共配置（生成到 `~/.reqsop/reqsop-config.yaml`，所有产品共用）。**只需先填下面几项即可跑起来，其余项装完随时可补**：

```yaml
docRepo:                       # 需求文档仓库（必填）
  localPath: /Users/xxx/my/requirements-records
  remote: ssh://git@git.example.com:222/xxx/requirements-records.git
  baseBranch: main

workspace:
  root: /Users/xxx/Projects    # 业务项目 clone 的父目录（推荐，用于反查项目）

branch:
  author: yourname             # 你的名字，用作功能分支前缀与文档目录 author 层（推荐）

tapd:
  enabled: true                # 不用 TAPD 可设 false（默认 true）

lang: zh-CN                    # 需求文档输出语言（默认 zh-CN）
```

其中**仅「需求文档仓库主分支」（默认 `main`）、「启用 TAPD」（默认 `true`）与「文档语言」（默认 `zh-CN`）有默认值**，其余项不设默认值（显示 `[待填写]`，直接回车留空，可装完再补）。编码规范默认不配置（不读规范直接编码）。

> 所有配置项的完整说明见下文「环境配置」章节。

### 快速体验

以「给订单列表加导出功能」为例，一条主线流程：

```text
rpx:explore 给订单列表加导出功能      # 澄清范围、可行性、方案比选（纯讨论，不落盘）
rpx:design                          # 一次生成 design/tasks/前后端对接/README 五份文档到需求文档仓库
# 设计需要反复调整时改用分阶段：rpx:design:pre（只出 design.md）→ 确认后 rpx:design:ok（生成派生文档）
rpx:apply                           # 默认只做我负责的模块（也可「执行组 1」「只做 1.2.1」）
rpx:review                          # 复查：产出 review.md，逐条采纳/忽略，定稿回写后 rpx:apply 修复
rpx:review                          # 修复完成后增量复审，阻断清零后再提交
rpx:selftest                            # 开发自测：生成用例 → 接口/UI 执行 → test-report.md（写操作前先确认）
rpx:selftest <URL>                    # 冒烟巡检：只读打开页面检查可访问性/登录态，对话内出结论，不写需求文档仓库
rpx:commit                          # 智能提交（自动匹配需求、校验功能分支）
rpx:merge test                      # 合并各项目功能分支到 test（可指定推送）
rpx:qa-submit                              # 提测：生成 17 行提测表格并写入邮箱草稿箱（/rpx:qa-submit:send 才直接发送）
```

### 卸载

```bash
reqsop uninstall          # 仅移除 skills 与 /rpx 命令别名（保留公共配置）
```

`reqsop uninstall` 按仓库 skills/ 名单仅移除套件自带的 skill，不误删其他 skill；交互选择卸载目标产品（同样支持 `REQSOP_TARGET` 非交互）。公共配置保留在 `~/.reqsop/`（所有产品共用），如需彻底清理请手动删除该目录；也可手动删除 skills 目录下的 reqsop-* 目录。

## 环境配置

### 配置文件位置与解析顺序

配置文件为 YAML 格式（从 `reqsop-config.template.yaml` 生成），**与 agent 产品解耦**——所有产品读取同一套配置。各 reqsop-* skill 执行前按以下顺序解析（命中即用）：

1. **环境变量 `REQSOP_CONFIG`**：显式指定配置文件路径时直接使用（调试用）；
2. **CLI 一条命令输出（推荐，上下文压缩/新会话恢复后直接用）**：已全局安装用 `reqsop config`；未全局安装用公共目录副本——Windows PowerShell `node "$env:USERPROFILE\.reqsop\bin\reqsop.js" config`、Git Bash/macOS `node "$HOME/.reqsop/bin/reqsop.js" config`（**不要写 `~`，PowerShell 不会展开**）；输出生效配置路径 + `docRepo.localPath` 等关键路径，**禁止再 Glob/Grep/遍历磁盘搜索配置或需求文档仓库**；
3. **逐级向上查找配置**（从当前工作目录到文件系统根，越近优先级越高）；
4. **公共配置兜底**：`~/.reqsop/reqsop-config.yaml`（Windows 为 `%USERPROFILE%\.reqsop\reqsop-config.yaml`）。

**项目级配置**：在任意目录放置 `.reqsop/reqsop-config.yaml` 即对该目录（及其子目录）生效，**整体替代**公共配置（不做字段合并，项目级文件需写全所需配置项）。适合不同工作区使用不同 `workspace.root` / `branch.author` 等场景。项目级配置含本地路径等私密信息，**建议加入项目 `.gitignore`**。

所有 reqsop-* skill 执行前都会先解析配置，**未配置前不执行**。`reqsop init` 重装时仅当模板内容变化才备份重置公共配置，否则保留你的实际配置。

### 完整配置项

| 配置项（YAML 键） | 说明 | 默认行为 |
|------------------|------|---------|
| `docRepo`（localPath / remote / baseBranch） | 需求文档集中存放的 git 仓库（本地路径/远程地址/主分支） | 未配置不执行；本地缺失时提示按远程地址 clone |
| `docRepo.autoMemory` | 需求记忆开关：控制各 reqsop skill 是否在需求目录 `memory/` 下保存/读取跨会话记忆 | `true`（未配置即视为开启）；`false` 时既不写入也不读取 |
| `workspace.root` | 业务项目 clone 的父目录，用于反查项目 | 未配置则仅按对话中出现的项目路径工作 |
| `branch.author` | 你的名字：用作功能分支前缀与需求文档目录的 author 层（`yyyyMM/{author}/需求名/`） | 未配置时路径不插 author 段（退回 `yyyyMM/需求名/`） |
| `branch.namingTemplate` | 功能分支命名模板，如 `{author}/{feature\|hotfix}_{yyyyMMdd}_{需求名}`（`{author}` 替换为 `branch.author`） | 按各 skill 默认模板 |
| `branch.classification` | 分支分级清单：`test`（测试分支）与 `prod`（线上分支）两组通配模式，两者并集即环境分支清单（功能分支不得使用）；支持通配符 `*`（整串匹配）；`reqsop-merge` 按分级定冲突策略 | 按各 skill 默认清单；详见「分支合并配置与说明」 |
| `merge.custom` | `reqsop-merge` 的工作区级定制配置（前置/后置检查清单 + 编译命令） | 未配置则跳过对应环节；详见「分支合并配置与说明」 |
| `qa`（tapdWorkspaceId / subjectTemplate / mailTo / mailCc / defaults / mail） | `reqsop-qa-submit` 的提测配置：TAPD 工作区、邮件主题模板、默认字段、收件人/抄送、阿里邮箱凭据 | 未配置时使用内置默认（工作区 `38260062`、主题 `{需求名称}提测`、收件人测试部/抄送技术部与产品部）；邮箱凭据缺失时只输出对话 Markdown 表格，不写草稿。**凭据禁止提交到仓库** |
| `selftest`（webBaseUrl / apiBaseUrl / h5BaseUrl / h5Entry / localApiPort / adminEntry / zbId / confirmWrite / browserTool / auth / login / db / bugPatternsRepo / bugPatternsPath） | `reqsop-selftest` 的测试环境地址与后台/H5 入口、本地接口端口（默认 `8080`）、测试直播间 ID（默认 `792271987`）、写操作确认开关、浏览器自动化工具、token 获取账号（admin `accountId` / H5 `encryptUserId` 与测试账号）、登录态引用、只读查库工具、历史 bug 模式库仓库地址（`https://git-vz.flycat.tech/live-java/bug-records.git`）与模式库路径（默认 `<docRepo.localPath>/qa/bug-patterns.md`） | 环境地址未配置时执行前询问用户；`confirmWrite` 默认 `true`（写操作前必须确认）；`browserTool` 默认 `playwright-mcp`（可选 `agent-browser` / `ide-browser` / `none`）；`localApiPort` 默认 `8080`；`db.tool` 默认 `none`；`bugPatternsPath` 为空=默认 `<docRepo.localPath>/qa/bug-patterns.md`，可填 bug-records 本地 clone 下的绝对路径/相对 `docRepo.localPath`/`~/.reqsop/...`；token 运行时获取且不落盘；模板中 `accountId`/`userCookieNew` 等敏感值只写占位符，真实值仅存本地配置；登录态与查库连接均只写引用名/环境变量名，禁止明文密码与 token |
| `commit.format` / `commit.types` | `reqsop-commit` 的 message 规范与 type 枚举 | 默认 `{type}: {需求名} #{短ID}-{描述}`，枚举 `feat/fix/docs/style/refactor/perf/test/chore/revert` |
| `spec.common` | 工作区通用编码规范（键=项目路径前缀，值=规范文档路径） | **默认不配置，不读规范直接编码**；详见「编码规范文档说明」 |
| `tapd.enabled` | `true` 时经 TAPD MCP 核实需求完整 ID、拉取 PRD，并供 `reqsop-diagnose` 拉取 Bug 清单与回写评论/状态 | false/未配置时跳过 TAPD，需求 ID/PRD 由用户直接提供；`reqsop-diagnose` 无法工作 |
| `lang` | 需求文档的输出语言 | 中文 |

> `spec.common` 与 `merge.custom` 的完整配置方法分别见「核心功能」中的「编码规范文档说明」与「分支合并配置与说明」。

### 配置保护策略

`reqsop init` 按模板指纹（存于 `~/.reqsop/reqsop-config.yaml.hash`）保护你的公共配置：

| 场景 | 行为 |
|------|------|
| 模板未变化 | 保留你的配置，不做任何改动 |
| 无指纹基线（如手动放置的配置） | 保留你的配置，仅建立指纹基线 |
| 配置模板内容有更新 | 交互重新填入（默认值取自备份的旧配置），原配置备份为 `reqsop-config.yaml.bak+时间戳` |
| 非交互环境（无终端） | 保留/生成模板，提示手动编辑 |

配置模板更新触发的重新填入时，各项预填已有配置供参考（回车保留）。首次安装时仅「需求文档仓库主分支」「启用 TAPD」「文档语言」有默认值，其余项显示 `[待填写]`。

## 核心功能

### 流程概览

标准流程：**探索 → 设计 → 编码 → 复查 → 开发自测 → 提交 → 合并 → 提测 →（提测后）缺陷诊断**（提测后缺陷走 `rpx:diagnose` 诊断支线）；跨会话用 `rpx:recover` 恢复上下文，会话内上下文丢失时重新触发对应 rpx 命令即可按需补载。

**命令触发方式**：平时不必每次带命令——AI 会依据 skill description 语义识别（说「提交代码，完成 xx」即触发 `rpx:commit`）；也可用斜杠命令 `/rpx:xxx` 获得补全提示与确定性触发。

**何时需要显式带上命令**：以下场景建议显式带上，避免 AI 误判意图：

1. 使用了 `rpx:design` 之后，想继续讨论、但不想让 AI 直接变更文档 → 带上 `rpx:explore`
2. 使用了 `rpx:apply` 之后，想只讨论、不修改任何东西 → 带上 `rpx:explore`；想只修改文档、不变更代码 → 带上 `rpx:design`
3. 一句话总结：**仅讨论用 `rpx:explore`，要改文档用 `rpx:design`，要改代码（且同步文档）用 `rpx:apply`**

**需求记忆（跨会话上下文）**：`rpx:design` / `rpx:apply` / `rpx:review` / `rpx:selftest` / `rpx:commit` 收尾时，把会影响未来决策的信息（用户明确纠正/约束、实现取舍的理由、会复发的坑、文档未覆盖的待办、特殊环境约定）写入需求目录下的 `memory/YYYY-MM-DD-<作者>.md`（作者 = config `branch.author`，只写自己的记忆文件）并自动 commit + push 到需求文档仓库；读取时优先读最近 2 个记忆文件（按日期倒序，含其他协作者的记忆），更早记忆按需补读。该机制由配置项 `docRepo.autoMemory` 控制，默认开启。详见「需求记忆机制」。

**上下文优化（省上下文机制）**：需求文档会随迭代持续膨胀（design.md / apidoc 可达上百 KB），套件用三层机制避免每次把上下文吃光：

1. **`state.md` 交接卡**：每个需求目录根下维护一份 ≤80 行的状态快照（当前阶段、代码状态、任务进度、未关闭项、关键约定、文档指针、下一步），由各生产型 rpx 命令（design/apply/review/selftest/diagnose/commit/merge/qa-submit）收尾时覆盖更新并随需求文档提交；`rpx:recover` 优先读取它即可快速恢复。
2. **`reqsop digest` / `section` / `index` 切片工具**：`rpx:recover` 先执行 `reqsop digest <需求目录>` 拿到各文档摘要与目录，再按用户意图用 `reqsop section <文件> <标题关键词>` 或 Grep 标题 + Read(offset/limit) 只读需要的片段；各执行类 skill 同样只读目标模块/目标组小节，**禁止无 offset/limit 整文件读取大文档**。
3. **读取纪律写入各 skill**：同一文件已读片段复用不重复读、汇报只给结论与指针、不回贴长文档原文；记忆读取优先最近 2 个文件。效果：`rpx:recover` 所需读取量从全量文档（可达数百 KB）降到约 10~30KB（≈3~8k token）。

以下逐命令详细介绍。

### rpx:explore 需求探索

**作用**：需求开发流程第一步，纯探索阶段——只思考、只调查，**不生成任何文件、不修改任何代码与配置**。通过对话与按确认范围扫描代码来澄清需求目标与边界、调查可行性、分析影响范围、识别盲区与外部支援、比选方案（关键设计由用户决策）、确定需求涉及的项目范围。产出是对话形式的探索结论，定位是设计阶段的决策参考。

**使用示例**：

```text
rpx:explore 直播间新增弹幕抽奖功能
rpx:explore 给订单列表加导出功能
```

**内部步骤**：

1. 读取环境配置（`reqsop-config.yaml`，未配置不执行）。
2. 获取 PRD/原型：WebFetch 直取 → 拿不到时用浏览器渲染抓取 JS 渲染站点（优先 playwright-cli skill，无则用其他浏览器自动化 skill；需登录时拉起浏览器请你登录后沿用会话继续抓取）→ 仍失败才请你补文案。
3. 按需覆盖五个维度：需求澄清 → 可行性调查（读代码前先确认调查范围：某个项目 / 某个模块 / 所有代码，不默认全量扫描）→ 影响范围与盲区分析（分组让你确认，逐项「纳入本次 / 明确不做 / 待定」）→ 方案比选（由你决策）→ 项目范围确定（逐项目确认是否纳入）。
4. 收敛输出探索结论（需求理解、用户约束原话、可行性、关键代码事实、关键决策、影响范围与盲区、涉及项目清单、遗留问题），引导进入 `rpx:design`。

**注意事项**：

- 不落盘，探索结论由后续 `rpx:design` 生成文档时归档；关键约束由 design 按「需求记忆」机制沉淀。
- 只执行只读命令；关键设计必须让你拍板，不带重大假设往下走。
- JS 渲染的原型站点在 WebFetch 抓不到时会用浏览器渲染兜底，需登录时拉起浏览器让你登录后继续自动化抓取，**不要拿到链接就断言「抓不到」让你手敲**——能自动则自动，实在不能自动才降级。

### rpx:design 需求设计

**作用**：需求开发流程第二步，以原始需求文档（PRD）为蓝本、承接探索结论作决策参考（或直接开始），在需求文档仓库（目录 `yyyyMM/{author}/需求名/`）产出 `design.md`（设计文档，事实来源）及其派生的 `tasks.md`（任务分配看板主索引）+ `tasks/` 组子文件（任务明细，序号三段式如 `2.1.1`）、`apidoc-frontend.md`、`apidoc-backend.md`、`README.md`（需求简介 + 上线清单 + 文档索引）。`rpx:design` 默认一次生成全部五份文档；如需在设计反复调整期减少联动，用 `rpx:design:pre` 只生成/更新 `design.md` 待确认，确认后用 `rpx:design:ok` 生成/刷新派生文档。设计过程中会与你确认关键设计决策及各项目功能分支的源分支；收尾沉淀 memory/ 需求记忆。

**使用示例**：

```text
rpx:design                          # 默认全量：承接探索结论，一次生成/更新五份设计文档
rpx:design 会员积分商城              # 直接开始设计（可跳过探索）
rpx:design:pre                      # 只生成/更新 design.md（可多轮调整，不生成派生文档）
rpx:design:ok                       # 确认后生成/刷新 tasks/前后端对接/README 派生文档
```

**内部步骤**：

1. 读取环境配置；确定需求目录（新建 or 更新）与命令入口：`rpx:design` 全量 / `rpx:design:pre` 仅阶段 A / `rpx:design:ok` 仅阶段 B。
2. 收集上下文：PRD/原型（蓝本）→ 探索结论（参考）→ 多项目代码调研 → **规范文档解析（强制子步骤，跳过必须留痕）** → 源分支确认（必须在生成文档前完成）。
3. 阶段 A（`rpx:design:pre` 只做此步；`rpx:design` 接着做阶段 B）：按 `references/design-template.md` 生成/更新 `design.md`（+ `state.md`），commit + push，请你 review。
4. 阶段 B（`rpx:design:ok` 或 `rpx:design` 后半段）：按其余四个模板生成/刷新任务清单（主索引 + 子文件）、前后端对接文档、`README.md`，更新 `state.md` 并 commit + push。
5. 每次生成/修改后立即 commit + push 文档仓库（无需确认）。
6. 汇报文档位置与已读规范清单，等你确认后再进入 `rpx:apply`。

**注意事项**：

- `design.md` 必须写到「独立自明」：仅凭这份文档，新会话中的 AI 与开发者就能完全明白代码实现。
- 设计反复调整时用 `rpx:design:pre` 只改 `design.md`，确认后用 `rpx:design:ok` 刷新派生文档；`rpx:design` 全量仍一次联动全部文档。
- 「用户补充」章节由你手写维护，更新时完整保留，内容视为最高优先级约束。
- 已完成任务（`- [x]`）不重置；任务序号稳定（插入用点号扩展，如 `2.1.1.1`）；模块组稳定。
- 源分支确认结果随 README「源分支」列直接生成最终值，不留「待确认」占位。

### rpx:apply 需求编码

**作用**：需求开发流程第三步，按 `tasks.md` 主索引与 `tasks/` 组子文件逐任务实现编码。默认只执行自己负责的模块（按 config `branch.author` 匹配主索引负责人列，组内断点续做），也支持全量（显式）、指定组/三段式序号、断点续做等方式。每完成一项立即勾选子文件并推送文档仓库；分支信息写入需求 README 供 `rpx:commit` 提交时自动匹配；收尾沉淀 memory/ 需求记忆。

**使用示例**：

```text
rpx:apply                          # 默认只做我负责的模块
rpx:apply 执行组 2                 # 整组
rpx:apply 只做 2.3.1               # 三段式序号
rpx:apply 按 tasks.md 全部实现      # 显式全量
rpx:apply 继续开发                 # 断点续做
```

**内部步骤**：

1. 定位需求目录；**每个涉及项目逐个确认功能分支**（当前已是目标分支 → 本地/远程已有则切换 → 都不存在则从源分支 `git checkout -b <目标分支> <源分支> --no-track` 创建，并校验 upstream）。
2. 确定执行范围（默认只做自己负责的模块；未匹配到则交互询问）。
3. 收集上下文：design.md「用户补充」→ 涉及项目清单 → **上下文裁剪（详细设计只读目标模块小节，tasks 只加载目标组子文件）** → 规范文档 → 相关模块现有代码。
4. 逐任务实现：对照设计 → 遵守规范 → 复用现有代码风格 → 完成后立即勾选并 commit + push 文档仓库（整组完成回写主索引状态列）。
5. 每完成一个层级跑编译校验，报错立即修复；最后汇报完成/剩余任务。

**注意事项**：

- **铁律**：修改任何业务代码之前，必须先 `git branch --show-current` 确认当前分支是需求的功能分支；不在功能分支时停下来确认，不得直接改代码/提交。
- **勾选即推送**：每勾选一个任务立即 commit + push 文档仓库，不攒批。
- 设计不具体时禁止擅自猜测——让你二选一：直接确认方案，或重读 PRD 找答案。
- 本 skill 只写代码和勾选任务，业务项目的 commit 由 `rpx:commit` 单独触发。
- 变更最小化：只改指定任务涉及的代码，不顺手重构、不加额外功能。

### rpx:review 需求复查

**作用**：需求开发流程第四步，编码后、提交前的质量关卡。重新读取需求文档审查实际编码是否符合需求（design/PRD/tasks 勾选与实际代码三方对照）、重新读取规范文档审查 SQL 与代码是否符合规范，并审查代码隐患（正确性、边界、并发、幂等、性能、安全、数据一致性、上线清单完备性、兼容与回滚），产出 `review.md` 到需求目录。问题分级（🔴阻断/🟡严重/🟢建议）、逐条采纳或忽略（忽略须留理由且跨轮粘性）、修复方案在 review.md 内迭代定稿后回写 design.md 与 tasks（插入【复查修复】任务）再走 `rpx:apply` 执行；复审为增量模式，🔴 阻断清零才提示可提交。

**使用示例**：

```text
rpx:review                        # 默认只查我负责的模块
rpx:review 全量                   # 全量复查
rpx:review 查组 2                 # 指定组
rpx:review                        # 已有 review.md 时自动增量复审
```

**内部步骤**：

1. 定位需求、确定审查模式（首审：无 review.md 全量审查；续审：已有 review.md 增量复审）与范围。
2. 收集上下文：design.md「用户补充」→ 设计骨架 + 目标模块详细设计 → tasks 勾选状态 → 规范文档 → memory/ → 待审代码范围（`git diff --name-only <源分支>...HEAD`）。
3. 按九个维度逐项审查（需求符合性 / 规范符合性 / 正确性 / 幂等性 / 性能 / 安全 / 数据一致性 / 上线清单完备性 / 兼容回滚），问题按 R-001、R-002… 编号。
4. 生成/更新 `review.md` 并索引进 README；汇报后逐条让你定案（采纳/忽略/已失效）。
5. 修复方案迭代定稿后回写 design.md 与 tasks（插入【复查修复】任务），走 `rpx:apply` 执行修复；修复完成后再 `rpx:review` 增量复审。

**注意事项**：

- 复查是只读动作，不修改业务代码；修复一律走「定稿回写 → rpx:apply」。
- 只报告有依据的问题（写明出处），不臆测；🟢 建议只针对本次变更代码。
- 已忽略问题跨轮粘性，后续复审不重提（除非你主动翻案）。
- `review.md` 持久化在文档仓库，新会话继续 `rpx:review` 即无缝续审。

### rpx:selftest 开发自测

**作用**：需求开发流程的开发自测环节，编码之后、提交/合并/提测之前（通常位于 `rpx:review` 之后、`rpx:commit` 之前，也可编码后直接触发）。读取需求文档（design.md / 前后端对接文档 / tasks.md / README）自动提取验收点生成测试用例，后端接口用 curl/HTTP 脚本验证、Web 页面（管理后台/H5）用 Playwright MCP 浏览器自动化执行；涉及写操作前必须经你确认，测试后清理/恢复数据。产出 `test-report.md` 与 `test/` 证据目录（截图/脱敏响应）到需求目录并索引进 README；失败项分级定案后回写 design.md 与 tasks（插入【测试修复】任务），走 `rpx:apply` 修复后再 `rpx:selftest` 回归，🔴 阻断清零才提示可提交。**开发自测通过后再走提交/合并与提测（rpx:qa-submit）。** 另支持只给 URL/页面的只读「冒烟巡检」模式（对话内输出结论，不写需求文档仓库）。

自测分两种形态：**本地接口自测**（本地启动后端服务 + HTTP 脚本断言接口，本地端口固定 `8080`：`http://127.0.0.1:8080`，未启动时定位对应后端项目/`@SpringBootApplication` 启动类并提示用户或自动运行其 `main` 方法，就绪后再测）与 **dev 环境模拟点击浏览器自测**（dev 页面浏览器自动化模拟点击）。命令入口：**`/rpx:selftest` 默认执行本地接口自测**（仅接口断言，不启动浏览器）；**`/rpx:selftest:dev` 执行 dev 环境模拟点击浏览器自测**（跳过本地 8080 接口自测）；需要两种形态一起执行时可用 `rpx:selftest 接口+UI` 或「全量」。测试直播间 ID 默认 `selftest.zbId=792271987`（`zbId`/`liveId`/`lid`/`zid` 同值）；admin 接口（`userlive` 项目）用 `selftest.auth.admin.accountId` 调 `get_token`，H5 页面/接口（`livepage`/`imliveweb` 项目）用 `selftest.auth.h5.encryptUserId` 调 `get_wx_token`，请求细节与 5 个 H5 测试账号（角色/用户ID）见 skill 的 `references/env/auth-and-token.md`（环境/页面入口/配置见 `references/env/test-env.md`）；token 运行时获取，不落盘、不入库。

**用例资产与执行工具**：首测先按 `references/guide/test-case-design.md` 产出需求目录 `test-cases.md`（验收点矩阵 `AC-xxx` + 用例清单 `TC-xxx`，含优先级/关联验收点/精确预期/测试数据**来龙去脉与造数计划（造数前基线/造数后校验/恢复/清理后校验）**/写操作恢复/覆盖自检六维度/用户确认记录；UI 用例必须写清**页面入口与具体点击路径**）；**生成/变更后必须用 `AskUserQuestion` 向用户确认用例范围、关键预期、造数计划与写操作授权，并运行 `scripts/check-testcases.mjs` 无 ERROR 后才执行**；接口用例优先写 JSON（模板 `references/templates/api-test-cases.template.json`，支持 `schema`/`tags`/`write`/`extract`/`setup`/`cleanup`）用 `scripts/api-test-runner.mjs` 批量执行（自动获取并复用 token、按 `--only/--priority/--tag` 过滤、生成 `runId`/`failureType`、脱敏存证、默认拒绝非 dev/test/pre 主机、先执行 `setup` 造数再跑主用例、无论成败强制执行 `cleanup` 恢复；setup 失败主用例标阻塞、cleanup 仍执行）；页面检查按 `references/guide/ui-test-checklist.md` 核对，关键用例按 `references/templates/ui-test-script-template.md` 固化 Playwright spec；提交报告前按 `references/guide/evidence-review.md` 做证据独立核验并运行 `scripts/check-testcases.mjs` 与 `scripts/check-evidence.mjs`；回归复用 `test-cases.md` 并按 `--only <ids>` 定向重跑。**权威预期与用例质量（2026-12 强化）**：`rpx:selftest` 强制采集 TAPD（story+子需求+字段+附件）与原型渲染截图，AC/预期以 TAPD/原型为第一来源（design/apidoc 仅补执行细节）；生成用例需填写「改动分支×用例矩阵」「历史 bug 模式库适用性检查」「Oracle 反例检查」「独立评审记录（执行前用例评审 + 报告前证据复核，独立子 Agent）」；历史 bug 团队模式库默认存文档仓库 `qa/bug-patterns.md`（config `selftest.bugPatternsPath` 可覆盖；skill 内置 `references/guide/bug-patterns.md` 仅作 BP-01~BP-15 种子，首次使用自动初始化到文档仓库，新缺陷模式追加团队库 BP-16+）。修改本 skill 后用 `evals/README.md` + `evals/evals.json` 做触发/行为评测回归。

**使用示例**：

```text
rpx:selftest                          # 本地接口自测（默认）：生成用例并执行本地 8080 接口断言
rpx:selftest 只跑 TC-003              # 指定接口用例
rpx:selftest 回归                     # 本地接口回归：已有结果时只回归已修复缺陷关联用例与受影响范围
rpx:selftest 接口+UI                  # 显式要求：同时执行本地接口 + dev 浏览器（也可写「全量」）
rpx:selftest:dev                       # dev 浏览器测试专用入口：dev 页面模拟点击，跳过本地 8080 接口
rpx:selftest:dev 回归                  # dev 浏览器回归
rpx:selftest https://live-dev.vzan.com/admin/index.html?zbid=792271987#/Index  # 冒烟巡检：只读打开检查，不改文档仓库
```

**内部步骤**：

1. 定位需求、确定模式与范围：能定位到需求目录走需求自测（首测：当前入口形态无结果则生成并执行；回归：已有该形态结果只回归已修复项与受影响/增量范围；同一需求首测由 `/rpx:selftest` 与 `/rpx:selftest:dev` 分别补测时，缺的形态按补测生成用例、接续编号并更新同一份 test-report.md）；只给 URL/页面且无需求目录时走「冒烟巡检」模式（不要求 design.md、不自造需求目录）。
2. 收集上下文：design.md「用户补充」→ design/apidoc/tasks → README 发版项目 → review.md → memory/ → 变更文件清单；确认测试环境、测试直播间 ID（`selftest.zbId`，默认 `792271987`）、测试账号/登录态（按 `references/env/auth-and-token.md` 用 `selftest.auth` 获取 admin/H5 token，或 `selftest.login` 引用）与写操作授权。
3. 先按 `references/guide/test-case-design.md` 提取验收点矩阵（`AC-001…`）并产出 `<需求目录>/test-cases.md`（用例 `TC-001…` + **改动接口清单**：按 `git diff` 逐个登记本次改动/新增/删除/被公共逻辑波及的接口并关联 TC，**本地接口自测改动的任意接口都必须有测试用例**，不能只测文档写到的接口；含优先级、关联验收点、精确预期、测试数据七要素：来源/现状/造数前基线/造数方法/造数后校验/恢复/清理后校验、写操作恢复、证据规划、覆盖自检六维度与用户确认记录；覆盖正常流程、边界校验、异常权限、数据一致性、回归影响、幂等并发）；**必须用 `AskUserQuestion` 向用户确认用例范围/改动接口清单/关键预期/造数计划/写操作授权（用户说「直接跑」也不豁免），并运行 `scripts/check-testcases.mjs` 无 ERROR 后才进入执行**。
4. 执行：接口用例优先写成 JSON（模板 `references/templates/api-test-cases.template.json`）并用 `scripts/api-test-runner.mjs` 批量执行（读取 config、复用 token、严格断言、脱敏保存证据；特殊场景再用 `references/templates/api-test-script-template.md` 写脚本；只读查库按 config `selftest.db` 走 MySQL MCP 或环境变量只读连接）；Web UI 按 `references/guide/ui-test-checklist.md` 用 Playwright MCP（延迟加载工具先 `ToolSearch` 再 `DeferExecuteTool`）先 snapshot 再交互，关键接口抓包、关键步骤截图，证据存入 `test/`；工具不可用/启动失败时按故障排查切换 `agent-browser`/IDE 内置浏览器，仍不可用则降级 HTTP 检查并如实标注「页面未验证」；写操作前 `AskUserQuestion` 确认，造数走 `setup`、测试后 `cleanup` 恢复并做清理后校验。
5. 需求自测生成/更新 `test-cases.md`、`test-report.md`（含验收点覆盖与用例结果）并索引进 README，立即 commit + push 文档仓库；缺陷按 T-001… 编号分级。冒烟巡检只在对话内按 `references/templates/smoke-test-template.md` 输出结论，不写文档仓库、不自动提交。
6. 汇报结论并逐条定案（采纳/忽略/已失效）；采纳项回写 tasks（`- [ ] x.y.z.1 【测试修复|T-001】…`，设计级改动同步 design.md）后提示用 `rpx:apply` 修复；修复完成后再 `rpx:selftest` 回归。

**注意事项**：

- 测试不改业务代码；修复一律走「定案回写 → rpx:apply」。
- 默认只测非生产环境；写操作前必须确认（`selftest.confirmWrite` 默认 `true`），测试后清理/恢复数据并记录遗留；`test-cases.md` 的用例/预期/造数计划/写操作授权必须先经 `AskUserQuestion` 确认并写入「用户确认记录」，无论 `confirmWrite` 取值均不可跳过。
- 断言依据来自需求文档或代码事实，不臆造预期；无证据不得标「通过」。
- `test-report.md` 持久化在文档仓库，跨会话继续 `rpx:selftest` 即无缝回归；冒烟巡检不落文档仓库。
- 登录态优先由用户提供环境变量引用或手动在浏览器登录，不得伪造登录态、不得猜测或使用生产账号；HttpOnly Cookie 无法用 `document.cookie` 注入，需手动登录或用 storageState。token 接口返回 `dataObj.token`，业务接口请求头用 `Authorization: Bearer <token>`；token `nbf` 可能比本机时间晚数秒，首次调用报 400/验证失败可等 4~5s 重试一次。
- `/rpx:selftest:dev` 打开 dev 页面后自动注入 config `selftest.auth.admin` 的登录 Cookie（`liveticket=accountId`、`UserCookieNew=userCookieNew`）实现自动登录；Cookie 值只写入浏览器，禁止写入报告/证据。
- 本地启动 8080 服务时，Windows 下若 Nacos YAML 含中文解析失败（`MalformedInputException`）需加 `-Dfile.encoding=UTF-8`；启动日志可能含 Nacos 密码等敏感配置，禁止整段复制到报告/证据。
- 断言注意：数值/默认值字段严格校验（文档要求 0 不得放过 `null`）；分页实际可能是 `PageVO{data,total}` 而非文档写的 `list`，文档与实现不一致需登记缺陷。
- 浏览器截图：Playwright MCP 只能写当前工作区允许路径（如 `.playwright-mcp/`），需复制到需求目录 `test/` 后引用；关键接口需核对业务 code/data，控制台错误先区分第三方 SDK/资源与业务错误。
- 前端若由独立子需求负责且不在本次发版范围/尚未上线，UI 缺口标「阻塞/待前端上线」并注明前端子需求 ID；收尾须写当天 `memory/` 并提交推送（只暂存当前需求目录，必要时 `git pull --rebase --autostash origin <baseBranch>`）。
- 复测/重跑：已有 `test-report.md` 时若用户明确要求「再跑一下/复测/重跑」，即使缺陷为待确认/未修复也按 `test-cases.md` 复测并在回归记录插入新一轮（首测=第 1 轮，后续=第 2、3…轮倒序），同步更新测试概览为最新轮次；历史报告缺少 `test-cases.md` 时先按原 TC 编号补建（不重新编号）并补 README 文档索引；同一用例的「主断言失败 + 数据缺失未验证」在验收点覆盖中拆开标注。
- 缺陷回归沉淀：每个采纳缺陷必须关联/新增永久回归用例 `TC-xxx`（`test-cases.md` 与 `cases.json` 同步）；禁止为让测试通过放宽/删除原断言，预期变更需用户确认。
- UI 定位优先 role/name → label/placeholder → 稳定文案 → testid → 稳定短 CSS；`browser_evaluate` 点击仅作兜底，禁用固定 sleep 代替状态等待；截图/trace/storageState 含 Cookie 不提交文档仓库。
- 证据核验：每批测试记录 `runId`，证据按 `test/<runId>/`（或带轮次后缀）存放且不覆盖历史轮；提交报告前运行 `scripts/check-evidence.mjs --report <test-report.md> --expect-run-id <runId>`（校验引用存在/非空/格式/不同文件哈希不同/含 runId），并按 `references/guide/evidence-review.md` 抽查 P0 证据、正反向断言与关键项复核；UI 浏览器证据可按 `references/templates/ui-evidence.template.json` 落 `ui-evidence.json`，关键接口必须核对业务 code/data（不能只看 HTTP 200）；截图不得与关闭弹窗/收起下拉/切换页面并行，先确认状态稳定再单独截图；失败按 `failureType` 分类，禁止重试到绿，flake 需注明。
- 技能改动后按 `evals/README.md` / `evals/evals.json` 做触发与行为评测回归（先用 `scripts/validate-skill.mjs` 静态校验 frontmatter/内部引用/JSON/脚本语法/行数；干净会话执行并记录 `evals/results.template.json` 基线对比；安全类失败不可合并）。
- 写操作门禁与清理：接口用例声明 `write:true` 时 runner 必须收到 `--allow-write`（或 `REQSOP_ALLOW_WRITE=1`）才执行；用 `{{runId}}`/`extract` 生成唯一数据，在顶层 `setup` 前置造数、`cleanup` 恢复（失败也执行）；setup 失败主用例标阻塞不执行，清理失败同样退出码 1；`--junit <file>` 输出 CI 报告。写数据项必须记录造数前基线/造数后校验/清理后校验，禁止写 SQL。
- 完整性门禁：执行前与提交报告前运行 `scripts/check-testcases.mjs --file <test-cases.md>`，校验必备章节、AC↔TC 双向覆盖、改动接口清单每个接口均关联 TC、预期精确非占位（禁模糊词）、UI 用例入口与点击目标、写用例恢复登记、写数据基线/造数后校验/清理后校验、六维度覆盖自检、用户确认记录；有 ERROR 不得执行或提交。本地接口自测时改动的任意接口（新增/修改/删除/被公共逻辑波及）都必须测试，不得以文档未写为由跳过。
- 缺陷红→绿与止损：采纳缺陷必须有「修复前 FAIL → 修复后 PASS」证据，修前无法复现标待确认；同一缺陷修复超过 3 轮仍失败停止交人；flaky 用例按 `references/templates/flaky-ledger.template.json` 登记 owner/到期/quarantine。
- 分层与 CI：Tier0 smoke（`--priority P0 --tag smoke`）、Tier1 core（`P0,P1` + 缺陷回归）、Tier2 夜间扩展；UI 若环境有 Playwright 优先执行固化 spec，无则 MCP 执行并注明未固化；详见 `references/env/ci-integration.md`。
- 敏感信息（密码/token/手机号等）强制脱敏，不写入报告、证据与脚本；配置模板中登录凭据只放占位符，真实值仅本地配置。

### rpx:commit 智能提交

**作用**：智能 Git 提交。根据当前分支在需求文档仓库中搜索匹配需求（读 README 的 TAPD 需求 ID 与需求名称），提交前先校验当前项目分支是否为需求文档 README 上线清单中记录的功能分支（不一致时询问是否切换），生成规范 commit message 后提交（不 push）。提交后沉淀 memory/ 需求记忆。

**使用示例**：

```text
rpx:commit                        # 或直接说「提交代码，完成xx」
rpx:commit #1205723，修复了空指针异常
feat 提交，增加了用户登录功能
```

**内部步骤**：

1. 获取当前分支名（`git branch --show-current`）。
2. 匹配需求信息（优先级：用户指定 → 需求文档仓库按分支名/需求名片段搜索 → 历史提交推断 → 分支名推断）。
3. **功能分支校验（提交前强制执行）**：有 README 匹配时比对当前分支与「发版项目」表分支列，不一致则询问（切换 / 仍提交当前分支 / 取消）。
4. 确定 commit type（优先 config `commit.types`，否则看 `git diff` 内容判断）。
5. 生成 commit message 并提交（`git status` 检查全部变更，`git add` 后 `git commit`，不 push）。

**注意事项**：

- **铁律**：提交任何业务代码前必须先确认当前分支是功能分支，不在功能分支时停下来确认。
- commit message 格式：`<type>: <需求名称> #<需求ID>-<描述>`（无匹配时省略需求名称与 ID）。
- 建分支必须带 `--no-track`，创建后校验 upstream，禁止裸 `git push`（须显式写 refspec）。
- review.md 有未清零阻断项时提醒建议先复查，不阻塞提交。
- **分支-需求对应不维护独立映射表**：需求文档仓库中各需求目录的 README.md 是唯一事实来源——`rpx:design` 生成时在「需求简介」开头标注 TAPD 需求 ID、「发版项目」表记录功能分支名；`rpx:commit` 提交时直接按当前分支名搜索仓库即可匹配，无需任何手动登记。

### rpx:merge 多项目分支合并

**作用**：提测/发版阶段的分支合并关卡，把需求各发版项目的功能分支合并到指定的目标分支（dev/test/pre/master 等环境分支），支持整体默认目标分支与逐项目覆盖（`项目->分支`）、显式指定推送（「推送」/`push`/`&& push` 等同义表述均可识别）。五段流程：前置检查清单 → 合并（按分支分级定冲突策略）→ 编译验证 → 后置检查清单 → 全部通过才推送，全程禁止 force push。合并过程记录到需求目录 `merge.md`（跨会话续并的唯一事实），冲突留审计说明供人工复核。

**使用示例**：

```text
rpx:merge dev                       # 所有项目 → dev
rpx:merge dev 推送                  # 全部检查通过的项目推送
rpx:merge 项目A->test 项目B->dev    # 逐项目指定目标分支
rpx:merge test 项目A->dev 推送      # 混合：裸分支作默认值，个别项目用 -> 覆盖
rpx:merge test 只推送项目A          # 过滤：仅处理指定项目
```

**内部步骤**：

1. 定位需求与读取事实（README 发版项目表 + `merge.md` 续并范围）。
2. 合并前校验（逐项目）：工作区干净、无未推送提交、当前分支正确、记录目标分支合并前 commit 作为回滚锚点、执行 preMerge 清单。
3. 执行合并（`git merge --no-ff origin/<功能分支>`，多项目可并行）：冲突按分级处理——测试分支允许 AI 处理「简单冲突」并留审计说明（状态「待确认」不推送），线上分支及复杂冲突一律挂起待人。
4. 编译验证（`merge.custom.build`）+ 后置检查清单（未过视同合并失败）。
5. 显式指定推送（「推送」/`push`/`&& push` 等同义表述均可识别）时对五段全过的项目推送；结果汇总进 `merge.md`（首次合并时在 README「文档索引 → 生成文档」追加 `- 合并记录：[merge.md](merge.md)` 索引行）。

**注意事项**：

- 目标分支解析优先级：调用参数 > 交互询问；每轮合并闭环后回填 README「已合并分支」列（仅作速览，进度以 `merge.md` 为准）。
- 全程禁止 force push；AI 处理过的冲突状态恒为「待确认」，人工复核前不推送。
- 挂起项人工处理后再跑 `rpx:merge <分支>` 即从 `merge.md` 断点续并；`rpx:recover` 不读取 `merge.md`。

### 分支合并配置与说明

`rpx:merge` 依赖两类配置：**分支分级**（决定冲突策略）与 **merge 定制**（前置/后置检查清单 + 编译命令）。

**分支分级（`branch.classification`）**：

```yaml
branch:
  classification:
    test: [dev, test, "dev-*", "test-*"]                       # 测试分支
    prod: [pre, master, "pre-*", "master-*", "*-pre", "*-master"]  # 线上分支
```

- `test` 与 `prod` 两组通配模式清单，两者并集即环境分支清单（功能分支不得使用）。
- 元素支持通配符 `*`（仅整串匹配，如 `pre-*` 命中 `pre-abc`）；可混写精确名与通配符。
- 目标分支命中 `test` → 测试分支（允许 AI 处理简单冲突）；命中 `prod` → 线上分支（冲突一律挂起待人）；**两组都不命中 → 按线上分支保守处理并标注「未分级」**。

**merge 定制（`merge.custom`，逐字段两级解析）**：键 = 相对 `workspace.root` 的项目路径前缀（最长前缀优先），值 = 结构体 `{preMerge, postMerge, build}`：

```yaml
merge:
  custom:
    mall-service:                               # 匹配 workspace.root 下 mall-service 前缀的项目
      preMerge: https://git.example.com/xxx/merge-pre-check.md
      postMerge: https://git.example.com/xxx/merge-post-check.md
      build: mvn compile -q
    mall-admin-web:
      build: npm ci && npm run build
```

- `preMerge` / `postMerge`：合并前置/后置检查清单（markdown playbook），支持本地路径（相对/绝对）与 http(s) 地址；**前置未过跳过合并、后置未过视同合并失败**，均不推送。
- `build`：编译验证命令，在项目根目录执行；多命令用 `&&` 串接（不配置数组）。
- **逐字段两级解析**：项目级 `<项目>/reqsop/config.yaml` 的 `merge:` 段优先，未配置字段回退工作区级 `merge.custom`，两级都无则跳过该环节（合并报告写「未配置」）。

> 通用 skill 不含任何组定制逻辑；定制流程（如公共组件版本核对、各项目编译命令）一律经上述两级 merge 配置声明。

### rpx:qa-submit 提测

**作用**：开发自测通过并合并到测试分支后的提测环节，生成 17 行两列提测表格（需求方 / 需求名称 / 提测日期 / 提测分支 / 是否自测通过 / 接口文档地址 / 特殊hosts配置 / 数据库改动 / 新增crontab / nginx配置变动 / 实现功能 / nacos配置 / 备注 / 人员 / 制品 / 需求文档 / 测试地址），在对话里打印 Markdown 表格，并按 `reqsop-config` 的 `qa` 段配置把表格写入阿里邮箱**草稿箱**；只有 `/rpx:qa-submit:send` 或用户明确要求直接发送时才真发（发送前任何字段不确定必须先问）。支持从当前会话或需求文档目录自动定位 TAPD 需求、读取需求与子需求推导需求方与人员，不推剪贴板、不落 HTML 备份文件、不改 TAPD/代码。

**使用示例**：

```text
rpx:qa-submit                                       # 自动定位当前需求，生成 17 行表格并写入邮箱草稿箱
rpx:qa-submit 人员：门店商品 益强 / 下单 辅刚         # 覆盖人员
rpx:qa-submit 制品：https://...                      # 补充制品链接（原样保留；不补充为空）
rpx:qa-submit 测试地址：https://...                  # 补充测试地址（默认空）
/rpx:qa-submit:send                                 # 生成并直接发送（有不确定项会先停下来确认）
```

**内部步骤**：

1. 定位需求（会话最近 TAPD 需求 > 需求文档目录按分支/需求名匹配 > 按需求名搜索），读取 TAPD 需求与子需求。
2. 按固定规则填写 17 行：需求方取 `creator`；需求名称半角括号转全角；提测日期取当天 `YYYY.MM.DD`；提测分支固定 `test`；默认项（hosts/crontab/nginx/nacos=无，实现功能=全部）取 `qa.defaults` 或用户指定；数据库改动永远默认为空（不自动从需求文档/DDL 推导，仅用户明确指定才填）；人员从子需求 `developer`/`owner` 按 `<模块名> <人名>` 推导；制品仅用户补充（原样保留，不补充为空）；测试地址默认空（仅用户补充）；需求文档行为 `【需求名称】` + TAPD 链接。
3. 渲染 `references/qa-submit-template.html` 的表格，对话打印 Markdown 表格，邮件主题按 `qa.subjectTemplate`（默认 `{需求名称}提测`）。
4. 表格 HTML 写到临时目录并调用 `scripts/mail.py --config <reqsop-config.yaml>`：默认 IMAP 写草稿，`--send` 走 SMTP 发送；用完删除临时文件。
5. 回复邮件标题、17 行表格、草稿/发送结果与待确认项。

**注意事项**：

- 邮箱凭据、收件人/抄送与默认字段统一读 `reqsop-config.yaml` 的 `qa` 段；凭据禁止入库/回显，项目级配置含凭据须加入 `.gitignore`。
- 草稿/发送依赖 Python 3.9+（脚本只用标准库，无需安装依赖）与已开启 IMAP/SMTP 的阿里邮箱授权码；未配置凭据时只输出对话 Markdown 表格。
- 默认只写草稿，发送必须显式触发；发送模式有不确定项先问、确认前不发；草稿模式允许带 `待补充`。
- 提测分支固定 `test`；数据库改动永远默认为空（仅用户明确指定才填，不从需求文档/DDL 自动推导）；制品与测试地址默认空（仅用户补充时填写），绝不编造链接。
- 不修改 TAPD、代码与需求文档；多个需求分别生成表格与邮件。

### rpx:diagnose 缺陷诊断与定案

**作用**：需求开发流程第六步，提测后的缺陷关卡。基于 TAPD 拉取需求关联的待解决/重新打开 Bug（支持需求链接、单个 Bug 链接或按需求 README 的 TAPD ID 拉取），以 reqsop 文档（design.md / tasks.md / 变更文件清单）为修复边界基准三分类——✅ 范围内待修复 / ⚠️ 需业务确认 / ❌ 范围外，按三分类批量定案后回写 bug.md 与 tasks（插入【Bug修复】任务）再走 `rpx:apply` 执行修复；修复完成后再次运行时先同步 TAPD（评论 + 流转已解决，处理人由 TAPD 工作流规则决定，绝不改处理人）、核对已复现、增量拉取新报 Bug，支持多轮循环。范围外 Bug 只评论建议不修复不流转。

**使用示例**：

```text
rpx:diagnose                                      # 按当前分支匹配需求，读 README 的 TAPD ID 拉取
rpx:diagnose https://www.tapd.cn/.../story/...     # 按需求拉取全部关联 Bug
rpx:diagnose https://www.tapd.cn/.../bug/...       # 单个 Bug 链接，反查需求目录
rpx:diagnose                                      # 修复完成后：自动同步 TAPD + 增量诊断新报 bug
```

**内部步骤**：

1. 定位需求与模式（首轮：全量拉取、分类、定案；续轮：先同步 TAPD 再增量拉取）。
2. 收集边界基准：design.md「用户补充」→ 详细设计 → tasks 勾选范围 → 变更文件清单（`git diff --name-only <源分支>...HEAD`）→ 规范文档 → memory/ → review.md。
3. TAPD 同步（续轮第一件事）：对「已修复 + 待同步」条目添加修复评论 + 流转「已解决」。
4. 获取 Bug 列表（首轮全量、续轮增量 + 核对已复现）。
5. 三分类判定（写明依据）：✅ 范围内待修复 / ⚠️ 需业务确认 / ❌ 范围外。根因先做数据取证（部署/MySQL/Redis/日志）还原时间线；排查要查日志，先查 OperateLog MCP，查不到再用 ywes MCP 查服务日志关键信息。
6. 生成/更新 `bug.md` 后先 commit + push（定案前推送，确认时可从文档查看详细分析），再拉起弹窗批量定案（你确认）并二次推送；✅ 项回写 tasks【Bug修复】任务，走 `rpx:apply` 修复。

**注意事项**：

- 诊断不改业务代码；修复一律走「定案回写 → rpx:apply」。
- **TAPD 字段纪律**：只添加评论与流转状态，**绝不修改处理人（current_owner）及其他字段**。
- `bug.md` 是诊断进度的唯一事实，跨会话续诊断以文件为准；已忽略 Bug 跨轮粘性。
- **日志排查顺序**：先用 OperateLog MCP 查操作日志，查不到再用 ywes MCP 查服务日志关键信息；两者均未查到时如实记录检索条件与时间窗。
- `tapd.enabled=false` 时本 skill 无法工作。

### rpx:recover 恢复上下文

**作用**：跨会话恢复入口。新会话说「恢复 XX 需求上下文」，按「摘要优先 + 按需切片」恢复该需求状态——优先用 `reqsop digest` 获取 `state.md` 交接卡、design.md「用户补充」+ 涉及项目清单、tasks 进度、review/test-report/bug 概览、memory 最近 2 个文件；用户接下来的意图涉及某支线时再用 `reqsop section` 切片读取对应小节（不整文件通读 design/apidoc/review/test-report）。继续开发/需求变更/修 bug/复查与缺陷支线都不会丢失原有设计与文档联动关系。会话内上下文丢失时重新触发对应的 rpx 命令即可按需补载（各 skill 自带断点续做/续审/续轮机制）。

**使用示例**：

```text
rpx:recover 抽奖功能
rpx:recover 202609/yourname/会员积分商城
```

**内部步骤**：

1. 定位需求目录（完整目录直接使用；只给需求名则按新/旧两种目录结构检索）。
2. 分层加载：优先 `reqsop digest <需求目录>`（不可用时手动按同范围精简读取）——`state.md` 交接卡、README 要点、design「用户补充」+ 涉及项目清单、tasks 主索引与未完成任务、review/test-report/bug 概览与状态、memory 最近 2 个文件；**不读取 merge.md、不整文件通读大文档**。
3. 按用户意图切片补载：涉及某支线时用 `reqsop section <文件> <标题关键词>` 只读相关小节；输出结构化恢复摘要（需求背景、涉及项目、设计方案要点、任务进度、上线清单要点、对接约定要点、跨会话记忆要点），摘要控制在约 40 行内。
4. 按你的意图给出后续指引（继续开发 → apply；复查 → review；需求变更 → design 更新模式；修 bug → diagnose；合并 → merge）。

**注意事项**：

- 只读加载 + 恢复上下文，不修改业务代码；文档同步更新发生在你确认变更方向之后。
- 必须先读 design.md「用户补充」章节，内容视为最高优先级约束。
- tasks 勾选状态是唯一进度事实，不凭记忆或 git log 推断。
- 不读取 `merge.md`（合并进度由 `rpx:merge` 自行续并）。

### 编码规范文档说明

**默认不配置任何规范——不读规范直接编码。** 由用户自行指定后，指定了的规范必读；业务文档可选。两级解析（优先级从高到低）：

1. **项目级**（优先）：项目根目录 `reqsop/config.yaml`：

   ```yaml
   specification: docs/specification.md   # 编码规范（相对项目根），配置则必读
   business: docs/business.md             # 业务文档（可选），按需阅读
   ```

2. **工作区通用级**：config `spec.common`（YAML 映射，每条「键 = 相对 `workspace.root` 的项目路径前缀，值 = 规范文档路径」），按项目路径前缀匹配（最长前缀优先）。例如：

   ```yaml
   spec:
     common:
       ./: https://git.example.com/xxx/common-specification.md   # 兜底：工作区所有项目
       mall-service: https://git.example.com/xxx/specification.md   # 覆盖 mall-service 前缀的项目
   ```

   - 特殊键 `./` 还原为绝对路径后即 `workspace.root` 本身，兜底命中其下所有项目，可作全工作区默认规范；最长前缀优先，更具体的键仍优先于 `./`。
   - 规范文档路径支持本地文件路径（相对工作区根/绝对路径）与 http(s) 网络地址（网络地址时由 AI 抓取阅读，不落盘）。

两级均未命中时不读规范，仅提示用户该项目未配置规范。设计/编码/复查各阶段解析规则一致（项目级 → 工作区级，命中即停）。

### 需求记忆机制

跨会话上下文的核心，受 config `docRepo.autoMemory` 控制（默认 `true`，未配置即视为开启；置 `false` 后各 skill 既不写入也不读取）。

- **写入**：`rpx:design` / `rpx:apply` / `rpx:review` / `rpx:selftest` / `rpx:commit` 收尾时，把会影响未来决策的信息追加到当日自己的记忆文件 `memory/YYYY-MM-DD-<作者>.md`（作者 = config `branch.author`，只写自己的文件），并自动 commit + push 到需求文档仓库。
- **读取**：优先读最近 2 个 `memory/*.md`（按日期倒序，含其他协作者的记忆；更早记忆按需补读），优先级与 design.md「用户补充」同级。
- **保存判断（宁缺毋滥）**：逐条做「未来决策测试」——未来新会话做决策时，没有这条会导致决策变差或重复踩坑吗？答不上「是」就不写。
- **值得写**：用户明确纠正/约束、设计决策的理由、会复发的坑与规避方式、文档未覆盖的遗留问题与待办、特殊环境约定。
- **不写**：任务执行流水账、一次性笔误、正常操作结果、与文档已记录内容重复的信息、与本需求无关的对话。

### 任务执行约定

- `tasks/` 组子文件中已完成的任务（`- [x]`）不会重做；插入新任务用点号扩展序号（如 `2.1.1.1`），不打乱既有序号。
- 任务清单只含 AI 可独立完成的编码工作（不含联调/自测类任务）；组内任务全部完成后组状态立即回写「已完成」。
- 编码中发现设计问题会先停下来同步设计文档再继续。
- 复查支线循环：「采纳 → 定稿回写 → rpx:apply 修复 → rpx:review 增量复审」，🔴 阻断清零后才提交。
- 自测支线循环：「生成用例 → 接口/UI 执行 → 定案 → 回写 tasks → rpx:apply 修复 → rpx:selftest 回归」，🔴 阻断清零后才提交；涉及写操作前先确认，测试后清理/恢复数据。
- 缺陷支线循环：「拉取 → 三分类定案 → 回写 tasks → rpx:apply 修复 → rpx:diagnose 同步 TAPD 与增量续诊」，✅ 待修复清零即闭环，全程不修改 TAPD 处理人。

### 文档排版基线

所有需求文档（README / design.md / tasks / apidoc / review.md / test-report.md / bug.md / merge.md）统一遵循以下规则（各模板注释与此处同义）。**更新文档时必须保留既有排版（`<br>` 分行、加粗、分段），新增内容遵循同一规则**：

1. **正文分段**：不同逻辑的内容各自成段，段间空行；禁止把背景、改动点、结论挤在同一行成一大段。
2. **表格长单元格分行**：定案依据、问题分析、修复方案、建议方向、描述、处理说明等大段内容，单元格内不同逻辑行用 `<br>` 分隔（每条依据/成因/步骤/建议单独一行），禁止整段挤在一行导致阅读困难。
3. **分点引导语加粗**：单元格内行首「`<短语>：`」形式的引导语一律加粗（如 **方案一：**、**步骤 1：**、**若维持现状：**、**产品建议：**、**① 维持现状：**），便于扫读。
4. **轮次记录倒序**：review.md / bug.md / merge.md 的轮次（复审/诊断/合并）记录统一倒序排列——最新一轮紧跟章节标题，先读最新进展。
5. **bullet 一事一条**：列表条目一个 bullet 只讲一件事，超过两点拆成多个 bullet，禁止行内分号连排。
6. **长标识符用行内代码**：分支名、文件路径、类名、Topic、JobHandler、配置项等在表格或正文中统一用反引号包裹。
7. **敏感信息脱敏（强制）**：生成/更新任何需求文档时，内容涉及秘钥、密码、token、手机号、身份证号、邮箱、内网 IP、账号等敏感信息必须**先脱敏再写入**——秘钥/密码类只写引用方式（如 `从 Nacos 配置读取 <dataId> 的 <key>`）不写明文；手机号/身份证号等打码（如 `138****5678`）；示例值用明显的假数据。文档仓库会推送远端，明文敏感信息一旦入库即泄露。
