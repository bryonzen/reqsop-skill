---
name: reqsop-merge
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:merge 等写法时即匹配对应 skill）。多项目分支合并——把各发版项目的功能分支合并到指定的目标分支（dev/test/pre/master 等环境分支），支持整体默认目标分支与逐项目覆盖（项目->分支）、显式指定推送（「推送」/push/&& push 等同义表述均可识别）。五段流程：前置检查清单 → 合并（按分支分级执行冲突策略：测试分支允许 AI 处理简单冲突、线上分支冲突一律挂起待人）→ 编译验证 → 后置检查清单（如公共组件版本核对）→ 全部通过才推送。合并过程记录到需求目录 merge.md（跨会话续并的唯一事实），冲突留审计说明供人工复核，全程禁止 force push。当用户说「合并代码到 dev」「把需求合并到 test 推送」「rpx:merge dev」等时使用此 skill。
allowed-tools: Read,Bash,Glob,Grep,Edit,Write,WebFetch,Agent,AskUserQuestion
---

# reqsop-merge（多项目分支合并）

需求编码与提测后的分支合并关卡：把需求各发版项目的功能分支合并到环境分支。设计原则——**AI 只做可验证、可回滚、可审计的事**：冲突分级用机械规则不用主观判断，AI 处理过的冲突一律标「待确认」不推送，无法机械判定的检查写成清单 playbook 逐条执行，任何一环失败视同合并失败。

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
- 本文档中的「文档仓库本地路径 / 主分支」取自 config `docRepo.localPath` / `docRepo.baseBranch`，「工作区根目录」取自 config `workspace.root`。
- **分支分级**读取 config `branch.classification`（`test` / `prod` 两组通配模式清单）：
  - 通配符仅支持 `*`，**整串匹配**（如 `pre-*` 命中 `pre-abc`、不命中 `xpre-a`）；不含通配符的元素按分支名精确匹配；两种写法可混用。
  - 目标分支命中 `test` → 测试分支；命中 `prod` → 线上分支；**两者都不命中 → 一律按线上分支保守处理**，并在合并报告标注「未分级」。
  - 完全未配置 `classification` 时：交互询问一次「哪些分支算测试分支、哪些算线上分支？」，把结论回填 config 后继续（之后不再重复问）。

## 调用方式与目标分支解析

```text
rpx:merge dev                      # 所有项目 → dev
rpx:merge dev 推送                 # 所有项目 → dev，通过全部检查的项目推送
rpx:merge 项目A->test 项目B->dev   # 逐项目指定目标分支
rpx:merge test 项目A->dev 推送     # 混合：裸分支作默认值，个别项目用 -> 覆盖
rpx:merge test 只推送项目A         # 过滤：仅处理指定项目（可多个）
```

> **推送意图识别**：调用中表达推送意图的关键字不限于「推送」——`push`、`并推送`、`&& push`、`推送远端` 等同义表述一律识别为要求推送（如 `rpx:merge dev push`、`rpx:merge dev 并推送` 均等效于 `rpx:merge dev 推送`）；下文以「推送」指代该意图。

目标分支按以下优先级逐项目确定（高 → 低）：

1. **调用参数**：`项目->分支` 显式指定；未指定的项目用「裸分支」默认值。
2. **交互询问**。

校验规则：

- `项目->分支` 中的项目名按 README 发版项目表的项目名或 workspace 目录名匹配，匹配不到或有歧义时交互确认。
- 同一项目在一轮内不允许出现两次指定（如既被裸分支默认覆盖又被 `->` 指定）——以显式 `->` 为准并在报告中提示。
- 所有最终目标分支须能按 Step 0 规则分级（含「按线上保守处理」的未分级情形），无法确定的交互询问。
- 每轮合并闭环后，把已合并的目标分支回填 README 发版项目表「已合并分支」列（多分支用 `/` 分隔；合并进度以 merge.md 为准，README 该列仅作速览）。

## merge 配置解析（逐字段两级）

每个项目逐字段解析三项 merge 配置，**项目级优先、逐字段回退**：

| 字段 | 作用 | 项目级（`<项目>/reqsop/config.yaml` 的 `merge:` 段） | 工作区级（config `merge.custom`，键=相对 `workspace.root` 的项目路径前缀，值=结构体，最长前缀优先） |
|------|------|------|------|
| `preMerge` | 合并前置检查清单（失败→跳过合并，标「前置检查未过」） | 支持 | 支持 |
| `postMerge` | 合并后置检查清单（失败→**视同合并失败**，不推送） | 支持 | 支持 |
| `build` | 编译验证命令（合并后在项目根目录执行；多命令用 `&&` 串接，不配置数组） | 支持 | 支持 |

