---
name: reqsop-qa-submit
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:recover / rpx:review / rpx:selftest / rpx:commit / rpx:merge / rpx:qa-submit / rpx:diagnose 等写法时即匹配对应 skill）。提测（发提测邮件）——编码、开发自测、合并到测试分支后，生成 17 行两列提测表格（需求方/需求名称/提测日期/提测分支/是否自测通过/接口文档地址/特殊hosts配置/数据库改动/新增crontab/nginx配置变动/实现功能/nacos配置/备注/人员/制品/需求文档/测试地址），支持从当前会话或需求文档自动定位 TAPD 需求、读取需求与子需求自动推导需求方与人员、按配置生成邮件主题，默认把提测邮件写进阿里邮箱草稿箱，只有 /rpx:qa-submit:send 或用户明确要求直接发送时才真发（发送前任何字段不确定必须先问）；配置（TAPD 工作区、默认字段、收件人/抄送、邮箱凭据）统一读取 reqsop-config.yaml 的 qa 段。当用户说 rpx:qa-submit、提测、发提测、生成提测内容/提测邮件、提测单、按提测格式整理时使用此 skill。
allowed-tools: Read,Write,Edit,Bash,Glob,Grep,AskUserQuestion
---

# reqsop-qa-submit（提测）

reqsop 套件的提测环节：**编码完成、开发自测（rpx:selftest）通过、合并到测试分支之后**，生成提测表格并写入阿里邮箱草稿箱（或显式发送），把需求移交给测试/产品/技术团队。

**定位与边界（先读）**：

- 只产出提测文案与邮件，**不改 TAPD、不改代码、不提交代码**。允许的文档仓库动作仅限收尾更新该需求目录的 `state.md` 交接卡并单独 commit + push（不生成/修改其他需求文档）。
- 表格格式固定为 17 行两列（见 §3），顺序与行名不可变；表格 HTML 只作为 `mail.py` 的临时输入存在，**不推剪贴板、不落 HTML 备份文件**。
- 默认只写邮箱**草稿箱**；只有用户用 `/rpx:qa-submit:send` 或明确说「直接发出去/发给他」才真发。
- 任何一行取值不确定时，发送模式必须先停下来一次性列出待确认项让用户拍板，**确认前不发送**；草稿模式允许带 `待补充` 出稿。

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

  **合并语义**：命中项目级配置（`<项目>/.reqsop/reqsop-config.yaml`）即整体替代公共配置，不做字段合并；项目级配置含本地路径、邮箱凭据等私密信息，**必须加入项目 `.gitignore`，禁止提交到仓库**。配置不存在时提示用户复制 skill 仓库根目录的 `reqsop-config.template.yaml` 为 `~/.reqsop/reqsop-config.yaml`（或按需在项目下创建 `.reqsop/reqsop-config.yaml`）并填写，**未配置前不得继续**。
