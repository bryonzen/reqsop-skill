---
name: reqsop-resume
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:resume / rpx:recover / rpx:commit等写法时即匹配对应 skill）。轻量级规范重申与上下文丢失自检——对话过长导致上下文被压缩/丢失时，重新强调 reqsop 流程中必须遵守的点（修改 design.md 或编码前必须重读规范文档、「用户补充」最高优先级、文档变更立即推送等），并反思当前会话是否已丢失关键需求文档（README.md、design.md、tasks.md、对接文档、规范文档），丢失则按需重新加载。可在会话任意时刻反复使用。当用户说 rpx:resume、「重申规范」「上下文丢了」「重新读一下规范/文档」等时使用此 skill。全新会话的完整上下文恢复用 reqsop-recover（rpx:recover）。
allowed-tools: Read,Bash,Glob,Grep
---

# reqsop-resume（规范重申与上下文自检）

reqsop 套件的**轻量级守卫命令**，可在会话任意时刻反复使用：长对话会被系统压缩/摘要，AI 容易「忘记」先前加载的需求文档与编码规范。本 skill 只做两件事——**反思并补载丢失的上下文**、**重申必须遵守的点**。不修改任何代码与文档，保持轻快。

**与 reqsop-recover 的分工**：本 skill 是会话内的轻量补载与规范重申；reqsop-recover（rpx:recover）是全新会话的完整上下文恢复（全量加载五份文档 + 恢复摘要）。

## 环境配置（Step 0，最先执行）

- 读取环境配置文件 `reqsop-config.yaml`（以下简称 config），位于安装目标工具配置目录的 `reqsop/` 子目录下（CodeBuddy：`~/.codebuddy/reqsop/reqsop-config.yaml`；Claude Code：`~/.claude/reqsop/reqsop-config.yaml`）；不存在时提示用户复制 skill 仓库根目录的 `reqsop-config.template.yaml` 为该文件并填写，**未配置前不得继续**。
- 本 skill 使用的 config 项：文档仓库本地路径/主分支（`docRepo.localPath` / `docRepo.baseBranch`）、工作区根目录（`workspace.root`）、编码规范配置（`spec.common`）、author（`branch.author`）。

## 工作流程

### Step 1: 确定当前需求

- 优先用当前会话正在处理的需求；用户给了需求名/目录则直接用。
- 无法从会话判断时，用当前分支名 `git branch --show-current` 辅助推断（分支名的用户名前缀即文档目录 author 层），到 config `docRepo.localPath` 仓库中检索匹配 `yyyyMM/{author}/<需求名>`（兼容旧结构 `yyyyMM/<需求名>`）。
- 仍无法确定 → 问用户一句是哪个需求；本会话确无 reqsop 需求在进行 → 直接输出下方「必须遵守的点」并结束。

### Step 2: 上下文丢失自检（反思，逐项判断）

对照当前会话上下文逐项反思（**以实际上下文为依据，任何「不确定是否还记得」的项一律按丢失处理**），丢失哪份补载哪份，**不做全量重载**：

| 自检项 | 判断标准 | 丢失时 |
|--------|---------|--------|
| design.md | 还能回忆起整体设计与当前任务对应的详细设计章节；**特别是「用户补充」章节的完整内容** | 重读 design.md（先读末尾「用户补充」） |
| tasks.md | 还能回忆起任务清单、各任务 `- [x]`/`- [ ]` 状态与当前进度 | 重读 tasks.md |
| README.md | 还能回忆起上线清单要点（发版项目/分支/DDL/Nacos/Kafka/Job） | 重读 README.md |
| 前端/后端对接文档 | 仅当前任务涉及接口/对接时检查；能回忆起相关接口约定 | 重读对应对接文档 |
| 需求记忆（memory/） | 能回忆起需求目录 `memory/` 下跨会话沉淀的关键决策/约束/待办（config `docRepo.autoMemory` 为 false 时跳过此项） | 重读 memory/ 下的记忆文件（按日期倒序） |
| 规范文档 | 能回忆起通用规范与当前项目规范的关键条款 | 按「必须遵守的点」第 1 条重新解析并重读 |

