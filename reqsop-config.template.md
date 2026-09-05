# reqsop 套件环境配置（reqsop-config）

> 本文件是 reqsop-* 系列 skill（reqsop-explore / reqsop-design / reqsop-apply / reqsop-resume / reqsop-commit）的共享环境配置，
> 安装脚本默认放置于安装目标工具配置目录的 reqsop/ 子目录下（CodeBuddy：`~/.codebuddy/reqsop/reqsop-config.md`；Claude Code：`~/.claude/reqsop/reqsop-config.md`）。重装/更新安装时已有配置会自动备份为 *.bak+时间戳。请按实际情况填写后使用；
> 所有 skill 执行前都会先读取本文件，未配置的开关按各 skill 中标注的默认行为处理。

## 1. 需求文档仓库（requirements-records）

- 本地路径：<如 /Users/xxx/my/requirements-records>
- 远程地址：<如 ssh://git@git.example.com:222/xxx/requirements-records.git>
- 主分支：<如 main>

## 2. 项目工作区

- 工作区根目录（业务项目 clone 的父目录，用于按需反查项目）：<如 /Users/xxx/Projects>

## 3. 分支与提交约定

- 功能分支命名模板：<如 {user}/{feature|hotfix}_{yyyyMMdd}_{需求名}>（{user} 替换为你的名字）
- 环境分支清单（功能分支不得使用这些名字）：<如 master, pre, dev, test>
- commit 格式：<如 {type}: {需求名} #{短ID}-{描述}>
- commit type 枚举：<如 feat, fix, chore, log, refactor>

## 4. 编码规范文档（默认不配置，由用户自行指定）

规范按「项目级 > 工作区通用级」优先级解析；**默认均未配置——不读任何规范文档，直接编码**。
指定了规范文档（工作区通用级或项目级任一）则该规范必读；业务文档为可选，仅按需阅读。
推荐文件名小写：`specification.md` / `business.md`。

### 4.1 工作区通用规范（可配多条，按路径前缀匹配项目，最长前缀优先；不需要则整节留空）

格式：`工作区相对路径:通用规范文档路径`，每行一条，以**第一个冒号**分隔（依赖第 2 节已配置项目工作区根目录）：

- 左侧：相对第 2 节「项目工作区根目录」的路径前缀，该前缀下所有项目共用右侧这份通用规范文档；
- 右侧：规范文档路径，支持相对项目工作区根目录的本地路径、绝对路径，或直接配 http(s) 网络地址（如 GitHub raw 链接）。

```
# 示例（去掉行首 # 生效；设项目工作区根目录为 /Users/xxx/Projects）：
# my-group:my-group/docs/specification.md
# my-group:/Users/xxx/Projects/my-group/docs/specification.md
# another-group:https://raw.githubusercontent.com/xxx/specs/main/specification.md
```

### 4.2 项目级规范

在各项目根目录创建 `reqsop/config.yaml`（存在则优先生效），示例：

```yaml
# 规范文档路径（相对项目根目录，均可选；不配置该字段即不读对应文档）
specification: docs/specification.md
business: docs/business.md
```

## 5. TAPD（可选）

- enabled：true / false（false 时跳过 TAPD MCP 查询，需求 ID/PRD 由用户直接提供）
- workspace_id：<如 12345678>

## 6. 其他

- 文档语言：<如 zh-CN>
