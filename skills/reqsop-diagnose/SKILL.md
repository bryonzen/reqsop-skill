---
name: reqsop-diagnose
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:recover / rpx:review / rpx:commit / rpx:diagnose 等写法时即匹配对应 skill）。需求开发流程第六步——提测后缺陷诊断与定案：基于 TAPD 拉取需求关联的待解决/重新打开 Bug（支持需求链接、单个 Bug 链接或不带链接按需求 README 的 TAPD ID 拉取），以 reqsop 文档（design.md / tasks.md / 变更文件清单）为修复边界基准，把 Bug 三分类（✅范围内待修复 / ⚠️需业务确认 / ❌范围外），定案前先推送 bug.md（确认弹窗只写简短描述，详细分析引导用户查看文档）、按三分类批量定案后回写 bug.md 与 tasks（插入【Bug修复】任务）再走 reqsop-apply 执行修复编码；根因判定须先做数据取证（部署/MySQL/Redis/日志）还原时间线，排查要查日志：先用 OperateLog MCP 查操作日志，OperateLog 查不到再用 ywes MCP 查服务日志关键信息，禁止仅凭截图推断；修复完成后再次运行时先同步 TAPD（已修复 Bug 评论+流转已解决，处理人由 TAPD 工作流规则决定，不改动）、再增量拉取新报 Bug，支持多轮循环；范围外 Bug 只评论建议不修复不流转。本 skill 不修改业务代码。当用户说 rpx:diagnose、诊断 bug、分析 bug、TAPD bug 定案、修复需求下的 bug、拉取 bug 清单等时使用此 skill。
allowed-tools: Read,Write,Edit,Bash,Glob,Grep,Agent,AskUserQuestion,ToolSearch,DeferExecuteTool
---

# reqsop-diagnose（缺陷诊断与定案）

reqsop 套件的缺陷关卡：**提测之后**执行。主线流程：探索 → 设计 → 编码 → 复查 → 提交 → **诊断**；测试报 bug 后进入缺陷支线循环——拉取 → 三分类 → 定案 → 回写（bug.md + tasks）→ 修复编码（reqsop-apply）→ TAPD 同步 → 增量诊断，直到范围内待修复清零。

**定位与边界（先读）**：

- **诊断不改代码**：只读需求文档、规范文档、业务代码与 TAPD，产出/更新 bug.md 诊断定案文件并回写 tasks；**修复属于编码行为，必须走「定案回写 → reqsop-apply」通道**（自动获得分支铁律、规范重读、勾选推送、编译校验全套保障），本 skill 不直接改业务代码。
- **修复边界来自 reqsop 文档**（与 tapd 全自动修 bug 的本质区别）：design.md 详细设计 + tasks.md 勾选范围 + 变更文件清单共同构成「边界基准」——Bug 落在本次需求的实现范围内才修复，范围外的一律不动手。
- **bug.md 是诊断进度的唯一事实**：Bug 分类、状态、TAPD 同步状态全部以 bug.md 文件为准（不凭会话记忆），这也是跨会话多轮诊断的基础。
- **TAPD 字段纪律（铁律）**：本 skill 对 TAPD 只做两类写操作——**添加评论**与**流转状态**；**绝不修改处理人（current_owner）**，流转后的处理人由 TAPD 项目自身的工单流转规则决定；也不修改其他任何字段。
- **先取证再定论（铁律）**：截图与描述只是线索，根因必须用目标环境的真实数据（部署记录、MySQL、Redis、操作日志、服务日志）与代码分支逐条验证；排查要查日志——先用 OperateLog MCP，OperateLog 查不到再用 ywes MCP 查服务日志关键信息；未经验证的推断只能标「假设（待验证）」并写出验证方式，不得写成结论；推断被数据推翻时必须更正结论并说明依据。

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
- 本 skill 使用的 config 项：文档仓库路径/远程/主分支（`docRepo`）、工作区根目录（`workspace.root`）、author（`branch.author`）、编码规范配置（`spec.common`）、TAPD 开关（`tapd.enabled`）、需求记忆开关（`docRepo.autoMemory`）。
- `tapd.enabled=false` 时**本 skill 无法工作**（拉取与回写 Bug 均依赖 TAPD MCP），提示用户在 config 开启后再运行。
- TAPD 工具经 ToolSearch + DeferExecuteTool 加载使用（`get_stories_or_tasks`、`get_related_bugs`、`get_bug`、`create_comments`、`update_bug`、`get_entity_relations`、`get_entity_attachments`、`get_image`、`get_workflows_status_map`、`get_workflows_all_transitions`、`get_workitem_types`、`get_entity_custom_fields` 等）。开始前确认 TAPD 连接器已连接（未连接时提示用户在连接器管理页面连接 tapd 并 Trust）。

