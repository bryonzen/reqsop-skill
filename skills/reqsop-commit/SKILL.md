---
name: reqsop-commit
description: "reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:resume / rpx:commit等写法时即匹配对应 skill）。智能 Git 提交助手。根据分支名匹配需求信息（映射表 → 需求文档仓库 requirements-records → 历史提交），生成符合规范的 commit message。格式为 feat/fix/chore/log/refactor: 需求名称（如果有）#需求id（如果有）-描述。当用户需要提交代码、做 git commit、生成 commit message 时使用此 skill。"
description_zh: "智能 Git 提交助手 - 根据分支匹配需求，生成规范的 commit message"
description_en: "Smart Git commit assistant - matches branch to requirement and generates standardized commit messages"
version: 1.0.0
allowed-tools: Read,Bash,Glob,Grep
---

# reqsop-commit（智能 Git 提交）

智能生成符合团队规范的 commit message，自动根据当前分支匹配对应的需求信息。

## 环境配置（Step 0，最先执行）

- 读取环境配置文件 `reqsop-config.md`（以下简称 config），位于安装目标工具的配置目录下（CodeBuddy：`~/.codebuddy/reqsop-config.md`；Claude Code：`~/.claude/reqsop-config.md`；自定义安装时为安装脚本输出的路径）；不存在时提示用户复制 skill 仓库根目录的 `reqsop-config.template.md` 为该文件并填写，**未配置前不得继续**。
- 本 skill 使用的 config 项：
  - **映射表路径**：config 文件同目录下的 `reqsop-mapping.md`；
  - **需求文档仓库本地路径**：config 第 1 节；
  - **commit 格式与 type 枚举**：config 第 3 节（未配置时用本文默认格式与枚举）；
  - **TAPD 开关**：config 第 5 节（enabled=false 时跳过需求文档仓库中 TAPD ID 的短 ID 转换，仅按名称匹配）。

## 核心约束

**禁止修改任何代码文件。** 此 skill 仅做 git 提交流程，不编辑、不写入、不删除任何源代码文件。唯一允许的文件操作是读取映射表（config 同目录 `reqsop-mapping.md`）以匹配需求信息。

## Commit Message 格式规范

```
<type>: <需求名称> #<需求ID>-<描述>
```

| 组成部分 | 说明 | 是否必须 |
|---------|------|---------|
| type | `feat` / `fix` / `chore` / `log` / `refactor` | 是 |
| 需求名称 | 从映射表匹配的需求中文名称 | 匹配到时有 |
| 需求ID | 优先使用用户指定的 #数字，否则从映射表匹配 | 匹配到或用户指定时有 |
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
   - 仅指定 ID → ID 用用户指定的，名称仍从下方 2/3 步匹配
2. **映射表**：读取映射表文件（config 同目录 `reqsop-mapping.md`），用当前分支名匹配「需求名称」和「需求ID」。
3. **需求文档仓库（requirements-records）**：映射表未匹配到时，到 config 第 1 节配置的需求文档仓库中查找：
   - 遍历 `yyyyMM/*/README.md` 与 `2026..` 等月份目录下的各需求目录：
     - **分支名匹配**：当前分支名（去掉括号内备注后）出现在该 README「上线清单 → 发版项目」表格的「分支」列中，即视为匹配该需求；
     - **需求名片段匹配**：分支名中按 config 分支命名模板解析出的需求名部分与需求目录名 / README 一级标题一致（或为其去掉类型前缀【】后的名称），也可匹配；
   - 匹配到需求目录后，从该 README「一、需求简介」开头提取 `TAPD 需求 ID：<完整ID>`：
     - **需求名称**：取该 README 一级标题；
     - **需求ID**（仅 TAPD enabled 时）：使用 TAPD 短 ID——完整 ID 去掉前 11 位并去前导 0（如 `1001234567000123456` → `123456`，commit 中写 `#123456`；TAPD 全局 ID 结构统一，该规则通用）。
   - 匹配多个需求目录时（同一分支出现在多个 README），以目录名/需求名与分支名最相近者为准，仍有歧义则向用户确认。