- 清单值支持**本地路径**（相对工作区根/绝对路径）与 **http(s) 网络地址**（WebFetch 抓取阅读，不落盘）；`build` 是 shell 命令，不适用文件规则。
- 两级都未配置某字段 → 跳过该环节，合并报告写「未配置」。
- 清单是 markdown playbook，AI 按清单指令逐条机械执行（如「检查 pom.xml 中 xxx-common 引用版本，dev/test 必须为 0.0.1-SNAPSHOT，不符则修改」），每项结果（通过/已修正/失败）写入 merge.md。

## 分支分级与冲突策略

| 分级 | 冲突处理 | 推送 |
|------|---------|------|
| test（测试分支） | AI 处理「简单冲突」，复杂冲突挂起待人 | 仅当显式指定推送 |
| prod（线上分支）与未分级 | **一律挂起待人**，AI 不解冲突 | 同上，且全部检查通过才推 |

「简单冲突」的机械判定（写死，不做主观发挥），**全部满足**才算简单：

1. 冲突文件不是 `pom.xml` / `package.json` / lock 文件 / 应用配置文件（yml/properties/conf 等）——这类文件有冲突一律挂起；
2. 冲突块数量 ≤ 5；
3. 双方改动不重叠、只是相邻位置的独立新增（如各自新增方法、import 行相邻）；**任何需要删除或改写一方代码才能解决的冲突都不是简单冲突**；
4. 处理方式只有「双方都保留」。

AI 处理每个冲突块时必须在 merge.md 留审计说明：文件、冲突块位置、双方改动内容、保留了什么、为什么。状态为「待确认」，人工复核前该项目不推送。复杂冲突不回滚合并，改为挂起：保留合并现场（冲突文件带标记），列出冲突文件清单 + 双方改动说明，人工处理完对该项目单独重跑 `rpx:merge <分支>` 续并。

## 工作流程

### Step 1: 定位需求与读取事实

- 开始前进入文档仓库 `git pull --rebase origin <config.docRepo.baseBranch>`。
- 按当前业务项目分支或用户描述定位需求目录（同 reqsop-commit 的匹配方式：按分支在仓库中检索需求 README）；找不到时让用户提供需求目录路径。
- 读取需求 README 发版项目表（项目 / 仓库 / 分支 / 源分支 / 已合并分支列）确定参与合并的项目与功能分支。
- 读取需求目录 `merge.md`（存在时）：这是合并进度的唯一事实——总览中未闭环的分支行、M-xxx 挂起/待确认项决定本轮续并范围；已推送/已失效的项目自动跳过。若 README「已合并分支」列与 merge.md 总览不一致，以 merge.md 为准并更新 README。

### Step 2: 合并前校验（逐项目，任一不过则该项目本轮跳过）

1. 进入项目目录，`git fetch origin`；
2. **工作区干净**：`git status` 无未提交改动（有则提醒用户并跳过该项目）；
3. **无未推送提交**：本地领先远端时提醒用户先推送功能分支；
4. **当前分支正确**：`git branch --show-current` 为该项目功能分支（不是时交互确认切换）；
5. 记录**目标分支合并前 commit hash**（`git rev-parse origin/<目标分支>`）——按目标分支分组记入 merge.md 轮次记录，作为回滚锚点。
6. 执行该项目 `preMerge` 清单（已配置时）：逐条机械执行，任一项失败 → 该项目标「前置检查未过」（记 M-xxx），跳过合并。

### Step 3: 执行合并（多项目可并行）

- 对通过校验的项目执行 `git merge --no-ff origin/<功能分支>`（在已检出的目标分支上；合并前确认本地目标分支与远端同步）。
- **多项目并行**：不同仓库相互独立，可用多个子 agent 并行合并（每个 agent 只负责一个项目，回报冲突详情与结果）；文档仓库 merge.md 的写回由主流程统一完成。
  - 子 agent 承担的是机械操作（fetch/工作区校验/执行合并/跑编译/汇报冲突详情），调用 Agent 工具时**指定 `model: lite`**（轻量模型，快且省）加速并行段；
  - 主流程保留默认模型处理决策性工作：冲突分级判定、简单冲突的取舍、merge.md 写回、与用户的交互确认——**不得下放**（对齐套件「理解与决策不下放」原则）；
  - 子 agent 的提示词必须自包含：项目路径、功能分支、目标分支、分级结果、五段流程步骤与回报格式（每 agent 独立上下文，看不到会话历史）。
- 冲突按「分支分级与冲突策略」处理：
  - 无冲突 → 继续 Step 4；
  - 简单冲突（仅测试分支）→ AI 处理并留审计说明（M-xxx，状态「待确认」）→ 继续 Step 4；
  - 复杂冲突或线上分支冲突 → **挂起待人**（M-xxx）：保留合并现场，该项目本轮终止，进汇总表。

