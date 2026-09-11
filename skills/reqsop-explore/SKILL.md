---
name: reqsop-explore
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:resume / rpx:recover / rpx:commit等写法时即匹配对应 skill）。需求开发流程第一步——探索阶段，调查过程只读（不修改任何代码与配置），探索收敛后将结论落盘为需求文档仓库的 explore.md（含需求澄清、可行性调研成果、已拍板决策，供 reqsop-design 直接引用、避免重复扫代码）。当用户要探讨一个新需求/新功能的可行性、想清楚方案再设计、确定改动范围，或明确说「探索一下」「先分析」时使用此 skill。
allowed-tools: Read,Grep,Glob,Bash,Agent,AskUserQuestion,WebFetch,Write,Edit
---

# reqsop-explore（需求探索）

reqsop 套件的第一步：**调查过程只读、探索收敛后落盘**。调查阶段不修改任何代码与配置；探索收敛时将详细结论落盘为需求文档仓库中的 `explore.md`（供 reqsop-design 直接引用），并在对话中输出摘要。

## 环境配置（Step 0，最先执行）

- 读取环境配置文件 `reqsop-config.yaml`（以下简称 config），位于安装目标工具配置目录的 `reqsop/` 子目录下（CodeBuddy：`~/.codebuddy/reqsop/reqsop-config.yaml`；Claude Code：`~/.claude/reqsop/reqsop-config.yaml`；自定义安装时为安装脚本输出的 reqsop/ 子目录）。
- **配置降级读取**：本阶段仅依赖 `workspace.root`（定位项目，可选）与 `tapd.enabled`（可选）；`docRepo` 仅在探索收敛后落盘 `explore.md` 时才需要。config 不存在或 `docRepo` 未配置时**不阻塞探索**——仅提示用户，探索照常进行；落盘时若 `docRepo` 未配置，则退化为仅对话输出并明确提示「探索结论未落盘，跨会话请先 `rpx:design` 固化」。
- **TAPD 为可选依赖**：config 中 `tapd.enabled=true` 且 TAPD MCP 可用时，需求链接可通过 MCP 获取详情；未启用时由用户直接粘贴 PRD 内容/文本，或用 WebFetch 抓取可公开访问的链接。

## 核心约束

- **调查只读，结论落盘**：调查过程中不创建、不修改任何项目文件与代码配置；探索收敛后，把结论落盘为需求文档仓库的 `explore.md`（详见「结束方式」）。若用户要求直接开始设计，提示转入 reqsop-design。
- **只读调查**：可以读代码、搜索、扫描项目结构、访问 PRD 链接，但只执行只读命令。
- **关键设计由用户决策**：方案比选、技术选型、范围取舍等关键决策必须用 AskUserQuestion 让用户拍板，不要带着重大假设往下走。

## 探索内容

按需覆盖以下维度（不是清单式问答，跟着对话自然展开）：

1. **需求澄清**
   - 用户描述的需求目标、业务背景、PRD/原型（有链接则抓取阅读）
   - 边界条件、异常场景、遗留的模糊点——逐个澄清或标注为待确认

2. **可行性调查**（用 Explore agent 或直接 Grep/Read 扫描项目）
   - 现有架构是否支持、有哪些可复用的模块/接口/表
   - 改动侵入面：涉及哪些模块、风险点、隐藏复杂度
   - 技术约束：数据源、分表、事务限制、性能、兼容性

3. **方案比选**
   - 多个可行方案时列表对比（实现成本、风险、扩展性）
   - 给出推荐及理由，**由用户决策**

4. **项目范围确定**
   - 一般情况下当前对话所在的项目就是主要修改项目
   - 主动发现需求可能波及的其他项目/服务（前端、管理后台、上下游微服务），**逐一向用户确认**是否纳入本次范围
   - **前端项目默认不纳入，纳入须明确指定具体项目**：本套件面向后端开发，前端是否覆盖由用户选择——用户明确要求覆盖前端时才纳入，否则不纳入、仅在后端/对接文档中说明前端需要的对接点。微赞前端分多个项目且 Vue 版本/目录结构各异（管理台 userlive、H5 直播 livepage、H5 移动端 vzanlivemobile / imliveweb 等），纳入时须**由用户明确指定具体前端项目**，并确认其技术栈与目录结构（供 design/tasks 对齐真实结构，禁止套用统一结构）
   - 输出明确的「涉及项目清单」：每个项目的本地路径、仓库、职责分工

## 结束方式

探索收敛时（收敛判据：涉及项目清单已逐项确认 + 无未决的关键决策 + 遗留问题已标注「待确认」），将详细结论落盘为需求文档仓库的 `explore.md`，并在对话中输出摘要。

### 落盘 explore.md

- 位置：`<config.docRepo.localPath>/yyyyMM/{author}/<需求名>/explore.md`（yyyyMM 取当前年月；author 取 config `branch.author`；目录规则与 reqsop-design 一致）。
- **写完自检（强制）**：按模板「七、验收清单」逐项核对刚生成的 explore.md；任何一项未达标，先自动补充对应章节内容并勾选 `- [x]`，直至清单全部达标，再删除文档中的「验收清单」章节，然后 commit + push（不推送未达标的文档）。
- 落盘前先 `git pull --rebase origin <config.docRepo.baseBranch>`；写入后立即 commit + push（commit message：`docs: <需求名>-探索结论`）。
- **默认落盘**；用户明确要求「只讨论不落盘」时跳过，仅对话输出并提示「探索结论未落盘，跨会话请先 `rpx:design` 固化」。
- config 不存在或 `docRepo` 未配置时退化为仅对话输出，并提示用户补齐 `docRepo` 配置以便后续落盘与设计。

explore.md 结构：读取 `references/explore-template.md` 模板，按模板固定章节生成（一、需求理解 → 二、需求澄清 → 三、探索结果 → 四、方案比选与关键决策 → 五、遗留问题 → 六、下一步）；模板中的 `<...>` 占位符用实际内容填充，不适用的子节如实写「无」或「不涉及」。

### 对话摘要

落盘后向用户输出简短摘要：

```
## 探索结论（已落盘 <需求名>/explore.md）
**需求理解**：...
**可行性**：结论 + 关键依据
**关键决策**：（已拍板，design 直接继承）
**涉及项目**：<项目A>（路径）——职责；<项目B>（路径）——职责
**遗留问题**：（待确认点，无则省略）
**下一步**：运行 reqsop-design（会直接引用 explore.md，已调研部分不重复扫代码）
```

用户确认后，引导进入 reqsop-design。