## 上下文与读取纪律（省上下文，强制）

- **禁止整文件通读大文档**（design.md / review.md / test-report.md 可能上百 KB）：先 `reqsop digest <需求目录>`（`reqsop` 未全局安装时用公共目录副本等价调用：Windows PowerShell `node "$env:USERPROFILE\.reqsop\bin\reqsop.js"`，Git Bash/macOS `node "$HOME/.reqsop/bin/reqsop.js"`） 看摘要与章节目录，再按 `reqsop section <文件> "<标题关键词>"` 或 Grep 标题定位 + Read(offset/limit) 只读与当前 Bug 相关的模块小节/条目；CLI 不可用时用 `sed -n` / PowerShell 切片。
- 本 skill 的读取范围：design.md「用户补充」+ 关键设计决策/涉及项目清单 + 与 Bug 相关的模块小节（不逐个通读全部详细设计）；tasks 主索引 + 未完成任务/相关组子文件（不整篇读全部子文件）；review.md 概览+状态（仅在与 Bug 同源时读对应 R-xx 条目）；变更文件清单以 git diff 为准。
- 同一文件已读片段复用，不重复 Read；不把长文档原文回贴到对话，汇报只给分类结论与 bug.md 条目指针。
- 需求记忆读取：`docRepo.autoMemory` 为 false 时跳过；优先读最近 2 个 `memory/*.md`，更早记忆按需再读。
- 收尾必须更新需求目录 `state.md` 交接卡（结构见下），随 bug.md 一并 commit + push。

## state.md 交接卡（收尾必须维护）

`state.md` 是供 `rpx:recover` 快速恢复的轻量快照（≤80 行，**覆盖更新**，不追加历史），每次 diagnose 收尾时更新并随 bug.md 一并 commit + push，固定结构：

```markdown
# 交接卡：<需求名>
> 自动维护（供 rpx:recover / 各 rpx 命令快速恢复）；最后更新：YYYY-MM-DD（rpx:diagnose 第 N 轮）

## 当前阶段
- 阶段：缺陷诊断（第 N 轮：首轮/续轮）
- 代码状态：<项目 分支@最新提交；工作区是否干净>
## 任务进度
- 组 N <模块>：<已完成/进行中>（已完成 X/Y）
## 未关闭项
- 复查：<R-xxx 采纳待修复 / 无>
- 测试：<T-xxx 待修复 / 无>
- 缺陷：<D-xxx 待修复 / 待同步 / 需确认 / 无>
## 关键约定/决策（≤10 条：分类口径、忽略理由、TAPD 同步状态）
- ...
## 文档指针
- bug.md 概览与第 N 轮记录、相关 design.md 小节（L行号）
## 下一步
- <如 rpx:apply 执行【Bug修复】D-xxx / rpx:diagnose 同步 TAPD>
```

## 输入与前置条件

- **需求文档仓库**：本地路径取 config `docRepo.localPath`，需求目录 `yyyyMM/{author}/<需求名>/`（author 取 config `branch.author`），必须存在 design.md 和 tasks.md。路径不存在时提示用户按 config 远程地址 clone。
- **输入方式（三选一，AI 自动识别）**：

  | 输入 | 示例 | 行为 |
  |------|------|------|
  | TAPD 需求链接 | `https://www.tapd.cn/.../story/...` | 按需求拉取全部关联 Bug（URL 解析规则见 `references/tapd-bug-api.md`） |
  | TAPD 单个 Bug 链接 | `https://www.tapd.cn/.../bug/...` | 处理单个 Bug：经 `get_entity_relations` 反查关联需求 → 到文档仓库按 README 的 TAPD 需求 ID 匹配需求目录 |
  | 无链接 | `rpx:diagnose` / 「诊断XX需求的 bug」 | 从用户输入、当前分支（分支名匹配需求 README 发版项目表）定位需求目录，读 README 简介的 TAPD 需求 ID 拉取关联 Bug |