- **配置预检门禁（必须先执行，先于 Step 1；不通过则停止后续全部流程，不得跳过）**：
  1. 确认 config 文件存在；配置不存在或 `qa` 段缺失时，提示模板路径与需填写的 `qa` 配置项后停止。
  2. 检查必填配置：`qa.mailTo`（收件人）、`qa.mailCc`（抄送）、`qa.mail.user`（完整邮箱地址）、`qa.mail.password`（邮箱三方客户端安全密码/授权码，不能为空或 `<...>` 占位符）；`qa.mail.imapHost`/`qa.mail.smtpHost` 可留空走默认，但建议填写。任一缺失/为占位符时，逐项列出缺失键名并提醒用户配置，**立即停止**，不得继续查询 TAPD、生成提测表格或渲染邮件。
  3. 按 Step 5「Python 运行环境自动准备」解析/自动安装可用 Python `$PY`，执行配置连通性预检：
     ```bash
     "$PY" "<skill-dir>/scripts/mail.py" --config "<resolved reqsop-config.yaml>" --check
     ```
     **该预检只需首次运行（或配置文件发生变化时）执行**：首次（无本机缓存）会校验配置项并连接 IMAP/SMTP，校验 IMAP 登录与草稿箱目录权限、SMTP 登录权限，全部通过退出码 0 并在 `~/.reqsop/qa-submit-preflight.json` 写入缓存（只记录配置路径/大小/修改时间/检查时间，不保存任何密码）；后续配置未变化时直接输出 `[SKIP] 配置预检已通过…` 秒过、不再连接邮箱。若配置文件大小/修改时间变化会自动重新检查；如需手动强制重检，加 `--force-check` 或删除缓存文件。若首次/变更后检查失败（如 `LOGIN failed`、草稿箱权限不足、网络不通、IMAP/SMTP 未开启、密码不是三方客户端安全密码），将 `[ERROR]` 原因与修复指引（开启 IMAP/SMTP、使用 16 位三方客户端安全密码/授权码、检查第三方客户端访问策略/IP 白名单等）告知用户，**立即停止后续全部流程**：不查询 TAPD、不生成 17 行表格、不渲染 HTML、不写草稿、不发邮件。
  4. 只有以上检查全部通过才可进入 Step 1。
- **执行效率约定（避免耗时分多钟）**：
  - 配置解析、Python 解析、`mail.py --check` 合并为**一次** shell/工具调用；成功后在本轮会话缓存 `$PY` 完整路径与 config 路径，后续不再重复探测 Python、不再重复解析 config；`--check` 首次成功后本机已缓存预检结果，后续同配置运行直接 `[SKIP]`。
  - 同一会话已读取过该需求的最新 TAPD 父/子需求且需求 ID/标题未变时，直接复用上下文，不重复调用 TAPD MCP；只有未读取或信息可能变化时才重新获取。
  - 表格渲染 + 临时 HTML 校验（`<table` 开头/无占位符/无注释）+ 写入草稿/发送 + 清理临时 HTML 合并为**一次** shell/工具调用，避免每步单独调用与多次往返。
  - `mail.py --check` 已并发执行 IMAP/SMTP 检查，默认单连接超时 10 秒（可用环境变量 `REQSOP_MAIL_TIMEOUT` 调整）；失败立即停止，不循环重试多主机。
  - 整个流程目标在 2~3 次工具调用内完成（配置预检、TAPD 获取（如上下文已有则 0 次）、渲染+写草稿）。
- 本 skill 使用的 config 项：文档仓库路径/主分支（`docRepo`）、工作区根目录（`workspace.root`）、author（`branch.author`）、TAPD 开关（`tapd.enabled`）、提测配置（`qa`：TAPD 工作区、默认分支、主题模板、默认字段、收件人/抄送、邮箱凭据）。`qa` 段完整字段见 `reqsop-config.template.yaml` 与 README「环境配置」。

## 输入与前置条件

- **TAPD 需求**：支持 TAPD 链接 `https://www.tapd.cn/tapd_fe/<workspace_id>/story/detail/<story_id>`、裸 ID、需求名称；若当前会话/需求目录已在进行某个需求，可省略，按 §1 自动定位。
- **需求文档（可选但优先）**：若 config `docRepo.localPath` 下存在对应需求目录（`yyyyMM/{author}/<需求名>/`），优先运行 `reqsop digest <需求目录>` 取 README 要点（`reqsop` 未全局安装时用公共目录副本等价调用：Windows PowerShell `node "$env:USERPROFILE\.reqsop\bin\reqsop.js"`，Git Bash/macOS `node "$HOME/.reqsop/bin/reqsop.js"`）（TAPD 需求 ID/链接、发版项目、上线清单），按需再用 `reqsop section` 切片读取 `design.md`/`test-report.md` 的个别章节，**不整文件通读大文档**；文档与用户输入冲突时以用户输入为准。
- **用户可覆盖字段**：需求方、提测日期（默认当天）、人员、制品、测试地址、收件人/抄送。（提测分支固定 `test`；是否自测通过、接口文档地址、特殊hosts配置、数据库改动、新增crontab、nginx配置变动、实现功能、nacos配置、备注在模板中均固定为 `无`，不接受覆盖）
- **邮件配置**：读取 config `qa.mail`（`imapHost`/`smtpHost`/`user`/`password`/`folder`）、`qa.mailTo`、`qa.mailCc`；未配置凭据时只输出对话里的 Markdown 表格，提示一次配置方法，不反复索要密码。

