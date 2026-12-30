---
name: reqsop-commit
description: "reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:recover / rpx:review / rpx:commit / rpx:diagnose 等写法时即匹配对应 skill）。智能 Git 提交助手。根据分支名在需求文档仓库中搜索匹配需求（读 README 的 TAPD 需求 ID 与需求名称），生成符合规范的 commit message。格式为 feat/fix/docs/style/refactor/perf/test/chore/revert: 需求名称（如果有）#需求id（如果有）-描述。提交前先校验当前项目分支是否为需求文档 README 上线清单中记录的功能分支，不是则询问用户是否切换。当用户需要提交代码、做 git commit、生成 commit message 时使用此 skill。"
description_zh: "智能 Git 提交助手 - 根据分支匹配需求，校验功能分支，生成规范的 commit message"
description_en: "Smart Git commit assistant - matches branch to requirement, verifies feature branch, generates standardized commit messages"
version: 1.1.0
allowed-tools: Read,Bash,Glob,Grep,AskUserQuestion
---

# reqsop-commit（智能 Git 提交）

智能生成符合团队规范的 commit message，自动根据当前分支在需求文档仓库中匹配对应的需求信息。**提交前先做功能分支校验**：确认当前项目分支是否为需求文档 README.md 上线清单中记录的功能分支，不是则询问用户是否切换，避免把需求代码提交到错误分支。

> ⚠️ **铁律：提交任何业务代码之前，必须先 `git branch --show-current` 确认当前分支是需求的功能分支。** 无论提交是否由本 skill 命令触发，只要要 `git commit` 业务代码，动手前都必须先复核当前分支；发现不在功能分支（被切到 dev/master/test 等）时，**停下来向用户确认**（切回功能分支 / 仍提交当前分支 / 取消），不得静默提交。改代码前同样要检查分支——分支复核是改代码和提交共同的硬门槛，不因请求是普通对话消息而跳过。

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
- 本 skill 使用的 config 项：
  - **需求文档仓库本地路径**：config `docRepo.localPath`；
  - **分支命名模板**：config `branch.namingTemplate`（用于从分支名解析需求名片段）；
  - **commit 格式与 type 枚举**：config `commit.format` / `commit.types`（未配置时用本文默认格式与枚举）；
  - **TAPD 开关**：config `tapd.enabled`（enabled=false 时跳过 TAPD 短 ID 转换，仅按名称匹配）。

## 核心约束

**禁止修改任何代码文件。** 此 skill 仅做 git 提交流程，不编辑、不写入、不删除任何源代码文件。唯一允许的文件操作是：读取需求文档仓库中各需求目录的 `README.md` 以匹配需求信息，以及收尾时更新该需求目录的 `state.md` 交接卡（并随记忆机制一并 commit + push 文档仓库）。

## 上下文与读取纪律（省上下文，强制）

- 匹配需求时只 `grep`/读取 `README.md`（简介与发版项目表），**不读取** design.md、tasks、报告等正文；需要了解需求状态时优先 `reqsop digest <需求目录>`（`reqsop` 未全局安装时用公共目录副本等价调用：Windows PowerShell `node "$env:USERPROFILE\.reqsop\bin\reqsop.js"`，Git Bash/macOS `node "$HOME/.reqsop/bin/reqsop.js"`） 看摘要。
- 需求记忆读取：`docRepo.autoMemory` 为 false 时跳过；优先读最近 2 个 `memory/*.md`，更早记忆按需再读。
- 收尾覆盖更新需求目录 `state.md` 交接卡（结构见文末「state.md 交接卡」），记录当前阶段、代码状态（分支@提交短 hash）、下一步，并仅暂存 `state.md` 提交推送文档仓库（提交信息 `docs: <需求名>-更新交接卡`）。

### state.md 交接卡（收尾必须维护）

`state.md` 是供 `rpx:recover` 快速恢复的轻量快照（≤80 行，**覆盖更新**，不追加历史）：

```markdown
# 交接卡：<需求名>
> 自动维护（供 rpx:recover / 各 rpx 命令快速恢复）；最后更新：YYYY-MM-DD（rpx:commit）

## 当前阶段
- 阶段：已提交代码（第 N 次提交）
- 代码状态：<各项目 分支@提交短hash；工作区是否干净>
## 任务进度
- 组 N <模块>：<已完成/进行中>（已完成 X/Y）
## 未关闭项
- 复查：<R-xxx 采纳待修复 / 无>
- 测试：<T-xxx 待修复 / 无>
- 缺陷：<D-xxx 待修复 / 无>
## 关键约定/决策（≤10 条）
- ...
## 文档指针
- README 发版项目、design.md / review.md / test-report.md（按需）
## 下一步
- <如 rpx:merge dev / rpx:selftest / rpx:qa-submit>
```