- **无需求上下文的兜底（用户拍板，不擅自决定）**：单个 Bug 链接反查不到 reqsop 需求目录（如历史需求、其他需求的 Bug）时，用 AskUserQuestion 让用户选择：① 仍进行诊断但仅输出分析评论（不修复不流转）；② 用户手动指定需求目录（按该需求边界诊断）；③ 跳过该 Bug。按用户选择执行。
- **编码规范（用户指定则必读）**：解析规则与 reqsop-apply 完全一致（项目级 `<项目>/reqsop/config.yaml` 的 `specification` → 工作区通用级 config `spec.common` 前缀匹配，命中即停；支持本地路径与 http(s) 网络地址）。判定与修复方案设计涉及代码时按需阅读。

## 工作流程

### Step 1: 定位需求与模式

- 定位需求目录（按上方输入方式）；开始前 `git pull --rebase origin <config.docRepo.baseBranch>` 同步文档仓库。
- **确定诊断模式**（进入需求目录后第一件事）：
  - **首轮模式**：无 bug.md → 按 Step 2~6 全量拉取、分类、定案；
  - **续轮模式**：已有 bug.md（可能由其他会话生成）→ 先读概览、各 Bug 分类与状态、「TAPD 同步」字段、「用户补充」章节与历轮记录摘要（**不整篇通读明细**，具体条目按 D-xx 用 `reqsop section bug.md "D-xxx"` 切片读取），然后按 Step 3 同步 TAPD → Step 4 增量拉取，**已定案的 Bug 不重新分析**。
- 读取 README.md「上线清单 → 发版项目」表，拿到各项目的**功能分支与源分支**（变更文件清单与分支铁律的依据）。

### Step 2: 收集边界基准（首轮必做，续轮按需补充）

按优先级依次读取，形成「本次需求实现了什么、改了哪些文件」的边界判断依据：

1. **design.md 的「用户补充」章节**——最高优先级需求约束，不得违背。
2. **design.md 关键设计决策/涉及项目清单骨架** + 与 Bug 相关的「详细设计」模块小节（Bug 可能落在任意模块时，按需用 `reqsop section` 逐模块切片，**不整篇通读 design.md**）。
3. **tasks.md 主索引 + 相关组子文件的勾选状态**（未完成任务清单用 `reqsop digest` 一次拿到）——勾选范围即实现范围。
4. **变更文件清单**（边界判断的硬依据）：对每个涉及项目执行 `git diff --name-only <源分支>...HEAD`（源分支取 README「源分支」列；缺失时改用环境分支），得到本需求的变更文件集合。**Bug 归属判定优先对照此清单**：问题代码在变更文件内 → 大概率范围内；不在 → 需进一步确认是否旧逻辑问题。
5. **当前项目的规范文档**（解析出则按需阅读）与业务文档（可选）。
6. **memory/ 跨会话记忆**（config `docRepo.autoMemory` 为 false 时跳过；优先读最近 2 个文件）：历史踩坑与用户约束。
7. **review.md**（存在时）：仅当 Bug 与某问题（R-xx）疑似同源时，用 `reqsop section review.md "R-xxx"` 读取对应条目并记录关联，修复后双向联动状态。

### Step 3: TAPD 同步（续轮模式的第一件事，首轮跳过）

扫描 bug.md 中「状态 = 已修复」且「TAPD 同步 = 待同步」的条目，逐个执行回写（这两类写操作是本 skill 对 TAPD 的**全部**修复类动作）：

1. **添加修复评论**（TAPD 评论按富文本渲染，段落间用 `<br><br>`、段内逐条用 `<br>` 分隔，禁止整段一行）：
   ```
   【已修复】<br>问题分析：<bug.md 中的分析，多环节逐行><br><br>修复方案：<bug.md 中的方案，多步骤逐行><br><br>修改文件：<apply 回写的变更文件清单><br><br>请验证修复效果。
   ```