补载前先 `git pull --rebase origin <config.docRepo.baseBranch>`（文档可能已被其他会话更新），并注意文档可能与先前上下文中的版本不一致——**一律以本次重读的最新内容为准**，发现进度/设计与记忆冲突时明确告知用户差异。

### Step 3: 重申必须遵守的点（以下内容重新生效，逐条确认）

1. **编码/改设计前必须重读规范文档**：接下来凡涉及**编码**或**修改 design.md**，开始前必须重新完整阅读当前项目的规范文档（即使本会话早前已读过——规范会更新，读到的才是最新版）。解析顺序（命中即停）：
   1. 项目级：`<项目本地路径>/reqsop/config.yaml` 的 `specification` 字段指向的编码规范文档（路径相对项目根；`business` 业务文档按需）；
   2. 工作区通用级：config `spec.common` 中按项目路径前缀（最长前缀优先，相对 `workspace.root`）匹配的通用规范文档；
   3. 两处均未配置 → 不读，直接编码。
   - 两处路径均支持本地路径与 http(s) 网络地址（网络地址直接抓取阅读）。
2. **「用户补充」最高优先级**：design.md 末尾「用户补充」章节的内容是最高优先级约束，任何设计与编码不得违背；该章节由用户手写维护，更新文档时必须完整保留。
3. **tasks.md 是唯一进度事实**：不凭记忆或 git log 推断进度；每完成一个任务立即把 `- [ ]` 改为 `- [x]` 并 commit + push 文档仓库，不攒批。
4. **设计先行**：编码中发现设计遗漏、与现有代码冲突时，先停下向用户说明，更新 design.md（必要时联动 tasks.md/对接文档/README 上线清单）并 push，再写代码。
5. **文档变更立即推送**：任何需求文档更新后，立即在文档仓库 `git add <需求目录>/ && git commit -m "docs: <需求名>-<变更说明>" && git push`（无需用户确认）；push 失败先 `git pull --rebase origin <config.docRepo.baseBranch>` 再重试。
6. **字段以 design.md 为准，冲突以代码现状为准**：DTO/VO/枚举字段名与 code 值以 design.md 为准；design.md 与代码现状冲突时以代码现状为准并向用户确认是否改设计。
7. **变更最小化**：只改当前任务涉及的代码；不顺手重构、不加任务之外的功能、不给未改动代码补注释。
8. **编码红线**（速查，以读到的规范文档为准）：构造注入（`@RequiredArgsConstructor` + `final`）；分层依赖 Controller → Service → Mapper 禁跨层；业务方法默认不加 `@Transactional`（多数据源 `@DS` 失效）；批量写禁用 saveBatch，自建 `XxxNew` 方法 + `REQUIRES_NEW` + `@DS`；Redis Key/Kafka Topic/错误码必须常量化；Controller 入参 `@Valid` + Swagger 注解；分表用现有分表工具；日期统一 `yyyy-MM-dd HH:mm:ss` + `GMT+8`；比较枚举用 `Objects.equals`；编译必须通过才算任务完成。
9. **业务代码不擅自提交**：业务项目的 commit 由用户通过 reqsop-commit（rpx:commit）触发，该 skill 会先校验功能分支；文档仓库的 commit + push 是流程内职责。
10. **文档联动**：接口/字段/交互变化 → design.md + 前端对接文档 + 后端对接文档；表/Nacos/Kafka/Job/发版项目变化 → design.md + README.md 上线清单；新增任务 → tasks.md 点号扩展序号。

### Step 4: 简短汇报

一两段话汇报：补载了哪些文档（或「上下文完整，无需补载」）、规范已重申、当前需求与进度一句话。不输出冗长摘要（那是 reqsop-recover 的职责）。

## 规则

1. 本 skill **只读补载 + 规范重申**，不修改任何代码与文档，不执行 commit/push。
2. 不做全量恢复：只补自检发现丢失的文档；完整恢复走 reqsop-recover。
3. 反思必须诚实：宁可多补载，不可凭「大概还记得」跳过重读。
4. 无进行中需求时，仅重申规范即结束，不追问用户展开需求。