## 工作流程

### Step 1: 定位需求（TAPD 需求与需求目录）

用户说「提测本需求/提测这个/生成提测内容」而**没给链接**时，不要反问，按顺序自解：

1. **本会话最近出现的 TAPD 需求 id/链接**（用户贴过、刚读取过需求详情）→ 直接用 `get_stories_or_tasks` 复核标题；
2. **需求文档目录**：按当前分支名/需求名在 config `docRepo.localPath` 搜索匹配需求目录，读 `README.md` 里的 TAPD 需求 ID/链接与需求名（分支名匹配优先于模糊名）；
3. 会话里只提到**需求名称**没提到 id → `get_stories_or_tasks(name='%关键词%', entity_type='stories')` 模糊搜，命中唯一则用，多条列出让用户选；
4. 仍无法唯一确定才问一句：「提测哪个需求？给个 TAPD 链接就行。」

判定优先级：用户明确说「这个/本需求」> 最近一次创建或读取的需求 > 最近一次讨论的需求名 > 需求目录匹配。

### Step 2: 读取 TAPD 需求与子需求

`tapd.enabled` 为 false 时跳过 TAPD，用用户提供的信息与需求文档填写；TAPD MCP 不可用时按用户粘贴内容填写并在回复中注明。

```text
get_stories_or_tasks(workspace_id=<ws>, options={
  entity_type: 'stories',
  id: '<story_id>',
  fields: 'id,name,description,owner,developer,creator,parent_id,children_id,status,custom_field_one'
})
```

- `workspace_id` 默认取 config `qa.tapdWorkspaceId`（默认 `38260062`），URL 中带 workspace_id 时以 URL 为准。
- 子需求：`get_stories_or_tasks(workspace_id=<ws>, options={entity_type:'stories', parent_id:'<story_id>', fields:'id,name,owner,developer,status'})`；若 `children_id` 非空但 `parent_id` 查不到，用 `id: 'a,b,c'` 再查。
- 只读：**不创建/不修改 TAPD 任何字段**（除非用户另行明确要求）。

### Step 3: 填写 17 行提测表格

按以下顺序逐行填写，行名原样输出（含 `特殊hosts配置` 无空格、`新增crontab` 小写、`nginx配置变动` 小写 nginx、`nacos配置` 小写）：