2. **流转状态为「已解决」**：调用 `update_bug` 的状态流转（状态英文名先经 `get_workflows_status_map` 确认，流转失败按 `get_workflows_all_transitions` 找可达路径，仍失败则在评论中注明并保持原状态）。**不调用 update_bug 修改 current_owner 或其他任何字段**——流转后的处理人由 TAPD 工作流规则自动决定。
3. 回写 bug.md：该条目「TAPD 同步」改为「已同步」。

全部同步完成后立即 commit + push 文档仓库。

### Step 4: 获取 Bug 列表

- **首轮**：拉取需求（主需求 + 全部子需求）关联的全部 Bug，筛选「待解决」「重新打开」状态（状态英文标识先经 `get_workflows_status_map` 确认）。
- **续轮**：只拉增量——筛选 bug.md 中尚无记录的、状态为「待解决」「重新打开」的 Bug；同时核对 bug.md 中「已修复」条目在 TAPD 的最新状态，被测试重新打开的标记为「已复现」（状态改回「待修复」，TAPD 同步清为「待同步」记录新流转）。
- 每个 Bug 获取详情与附件截图（下载到 `/tmp/tapd_bug_{bug_id}/` 后用 Read 查看，截图常含报错信息与 UI 异常线索），具体 API 调用方式见 `references/tapd-bug-api.md`。

### Step 5: 三分类判定

**先做数据取证与时间线还原（根因判定强制）**：

- **部署/分支确认**（排除代码未生效）：对涉及项目 `git fetch origin <环境分支>` 检查环境分支是否包含功能分支 commit（`git merge-base --is-ancestor <feature HEAD> origin/<env>`）；devops MCP `list_builds` 核对环境最新构建时间/分支/commit，若构建早于问题时间点先按环境/部署问题处理。
- **MySQL（配置/流水/快照）**：MySQL MCP `list_servers` → `show_databases` 确认哪台 server 是目标环境库（同名/命名相近不一定对应，如测试积分库在 `tdMinisns`、其 `live` 库无积分表），再查：配置表（如 `integral_basic.extra_info` 的配置值与更新时间戳）、流水表（按代码分表规则定位，如 `userId % 256` 取 `integral_record_<suffix>`，看 `create_time`、`exchange_type`、消耗/退回记录）、快照表（如 `table_snapshot_record` 可还原历史配置值）。只允许 SELECT/SHOW/DESCRIBE/EXPLAIN，禁止写 SQL。
- **Redis（计数器/缓存）**：Redis MCP `list_servers` 确认业务 server（默认 `redis` 可能不是业务库，如积分在 `redis-big`），`get` 取值 + `ttl` + `execute TIME` 校准服务端时间；按代码中的 TTL 常量反推 key 创建时间（注意实现可能与设计不一致，如 `86400+300` 而非到次日 0 点+300）。只读命令，不写 Redis。
- **操作日志（日志排查第一优先，先查 OperateLog MCP）**：调用 OperateLog MCP `query_operate_log`（`zbId` 对应 `tenantid`、`env=test`/`dev`/`prod`、`startTime/endTime`、`operateContext` 用 message 前缀如「编辑积分单日使用上限」，可按 `operateUserId`/`module`/`actType`/`terminal` 收窄）还原配置变更/后台操作序列（旧值→新值、操作人、精确时间）；重试后仍查不到再降级调用 `POST /datalive/v1/admin/live/operateLog`（注意 token 绑定租户，跨租户查不到，token 不入库）。涉及配置变更、后台操作、用户操作的 Bug 一律先走这一步。
- **服务日志（OperateLog 查不到时再查 ywes MCP）**：操作日志未配置/查无结果，或问题不在操作日志覆盖范围（接口报错/异常堆栈、Feign 与 StarRocks 等下游调用失败、Kafka 消费、异步线程池、定时任务/Job、缓存异常等）时，用 ywes MCP 检索服务日志取关键信息：
  - **索引与字段**：先 `mcp__ywes__list_index_patterns` 确认可用索引（缺省 `codelog_json-*`），必要时 `mcp__ywes__get_fields` 确认字段名（常见 `@timestamp`、`level`、`logger`、`message`、`traceid` 及服务/应用标识字段）。
  - **检索方式**：`mcp__ywes__search` 用 `q`（Lucene query_string，如 `level:ERROR AND message:"投诉列表批量查询订单失败"`）或 `query`（原始 ES DSL）+ `filters` 组合检索；`sourceIncludes` 只取必要字段、`size` 合理控制（≤200）；**单个时间范围控制在 1 天内**（跨天按天拆查）。
  - **时间窗口与业务锚点**：按 Bug 发生时间点前后放宽数分钟到半小时取窗口；检索词要带业务锚点——traceid、接口路径/方法、日志关键字（优先用 README「上线观察项」或代码里的日志文案，如 `投诉列表批量查询订单失败`、`批量查询订单异常！`）、zbId、userId、订单号、异常类名等；禁止前导通配符查询（如 `*foo`）。
  - **留痕口径**：只把关键日志行（时间、level、traceid、logger、message 关键片段）写入 bug.md「排查证据」，敏感信息脱敏；OperateLog 与 ywes 均未查到时如实记录「操作日志与服务日志均未查到相关记录（含检索条件与时间窗）」，不得编造。