## Commit Message 格式规范

```
<type>: <需求名称> #<需求ID>-<描述>
```

| 组成部分 | 说明 | 是否必须 |
|---------|------|---------|
| type | `feat` / `fix` / `docs` / `style` / `refactor` / `perf` / `test` / `chore` / `revert` | 是 |
| 需求名称 | 从需求文档仓库匹配的需求名称（超长时提取概要） | 匹配到时有 |
| 需求ID | 优先使用用户指定的 #数字，否则从需求文档仓库匹配 | 匹配到或用户指定时有 |
| 描述 | 本次提交的大概总结，简明扼要即可 | 是 |

### 完整示例

```
feat: 手机号权限二期 #13422-增加数据库实体
fix: 支付超时修复 #12346-修复回调超时问题
chore: -升级Spring Boot版本
refactor: 积分重构 #12345-提取公共校验逻辑
```

> 当无法匹配到需求时，省略「需求名称」和「#需求ID」部分，只保留 type 和描述。

## 工作流程

### Step 1: 获取当前分支名

```bash
git branch --show-current
```

### Step 2: 匹配需求信息

需求ID和需求名称的匹配按以下优先级依次尝试：

1. **用户指定**：用户在对话中指定 `#<数字>`（如 `#1205723`）/ 需求名称 → 优先使用用户指定的值：
   - 同时指定 ID 和名称 → 完全跳过后续匹配
   - 仅指定 ID → ID 用用户指定的，名称仍从下方第 2 步匹配
2. **需求文档仓库（requirements-records）**：到 config `docRepo.localPath` 配置的需求文档仓库中，用当前分支名搜索各需求目录的 `README.md`（如 `grep -rl "<分支名>" <仓库路径> --include="README.md"`）：
   - **分支名匹配**：当前分支名（去掉括号内备注后）出现在该 README「上线清单 → 发版项目」表格的「分支」列中，即视为匹配该需求；命中的 README.md 即对应需求；
   - **需求名片段匹配**：分支名中按 config `branch.namingTemplate` 解析出的需求名部分与需求目录名 / README 一级标题一致（或为其去掉类型前缀【】后的名称），也可匹配；
   - 匹配到需求目录后，从该 README 中提取：
     - **需求名称**：取该 README 一级标题；**超过 20 个字符时提取概要**——先去掉【】等类型前缀与「+」连接的前缀段（如 `【电商+会员】【游戏】`、`[商城+营销]`），仍超长则截取前 20 个字符；
     - **需求ID**（仅 TAPD enabled 且简介开头有 `TAPD 需求 ID：<完整ID>` 时）：使用 TAPD 短 ID——完整 ID 去掉前 11 位并去前导 0（如 `1001234567000123456` → `123456`，commit 中写 `#123456`；TAPD 全局 ID 结构统一，该规则通用）；无 TAPD ID 则只匹配名称；
   - 匹配多个需求目录时（同一分支出现在多个 README），以目录名/需求名与分支名最相近者为准，仍有歧义则向用户确认。
3. **历史提交推断**：仓库搜索也未命中 → 从当前分支提交的历史信息进行推断，必须是在当前分支提交的 commit，而不是其他分支提交的。
4. **分支名推断**：以上都无法推断 → 根据分支名推断需求名称（无 ID）。

以上任一步骤匹配到即停止，不再向后尝试。

### Step 3: 功能分支校验（提交前强制执行）

功能分支取自 Step 2 匹配到的需求 README.md「上线清单 → 发版项目」表格的「分支」列。**在生成 commit message 与提交之前**执行：

1. **有 README 匹配时**：
   - 在当前项目目录执行 `git remote get-url origin` 获取真实仓库地址，与该 README「发版项目」表格的「仓库」列比对，定位当前项目所在行（项目名列可作辅助）；当前项目不在表格中 → 跳过校验，并在提交后汇报中提醒「当前项目未见于发版清单」。
   - `git branch --show-current` 与该行「分支」列比对：
     - **一致** → 校验通过，继续 Step 4；
     - **不一致** → **必须用 AskUserQuestion 询问用户**（不得静默提交）：
       | 选项 | 行为 |
       |------|------|
       | 切换到功能分支后提交（推荐） | 见下方「切换规则」 |
       | 仍提交到当前分支 | 跳过切换，继续 Step 4 |
       | 取消本次提交 | 终止流程 |
   - **切换规则**：`git checkout <功能分支>`——未提交的工作区变更会自动带到目标分支再提交；分支本地/远程都不存在时，从该行「源分支」列创建：`git checkout -b <功能分支> <源分支> --no-track`（「源分支」为「已存在」或缺失时，用 AskUserQuestion 向用户确认从哪个分支创建；**`--no-track` 必须带**，源分支是 `origin/*` 时 git 默认会把新分支 upstream 设成源分支，之后 push 会推到源分支，创建后按「注意事项」校验 upstream）；checkout 因冲突失败时如实报告原因，由用户决定如何处理。