4. **历史提交推断**：仓库查找也未命中 → 从当前分支提交的历史信息进行推断，必须是在当前分支提交的 commit，而不是其他分支提交的。
5. **分支名推断**：以上都无法推断 → 根据分支名推断需求名称（无 ID）。

以上任一步骤匹配到即停止，不再向后尝试。

### Step 3: 确认 commit type

根据用户的变更内容或用户指令，确定 type：
- `feat`: 新功能、需求开发
- `fix`: 修复 bug
- `chore`: 杂项（依赖升级、配置修改、构建脚本等）
- `log`: 日志相关
- `refactor`: 重构（不改变外部行为）

如果用户未明确指定 type，查看 `git diff --stat` 和 `git diff --cached --stat` 的变更内容来判断，或向用户确认。

### Step 4: 生成 commit message

根据匹配结果组装 commit message：
- 有匹配：`<type>: <需求名称> #<需求ID>-<描述>`
- 无匹配：`<type>: <描述>`

描述部分只需总结大概即可，简明扼要，不必写特别详细。

### Step 5: 提交git

使用 `git status` 检查所有改动的文件（modified）和新增的未跟踪文件（untracked），将所有相关代码文件加入暂存区。不要遗漏任何新增的类、接口或配置文件，也注意不要将.DS_Store等无用文件加进去。然后将生成的 commit message 进行提交，无需向用户确认，提交后不要push。

```bash
git status
# 将所有变更文件和新增文件 add 到暂存区
git commit -m "<生成的message>"
```

## 映射表维护

映射表文件位于 config 同目录下的 `reqsop-mapping.md`，格式如下：

```
分支名 | 需求名称 | 需求ID
```

用户可以直接编辑该文件来新增、修改或删除映射关系。以 `#` 开头的行为注释

**兜底数据源**：需求文档仓库（config 第 1 节路径）中各需求目录的 `README.md` 由 reqsop-design skill 维护，其「需求简介」开头固定标注 `TAPD 需求 ID`、「发版项目」表格记录功能分支名——映射表未覆盖的分支可从此处自动匹配，无需手动补映射表。

## 使用示例

用户说 "提交代码，修复了空指针异常"：
1. 获取分支名 → `fix/nullpointer-fix`
2. 匹配映射表 → 未匹配到
3. type 为 `fix`
4. 生成: `fix: 修复空指针异常`

用户说 "feat 提交，增加了用户登录功能"：
1. 获取分支名 → `feature/login-redesign`
2. 匹配映射表 → 需求名称: 登录页重构, ID: 12345
3. type 已指定为 `feat`
4. 生成: `feat: 登录页重构 #12345-增加登录功能`

用户说 "提交代码 #1205723，修复了空指针异常"：
1. 获取分支名 → `fix/nullpointer-fix`
2. 用户在对话中指定了 `#1205723` → 优先使用 1205723 作为需求ID
3. 映射表匹配 → 仍匹配需求名称
4. type 为 `fix`
5. 生成: `fix: 需求名称 #1205723-修复空指针异常`

用户说 "提交代码 「新需求」#1205723，修复了空指针异常"：
1. 用户在对话中同时指定了名称 `新需求` 和 ID `#1205723` → 完全跳过映射表匹配
2. type 为 `fix`
3. 生成: `fix: 新需求 #1205723-修复空指针异常`

## 注意事项

- **必须使用 `git status` 查看所有变更**，包括 modified（已跟踪文件的修改）和 untracked（新增未跟踪文件），确保所有改动的文件和新增的文件都被提交，不要遗漏。`git diff` 只能看到已跟踪文件的变更，无法发现新增的未跟踪文件。
- 始终先 `git add` 再 `git commit`，除非用户明确要求只提交部分文件
- commit 之前检查是否有暂存的变更，若没有则提醒用户先 `git add`
- 不要将 `.DS_Store` 等无用文件加入暂存区
- 映射表文件是纯文本格式，方便手动编辑，不需要额外工具