| # | 行 | 取值规则 |
|---|---|---|
| 1 | 需求方 | 用户指定 > TAPD 需求 `creator`（固定口径，不推断）> 取不到才问用户。禁止用处理人/开发人员充当需求方 |
| 2 | 需求名称 | TAPD 需求标题；半角括号转全角：`[紧急惠康][星享]xxx` → `【紧急惠康】【星享】xxx` |
| 3 | 提测日期 | **当天**，格式 `YYYY.MM.DD`（月/日补零，如 `2026.12.09`）；不复制需求文本中的日期 |
| 4 | 提测分支 | 固定 `test`（写死，不接受用户覆盖） |
| 5 | 是否自测通过 | 固定 `无`（模板已写死，不接受覆盖） |
| 6 | 接口文档地址 | 固定 `无`（模板已写死，不接受覆盖） |
| 7 | 特殊hosts配置 | 固定 `无`（模板已写死，不接受覆盖） |
| 8 | 数据库改动 | 固定 `无`（模板已写死，不接受覆盖） |
| 9 | 新增crontab | 固定 `无`（模板已写死，不接受覆盖） |
| 10 | nginx配置变动 | 固定 `无`（模板已写死，不接受覆盖） |
| 11 | 实现功能 | 固定 `无`（模板已写死，不接受覆盖） |
| 12 | nacos配置 | 固定 `无`（模板已写死；需求文档有 Nacos 改动也不改） |
| 13 | 备注 | 固定 `无`（模板已写死，不接受覆盖） |
| 14 | 人员 | 见下方「人员推导」；用户指定优先 |
| 15 | 制品 | 仅由用户补充：用户提供的制品链接**原样保留**（一行一条，不加前缀、不缩短）；**用户未补充则为空**（config `qa.defaults.artifacts` 默认空）；**绝不编造制品链接**，不自动查询构建制品。模板该行固定附带提示：`测试之前需要发布的制品找开发确认`（在 `{{制品}}` 后换行输出，原样保留于渲染结果，不做转义/覆盖） |
| 16 | 需求文档 | `【<需求名称>】` + 换行 + `https://www.tapd.cn/tapd_fe/<workspace_id>/story/detail/<story_id>` |
| 17 | 测试地址 | 默认空；仅用户补充时填写（config `qa.defaults.testUrl` 默认空），不自动从需求文档抓取 |

**人员推导（按子需求优先）**：

1. 有子需求时：每条子需求取 `developer`，为空回退 `owner`；格式 `<模块名> <人名>`（模块名取子需求标题，去掉常见的「-前端/-后端/前端/后端」角色后缀后保留业务模块名，如 `门店商品`、`下单`）；多条之间用换行/`<br>` 分隔，保持子需求顺序。
2. 无子需求时：回退父需求 `developer`（为空取 `owner`），格式 `<项目名或需求名> <人名>`；项目名可取需求 README「上线清单 → 发版项目」。
3. 人名原样取 TAPD 账号值（部分工作区是拼音），不擅自翻译；如需中文名在回复末尾提示「如需中文名告诉我」。
4. 子需求存在但角色/人员全为空：不要写空单元格，标记 `待补充` 并在回复中说明（该行是测试分发依据）；发送模式下必须先问用户。

### Step 4: 渲染与输出

1. 取 `references/qa-submit-template.html` 中**真正的 `<table cellspacing=...>` 表格元素**（从开标签 `<table ` 起匹配到下一个 `</table>`；禁止从注释/示例文本里的 `<table>` 开始匹配，避免把模板注释行带入邮件），替换 `{{...}}` 占位符（键名 = 上述 17 个行名；需求文档行用 `{{需求文档名称}}` + `{{需求文档链接}}`）；渲染后校验：无残留 `{{...}}`、不包含 `-->`/模板注释文本、首字符为 `<table `。
2. 对需求名称/需求方/人员/制品/备注等值做 HTML 转义（`&`、`<`、`>`），多行内容用 `<br>` 连接。
3. **在对话里打印 Markdown 表格**（17 行，§3 顺序，两列），这是用户评审的唯一视图；多行单元格用 `<br>`。
4. 邮件主题：按 config `qa.subjectTemplate` 渲染（默认 `{需求名称}提测`，占位符 `{需求名称}`、`{需求编号}`；如 `门店商品下单强制校验逻辑优化提测`）。用户明确指定主题时以用户为准。
5. 不写 workspace HTML 备份、不推剪贴板。

### Step 5: 写入阿里邮箱（默认草稿；`:send` 才真发）

表格 HTML 只写到系统临时目录，发完立即删除，不在 workspace 留 `.html`：