2. **无 README 匹配时**（用户未指定需求、仓库/历史/分支名均未匹配到）：无校验依据，跳过本步骤，正常提交（需求名称与 ID 按 Step 2 的推断结果处理）。

### Step 4: 确认 commit type

根据用户的变更内容或用户指令，确定 type（优先使用 config `commit.types` 配置的枚举，未配置时用以下默认枚举）：
- `feat`: 新功能、需求开发
- `fix`: 修复 bug
- `docs`: 文档变更
- `style`: 代码格式调整（空格、缩进、命名等，不影响逻辑）
- `refactor`: 重构（不改变外部行为）
- `perf`: 性能优化
- `test`: 测试相关（新增/修改测试）
- `chore`: 杂项（依赖升级、配置修改、构建脚本等）
- `revert`: 回滚某次提交

如果用户未明确指定 type，查看 `git diff --stat` 和 `git diff --cached --stat` 的变更内容来判断，或向用户确认。

### Step 5: 生成 commit message

根据匹配结果组装 commit message：
- 有匹配：`<type>: <需求名称> #<需求ID>-<描述>`
- 无匹配：`<type>: <描述>`

描述部分只需总结大概即可，简明扼要，不必写特别详细。

### Step 6: 提交git

使用 `git status` 检查所有改动的文件（modified）和新增的未跟踪文件（untracked），将所有相关代码文件加入暂存区。不要遗漏任何新增的类、接口或配置文件，也注意不要将.DS_Store等无用文件加进去。然后将生成的 commit message 进行提交，无需向用户确认，提交后不要push。

```bash
git status
# 将所有变更文件和新增文件 add 到暂存区
git commit -m "<生成的message>"
```

## 分支-需求对应关系

不单独维护映射表。需求文档仓库（config `docRepo.localPath` 路径）中各需求目录的 `README.md` 是唯一事实来源——由 reqsop-design skill 维护：「需求简介」开头固定标注 `TAPD 需求 ID`，「发版项目」表格记录功能分支名。新增需求设计完成后，reqsop-commit 无需任何手动登记即可按分支名自动匹配。

## 使用示例

用户说 "提交代码，修复了空指针异常"：
1. 获取分支名 → `fix/nullpointer-fix`
2. 仓库搜索 → 未匹配到
3. 分支校验 → 无 README 匹配，跳过
4. type 为 `fix`
5. 生成: `fix: 修复空指针异常`

用户说 "feat 提交，增加了用户登录功能"：
1. 获取分支名 → `feature/login-redesign`
2. 仓库搜索 → 匹配需求「登录页重构」(ID 12345)
3. 分支校验 → 当前分支即 README 发版项目表记录的功能分支，通过
4. type 已指定为 `feat`
5. 生成: `feat: 登录页重构 #12345-增加登录功能`

用户说 "提交代码「会员积分商城」，修复了xx问题"，当前在 master 分支：
1. 用户指定需求名称 → 匹配到该需求 README
2. 分支校验 → 当前分支 master ≠ README 记录的功能分支 `yourname/feature_20260901_会员积分商城` → AskUserQuestion 询问
3. 用户选择切换 → `git checkout yourname/feature_20260901_会员积分商城`（工作区变更自动带到目标分支），继续提交流程

用户说 "提交代码 #1205723，修复了空指针异常"：
1. 获取分支名 → `fix/nullpointer-fix`
2. 用户在对话中指定了 `#1205723` → 优先使用 1205723 作为需求ID
3. 仓库搜索 → 仍匹配需求名称
4. 分支校验 → 与 README 记录功能分支比对，不一致则询问用户
5. type 为 `fix`
6. 生成: `fix: 需求名称 #1205723-修复空指针异常`

用户说 "提交代码 「新需求」#1205723，修复了空指针异常"：
1. 用户在对话中同时指定了名称 `新需求` 和 ID `#1205723` → 完全跳过仓库匹配
2. type 为 `fix`
3. 生成: `fix: 新需求 #1205723-修复空指针异常`

## 注意事项