- **TAPD 截图/评论/附件**：作为线索与业务预期来源，不单独作为事实结论。
- **还原方法**：把「配置变更（操作日志/快照）+ 业务流水（DB）+ 缓存状态（Redis 值/TTL 反推）+ 代码判定分支（白名单/开关/分支）」放在同一时间轴逐笔推演；对比「业务口径（如 DB 当日消耗−退回）」与「实现口径（如 Redis 日净额）」差值定位到具体哪笔未计入/被误减；多假设并行（首次启用未回填、中途切换无上限、退回误减、缓存/部署、并发等）逐条用数据证伪/证实，不能证实的写入「未验证项」；区分主因与次生隐患，修复方案覆盖已证实的全部链路（如回填 + 退回仅返还已计入的消耗），并同步设计文档边界。
- **MCP 未安装/不可用时的降级（不得静默跳过、不得编造数据）**：
  1. **先探测再使用**：取证前用 ToolSearch 探测 `mcp__MySQL__*`、`mcp__Redis__*`、`mcp__OperateLog__*`、`mcp__ywes__*`（以及 devops 等）是否可用；未探测到/未连接时不要反复调用不存在的工具。
  2. **缺失时用 AskUserQuestion 让用户选**：① 安装/连接对应 MCP 后继续（推荐）；② 由用户提供只读访问方式（MySQL 只读连接串放环境变量、Redis 只读连接、操作日志接口临时 token 等，仅内存使用）；③ 跳过该项取证，按代码与已有证据输出并明确标注「未验证」。
  3. **受控替代手段（仅在用户明确提供/授权时）**：MySQL 可用只读客户端执行 SELECT/SHOW/DESCRIBE/EXPLAIN；Redis 可用只读命令 GET/TTL/TIME（禁止 SET/DEL 等写命令）；操作日志可走 `POST /datalive/v1/admin/live/operateLog`（需目标租户管理员 token，只存内存、不落盘、不写入 bug.md/评论）；服务日志用 ywes MCP 检索（不可用时经用户确认后走 Kibana 检索）。
  4. **仍无法取证的输出纪律**：bug.md「排查证据」写「未验证（缺少 XX MCP/权限）」，「问题分析」区分「已证实」与「假设（待验证）」；**不得仅凭假设判 ✅ 范围内待修复**，应归 ⚠️ 需业务确认或先与用户确认补证方案；定案弹窗提示该项需补证。
  5. **禁止**：编造查询结果、用 dev 数据冒充测试环境数据、把 token/连接串写入文档或命令历史、未经用户确认擅自安装 MCP 或改动用户环境。

对每个新 Bug，对照边界基准判定归属：

| 分类 | 判定条件 | 定案后动作 |
|------|---------|-----------|
| ✅ 范围内待修复 | 问题落在本次需求的变更文件/实现功能范围内，且修复方案确定（不需要业务决策、不涉及表结构变更/第三方服务行为变更） | 回写 tasks【Bug修复】任务，走 apply 修复 |
| ⚠️ 需业务确认 | 在范围内但预期行为不明确、需求逻辑存疑、需产品拍板 | 评论分析 + @需求创建者确认，不动 TAPD 状态 |
| ❌ 范围外 | 误报、旧逻辑既有问题（代码不在变更清单且与本次实现无关）、属于其他需求/其他端的问题 | 评论给出建议方向（前端建议 / 后端建议 / 产品建议），不修复、不流转、不改任何 TAPD 字段 |

