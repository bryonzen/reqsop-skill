# reqsop-skill

reqsop 需求流程套件（可通用分发）：以「探索 → 设计 → 编码 → 恢复上下文 → 提交」覆盖需求开发全流程，流程骨架通用。

## 包含的 skill

| Skill | 缩写调用 | 作用 |
|-------|---------|------|
| reqsop-explore | `rpx explore` | 需求探索：只调查不落盘，澄清需求、评估可行性、确定项目范围 |
| reqsop-design | `rpx design` | 需求设计：生成 design.md / tasks.md / 前端对接文档 / 后端对接文档 / README（上线清单）五份文档到需求文档仓库 |
| reqsop-apply | `rpx apply` | 需求编码：按 tasks.md 逐项实现（含自动分支管理、规范文档解析、映射表登记） |
| reqsop-resume | `rpx resume` | 恢复需求上下文：新会话中接续某需求的设计/任务/对接约定 |
| reqsop-commit | `rpx commit` | 智能 Git 提交：按分支匹配需求生成规范 commit message |

> skill 全名为 `reqsop-*`，对话中说 `rpx design`、`rpx:design` 等缩写即可触发对应 skill。

## 使用说明（reqsop 套件）

标准流程：**探索 → 设计 → 编码 → 提交**，任意环节可随时恢复上下文。

1. **`rpx explore` 需求探索**：探讨一个新需求——澄清目标与边界、调查可行性、比选方案、确定涉及项目范围；只产出对话结论，不落盘。
2. **`rpx design` 需求设计**：承接探索结论（或直接开始）生成五份文档到需求文档仓库：design.md（设计事实来源）、tasks.md（任务清单）、前端对接文档、后端对接文档、README（需求简介 + 上线清单 + 文档索引）；全部推送后请你 review，方案确认的最后一步会与你确认各项目功能分支的源分支。
3. **`rpx apply` 需求编码**：按 tasks.md 逐任务实现——自动检查/创建各项目功能分支（依据 README 的源分支）、读已配置的规范文档、完成一项勾选一项并推送文档仓库；分支确认后自动把「分支 | 需求名 | 需求ID」登记到映射表。
4. **`rpx commit` 智能提交**：提交代码时按当前分支自动匹配需求（映射表 → 需求文档仓库 → 历史提交），生成 `<type>: <需求名> #<ID>-<描述>` 格式的 commit message。
5. **`rpx resume` 恢复上下文**：新会话中说「恢复XX需求上下文」，加载该需求全部文档，继续开发/需求变更/修 bug 都不会丢失原有设计与文档联动关系。

典型对话示例：

```text
rpx explore 直播间新增弹幕抽奖功能
rpx design                        # 承接探索结论，生成设计文档
rpx apply 只做 项目A 的 3.1、3.2   # 指定序号编码
rpx commit                        # 或直接说「提交代码，完成xx」
rpx resume 抽奖功能               # 新会话恢复上下文
```

## 安装

### 方式一：网络脚本安装（推荐）

macOS / Linux：

```bash
curl -fsSL https://git-vz.flycat.tech/bryonz/reqsop-skill/raw/branch/main/install/install.sh | bash
```

Windows（PowerShell）：

```powershell
Set-ExecutionPolicy Bypass -Scope Process -Force
iwr https://git-vz.flycat.tech/bryonz/reqsop-skill/raw/branch/main/install/install.ps1 -UseBasicParsing | iex
```

> 开源/自托管时把上述地址换成你的仓库 RAW 地址即可（脚本同时支持 `REQSOP_REPO_URL` 环境变量覆盖 clone 源）。

### 方式二：clone 后本地执行脚本

```bash
git clone <仓库地址>
cd reqsop-skill
bash install/install.sh        # macOS / Linux
# 或 Windows: .\install\install.ps1
```

### 方式三：纯拷贝 + config 引导

直接把 `skills/` 下的各 skill 目录拷贝到 `~/.codebuddy/skills/`；首次运行任一 reqsop-* skill 时，AI 会提示复制 `reqsop-config.template.md` 为 `~/.codebuddy/reqsop-config.md` 并引导填写。

## 环境配置（reqsop-config.md）

安装后位于 `~/.codebuddy/reqsop-config.md`（从 `reqsop-config.template.md` 生成），所有 reqsop-* skill 执行前都会先读取，**未配置前不执行**。核心配置项：

| 配置 | 说明 |
|------|------|
| 需求文档仓库 | requirements-records 的本地路径 / 远程 / 主分支 |
| 项目工作区根目录 | 业务项目 clone 的父目录 |
| 分支命名模板 | 如 `{user}/{feature\|hotfix}_{yyyyMMdd}_{需求名}` |
| 环境分支清单 | 功能分支不得使用的分支名（master、pre、dev、test 等） |
| commit 格式与 type 枚举 | reqsop-commit 的 message 规范 |
| 编码规范文档 | 默认不配置；见下「规范文档机制」 |
| TAPD | `enabled=true/false`；false 时需求 ID/PRD 由用户直接提供，跳过 TAPD MCP |

## 编码规范文档机制

**默认不配置任何规范——不读规范直接编码。** 由用户自行指定后，指定了的规范必读；业务文档可选。两级解析（优先级从高到低）：

1. **项目级**：项目根目录 `reqsop/config.yaml`（优先）：

   ```yaml
   specification: docs/specification.md   # 编码规范（相对项目根），配置则必读
   business: docs/business.md             # 业务文档（可选），按需阅读
   ```

2. **工作区通用级**：reqsop-config 第 4.1 节配置多条 `工作区目录 => 通用规范文档路径`，按项目路径前缀匹配（最长前缀优先）。例如配置 `~/Projects/my-group => ~/Projects/my-group/docs/specification.md`，则该目录下所有项目共用这一份通用规范。

两级均未命中时不读规范，仅提示用户该项目未配置规范。

## 分支-需求映射表

映射表位于 reqsop-config.md 同目录（默认 `~/.codebuddy/reqsop-mapping.md`），供 reqsop-commit 快速匹配；reqsop-apply 分支确认后会依据需求 README 中的 TAPD ID 自动登记。映射表未覆盖的分支，reqsop-commit 会回退到需求文档仓库中各需求 README 的「TAPD 需求 ID + 发版项目分支」自动匹配。映射表为纯文本，可直接手动编辑。

## 目录结构

```
reqsop-skill/
├── skills/                     # 各 skill（安装时拷贝到 ~/.codebuddy/skills/）
│   ├── reqsop-explore/  reqsop-design/  reqsop-apply/  reqsop-resume/  reqsop-commit/
│   └── reqsop-design/references/  # 五份文档模板
├── install/
│   ├── install.sh              # macOS / Linux 安装脚本
│   └── install.ps1             # Windows 安装脚本
├── reqsop-config.template.md      # 环境配置模板（安装时生成到 ~/.codebuddy/reqsop-config.md）
└── README.md
```
