# TAPD Bug API 调用参考

reqsop-diagnose 拉取与回写 Bug 的 TAPD 工具调用细则。所有工具经 ToolSearch 加载 schema 后用 DeferExecuteTool 调用。

## 1. URL 解析

### 支持的格式

**需求链接（Story）：**
- `https://www.tapd.cn/tapd_fe/{workspace_id}/story/detail/{story_id}`
- `https://www.tapd.cn/{workspace_id}/prong/stories/view/{story_id}`
- `https://www.tapd.cn/tapd_fe/{workspace_id}/story/view/{story_id}`

**Bug 链接：**
- `https://www.tapd.cn/tapd_fe/{workspace_id}/bug/detail/{bug_id}`
- `https://www.tapd.cn/{workspace_id}/bugtrace/bugs/view/{bug_id}`
- `https://www.tapd.cn/tapd_fe/{workspace_id}/bug/view/{bug_id}`

### 解析规则

1. `workspace_id`：紧跟 `tapd_fe/` 或域名后的数字段
2. 路径含 `story/detail` / `stories/view` / `story/view` → Story 链接，提取 story_id；含 `bug/detail` / `bugtrace/bugs/view` / `bug/view` → Bug 链接，提取 bug_id
3. 格式不匹配 → 向用户询问 workspace_id 与实体 ID 并确认类型

## 2. 拉取 Bug

### 需求维度（拉全量）

1. `get_stories_or_tasks` 取主需求详情（fields 含 `id,name,parent_id,children_id,workitem_type_id,...`）
2. 按 `parent_id` / `children_id` 取全部子需求
3. 对主需求与每个子需求调用 `get_related_bugs`（`{"story_id": story_id}`），汇总去重
4. 批量 `get_bug`（`{"id": "id1,id2,...", "limit": 200}`，fields 含 `id,title,description,status,priority,severity,current_owner,reporter,de,te,created,module,iteration_id`）

### 单 Bug 维度

1. `get_bug`（`{"id": bug_id, ...}`）取详情
2. `get_entity_relations`（`{"relation_type": "bug_story", "bug_id": bug_id}`）取关联需求 → 到需求文档仓库按 README 的 TAPD 需求 ID 匹配需求目录

### 状态筛选

1. 先调 `get_workflows_status_map`（`{"system": "bug", "workitem_type_id": ...}`）确认「待解决」「重新打开」「已解决」「重新打开」对应的状态英文标识（不同项目可能不同，不得硬编码）
2. workitem_type_id 取关联需求的字段；无关联需求时用 `get_workitem_types` 取项目默认值
3. 状态映射不确定时用 `get_workflows_all_transitions` 看完整流转规则

### 附件截图

1. `get_entity_attachments`（`{"entry_id": bug_id, "type": "bug"}`）
2. `content_type` 为 `image/*` 的附件按 `download_url` 下载到 `/tmp/tapd_bug_{bug_id}/`，用 Read 查看（Read 支持图片）
3. description 中含 TAPD 图片路径（`/tfl/captures/...`）时：`get_image`（`{"image_path": ...}`）取下载链接后同样下载查看
4. 截图内容纳入 Bug 上下文，供分类判定与修复方案使用

### 自定义字段

Bug 使用了自定义字段时，先调 `get_entity_custom_fields` 获取字段配置。

## 3. 回写（本 skill 仅允许的写操作）

### 添加评论

`create_comments`（`{"entry_id": bug_id, "entry_type": "bug", "description": ...}`）

- **排版铁律**：TAPD 评论按富文本渲染，纯换行符会被吞掉、整段挤成一行无法阅读——不同逻辑段落之间必须用 `<br><br>` 分隔（段落间空一行），同一段落内的并列条目用 `<br>` 逐行分隔；禁止把问题分析、结论、待确认点、建议全部塞在同一行。
- 评论模板（各段之间用 `<br><br>`，段内逐条用 `<br>`）：
  - ✅ 修复完成回写：【已修复】<br>问题分析：…<br>修复方案：…<br>修改文件：…<br>请验证修复效果。
  - ⚠️ 需确认：【需产品确认】<br>问题分析：…（多环节逐行）<br>待确认点：<br>1. …<br>2. …<br>3. …<br>@需求创建者 请确认预期行为。
  - ❌ 范围外：【范围外分析 - 仅供参考】<br>分类依据：…（非本次需求变更范围）<br>建议方向：<br>前端建议：…<br>后端建议：…<br>产品建议：…
- author 不传（默认以连接器当前账号身份发表）

### 流转状态

`update_bug`（`{"id": bug_id, "v_status": "<状态中文名>"}`）

- **仅 ✅ 已修复回写时流转为「已解决」**；⚠️ / ❌ / 忽略类一律不流转
- 目标状态英文名先经 `get_workflows_status_map` 确认；直接设置失败（工作流限制）时用 `get_workflows_all_transitions` 找当前状态到「已解决」的可达路径，仍失败则在评论中注明原因并保持原状态
- **铁律：不得传 `current_owner` 或任何其他字段**——流转后的处理人由 TAPD 项目工单流转规则自动决定

## 4. 错误处理

- 单个 TAPD API 调用失败：记录错误，该 Bug 保持原状态，继续处理其余 Bug，汇报中列出
- 状态流转失败：在评论中说明原因，保持原状态，bug.md 中「TAPD 同步」保持「待同步」（下轮重试）
- 无权限访问 workspace：提示用户检查 TAPD 连接器权限后终止本轮