**判定纪律**：每个判定必须写明依据（变更文件清单命中情况 / design.md 章节 / 代码事实 / 数据取证结果）；根因判定必须引用具体数据证据（表名与关键字段值/时间、Redis key 值与 TTL、操作日志原文时间、服务日志关键行与 traceid、部署构建等），不能仅凭截图或代码猜测直接判 ✅；涉及日志排查的 Bug 必须按「先 OperateLog MCP，查不到再 ywes MCP」的顺序取过证，或在排查证据中写明两者均未查到（附检索条件与时间窗）；描述模糊且无截图、无法定位代码的 Bug 归入 ⚠️ 而非硬猜；修复涉及设计级改动（改流程/改表结构/跨模块）的 ✅ Bug 注明「建议升级 rpx:design 更新模式」，不内联硬修。

### Step 6: 生成/更新 bug.md 与定案

- **首轮**：按 `references/bug-template.md` 生成 `<需求目录>/bug.md`，并在 README.md「文档索引 → 生成文档」追加一行 `- 缺陷诊断：[bug.md](bug.md)`。
- **续轮**：用 Edit 增量更新——新增 Bug 接续编号（D-00x）、更新状态、本轮记录**插入「三、诊断轮次记录」节最前（倒序，最新一轮紧跟节标题）**；**「用户补充」章节与已忽略 Bug 的理由必须完整保留**。
- **先推送再定案（顺序铁律）**：生成/更新 bug.md 后、**拉起定案确认弹窗之前**，立即 commit + push（无需用户确认）：
  ```bash
  cd <config.docRepo.localPath>
  git add <需求目录>/bug.md <需求目录>/README.md <需求目录>/state.md
  git commit -m "docs: <需求名>-缺陷诊断分析（第 N 轮）"
  git push origin <config.docRepo.baseBranch>
  ```
  push 失败先 `git pull --rebase origin <config.docRepo.baseBranch>` 再重试。这样做的目的：弹窗内对 Bug 的描述必然简短，用户确认时若没理解，可直接打开（远程或本地的）bug.md 对应条目查看完整描述、截图线索、判定依据与建议方案后再拍板。
- **三分类批量定案**（不逐条询问）：汇总汇报分类结果后，用 AskUserQuestion 分批确认——✅ 清单一次确认（可剔除个别）、❌ 清单一次确认（可改判）、⚠️ 清单逐条确认；弹窗内条目只写「Bug 标题 + 一句话判定依据」，并在弹窗描述中提示「详细分析见 bug.md 对应 D-00x 条目」；**用户也可直接手改 bug.md 后说「继续」**（手改结果视为最终决定，套件惯例）。
- 忽略某 Bug 必须留理由；已忽略的 Bug 跨轮粘性——后续诊断不得重新提出（除非用户主动翻案）。
- **定案后回写并再次 commit + push**：用户确认完成后，把定案结果（改判、剔除、忽略理由）写回 bug.md，再按上方同样命令二次 commit + push（commit message 用 `docs: <需求名>-缺陷诊断定案（第 N 轮）`），然后才进入 Step 7 回写 tasks。

### Step 7: 定案回写与执行指引

- **✅ 待修复项回写 tasks**：在对应组的 tasks 子文件插入修复任务，**沿用点号扩展序号（如 2.1.1.1）**，格式：`- [ ] 2.1.1.1 【Bug修复|D-001】<任务描述>`；每次回写后 commit + push。
- **回写后提示**：用 reqsop-apply 执行修复（如「rpx:apply 只做 2.1.1.1」或「执行 Bug 修复任务」）。
- **apply 侧闭环约定**：reqsop-apply 完成【Bug修复】任务时，除正常勾选推送外，同步把 bug.md 对应条目状态改为「已修复」、TAPD 同步记「待同步」，并把实际修改文件清单写回条目——下次 rpx:diagnose 运行时由 Step 3 完成 TAPD 回写。
- **review.md 双向联动**：Bug 与 review.md 某问题（R-xx）同源时，任一侧状态变化同步更新另一侧。

## 执行规则（重要）

