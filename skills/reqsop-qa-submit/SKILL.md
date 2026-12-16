---
name: reqsop-qa-submit
description: reqsop 套件 skill（支持缩写 rpx 调用：用户说 rpx:explore / rpx:design / rpx:apply / rpx:recover / rpx:review / rpx:selftest / rpx:commit / rpx:merge / rpx:qa-submit / rpx:diagnose 等写法时即匹配对应 skill）。提测（发提测邮件）——编码、开发自测、合并到测试分支后，生成 17 行两列提测表格（需求方/需求名称/提测日期/提测分支/是否自测通过/接口文档地址/特殊hosts配置/数据库改动/新增crontab/nginx配置变动/实现功能/nacos配置/备注/人员/制品/需求文档/测试地址），支持从当前会话或需求文档自动定位 TAPD 需求、读取需求与子需求自动推导需求方与人员、按配置生成邮件主题，默认把提测邮件写进阿里邮箱草稿箱，只有 /rpx:qa-submit:send 或用户明确要求直接发送时才真发（发送前任何字段不确定必须先问）；配置（TAPD 工作区、默认字段、收件人/抄送、邮箱凭据）统一读取 reqsop-config.yaml 的 qa 段。当用户说 rpx:qa-submit、提测、发提测、生成提测内容/提测邮件、提测单、按提测格式整理时使用此 skill。
allowed-tools: Read,Write,Edit,Bash,Glob,Grep,AskUserQuestion
---

# reqsop-qa-submit（提测）

reqsop 套件的提测环节：**编码完成、开发自测（rpx:selftest）通过、合并到测试分支之后**，生成提测表格并写入阿里邮箱草稿箱（或显式发送），把需求移交给测试/产品/技术团队。

**定位与边界（先读）**：

- 只产出提测文案与邮件，**不改 TAPD、不改代码、不提交代码**。
- 表格格式固定为 17 行两列（见 §3），顺序与行名不可变；表格 HTML 只作为 `mail.py` 的临时输入存在，**不推剪贴板、不落 HTML 备份文件**。
- 默认只写邮箱**草稿箱**；只有用户用 `/rpx:qa-submit:send` 或明确说「直接发出去/发给他」才真发。
- 任何一行取值不确定时，发送模式必须先停下来一次性列出待确认项让用户拍板，**确认前不发送**；草稿模式允许带 `待补充` 出稿。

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

  **合并语义**：命中项目级配置（`<项目>/.reqsop/reqsop-config.yaml`）即整体替代公共配置，不做字段合并；项目级配置含本地路径、邮箱凭据等私密信息，**必须加入项目 `.gitignore`，禁止提交到仓库**。配置不存在时提示用户复制 skill 仓库根目录的 `reqsop-config.template.yaml` 为 `~/.reqsop/reqsop-config.yaml`（或按需在项目下创建 `.reqsop/reqsop-config.yaml`）并填写，**未配置前不得继续**。
- 本 skill 使用的 config 项：文档仓库路径/主分支（`docRepo`）、工作区根目录（`workspace.root`）、author（`branch.author`）、TAPD 开关（`tapd.enabled`）、提测配置（`qa`：TAPD 工作区、默认分支、主题模板、默认字段、收件人/抄送、邮箱凭据）。`qa` 段完整字段见 `reqsop-config.template.yaml` 与 README「环境配置」。

## 输入与前置条件

- **TAPD 需求**：支持 TAPD 链接 `https://www.tapd.cn/tapd_fe/<workspace_id>/story/detail/<story_id>`、裸 ID、需求名称；若当前会话/需求目录已在进行某个需求，可省略，按 §1 自动定位。
- **需求文档（可选但优先）**：若 config `docRepo.localPath` 下存在对应需求目录（`yyyyMM/{author}/<需求名>/`），读取其 `README.md`（TAPD 需求 ID/链接、发版项目、上线清单：DDL/Nacos/Kafka/Job 等）与 `design.md`/`test-report.md` 辅助填写默认字段；文档与用户输入冲突时以用户输入为准。
- **用户可覆盖字段**：需求方、提测日期（默认当天）、接口文档地址、特殊hosts配置、数据库改动、新增crontab、nginx配置变动、实现功能、nacos配置、备注、人员、制品、测试地址、收件人/抄送。（提测分支固定 `test`，不可覆盖）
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
| 5 | 是否自测通过 | 固定 `是`（用户明确说明未自测通过时按用户说明填） |
| 6 | 接口文档地址 | 用户指定 > config `qa.defaults.apiDoc`（默认空） |
| 7 | 特殊hosts配置 | 用户指定 > config `qa.defaults.hosts`（默认 `无`） |
| 8 | 数据库改动 | **永远默认为空**（不自动从需求文档/DDL 推导）；仅用户明确指定时原样填写 |
| 9 | 新增crontab | 用户指定 > config `qa.defaults.crontab`（默认 `无`） |
| 10 | nginx配置变动 | 用户指定 > config `qa.defaults.nginx`（默认 `无`） |
| 11 | 实现功能 | 用户指定 > config `qa.defaults.implFeatures`（默认 `全部`）；用户说「留空」则空 |
| 12 | nacos配置 | 用户指定 > config `qa.defaults.nacos`（默认 `无`）；需求文档上线清单有 Nacos 改动时必须如实填写，不得默认无 |
| 13 | 备注 | 用户指定 > config `qa.defaults.remark`（默认空） |
| 14 | 人员 | 见下方「人员推导」；用户指定优先 |
| 15 | 制品 | 仅由用户补充：用户提供的制品链接**原样保留**（一行一条，不加前缀、不缩短）；**用户未补充则为空**（config `qa.defaults.artifacts` 默认空）；**绝不编造制品链接**，不自动查询构建制品 |
| 16 | 需求文档 | `【<需求名称>】` + 换行 + `https://www.tapd.cn/tapd_fe/<workspace_id>/story/detail/<story_id>` |
| 17 | 测试地址 | 默认空；仅用户补充时填写（config `qa.defaults.testUrl` 默认空），不自动从需求文档抓取 |