### Step 4: 编译与后置检查

- `build` 已配置时在项目根目录执行，失败 → 标「编译失败」（M-xxx），该项目不推送；
- `postMerge` 清单已配置时逐条执行（清单内的「修改后重新编译」按清单指令做，不复用 `build` 字段），任一项失败 → **视同合并失败**（M-xxx），该项目不推送。

### Step 5: 推送与汇总

- 仅当调用时显式表达推送意图（「推送」/`push`/`&& push` 等同义表述，见调用方式）：对五段全部通过（前置通过、无冲突或冲突已处理且编译/后置通过）的项目推送目标分支 `git push origin <目标分支>`；**禁止 force push，任何情况下都不允许**。
- 有「待确认」冲突、挂起、编译失败、后置检查未过的项目一律不推送。
- 向用户输出汇总表（同 merge.md 总览新轮次行），逐项目列：目标分支 / 前置检查 / 冲突 / 编译 / 后置检查 / 本次推送提交 / 推送 / 状态，附未处理项清单与续并指引（`rpx:merge <分支>`）。
- 立即 commit + push merge.md 与 README 变更到文档仓库（见下方「文档维护」）。

## 文档维护（merge.md）

需求目录下单一 `merge.md`，由本 skill 生成与维护，是合并进度的唯一事实；按 `references/merge-template.md` 的结构生成：

- **首次合并（merge.md 新建）时**：在需求 README「文档索引 → 生成文档」追加一行 `- 合并记录：[merge.md](merge.md)`（续并轮次 merge.md 已存在时跳过，避免重复索引）。

- **总览**：分支维度进度表（每行一个目标分支的最新轮次与状态，**只列实际合并过的目标分支，未合并不建行**），回答「走到哪了、从哪续并」；
- **轮次记录**：倒序排列（最新一轮紧跟章节标题），每轮一节——本轮项目明细表（五段结果逐项目一行 + 「本次推送提交」列：本次推送到目标分支会带入的提交清单，每提交一行 `<短hash>: <提交标题>` 用 `<br>` 分隔，取 `git log --oneline <目标分支合并前hash>..<合并提交>` 中除 merge commit 外的提交；未推送/未执行的项目写 —）+ 按目标分支分组的起点记录（合并前 hash 与回滚命令 `git checkout <目标分支> && git reset --hard <hash>`）；bullet 一事一条，超过两点拆成多个 bullet，禁止行内分号连排；
- **M-xxx 清单**：冲突与异常的唯一明细（审计说明在此）；
- **用户补充**：用户手写区，更新文件时完整保留。
- 每轮结束立即 commit + push（`docs: <需求名>-merge<目标分支>第N轮`）；push 失败时 `git pull --rebase` 后重试。
- **收尾更新交接卡**：同步覆盖更新需求目录 `state.md` 的「当前阶段/代码状态（已合并分支与推送情况）/下一步」，随 merge.md 一并 commit + push（只暂存当前需求目录内本次改动文件）。
- 一个分支的轮次未闭环（有挂起/待确认）时允许合其他分支，但报告需提示未闭环分支的存在。

## 规则

1. **禁止 force push**；回滚只允许 `git reset --hard <起点hash>`（本地）或重新合并，远端已推送的错误合并由人工决策处理。
2. AI 处理过的冲突状态恒为「待确认」，**不推送**，等人工复核（人工把状态改为「已复验通过」后才可在后续轮次推送）。
3. 挂起项（复杂冲突/线上分支冲突）人工处理完成前，该项目目标分支视为未闭环。
4. 全程不得修改业务代码，唯一的例外：简单冲突的机械合并与 postMerge 清单明确指令的修改（如版本号修正）。
5. 目标分支是线上分支时（含未分级），冲突一律挂起，不做任何自动处理。
6. 本 skill 不读取 design.md/tasks.md 等设计文档正文，合并上下文以 README 发版项目表 + merge.md + merge 配置清单为准（保持本 skill 轻量）。
7. **排版基线**：merge.md 排版遵循套件 README「文档排版基线」——M-xxx 描述/处理说明等长单元格用 `<br>` 分行、行首「<短语>：」引导语加粗、轮次记录倒序、bullet 一事一条；**续并更新时必须保留既有排版，不得把既有分行内容合并成整段**。
8. **敏感信息脱敏（强制）**：merge.md 涉及秘钥、密码、token、手机号、身份证号、邮箱、内网 IP、账号等敏感信息时**必须先脱敏再写入**（秘钥/密码只写引用方式不写明文；个人标识打码如 `138****5678`；示例值用明显的假数据）。文档仓库会推送远端，明文敏感信息一旦入库即泄露。