1. **不改业务代码**：修复一律走定案回写 → reqsop-apply（含功能分支校验铁律）；本 skill 对业务仓库只读。
2. **TAPD 字段纪律**：只添加评论与流转状态，绝不修改处理人及其他字段；评论内容注明分类依据与建议方向，便于测试与产品在 TAPD 上直接消费。
3. **bug.md 是唯一事实**：分类、状态、同步状态不凭会话记忆，跨会话续诊断以文件为准；「用户补充」由用户手写维护，更新时完整保留，最高优先级。
4. **忽略粘性**：已忽略 Bug（有理由）跨轮不再提出；翻案只能由用户主动发起。
5. **范围克制**：只诊断与当前需求关联的 Bug；不在诊断中扩散审查范围（那是 rpx:review 的事）。
6. **报告有据**：每个分类判定写明依据出处；无法给出依据的疑虑写入本轮记录备查。
7. **范围外不动手也不强行闭环**：❌ Bug 评论建议后即完成，不等待、不追问、不改状态。
8. **排版基线**：bug.md 排版遵循套件 README「文档排版基线」——定案依据/问题分析/修复方案/建议方向等长单元格用 `<br>` 分行、行首「<短语>：」引导语加粗、轮次记录倒序、bullet 一事一条；**续轮更新时必须保留既有排版，不得把既有分行内容合并成整段**。
9. **敏感信息脱敏（强制）**：bug.md 与 TAPD 评论涉及秘钥、密码、token、手机号、身份证号、邮箱、内网 IP、账号等敏感信息时**必须先脱敏再写入**（秘钥/密码只写引用方式不写明文；个人标识打码如 `138****5678`；示例值用明显的假数据）。文档仓库会推送远端，明文敏感信息一旦入库即泄露。
10. **取证只读且留痕**：MySQL/Redis 只执行只读查询，禁止 UPDATE/DELETE/DDL/SET/DEL；OperateLog 与 ywes 只做只读检索；查询结果只把关键值（配置值、流水关键行、key 值与 TTL、操作日志/服务日志关键行与时间、traceid）写入 bug.md，不整表倾倒、不写连接串/账号密码/token；工具查不到目标环境数据时（如 MCP server 不含测试库、token 租户不匹配、日志索引无数据）如实记录「未查到/需某环境凭据」，不得用其他环境数据冒充或跳过验证。

## 需求记忆（memory/）

> **开关**：本机制受 config `docRepo.autoMemory` 控制（**默认 true，未配置即视为开启**）；为 false 时跳过本节全部记忆保存动作。

本需求在需求目录下维护 `memory/` 子目录，按「日期 + 作者」命名记忆文件 `YYYY-MM-DD-<branch.author>.md`；**只写自己的记忆文件**；**读取时优先读最近 2 个 `memory/*.md`**（按日期倒序，含其他协作者），更早记忆按需读取。

- **保存判断（AI 判断，宁缺毋滥）**：逐条做「未来决策测试」，答不上「是」就不写。
- **明确不写**：Bug 清单本身（bug.md 已持久化）、单次诊断过程记录、一次性误报的处理。
- **值得写**：同类 Bug 反复出现的模式与规避方式（会复发的坑）、用户对分类口径的持续生效偏好（如某类问题一律范围外）、范围外 Bug 背后的系统级隐患（提示未来需求注意）。
- **写入**：追加到当日自己的记忆文件；**自动提交推送**（用户无感知）：
  ```bash
  cd <config.docRepo.localPath>
  git add <需求目录>/memory
  git commit -m "docs: <需求名>-记忆<YYYY-MM-DD>"
  git push origin <config.docRepo.baseBranch>
  ```

## 完成后告知用户

- 首轮：bug.md 路径、三分类统计（✅/⚠️/❌ 数量）、需要定案的 Bug 摘要、回写的【Bug修复】任务序号与如何用 reqsop-apply 执行。
- 续轮：TAPD 同步结果（已流转条目）、已复现的 Bug（打回重修）、新报 Bug 分类结果、范围内待修复是否清零。
- 出口提醒：✅ 待修复清零时告知「缺陷支线闭环完成」；未清零时列明剩余待修复项与对应任务序号。
- **收尾动作（必须）**：覆盖更新需求目录 `state.md` 交接卡（阶段/代码状态/缺陷未关闭项与 TAPD 同步状态/关键约定/文档指针/下一步），随 bug.md 一并 commit + push。