- **必须使用 `git status` 查看所有变更**，包括 modified（已跟踪文件的修改）和 untracked（新增未跟踪文件），确保所有改动的文件和新增的文件都被提交，不要遗漏。`git diff` 只能看到已跟踪文件的变更，无法发现新增的未跟踪文件。
- 始终先 `git add` 再 `git commit`，除非用户明确要求只提交部分文件
- commit 之前检查是否有暂存的变更，若没有则提醒用户先 `git add`
- 不要将 `.DS_Store` 等无用文件加入暂存区
- 需求文档仓库搜索前先 `git pull` 同步（或提示用户），避免匹配到过期的 README
- **分支校验只在有 README 匹配时执行**；无匹配时不阻塞提交，但汇报中注明「未对照文档校验分支」
- **review.md 联动提醒**：提交前若匹配到需求目录下存在 review.md 且总览中仍有未修复的 🔴 阻断问题，提醒用户「复查报告存在阻断项未清零，建议先运行 rpx:review 处理」，由用户决定是否继续提交（只提醒，不阻塞）
- 切换分支仅用 `git checkout`/`git checkout -b`（携带工作区变更）；**禁止用 stash + checkout 组合擅自处置用户变更**，checkout 失败时交由用户决定
- **建分支必须带 `--no-track`**：起点是 `origin/*` 时，git 默认（`branch.autoSetupMerge=true`）会把新分支的 upstream 自动设成该源分支，此后 `git push` 或 IDE 的 Push 会按 upstream 把功能代码推到源分支。创建后立即 `git config --get branch.<分支>.merge` 校验——非空且不等于 `refs/heads/<分支>` 时，先 `git branch --unset-upstream <分支>` 纠正，再继续后续操作。
- **禁止裸 `git push`**：必须显式写 refspec —— 业务仓库 `git push origin <当前分支名>`，文档仓库 `git push origin <config.docRepo.baseBranch>`。upstream 被误设时裸 push 会推到错误分支（**已发生过功能分支直推 master 的事故**）。

## 需求记忆（memory/）

> **开关**：本机制受 config `docRepo.autoMemory` 控制（**默认 true，未配置即视为开启**）；为 false 时跳过本节全部记忆保存动作。

本需求在需求目录下维护 `memory/` 子目录，按「日期 + 作者」命名记忆文件 `YYYY-MM-DD-<branch.author>.md`（如 `memory/2026-09-17-yourname.md`），沉淀跨会话的关键上下文，供后续 reqsop 会话（尤其 reqsop-recover）参考。**只写自己的记忆文件**（作者 = config `branch.author`），不写其他协作者的记忆文件；**读取时优先读最近 2 个 `memory/*.md`**（按日期倒序，含其他协作者），更早记忆按需读取。

- **保存判断（AI 判断，宁缺毋滥）**：提交完成后，对候选信息逐条做「未来决策测试」——**未来新会话做决策时，没有这条会导致决策变差或重复踩坑吗？** 答不上「是」就不写。纯机械提交（无决策、无新约束、无踩坑）通常不写。
- **明确不写（过程性噪音，对未来决策毫无帮助）**：
  - 任务执行流水账：改了哪些文件、执行了哪些步骤（git log 与 tasks 已有）；
  - 已修复且无复发意义的一次性错误：编译错误、语法笔误、多写/漏写括号分号等；
  - 正常操作结果：git 自动合并无冲突、push 成功、编译通过、分支创建等；
  - 与 design.md / tasks / 对接文档 / README 已记录内容重复的信息；
  - 与本需求无关的对话：穿插的其他话题、无关答疑、闲聊等，一律不写入本需求记忆。
- **值得写（会影响未来决策）**：
  - 用户明确纠正/约束：会持续生效的偏好、红线、特殊要求（如分支/提交的特殊要求）；
  - 决策的「理由」：文档与代码都看不出来的取舍原因；
  - 会复发的坑与规避方式：依赖版本 bug、隐蔽的既有逻辑限制、环境陷阱——一次性笔误不算；
  - 文档未覆盖的遗留问题、风险与待办；
  - 与一般惯例不同的特殊环境/流程约定。
- **写入**：追加到当日自己的记忆文件 `memory/YYYY-MM-DD-<branch.author>.md`（不存在则创建），保留既有内容，按日期聚合；只写自己的文件，不碰其他协作者的记忆文件；只写要点，不整段复述已记录的内容。
- **自动提交推送（用户无感知）**：
  ```bash
  cd <config.docRepo.localPath>
  git add <需求目录>/memory
  git commit -m "docs: <需求名>-记忆<YYYY-MM-DD>"
  git push origin <config.docRepo.baseBranch>
  ```
  push 失败先 `git pull --rebase origin <config.docRepo.baseBranch>` 再重试。

## 收尾更新交接卡（必须）

提交业务代码后，若匹配到需求目录（config `docRepo.localPath` 下），覆盖更新其 `state.md` 交接卡（阶段、代码状态含刚提交的短 hash 与分支、未关闭项、下一步），并只暂存 `state.md` 提交推送文档仓库：

```bash
cd <config.docRepo.localPath>
git add <需求目录>/state.md
git commit -m "docs: <需求名>-更新交接卡"
git push origin <config.docRepo.baseBranch>
```

无 README 匹配（无需求目录）时跳过本步；不要带入文档仓库中其他未提交改动。