**人员推导（按子需求优先）**：

1. 有子需求时：每条子需求取 `developer`，为空回退 `owner`；格式 `<模块名> <人名>`（模块名取子需求标题，去掉常见的「-前端/-后端/前端/后端」角色后缀后保留业务模块名，如 `门店商品`、`下单`）；多条之间用换行/`<br>` 分隔，保持子需求顺序。
2. 无子需求时：回退父需求 `developer`（为空取 `owner`），格式 `<项目名或需求名> <人名>`；项目名可取需求 README「上线清单 → 发版项目」。
3. 人名原样取 TAPD 账号值（部分工作区是拼音），不擅自翻译；如需中文名在回复末尾提示「如需中文名告诉我」。
4. 子需求存在但角色/人员全为空：不要写空单元格，标记 `待补充` 并在回复中说明（该行是测试分发依据）；发送模式下必须先问用户。

### Step 4: 渲染与输出

1. 取 `references/qa-submit-template.html` 的 `<table>` 骨架，替换 `{{...}}` 占位符（键名 = 上述 17 个行名；需求文档行用 `{{需求文档名称}}` + `{{需求文档链接}}`）。
2. 对需求名称/需求方/人员/制品/备注等值做 HTML 转义（`&`、`<`、`>`），多行内容用 `<br>` 连接。
3. **在对话里打印 Markdown 表格**（17 行，§3 顺序，两列），这是用户评审的唯一视图；多行单元格用 `<br>`。
4. 邮件主题：按 config `qa.subjectTemplate` 渲染（默认 `{需求名称}提测`，占位符 `{需求名称}`、`{需求编号}`；如 `门店商品下单强制校验逻辑优化提测`）。用户明确指定主题时以用户为准。
5. 不写 workspace HTML 备份、不推剪贴板。

### Step 5: 写入阿里邮箱（默认草稿；`:send` 才真发）

表格 HTML 只写到系统临时目录，发完立即删除，不在 workspace 留 `.html`：

```powershell
# 1) 把渲染好的表格 HTML 写到 %TEMP%\reqsop-qa-submit\<story_id>.html（UTF-8，不留备份）
# 2) 默认写草稿箱（:send 才加 --send 真发）
python "<skill-dir>/scripts/mail.py" --config "<resolved reqsop-config.yaml>" --html "%TEMP%\reqsop-qa-submit\<story_id>.html" --subject "<主题>"
# 发送模式：
python "<skill-dir>/scripts/mail.py" --config "<resolved reqsop-config.yaml>" --html "%TEMP%\reqsop-qa-submit\<story_id>.html" --subject "<主题>" --send
# 3) 无论成功失败，最后删除 %TEMP%\reqsop-qa-submit\<story_id>.html
```

- 收件人/抄送默认取 config `qa.mailTo` / `qa.mailCc`（默认：测试部 `ceshi@vzan.com`，抄送 技术部 `jishu@vzan.com`、产品部 `chanpin@vzan.com`）；可用 `--to "名称 <addr>"` / `--cc "名称 <addr>,名称 <addr>"` 临时覆盖（中文显示名必须跟随真实地址，只写「测试部」会报错）。
- 邮箱连接参数取 config `qa.mail`（`imapHost`/`smtpHost`/`user`/`password`/`folder`）；`host` 留空自动尝试 `imap.qiye.aliyun.com` / `imap.aliyun.com`。密码必须是「客户端专用密码/授权码」且开启 IMAP/SMTP；登录失败只提示检查这两点，不猜测密码。
- **凭据只从 config 读取，绝不写入仓库、绝不在回复/报告中回显**；项目级配置含凭据必须加入 `.gitignore`。
- 若凭据未配置 / mail.py 不可用：只输出对话里的 Markdown 表格，说明「草稿箱功能需先在 reqsop-config 的 qa.mail 配置 user/password」，**不退回生成 workspace HTML 文件**，不阻塞出稿。
- 想先看邮件长什么样：加 `--dry-run`（只打印 MIME，不连邮箱）。
- **发送模式硬规则**：任何一行不是确定值 → 停下来一次性列出待确认项让用户拍板，**用户答复前不执行发送**。典型不确定项：需求方取不到、需求不唯一、人员/角色取不到、制品链接被截断或只给一半、实现功能/测试地址/备注未给但用户要求填、表格不是本次会话新生成。草稿模式允许带 `待补充` 出稿。
- 发送成功后回复里回显 `主题 / 收件人 / 抄送 / smtp host`，并提示「附件、抄送追加要另说」；发送不会自动留档到「已发送」（取决于服务端），需要留档可同时跑一次草稿。

### Step 6: 回复格式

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
4. **不编造**：提测分支固定 `test`；数据库改动永远默认为空（不从需求文档/DDL 自动推断，仅用户指定才填）；制品/测试地址默认空，仅用户补充才填；接口文档、Nacos/DB/Job 等配置项默认按 config 默认值；用户给了才填，原样保留，绝不编造链接或配置。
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