```powershell
# 0) 必须先完成 Step 0 配置预检（"$PY" mail.py --check 返回 0），否则停止流程
# 1) 把渲染好的表格 HTML 写到 %TEMP%\reqsop-qa-submit\<story_id>.html（UTF-8，不留备份）
# 2) 默认写草稿箱（:send 才加 --send 真发）
& "$PY" "<skill-dir>/scripts/mail.py" --config "<resolved reqsop-config.yaml>" --html "%TEMP%\reqsop-qa-submit\<story_id>.html" --subject "<主题>"
# 发送模式：
& "$PY" "<skill-dir>/scripts/mail.py" --config "<resolved reqsop-config.yaml>" --html "%TEMP%\reqsop-qa-submit\<story_id>.html" --subject "<主题>" --send
# 3) 无论成功失败，最后删除 %TEMP%\reqsop-qa-submit\<story_id>.html
```

- **Python 运行环境自动准备（执行 `/rpx:qa-submit` 时必须自动完成，不得让用户自行安装导入环境）**：
  1. **检测可用解释器（先查已安装路径以提速）**：优先检查 Windows 用户安装路径 `%LOCALAPPDATA%\Programs\Python\Python3*\python.exe`（常见 `...\Programs\Python\Python312\python.exe`）并验证；没有时再依次执行 `python -c "import sys; print(sys.version)"`、`python3 -c ...`、`py -3 -c ...`。必须命令退出码为 0 且输出 Python 版本才算可用。**Windows `...\Microsoft\WindowsApps\python.exe` 常是商店占位程序（无版本输出/退出码非 0），不得判定为可用，也不要反复调用占位命令或把这类命令失败直接抛给用户**。
  2. **无可用 Python 时自动安装**：Windows 优先执行 `winget install -e --id Python.Python.3.12 --scope user --silent --accept-package-agreements --accept-source-agreements --disable-interactivity`；winget 不可用时下载 python.org 官方安装包并静默安装到当前用户（`/quiet InstallAllUsers=0 PrependPath=1 Include_test=0`）。安装完成后按第 1 步重新解析完整路径（常见为 `%LOCALAPPDATA%\Programs\Python\Python312\python.exe`），验证 `& "$PY" --version` 以及 `& "$PY" "<skill-dir>/scripts/mail.py" --help` 可正常执行。
  3. **后续统一用解析到的 `$PY` 完整路径执行 mail.py**，不假设 `PATH` 里的 `python` 已刷新；仅在自动安装确实失败（无网络/无权限/包源异常）时才回退只输出 Markdown 表格，并如实说明安装失败原因；**不得以「请用户自行安装 Python」作为默认结果**。
- 收件人/抄送默认取 config `qa.mailTo` / `qa.mailCc`（默认：测试部 `ceshi@vzan.com`，抄送 技术部 `jishu@vzan.com`、产品部 `chanpin@vzan.com`）；可用 `--to "名称 <addr>"` / `--cc "名称 <addr>,名称 <addr>"` 临时覆盖（中文显示名必须跟随真实地址，只写「测试部」会报错）。
- 邮箱连接参数取 config `qa.mail`（`imapHost`/`smtpHost`/`user`/`password`/`folder`）；`host` 留空自动尝试 `imap.qiye.aliyun.com` / `imap.aliyun.com`。密码必须是「客户端专用密码/授权码」且开启 IMAP/SMTP；登录失败只提示检查这两点，不猜测密码。
- **凭据只从 config 读取，绝不写入仓库、绝不在回复/报告中回显**；项目级配置含凭据必须加入 `.gitignore`。
- **配置预检不通过时直接停止（Step 0 门禁）**：不得进入 Step 1~6，不输出 17 行提测表格、不写草稿、不发邮件；只向用户列出缺失配置项或 `mail.py --check` 的失败原因与修复指引（例如补全 `qa.mailTo`/`qa.mailCc`/`qa.mail.user`/`qa.mail.password`、确认 IMAP/SMTP 已开启、`password` 使用三方客户端安全密码/授权码、检查访问策略/IP 白名单），等待用户修正后重新执行 `/rpx:qa-submit`。
- 预检通过后若写入草稿/发送阶段发生瞬时网络失败：如实报错并停止，说明失败环节与原因，不得伪造成功或静默省略邮件。
- 想先看邮件长什么样：加 `--dry-run`（只打印 MIME，不连邮箱）。
- **发送模式硬规则**：任何一行不是确定值 → 停下来一次性列出待确认项让用户拍板，**用户答复前不执行发送**。典型不确定项：需求方取不到、需求不唯一、人员/角色取不到、制品链接被截断或只给一半、表格不是本次会话新生成。草稿模式允许带 `待补充` 出稿。
- 发送成功后回复里回显 `主题 / 收件人 / 抄送 / smtp host`，并提示「附件、抄送追加要另说」；发送不会自动留档到「已发送」（取决于服务端），需要留档可同时跑一次草稿。

