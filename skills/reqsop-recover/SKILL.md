---
name: reqsop-recover
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:recover / rpx:review / rpx:selftest / rpx:commit / rpx:diagnose / rpx:merge 等写法时即匹配对应 skill）。恢复需求上下文——从需求文档仓库 requirements-records 读取指定需求的全部文档（design.md、tasks.md、前端/后端对接文档、README.md、review.md 审查报告、test-report.md 测试报告、bug.md 缺陷诊断、memory/ 下的跨会话记忆；不读取 merge.md 合并记录），把该需求从 reqsop-explore 到 reqsop-apply / reqsop-review / reqsop-selftest 的完整流程状态补充到当前会话，使新会话中的变更、bug 修复也能知道原有设计与必须同步更新的文档。当用户在**新会话**中要继续/变更某个需求、修复某需求的 bug，或说「恢复XX需求上下文」「继续上次的XX需求」「recover」时使用此 skill。
allowed-tools: Read,Bash,Glob,Grep,AskUserQuestion
---

# reqsop-recover（恢复需求上下文）

reqsop 套件的会话恢复入口：开发任务不可能一次性完美完成，后续变更/修 bug 时往往已不在原会话。本 skill 把需求的完整流程记录（设计、任务进度、对接约定、上线清单）加载进当前会话，让 AI 无缝接续；会话内上下文被压缩/丢失时，重新触发对应的 rpx 命令（rpx:apply 断点续做 / rpx:review 续审 / rpx:diagnose 续轮）即可按需补载。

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
- 本文档中的「文档仓库本地路径 / 远程地址 / 主分支」均取自 config `docRepo.localPath` / `docRepo.remote` / `docRepo.baseBranch`。

## 文档仓库

- 本地路径与远程地址以 config 为准；本地不存在时提示用户按 config 中的远程地址 clone（`git clone <config.远程地址> <config.本地路径>`）。

## 工作流程

### Step 1: 定位需求目录

- 开始前 `git pull --rebase origin <config.docRepo.baseBranch>` 同步最新。
- 用户给的是完整目录（如 `202609/yourname/会员积分商城`）则直接使用；只给需求名则在仓库中检索匹配的 `yyyyMM/{author}/<需求名>` 目录（author 取 config `branch.author`；可用 `ls` 或 Glob）；匹配到多个时列出让用户选择。
- 未找到目录时告知用户，并提示：新需求请走 reqsop-explore / reqsop-design。

### Step 2: 加载全部文档

读取需求目录下的全部文档（存在哪份读哪份，缺失的注明；review.md 为复查报告，进行过 rpx:review 的需求才有）：

> **不读取 merge.md**：合并记录由 reqsop-merge（rpx:merge）自己按需续并加载，恢复会话不读取它，以减少会话内容；用户要做合并时直接运行 rpx:merge 即可。

| 文档 | 加载重点 |
|------|---------|
| `README.md` | 上线清单（发版项目/DDL/Nacos/Kafka/Job）与文档索引 |
| `design.md` | 全文，**必须先读末尾「用户补充」章节**（最高优先级约束）；重点关注架构设计中的「涉及项目清单」与详细设计 |
| `tasks.md` + `tasks/` 子文件 | 先读主索引 `tasks.md` 分配看板，按索引表读全分配信息（组 \| 模块 \| 所属项目 \| 负责人 \| 工时 \| 依赖 \| 状态 \| 子文件），恢复任务分配（各组归属哪个项目/代码库）与各组状态全貌；再按需读各组的 `tasks/<组号>-<模块名>.md` 子文件，看具体任务勾选状态（哪些 `- [x]`、哪些待办） |
| `apidoc-frontend.md` | 接口与交互约定 |
| `apidoc-backend.md` | 对外接口、Kafka 对接、外部依赖 |
| `review.md`（存在时） | 审查报告：问题清单与各级别状态（采纳/忽略/已修复）、忽略理由、「用户补充」章节——进行复查支线（修复/复审）时的进度事实 |
| `test-report.md`（存在时） | 测试报告：测试用例与执行结果、缺陷清单与状态（采纳/忽略/已修复）、回归记录、测试数据与恢复、「用户补充」章节——进行测试支线（修复/回归）时的进度事实 |
| `bug.md`（存在时） | 缺陷诊断定案：Bug 三分类与状态（待修复/需确认/范围外/已修复/已复现）、TAPD 同步状态、「用户补充」章节——进行缺陷支线（修复/TAPD 回写/续诊）时的进度事实 |

同时读取需求目录 `memory/` 下的跨会话记忆文件（读 `memory/*.md` **全部**，文件名格式 `YYYY-MM-DD-<作者>.md`，按日期倒序读，重点读最近几天的，**含其他协作者的记忆文件**；**先判断 config `docRepo.autoMemory`（默认 true，未配置即视为开启），为 false 时跳过读取**）。记忆内容是与五份文档互补的跨会话沉淀（关键决策理由、用户纠正/约束、踩坑结论、遗留待办等），**与 design.md「用户补充」同属最高优先级**，加载后必须纳入后续决策。

同时确认各涉及项目的本地路径是否可访问（不可访问时提示用户）。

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
**跨会话记忆要点**：<memory/ 中未反映在五份文档里的关键决策/约束/待办；无记忆文件或无可补充内容时写「无」>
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

1. 本 skill **只读加载 + 恢复上下文**，不修改业务代码；文档同步更新发生在用户确认变更方向之后。
2. 恢复时必须先读 design.md「用户补充」章节，其中内容视为最高优先级约束。
3. 主索引 `tasks.md` 与 `tasks/` 组子文件的勾选状态是唯一进度事实（子文件勾选为明细、主索引状态列为其聚合），不要凭记忆或 git log 推断进度。
4. 涉及项目的本地路径以 design.md「涉及项目清单」为准，路径失效时向用户确认新路径。
