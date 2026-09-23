# <需求名称>

> 上线总入口：先按「需求简介」了解背景与改动点，再按「上线清单」执行配置，最后按「文档索引」通知对接方并供追溯。

## 一、需求简介

<!-- 必须以「TAPD 需求 ID：<完整ID>。」开头（完整 ID 经 TAPD MCP 核实，供 git-commit skill 匹配分支与需求）；
     随后由 AI 依据 PRD/探索结论起草（2~5 句话：背景为什么做 + 主要改动点）；
     用户可手动修订，AI 更新本文档时保留用户已修订的内容 -->

TAPD 需求 ID：<完整ID>。<需求背景：为什么要做这个需求。主要改动点：本次涉及哪些系统/模块、大致改了什么。>

## 二、上线清单

### 1. 发版项目

<!-- 上线清单仅收录我方上线需要执行/配置的内容。
     仓库地址：进入项目目录执行 git remote get-url origin 获取，禁止自行拼接/猜测域名；
     各项目分支名的生成规则（AI 内部判断，不写入文档）：同一需求各项目优先使用相同分支名——
     主要修改项目当前分支非环境分支（环境分支清单以 reqsop-config 为准）直接用，
     是环境分支则按 reqsop-config 的分支命名模板（如 {author}/{feature|hotfix}_{yyyyMMdd}_{需求名}，{author} 替换为 config 的 branch.author）命名，其余项目沿用该分支名。
     分支列只填分支名；项目列不标注主/副项目，说明列只写发版内容，
     不写「需新建」「沿用主项目分支名」等信息（reqsop-apply 运行时自动判断），也不写设计时点的当前分支状态；
     源分支列：功能分支从哪个分支拉取（环境分支或其他功能分支），在 Step 2 设计澄清阶段向用户确认后随本文档直接生成最终值，禁止留「待确认」占位；分支已存在的项目填「已存在」 -->

| 项目 | 仓库 | 分支 | 源分支 | 说明 |
|------|------|------|--------|------|
| <项目A> | <git remote get-url origin 的真实地址> | {author}/feature_yyyyMMdd_需求名 | master | <本次发版内容> |
| <项目B> | <git remote get-url origin 的真实地址> | {author}/feature_yyyyMMdd_需求名 | master | <本次发版内容> |

### 2. DDL 配置

<!-- 无则写「无」。
     只列我方在发版流程中需要执行的 DDL；
     大数据/数仓表（StarRocks、Hive、ads/dim 库等）由大数据同事创建，不得列进这里，
     改在「其他配置」写明需告知大数据创建的表名与我方使用的源表/结构依据 -->

```sql
-- =============================================
-- <需求名称> DDL，按执行顺序排列
-- 执行库：<库名/数据源>
-- =============================================

-- 1.1 <表名>：<说明>
CREATE TABLE `<表名>` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键',
  `create_time` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `update_time` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='<表说明>';
```

### 3. Nacos 配置

<!-- 无则写「无」 -->

```yaml
# =============================================
# dataId: <dataId>
# group: <group>
# 用途：<配置说明>
# =============================================
xxx:
  yyy: zzz
```

### 4. Kafka 配置

<!-- 无则写「无」。
     只列需要我方创建或配置的 Topic；其他端创建、我方仅消费或仅对接的不列（在后端对接文档中说明） -->

| Topic 名称 | 作用描述 | 建议分区数 | 建议保留时间 | 消费配置 | 备注 |
|------------|---------|-----------|-------------|----------|------|
| `<topic>` | <该 topic 的业务用途，一句话> | 6 | 3 天 | 消费组：`<consumer-group>`；消费方式：集群消费 | 新建/已存在 |

### 5. Job 配置

<!-- 无则写「无」 -->

| 任务描述 | JobHandler | Cron | 任务参数 | 路由策略 | 备注 |
|----------|-----------|------|----------|----------|------|
| <任务描述> | `<jobHandler>` | `0 0 2 * * ?` | <参数 JSON 或说明> | 分片广播 / 第一个 / 轮询 | 新建/已存在 |

### 6. 其他配置

<!-- 除开关/白名单/环境变量外，所有需要人工执行的上线操作步骤都必须写成可执行的步骤清单：
     如数据清洗/刷数接口调用、告知大数据建表（附源表与结构依据）、通知下游、回填待确认项、环境验证等；
     无则写「无」 -->

## 三、文档索引

<!-- 生成文档固定引用；相关文档有则必列、无则写「无」：
     在线文档直接引用 URL；本地文档复制收录到本目录 references/ 子目录，用相对路径引用 -->

### 1. 生成文档

<!-- 审查报告 review.md 由 reqsop-review（rpx:review）在编码复查后生成，
     生成时由 reqsop-review 在此追加索引行，设计阶段无需预留 -->

- 前端对接文档：[apidoc-frontend.md](apidoc-frontend.md)
- 后端对接文档：[apidoc-backend.md](apidoc-backend.md)
- 设计文档：[design.md](design.md)
- 任务清单：[tasks.md](tasks.md)
- 探索结论：[explore.md](explore.md)（若本需求经 reqsop-explore 落盘）

### 2. 相关文档

- PRD：<在线文档直接引用 URL，如 TAPD 需求链接>
- <其他文档名>：<URL 或 [文件名](references/文件名)>