### Step 6: 回复格式

> **配置预检失败时**：不输出 17 行表格，只返回配置检查失败原因/缺失项和修复指引，并明确「已停止提测流程」。

```text
邮件标题：<主题>

| 需求方 | ... |
| 需求名称 | ... |
...（17 行）

已写入邮箱草稿箱：主题 / 收件人 / 抄送          ← 仅当邮件落地成功（默认草稿；:send 写「已发送」）

待确认：<仅当有缺失项；发送模式下此项非空 => 不发，先问>
```

## 执行规则（重要）

1. **只出文案/邮件**：不改 TAPD、不改业务代码、不提交代码、不生成需求文档仓库文件（除非用户另行要求）。
2. **行名与顺序固定**：17 行顺序不可变，标签原样（`特殊hosts配置` 无空格、`新增crontab`、`nginx配置变动`、`nacos配置`）；用户追加自定义行时不打乱既有行顺序。
3. **日期取当天**：格式 `YYYY.MM.DD`，不复制需求里的任何日期。
4. **不编造且固定字段不覆盖**：提测分支固定 `test`；模板固定为 `无` 的字段（是否自测通过、接口文档地址、特殊hosts配置、数据库改动、新增crontab、nginx配置变动、实现功能、nacos配置、备注）一律输出 `无`，不被 config/需求文档/用户指令覆盖；制品/测试地址默认空，仅用户补充才填；需求方/日期/人员/需求文档按前文规则，绝不编造链接或配置。
5. **不反问需求链接**：会话/需求目录已有当前需求时直接定位，只在真的无法唯一确定时问。
6. **不推剪贴板、不落 HTML 备份**：表格 HTML 只在 `%TEMP%` 临时存在，用完即删；对话里的 Markdown 表格是评审视图。
7. **默认草稿，发送需显式触发**：仅 `/rpx:qa-submit:send` 或用户明确说「直接发出去/发给他」才加 `--send`；发送前有不确定项必须问。
8. **敏感信息脱敏**：邮箱密码/授权码、token 等绝不写入回复、文档、仓库；凭据只存在于 `reqsop-config`（且该配置不入库）。
9. **多个需求**：用户连续给多个需求时，每个需求一张表、一封邮件，不合并。
10. **排版基线**：对话 Markdown 表格与邮件表格均遵循套件 README「文档排版基线」——多行单元格用 `<br>` 分行、行首「<短语>：」加粗、链接原样保留。

## 完成后告知用户

- 邮件标题、17 行 Markdown 表格。
- 邮件落地结果：默认「已写入邮箱草稿箱：主题 / 收件人 / 抄送」；`:send` 时「已发送：主题 / 收件人 / 抄送 / smtp host」；未配置凭据时说明配置位置与不阻塞出稿。
- 待确认项（如有）：逐条列出，发送模式下明确「已暂停发送，确认后再发」。
- **收尾（定位到需求目录时）**：覆盖更新需求目录 `state.md` 交接卡的「当前阶段（已提测）/下一步」，只暂存 `state.md` 提交推送文档仓库（`docs: <需求名>-更新交接卡`），不带入其他未提交改动；无需修改其他需求文档。
