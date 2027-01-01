#!/usr/bin/env node
/**
 * reqsop-selftest 测试用例完整性校验脚本（零依赖）
 *
 * 用法：
 *   node scripts/check-testcases.mjs --file <需求目录>/test-cases.md [--cases <test/cases.json>] [--mode api|ui] [--fix|--scaffold] [--strict] [--json]
 *
 * 选项：
 *   --mode api|ui   默认 api（严格接口自测）；ui 为 dev 浏览器 UI 自测（不要求「改动接口清单」章节）
 *   --fix/--scaffold 对缺章节的旧文件自动追加缺失章节骨架（如覆盖自检/用户确认记录/改动接口清单/未覆盖项），随后继续校验提示待填项
 *   --strict        关闭旧版格式兼容（旧文件缺章节仍报 ERROR）
 *
 * 校验内容（ERROR 必须修复后才能进入执行/提交报告）：
 *  1) 必备章节：验收点矩阵 / 预期来源核对 / 测试用例清单 / 改动接口清单 / 测试数据来龙去脉与造数计划 / 数据状态矩阵 / 覆盖自检 / 未覆盖/待确认项 / 用户确认记录 / 需求权威来源（TAPD/原型）采集记录 / Oracle 反例检查 / 独立评审记录
 *  1.2) 需求权威来源（TAPD/原型）：必须记录 story+子需求+字段+附件+原型渲染截图（或写明原因+用户确认）；证据路径存在校验
 *  1.3) 验收点矩阵「权威来源」列必填（TAPD字段/子需求/原型页面/截图路径），不能仅 design/代码
 *  1.4) Oracle 反例检查：每条 P0 用例必须登记独立判定依据、可观察后置条件、反例与能区分错误实现=是
 *  1.6) 独立评审记录：必须有执行前用例评审 + 报告前证据复核两条独立子 Agent 评审记录（降级须写原因+用户确认）
 *  1.7) 负面/数据一致性：每个 AC 至少 1 条负面/异常/边界用例；涉及列表/详情/统计/导出/落库/写操作须有一致性 TC 且数据一致性不得随意 N/A
 *  1.8) 改动分支×用例矩阵：按 git diff 逐分支/条件/枚举/字段/SQL/公共逻辑波及面/前端交互映射 TC（改动接口须在矩阵出现；无代码改动须写明原因）
 *  1.9) 历史 bug 模式库：逐项填写 BP-01~BP-15 是否适用、对应用例（适用）或不适用原因（不适用）
 *  1.5) 旧版兼容：同时缺少「改动接口清单」「覆盖自检」「用户确认记录」且已有矩阵/用例/数据的旧版文件，缺节降级为 WARN（可用 --fix 补骨架）；--strict 关闭
 *  2) AC 与 TC 双向追踪：每个 AC 至少关联 1 条 TC；每条 TC 至少关联 1 个已存在 AC；编号不重复、格式正确
 *  2.5) 改动接口清单：git diff 改动的每个接口都必须登记并关联已存在 TC（无接口改动须写明原因；--mode ui 不要求）
 *  3) TC 字段完整：优先级(P0/P1/P2)、预期结果精确非占位（禁止略/待补充/同上/TBD/空）、步骤非空；
 *     UI 用例必须写到入口/可定位操作；[写] 用例必须有恢复方式且写入「写操作与数据恢复计划」；
 *     **强断言门禁**：仅 code=0/字段存在/类型为 number/≥0/成功等弱断言、条件式自证、写用例缺最终态均报 ERROR
 *  3.5) 预期来源核对（关键规则需独立来源与明确结论）与数据状态矩阵（正例/反例/边界/口径、数据+TC 关联、校验状态不得阻塞/缺失/未验证）
 *  4) 测试数据计划：D-xxx 被用例引用必须存在；写数据项必须有造数前基线、造数方法、造数后校验、恢复/清理、清理后校验（旧版数据表缺新列时降级 WARN）
 *  5) 覆盖自检：六维度（正常流程/边界与校验/异常与权限/数据一致性/回归影响/幂等并发）逐项有覆盖或 N/A+原因；检测到操作资格/状态前提判定但缺「操作资格/状态前提」行时给出 WARN 提示
 *  6) 用户确认记录：已记录用户对用例范围、预期、造数计划与写操作授权的确认（强制门禁）
 *  7) 未覆盖/待确认项 章节存在且非空
 *  8) cases.json 联动校验（默认检测同目录 test/cases.json，可用 --cases 指定）：
 *     - JSON 结构/用例 ID 必填且不重复、method/path 必填；
 *     - cases.json 中 TC-xxx 必须在 test-cases.md 用例清单中存在；
 *     - 写操作标记一致性：test-cases.md 标 [写] 但 cases.json 未写 write:true 报 ERROR（绕过写门禁）；
 *       cases.json 写 write:true 但 test-cases.md 未标 [写] 给 WARN；
 *     - 模板变量联动：引用的 {{var}} 必须由内置变量、setup 或前序用例 extract 提供；
 *     - **弱断言审计**：jsonPath 全部为 type/exists/gte:0、金额/退款字段仅 type、仅 schema 无精确值断言均报 ERROR。
 */
import fs from 'node:fs';
import path from 'node:path';

const BOOLEAN_OPTIONS = new Set(['help', 'json', 'fix', 'scaffold', 'strict']);
const VALUE_OPTIONS = new Set(['file', 'cases', 'mode', 'bug-patterns']);

function normalizeOptionKey(rawKey) {
  return String(rawKey).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
}

function parseArgs(argv) {
  const out = {};
  const errors = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h') { out.help = true; continue; }
    if (!a.startsWith('--')) { errors.push(`无法识别的参数: ${a}`); continue; }
    const eq = a.indexOf('=');
    const rawKey = eq > -1 ? a.slice(2, eq) : a.slice(2);
    const key = normalizeOptionKey(rawKey);
    if (!BOOLEAN_OPTIONS.has(key) && !VALUE_OPTIONS.has(key)) { errors.push(`未知参数: --${rawKey}`); continue; }
    if (BOOLEAN_OPTIONS.has(key)) {
      if (eq > -1) {
        const v = a.slice(eq + 1).trim().toLowerCase();
        out[key] = !(v === 'false' || v === '0' || v === 'no');
      } else {
        out[key] = true;
      }
      continue;
    }
    if (eq > -1) { out[key] = a.slice(eq + 1); continue; }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('-')) { out[key] = next; i++; } else { errors.push(`参数 --${rawKey} 缺少取值`); }
  }
  return { args: out, errors };
}

function usage() {
  console.log(`reqsop-selftest 测试用例完整性校验
用法: node scripts/check-testcases.mjs --file <需求目录>/test-cases.md [--cases <test/cases.json>] [--mode api|ui] [--bug-patterns <团队模式库文件>] [--fix|--scaffold] [--strict] [--json]
参数:
  --mode <api|ui>  校验模式，默认 api；ui（dev 浏览器自测）不要求「改动接口清单」章节
  --bug-patterns <file>  团队 bug 模式库路径（默认 <docRepo.localPath>/qa/bug-patterns.md）；据此校验全部 BP-xx（含 BP-16+）行
  --fix/--scaffold 自动补齐缺失章节骨架（需求权威来源/改动分支矩阵/bug 模式库/Oracle 反例检查/独立评审记录/预期来源核对/数据状态矩阵/覆盖自检/用户确认记录/改动接口清单/未覆盖项）后继续校验
  --strict         关闭旧版用例格式兼容（缺章节按 ERROR，不给 WARN 降级）
退出码: 0=通过（可能有 WARN）, 1=存在 ERROR（含参数错误）`);
}

const parsedArgs = parseArgs(process.argv.slice(2));
const args = parsedArgs.args;
if (args.help) { usage(); process.exit(0); }
if (parsedArgs.errors.length) {
  for (const e of parsedArgs.errors) console.error('[ERROR] 参数错误: ' + e);
  console.error('提示: 运行 --help 查看可用参数');
  process.exit(1);
}
const modeArg = args.mode && args.mode !== true ? String(args.mode).toLowerCase() : 'api';
if (!['api', 'ui'].includes(modeArg)) {
  console.error(`[ERROR] --mode 仅支持 api|ui，当前: ${args.mode}`);
  process.exit(1);
}
const uiMode = modeArg === 'ui';
if (!args.file || args.file === true) {
  console.error('[ERROR] 缺少 --file <test-cases.md>');
  usage();
  process.exit(1);
}
const file = path.resolve(String(args.file));
if (!fs.existsSync(file)) {
  console.error('[ERROR] 文件不存在: ' + file);
  process.exit(1);
}
let text = fs.readFileSync(file, 'utf8');
const errors = [];
const warnings = [];
const relFile = path.basename(file);

function err(msg) { errors.push(msg); }
function warn(msg) { warnings.push(msg); }

// ---------- 历史 bug 模式库必需 BP 编号（内置种子 BP-01~BP-15 + 团队库 --bug-patterns 文件动态读取） ----------
const BUG_PATTERN_IDS = ['BP-01', 'BP-02', 'BP-03', 'BP-04', 'BP-05', 'BP-06', 'BP-07', 'BP-08', 'BP-09', 'BP-10', 'BP-11', 'BP-12', 'BP-13', 'BP-14', 'BP-15'];
const requiredBugPatternIds = [...BUG_PATTERN_IDS];
const bugPatternsArg = args['bug-patterns'] && args['bug-patterns'] !== true ? path.resolve(String(args['bug-patterns'])) : null;
if (bugPatternsArg) {
  if (!fs.existsSync(bugPatternsArg)) {
    err(`--bug-patterns 指定的团队模式库文件不存在: ${bugPatternsArg}`);
  } else {
    try {
      const bpText = fs.readFileSync(bugPatternsArg, 'utf8');
      const bpIds = new Set();
      for (const line of bpText.split(/\r?\n/)) {
        const m = line.match(/^\s*(?:\|\s*)?(?:#{1,4}\s*)?(?:[-*]\s*)?(?:\*{0,2})(BP-\d+)\b/);
        if (m) bpIds.add(m[1].toUpperCase());
      }
      for (const id of bpIds) {
        if (!requiredBugPatternIds.includes(id)) requiredBugPatternIds.push(id);
      }
    } catch (e) {
      err(`--bug-patterns 读取失败: ${bugPatternsArg} (${e.message})`);
    }
  }
}

// ---------- 解析章节与表格 ----------
function parseSections(rawText) {
  const lines = rawText.split(/\r?\n/);
  const out = [];
  let cur = { title: '', lines: [] };
  for (const line of lines) {
    const m = /^#{1,4}\s+(.*)$/.exec(line.trim());
    if (m) {
      if (cur.title) out.push(cur);
      cur = { title: m[1].trim(), lines: [] };
    } else {
      cur.lines.push(line);
    }
  }
  if (cur.title) out.push(cur);
  return out;
}

let sections = parseSections(text);

function findSection(keyword) {
  return sections.find((s) => s.title.includes(keyword)) || null;
}

// ---------- 0. 旧版用例 --fix/--scaffold：补齐缺失章节骨架 ----------
const SCAFFOLD_SECTIONS = [
  {
    keyword: '需求权威来源',
    content: '## 〇、需求权威来源（TAPD/原型）采集记录（强制）\n\n| 来源项 | 内容/摘要 | 获取方式/证据路径 | 采集时间 |\n|--------|-----------|-------------------|----------|\n| TAPD story | 待补充：story ID/标题/链接 | TAPD MCP get_story_or_task | 待补充（YYYY-MM-DD HH:mm） |\n| 子需求 | 待补充：子 story ID/标题；无则写「无子需求」 | TAPD MCP entity_relations/get_stories_or_tasks | 待补充 |\n| 关键字段 | 待补充：验收标准/优先级/自定义字段原文 | get_entity_custom_fields/get_stories_fields_info | 待补充 |\n| 附件 | 待补充：附件名称/清单；无则写「无附件」 | get_entity_attachments/get_image | 待补充 |\n| 原型 | 待补充：原型链接/画板页/截图路径（如 `test/sources/tapd-<storyId>/prototype-1.png`）；无则写「无原型（原因：...；用户确认：...）」 | Playwright 渲染截图 | 待补充 |\n',
  },
  {
    keyword: '改动接口清单',
    skip: uiMode,
    content: '## 改动接口清单\n\n待补充：按 git diff 逐个登记改动接口并关联 TC；本轮确无接口改动时写「无改动接口（原因：...）」。\n',
  },
  {
    keyword: '改动分支',
    content: '## 改动分支×用例矩阵（强制）\n\n| 改动位置（文件:行） | 改动类型 | 改动点/分支条件 | 影响面（接口/页面/调用方） | 覆盖用例 | 说明（正/反例/兜底） |\n|----------------------|----------|-----------------|----------------------------|----------|----------------------|\n| 待补充 | 待补充 | 待补充 | 待补充 | 待补充 | 待补充 |\n',
  },
  {
    keyword: 'bug 模式库',
    content: '## 历史 bug 模式库适用性检查（强制）\n\n| 编号 | 模式 | 是否适用（是/否） | 对应用例（适用时填 TC-xxx） | 不适用原因（不适用时填） |\n|------|------|-------------------|----------------------------|--------------------------|\n' + ['BP-01|状态/枚举映射','BP-02|资格/权限/状态前提/越权','BP-03|空值/零值/默认值/空态','BP-04|金额/数量/精度/统计口径','BP-05|字段绑定/文案/回显/原型一致性','BP-06|写操作最终态/幂等/重复/并发','BP-07|异步/回调/消息/失败分支','BP-08|导出/下载/文件内容','BP-09|分页/筛选/排序/联动','BP-10|数据一致性（跨端/DB/缓存/下游）','BP-11|历史存量/兼容升级','BP-12|缓存/配置/开关/灰度','BP-13|参数校验/边界/特殊字符/时间','BP-14|前端交互/样式/控件状态/刷新持久化','BP-15|外部依赖/超时/降级'].map((x) => { const [id, name] = x.split('|'); return `| ${id} | ${name} | 待补充 | 待补充 | 待补充 |`; }).join('\n') + '\n',
  },
  {
    keyword: '预期来源核对',
    content: '## 预期来源核对（强制）\n\n| 关键规则 | design/apidoc 预期 | 独立核对来源（权威枚举/原型/真实数据/接口实测/代码） | 核对结论 | 关联 AC/TC |\n|----------|--------------------|----------------------------------------------------------|----------|------------|\n| 待补充 | 待补充 | 待补充 | 待补充 | 待补充 |\n',
  },
  {
    keyword: '覆盖自检',
    content: '## 四、覆盖自检\n\n| 覆盖维度 | 覆盖用例或 N/A 原因 |\n|----------|---------------------|\n| 正常流程 | 待补充：TC-xxx |\n| 边界与校验 | 待补充：TC-xxx |\n| 异常与权限 | 待补充：TC-xxx |\n| 数据一致性 | 待补充：TC-xxx |\n| 回归影响 | 待补充：TC-xxx |\n| 幂等/并发 | 待补充：TC-xxx（如涉及重复提交/并发，可写 N/A（原因：...）） |\n',
  },
  {
    keyword: '数据状态矩阵',
    content: '## 数据状态矩阵（强制）\n\n| 状态/场景 | 类型（正例/反例/边界/口径） | 数据编号 | 预期 | 覆盖用例 | 校验状态（已验证/已覆盖） |\n|----------|---------------------------|----------|------|----------|--------------------------|\n| 待补充 | 待补充 | 待补充 | 待补充 | 待补充 | 待补充 |\n',
  },
  {
    keyword: 'Oracle 反例检查',
    content: '## Oracle 反例检查（强制）\n\n| 用例 | 独立判定依据（TAPD/原型/权威规则） | 可观察后置条件（状态/落库/副作用/导出/页面） | 反例（错误实现如何使本用例失败） | 能区分错误实现（是/否） |\n|------|-----------------------------------|----------------------------------------------|----------------------------------|--------------------------|\n| 待补充 | 待补充 | 待补充 | 待补充 | 待补充 |\n',
  },
  {
    keyword: '独立评审记录',
    content: '## 独立评审记录（强制）\n\n| 评审阶段 | 独立评审者 | 输入材料（隔离原推理） | 主要发现 | 采纳/处理 | 结论（通过/已补强/不通过） |\n|----------|------------|------------------------|----------|-----------|---------------------------|\n| 用例评审（执行前） | 独立子 Agent（独立上下文） | TAPD/原型摘要与截图路径、git diff、test-cases.md | 待补充 | 待补充 | 待补充 |\n| 证据复核（报告前） | 独立子 Agent（独立上下文） | test-cases.md、test-report.md、test/ 证据 | 待补充 | 待补充 | 待补充 |\n',
  },
  {
    keyword: '用户确认记录',
    content: '## 八、用户确认记录（强制）\n\n| 确认时间 | 确认方式 | 确认范围（用例/预期/造数计划/写操作授权） | 用户调整与授权范围 |\n|----------|----------|------------------------------------------|--------------------|\n| 待补充（YYYY-MM-DD HH:mm） | AskUserQuestion | 待补充：TC-xxx / AC-xxx / D-xxx 造数计划 / 写操作授权 | 待补充 |\n',
  },
  {
    keyword: '未覆盖',
    content: '## 九、未覆盖/待确认项\n\n待补充：列出未覆盖项及原因；无则写「无」。\n',
  },
];
if (args.fix || args.scaffold) {
  const added = [];
  const nl = /\r\n/.test(text) ? '\r\n' : '\n';
  for (const s of SCAFFOLD_SECTIONS) {
    if (s.skip) continue;
    if (!findSection(s.keyword)) {
      text = text.replace(/\s*$/, '') + nl + nl + s.content.replace(/\n/g, nl);
      added.push(s.keyword);
    }
  }
  if (added.length) {
    fs.writeFileSync(file, text, 'utf8');
    sections = parseSections(text);
    warn(`[SCAFFOLD] 已自动补齐章节骨架: ${added.join('、')}（请填写其中待补充项后重新运行校验）`);
  }
}

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

function parseFirstTable(sec) {
  if (!sec) return { header: [], rows: [] };
  const tableLines = [];
  for (const raw of sec.lines) {
    if (/^\s*\|.*\|\s*$/.test(raw)) tableLines.push(raw);
    else if (tableLines.length) break;
  }
  if (!tableLines.length) return { header: [], rows: [] };
  const header = splitRow(tableLines[0]);
  const rows = [];
  for (let i = 1; i < tableLines.length; i++) {
    const cells = splitRow(tableLines[i]);
    if (cells.every((c) => /^:?-{2,}:?$/.test(c) || c === '')) continue;
    const row = {};
    header.forEach((h, idx) => { row[h] = cells[idx] !== undefined ? cells[idx] : ''; });
    row.__cells = cells;
    rows.push(row);
  }
  return { header, rows };
}

function cell(row, namePart) {
  const key = Object.keys(row).find((k) => k.includes(namePart));
  return key !== undefined ? String(row[key] || '') : '';
}

function stripHtml(s) {
  return String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();
}

function isEmptyValue(v) {
  const s = stripHtml(v);
  return !s || /^(-|—|无|N\/A|暂无)$/i.test(s);
}

function hasPlaceholder(v) {
  const s = String(v || '').replace(/<br\s*\/?>/gi, '');
  const anglePlaceholder = /<[^>\n]{0,40}(?:待补充|待填写|待确认|待定|请填写|示例|xxx|TBD|TODO)[^>\n]{0,40}>/i.test(s);
  const keywordPlaceholder = /待补充|待填写|\bTBD\b|\bTODO\b/i.test(s);
  // 仅匹配作为独立词的「略/同上」，避免「省略」「策略」等词误报
  const shorthandPlaceholder = /(?:^|[；;，,。\s：])(?:\*\*)?(?:略|同上)(?:\*\*)?(?=$|[；;，,。\s])/i.test(s);
  return anglePlaceholder || keywordPlaceholder || shorthandPlaceholder;
}

const VAGUE_RE = /^(页面正常|页面正常显示|正常显示|正常|功能正常|功能可用|无异常|符合预期|工作正常|展示正常|正常加载|OK)$/;

function removeWeakExpectationPhrases(raw) {
  let s = stripHtml(raw).replace(/`/g, '').replace(/\*\*/g, '');
  const weakRes = [
    /HTTP\s*(?:状态码)?\s*[:：=]?\s*200(?:\s*OK)?/gi,
    /\bcode\s*[=:：]\s*0\b/gi,
    /\bisok\s*[=:：]\s*true\b/gi,
    /\bdataObj\s*[=:：]\s*true\b/gi,
    /(?:返回|请求|提交)?成功/gi,
    /页面正常(?:显示)?/g,
    /正常显示/g,
    /无异常|符合预期|工作正常|展示正常|正常加载|OK/gi,
    /(?:字段|数据|接口)?\s*(?:存在|非空|不为空|不为\s*null|非\s*null)/gi,
    /(?:字段|值)?\s*(?:为|是)?\s*(?:数字|数组|对象|number|string|boolean)/gi,
    /结构(?:校验)?通过/gi,
    /\btype\s*[:：=]\s*(?:number|string|boolean|array|object)\b/gi,
    /\bminimum\s*[:：=]\s*0\b/gi,
    /(?:≥|>=)\s*0(?:\.0+)?/g,
  ];
  for (const re of weakRes) s = s.replace(re, '');
  return s;
}
const STRONG_ASSERTION_RE = /(?:=|==|equals|等于|为\s*[-+]?\d|为\s*(?:true|false|null|空)|\d+(?:\.\d+)?\s*(?:分|元|%|条|单|个|次|天|小时|页)|\d{3,}|[<>]=?\s*\d+|≥\s*[1-9]|≤\s*-?[1-9]|显示|展示|不显示|不展示|包含|含|禁用|可用|不可勾选|可勾选|可提交|不可提交|一致|相同|返回\s*[「"']|提示\s*[「"']|文案|status|refundStatus|orderRefundAmount|最终|落库|写入|回写|置为|变为|失败|通过|disabled|enabled|visible|hidden)/i;
const CONDITIONAL_SELF_PROOF_RE = /(?:若|如果|当)[^。；\n]{0,60}(?:>\s*0|≥\s*0|>=|不为\s*0|非零|不为空|非空|存在)[^。；\n]{0,30}(?:时|则|就|才)[^。；\n]{0,25}(?:显示|展示|出现|括注|断言|通过|渲染|请求)/;
const WRITE_FINAL_STATE_RE = /最终|状态|落库|回写|回调|刷新|重新(?:查询|读取|加载)|持久化|回显|退款成功|处理完成|写入|数据库|\bDB\b|status|refundStatus|orderRefundAmount|order_refund_amount/i;

function auditExpectation(rawExpect, isWrite) {
  const issues = [];
  const text = stripHtml(rawExpect).replace(/`/g, '');
  if (CONDITIONAL_SELF_PROOF_RE.test(text)) {
    issues.push('存在条件式自证断言（若 xx>0/非空才显示/验证）；必须构造目标数据并断言该数据下的实际结果');
  }
  const remaining = removeWeakExpectationPhrases(rawExpect).replace(/[，,。；;、：:\s（）()\[\]{}"'`*\-—]/g, '');
  const hasStrong = STRONG_ASSERTION_RE.test(remaining);
  if (!hasStrong || remaining.length < 2) {
    issues.push('预期结果仅为弱断言（code=0/字段存在/类型为 number/≥0/成功提示等）；必须断言精确值、固定文案、明确数量关系或一致性关系');
  }
  if (isWrite && !WRITE_FINAL_STATE_RE.test(text)) {
    issues.push('写操作用例必须断言最终业务状态与落库/回读（如 status/refundStatus/orderRefundAmount/数据库/刷新后回显/回调结果）');
  }
  return issues;
}

function auditCaseExpect(cid, expect) {
  const issues = [];
  const checks = Array.isArray(expect.jsonPath) ? expect.jsonPath : [];
  let strongCount = 0;
  for (const item of checks) {
    if (!item || typeof item !== 'object') continue;
    const hasExact = 'equals' in item || 'notEquals' in item || item.gt !== undefined
      || (item.gte !== undefined && Number(item.gte) > 0)
      || (item.lte !== undefined && Number(item.lte) < 0)
      || (Array.isArray(item.in) && item.in.length > 0)
      || item.exists === false;
    if (hasExact) {
      strongCount++;
    } else if (/(?:^|\.)(?:orderRefundAmount|orderPayAmount|refundMoney|totalRefundAmount)$/i.test(String(item.path || '')) && !/\[\d+\]/.test(String(item.path || ''))) {
      issues.push(`jsonPath 金额/退款字段 ${item.path} 仅为弱断言（type/exists/notNull/gte:0 等），需 equals/gt/gte>0/in 等精确值或正下界断言`);
    }
  }
  const hasBody = (Array.isArray(expect.bodyContains) && expect.bodyContains.length > 0)
    || (Array.isArray(expect.bodyNotContains) && expect.bodyNotContains.length > 0);
  if (checks.length && strongCount === 0 && !hasBody) {
    issues.push('jsonPath 全部为弱断言（type/exists/notNull/gte:0 等），至少需要 1 条 equals/gt/gte>0/in 等精确值或正下界断言');
  }
  if (!checks.length && !hasBody) {
    if (expect.schema) {
      issues.push('仅用 schema 结构断言（无 jsonPath/bodyContains 精确值断言），必须增加关键字段的精确值/关系断言');
    } else {
      const statuses = Array.isArray(expect.httpStatus) ? expect.httpStatus : (expect.httpStatus !== undefined ? [expect.httpStatus] : []);
      if (!statuses.length || statuses.every((s) => Number(s) === 200)) {
        issues.push('缺少强断言（仅有 HTTP 200/空 expect），必须断言精确业务码/字段值/数量关系');
      }
    }
  }
  return issues;
}

// ---------- 1. 必备章节 ----------
const secAC = findSection('验收点矩阵');
const secOracle = findSection('预期来源核对');
const secTC = findSection('测试用例清单');
const secChanges = findSection('改动接口清单');
const secData = findSection('测试数据来龙去脉');
const secStateMatrix = findSection('数据状态矩阵');
const secCoverage = findSection('覆盖自检');
const secUncovered = findSection('未覆盖');
const secConfirm = findSection('用户确认');
const secWritePlan = findSection('写操作与数据恢复');
const secUiPath = findSection('UI 页面入口');
const secSources = findSection('需求权威来源');
const secOracleCounter = findSection('Oracle 反例检查');
const secIndependent = findSection('独立评审记录');
const secDiffMatrix = findSection('改动分支') || findSection('Diff') || findSection('diff');
const secBugPatterns = findSection('bug 模式库');

// 旧版格式：已有验收点/用例/数据三件套，但整体缺少新版三节（改动接口清单/覆盖自检/用户确认记录）
const legacyDetected = !args.strict && !!(secAC && secTC && secData) && !secCoverage && !secConfirm && !secChanges;
if (legacyDetected) {
  warn('[LEGACY] 检测到旧版用例格式（缺少改动接口清单/覆盖自检/用户确认记录），缺节按 WARN 兼容；建议运行 --fix 补齐章节骨架或在下一轮补齐（--strict 可强制按 ERROR）');
}

if (!secAC) err('缺少章节「一、验收点矩阵」');
if (!secOracle) {
  if (legacyDetected) warn('[LEGACY] 缺少章节「预期来源核对」（旧版格式 WARN 兼容；--fix 可补骨架）');
  else err('缺少章节「预期来源核对」（关键枚举/资格规则/金额口径必须经独立来源交叉核对，禁止只抄 design/apidoc）');
}
if (!secTC) err('缺少章节「二、测试用例清单」');
if (!secChanges) {
  if (uiMode) warn('UI 模式不要求章节「改动接口清单」（页面/UI 自测可不涉及接口改动）');
  else if (legacyDetected) warn('[LEGACY] 缺少章节「改动接口清单」（旧版格式 WARN 兼容；--fix 可补骨架）');
  else err('缺少章节「改动接口清单」（本地接口自测须按 git diff 逐个登记改动接口并关联 TC；确实无接口改动则写「无改动接口（原因：...）」；仅 dev UI 自测可用 --mode ui 跳过）');
}
if (!secData) err('缺少章节「三、测试数据来龙去脉与造数计划」');
if (!secStateMatrix) {
  if (legacyDetected) warn('[LEGACY] 缺少章节「数据状态矩阵」（旧版格式 WARN 兼容；--fix 可补骨架）');
  else err('缺少章节「数据状态矩阵」（必须列出正例/反例/边界/口径场景、数据编号、预期、覆盖 TC 与校验状态）');
}
if (!secCoverage) {
  if (legacyDetected) warn('[LEGACY] 缺少章节「四、覆盖自检」（旧版格式 WARN 兼容；--fix 可补骨架）');
  else err('缺少章节「四、覆盖自检」（六维度逐项说明覆盖或 N/A+原因）');
}
if (!secUncovered) err('缺少章节「未覆盖/待确认项」');
if (!secConfirm) {
  if (legacyDetected) warn('[LEGACY] 缺少章节「用户确认记录」（旧版格式 WARN 兼容；--fix 可补骨架）');
  else err('缺少章节「用户确认记录」（用例与造数计划必须经用户确认后执行）');
}
if (!secSources) {
  if (legacyDetected) warn('[LEGACY] 缺少章节「需求权威来源（TAPD/原型）采集记录」（旧版格式 WARN 兼容；--fix 可补骨架）');
  else err('缺少章节「需求权威来源（TAPD/原型）采集记录」（必须强制采集 TAPD story+子需求+字段+附件+原型渲染截图，或写明原因+用户确认）');
}
if (!secOracleCounter) {
  if (legacyDetected) warn('[LEGACY] 缺少章节「Oracle 反例检查」（旧版格式 WARN 兼容；--fix 可补骨架）');
  else err('缺少章节「Oracle 反例检查」（每条 P0 用例必须有独立判定依据、可观察后置条件、错误实现反例、能区分错误实现=是）');
}
if (!secIndependent) {
  if (legacyDetected) warn('[LEGACY] 缺少章节「独立评审记录」（旧版格式 WARN 兼容；--fix 可补骨架）');
  else err('缺少章节「独立评审记录」（须记录执行前独立子 Agent 用例评审 + 报告前独立子 Agent 证据复核；降级须写原因+用户确认）');
}
if (!secDiffMatrix) {
  if (legacyDetected) warn('[LEGACY] 缺少章节「改动分支×用例矩阵」（旧版格式 WARN 兼容；--fix 可补骨架）');
  else err('缺少章节「改动分支×用例矩阵」（须按 git diff 把每个分支/条件/枚举/字段/SQL/公共逻辑波及面/前端交互映射到 TC；无代码改动须写明原因）');
}
if (!secBugPatterns) {
  if (legacyDetected) warn('[LEGACY] 缺少章节「历史 bug 模式库适用性检查」（旧版格式 WARN 兼容；--fix 可补骨架）');
  else err('缺少章节「历史 bug 模式库适用性检查」（须逐项填写 BP-01~BP-15 是否适用、对应用例或不适用原因）');
}

// ---------- 2. AC / TC 双向追踪 ----------
const acTable = parseFirstTable(secAC);
const acHasAuthorityCol = acTable.header.some((h) => /权威来源|TAPD|原型出处/.test(h));
if (acTable.rows.length && !acHasAuthorityCol) {
  err('「验收点矩阵」缺少「权威来源」列（必须标注 TAPD 字段/子需求/原型页面/截图路径，不能只写 design/问题号）');
}
const acIds = [];
for (const row of acTable.rows) {
  const id = (cell(row, '验收点').match(/AC-\d+/) || [])[0];
  if (!id) { err(`验收点矩阵存在无法识别编号的行: ${stripHtml(row.__cells.join(' | ')).slice(0, 60)}`); continue; }
  if (acIds.includes(id)) err(`验收点编号重复: ${id}`);
  else acIds.push(id);
  const desc = cell(row, '描述');
  if (isEmptyValue(desc)) err(`${id} 缺少验收点描述`);
  const src = cell(row, '来源');
  if (isEmptyValue(src)) err(`${id} 缺少来源文档/章节或问题号`);
  if (acHasAuthorityCol) {
    const authority = cell(row, '权威来源') || cell(row, 'TAPD') || cell(row, '原型出处');
    if (isEmptyValue(authority) || hasPlaceholder(authority)) {
      err(`${id} 缺少「权威来源」（须写到 TAPD 字段/子需求/原型页面/截图路径，不能只写 design）`);
    } else if (!/TAPD|story|PRD|需求|原型|prototype|画板|截图|test\/sources|子需求|字段/i.test(stripHtml(authority))) {
      err(`${id}「权威来源」须引用 TAPD/PRD/原型页面/截图（当前: ${stripHtml(authority).slice(0, 40)}）`);
    }
  }
  const tcRefs = cell(row, '关联用例').match(/TC-\d+/g) || [];
  if (!tcRefs.length) err(`${id} 的「关联用例」为空，若确无对应用例请移入「未覆盖/待确认项」并写明原因`);
}
if (!acIds.length) err('验收点矩阵为空（至少应提取 1 个 AC）');

const tcTable = parseFirstTable(secTC);
if (!tcTable.header.length) err('「测试用例清单」缺少表格');
const tcRows = [];
const tcIdsSeen = new Set();
const tcRowById = new Map();
const acCoveredByTC = new Set();
const D_REF = /D-\d+/g;

for (const row of tcTable.rows) {
  const idCell = cell(row, '编号');
  const id = (idCell.match(/TC-\d+/) || [])[0];
  if (!id) continue; // 示例/说明行
  if (tcIdsSeen.has(id)) { err(`用例编号重复: ${id}`); continue; }
  tcIdsSeen.add(id);
  tcRows.push(row);
  tcRowById.set(id, row);

  const priority = cell(row, '优先级');
  if (!/^(P0|P1|P2)$/.test(stripHtml(priority))) err(`${id} 优先级必须为 P0/P1/P2，当前: ${priority || '空'}`);

  const acRefs = cell(row, '关联验收点').match(/AC-\d+/g) || [];
  if (!acRefs.length) err(`${id} 缺少「关联验收点」（必填 AC-xxx）`);
  for (const ac of acRefs) {
    if (!acIds.includes(ac)) err(`${id} 关联了不存在的验收点 ${ac}`);
    acCoveredByTC.add(ac);
  }

  const step = cell(row, '步骤');
  if (isEmptyValue(step) || hasPlaceholder(step)) err(`${id} 步骤为空或含占位符`);
  const expect = cell(row, '预期结果');
  if (isEmptyValue(expect)) err(`${id} 预期结果为空`);
  else {
    if (hasPlaceholder(expect)) err(`${id} 预期结果含占位符/待补充内容`);
    for (const seg of stripHtml(expect).split('\n')) {
      const t = seg.replace(/[。；;.\s]+$/g, '').trim();
      if (t && VAGUE_RE.test(t)) err(`${id} 预期结果存在模糊描述「${t}」，必须写成可断言的值/文案/状态`);
    }
  }

  const type = cell(row, '类型');
  if (/UI/i.test(type)) {
    const page = cell(row, '关联接口');
    const pageCell = Object.keys(row).find((k) => k.includes('页面')) ? cell(row, '页面') : '';
    const entry = `${page} ${pageCell}`;
    if (!/(https?:\/\/|\/admin\/|#\/|zbid=|\/live\/|\/h5\/|\/m\/)/i.test(entry) && !/(https?:\/\/|#\/|zbid=)/i.test(stripHtml(step))) {
      err(`${id} 为 UI 用例但未写明页面入口 URL/路由（关联接口/页面 或 步骤中需含 URL/路由）`);
    }
    if (!/(点击|打开|输入|选择|切换|滑动|滚动|截图|断言|browser_|访问)/i.test(stripHtml(step))) {
      err(`${id} 为 UI 用例但步骤未写到可定位的点击目标/操作`);
    }
  }

  const isWrite = /\[写\]|^是$|是/.test(cell(row, '是否写操作'));
  if (isWrite) {
    if (!/恢复|清理|还原|撤销|取消|删除|冲正|回滚/.test(`${cell(row, '测试数据')} ${expect} ${step} ${row.__cells.join(' ')}`)) {
      err(`${id} 标记为写操作用例但未注明恢复/清理方式`);
    }
    if (!secWritePlan) err(`存在写操作用例 ${id}，但缺少「写操作与数据恢复计划」章节`);
    const wp = parseFirstTable(secWritePlan);
    const wpRow = wp.rows.find((r) => (r.__cells || []).some((c) => c.includes(id)));
    if (!wpRow) err(`${id} 为写操作用例，但未在「写操作与数据恢复计划」中登记`);
    else {
      const rec = cell(wpRow, '恢复方式');
      if (isEmptyValue(rec)) err(`${id} 在「写操作与数据恢复计划」中的恢复方式为空`);
    }
  }
  for (const issue of auditExpectation(expect, isWrite)) err(`${id} ${issue}`);

  for (const d of (cell(row, '测试数据').match(D_REF) || [])) row.__dRefs = (row.__dRefs || new Set()).add(d);
  for (const d of (stripHtml(`${step} ${cell(row, '前置条件')}`).match(D_REF) || [])) row.__dRefs = (row.__dRefs || new Set()).add(d);
}

if (!tcRows.length) err('测试用例清单为空（至少应有 1 条 TC）');

for (const ac of acIds) {
  if (!acCoveredByTC.has(ac)) err(`验收点 ${ac} 没有任何用例关联（请在 TC 的「关联验收点」关联它，或移入「未覆盖/待确认项」说明原因）`);
}
for (const row of tcTable.rows) {
  const refs = cell(row, '关联验收点').match(/AC-\d+/g) || [];
  for (const ac of refs) {
    if (!acIds.includes(ac)) { /* already reported above per TC */ }
  }
}

// ---------- 2.5 改动接口清单 ----------
if (secChanges) {
  const changeTable = parseFirstTable(secChanges);
  if (changeTable.header.length && changeTable.rows.length) {
    for (const row of changeTable.rows) {
      const api = stripHtml(cell(row, '接口'));
      const apiText = api.slice(0, 50);
      if (isEmptyValue(api)) { err('改动接口清单存在空「接口」行'); continue; }
      if (!/\/[A-Za-z0-9_\-/{}.]/.test(api)) warn(`改动接口「${apiText}」未写明 METHOD /path（建议写成 POST /v1/...）`);
      const loc = cell(row, '改动文件') || cell(row, '位置');
      if (isEmptyValue(loc)) err(`改动接口「${apiText}」缺少改动文件/位置`);
      const kind = cell(row, '改动性质');
      if (isEmptyValue(kind) || /待补|TBD/i.test(kind)) err(`改动接口「${apiText}」缺少改动性质（新增/修改/删除/受公共逻辑波及）`);
      const refs = cell(row, '关联用例').match(/TC-\d+/g) || [];
      if (!refs.length) err(`改动接口「${apiText}」未关联测试用例（改动的任意接口都必须至少关联 1 条 TC）`);
      for (const t of refs) {
        if (!tcIdsSeen.has(t)) err(`改动接口「${apiText}」关联了不存在的用例 ${t}`);
      }
    }
  } else {
    const body = secChanges.lines.join('\n').replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ').trim();
    if (!/无改动接口|无接口改动/.test(body)) {
      err('「改动接口清单」为空：须列出本次 git diff 改动的全部接口并逐行关联 TC；确实无接口改动则写「无改动接口（原因：...）」');
    } else if (!/原因|因为|仅|纯/.test(body)) {
      warn('「改动接口清单」写「无改动接口」建议补充原因');
    }
  }
}

// ---------- 3. 测试数据计划 ----------
const dataTable = parseFirstTable(secData);
const legacyDataTable = legacyDetected && dataTable.header.length > 0 && !dataTable.header.some((h) => h.includes('基线'));
const dataIds = new Set();
const dataRows = [];
for (const row of dataTable.rows) {
  const id = (cell(row, '数据编号').match(/D-\d+/) || [])[0];
  if (!id) continue;
  if (dataIds.has(id)) err(`测试数据编号重复: ${id}`);
  dataIds.add(id);
  dataRows.push(row);

  const src = cell(row, '来源');
  const status = cell(row, '当前状态');
  const how = cell(row, '造数方法');
  const afterCheck = cell(row, '造数后校验');
  const cleanup = cell(row, '恢复');
  const cleanupCheck = cell(row, '清理后校验');
  const isWriteData = /是|\[写\]/.test(cell(row, '是否写操作'));
  const baseline = cell(row, '基线');

  if (isEmptyValue(src)) err(`${id} 缺少来源（表/接口/页面/账号）`);
  if (isEmptyValue(status)) err(`${id} 缺少「当前状态与确认方式」`);
  if (isWriteData) {
    if (isEmptyValue(how)) err(`${id} 标记为写操作造数，但未写造数方法（步骤/接口/页面 + 入参 + 账号）`);
    if (!(hasPlaceholder(how) === false && !isEmptyValue(how))) err(`${id} 造数方法含占位符`);
    if (isEmptyValue(afterCheck)) err(`${id} 缺少「造数后校验」`);
    if (isEmptyValue(baseline)) {
      if (legacyDataTable) warn(`[LEGACY] ${id} 旧版数据表缺「造数前基线（脱敏）」列（按 WARN 兼容；后续请使用最新模板列）`);
      else err(`${id} 为写操作造数，缺少「造数前基线（脱敏）」（用于恢复核对）`);
    }
    if (isEmptyValue(cleanup)) err(`${id} 为写操作造数，缺少「恢复/清理」方式`);
    if (isEmptyValue(cleanupCheck)) {
      if (legacyDataTable) warn(`[LEGACY] ${id} 旧版数据表缺「清理后校验」列（按 WARN 兼容；后续请使用最新模板列）`);
      else err(`${id} 为写操作造数，缺少「清理后校验」`);
    }
  }
}

const referencedD = new Set();
for (const row of tcTable.rows) {
  for (const d of (row.__dRefs || [])) referencedD.add(d);
}
for (const d of referencedD) {
  if (!dataIds.has(d)) err(`用例引用的测试数据 ${d} 未在「测试数据来龙去脉与造数计划」中定义`);
}
for (const row of tcTable.rows) {
  const id = (cell(row, '编号').match(/TC-\d+/) || [])[0];
  if (!id) continue;
  const td = cell(row, '测试数据');
  if (isEmptyValue(td) || /^无$/.test(stripHtml(td))) {
    // 允许纯异常/无数据用例
  } else if (!/D-\d+/.test(td)) {
    warn(`${id} 的「测试数据」建议引用数据编号 D-xxx（当前: ${stripHtml(td).slice(0, 40)}）`);
  }
}

// ---------- 3.5 预期来源核对 / 数据状态矩阵 ----------
let oracleChecked = 0;
if (secOracle) {
  const oracleTable = parseFirstTable(secOracle);
  const body = secOracle.lines.join('\n').replace(/<!--[\s\S]*?-->/g, '').trim();
  if (!oracleTable.rows.length) {
    if (/无关键业务规则/.test(body) && /原因|因为|纯文案|纯样式/.test(body)) {
      oracleChecked++;
    } else {
      err('「预期来源核对」缺少表格或内容（关键规则必须逐行记录 design/apidoc 预期与独立核对来源；无关键业务规则须写「无关键业务规则（原因：...）」）');
    }
  } else {
    const hasPrimaryCol = oracleTable.header.some((h) => /TAPD|原型|PRD|需求/i.test(h));
    if (!hasPrimaryCol) err('「预期来源核对」缺少 TAPD/原型预期列（第一来源）；design/apidoc 只能作执行参考，不能作预期来源');
    for (const row of oracleTable.rows) {
      oracleChecked++;
      const rule = cell(row, '关键规则');
      const firstSource = cell(row, 'TAPD') || cell(row, '原型预期') || cell(row, 'PRD') || cell(row, '需求');
      const design = cell(row, 'design');
      const source = cell(row, '独立');
      const conclusion = cell(row, '核对结论') || cell(row, '结论');
      if (isEmptyValue(rule) || hasPlaceholder(rule)) err('「预期来源核对」存在关键规则为空或含占位符的行');
      if (isEmptyValue(firstSource) || hasPlaceholder(firstSource)) {
        err(`「预期来源核对」规则「${stripHtml(rule).slice(0, 30)}」缺少 TAPD/原型预期（第一来源）`);
      } else if (!/TAPD|原型|PRD|需求|story|test\/sources|画板|截图|子需求|字段/i.test(stripHtml(firstSource))) {
        err(`「预期来源核对」规则「${stripHtml(rule).slice(0, 30)}」TAPD/原型预期须引用 TAPD 字段/子需求/原型截图（不能只写 design/代码）`);
      }
      if (isEmptyValue(design) || hasPlaceholder(design)) err(`「预期来源核对」规则「${stripHtml(rule).slice(0, 30)}」缺少 design/apidoc 现状（执行参考）`);
      if (isEmptyValue(source) || hasPlaceholder(source)) {
        err(`「预期来源核对」规则「${stripHtml(rule).slice(0, 30)}」缺少独立核对来源`);
      } else if (!/原型|PRD|TAPD|需求|权威|枚举|数据库|\bDB\b|StarRocks|MySQL|真实数据|实测|抓包|接口实测|代码|服务端|资产服务|订单服务|前端|H5|用户确认|Product|接口返回/i.test(stripHtml(source))) {
        err(`「预期来源核对」规则「${stripHtml(rule).slice(0, 30)}」独立核对来源不足（需包含权威枚举/真实数据/原型/接口实测/其他端等独立来源，不能只写 design/apidoc）`);
      }
      if (isEmptyValue(conclusion) || hasPlaceholder(conclusion)) {
        err(`「预期来源核对」规则「${stripHtml(rule).slice(0, 30)}」缺少核对结论`);
      } else if (/待确认|未核对|不一致|待补充/.test(stripHtml(conclusion)) && !/已确认|用户确认|已按/.test(stripHtml(conclusion))) {
        err(`「预期来源核对」规则「${stripHtml(rule).slice(0, 30)}」存在未确认/不一致结论（须先 AskUserQuestion 确认并记录）`);
      } else if (!/一致|已按|已确认|用户确认|相符|修正|无需修改/.test(stripHtml(conclusion))) {
        err(`「预期来源核对」规则「${stripHtml(rule).slice(0, 30)}」核对结论不明确（应写一致/已按权威来源修正/用户确认）`);
      }
    }
  }
}

let stateMatrixChecked = 0;
const qualificationDetected = /可勾选|可提交|可操作|可编辑|可删除|可审核|可流转|仅[^。；\n]{0,24}可(?:操作|勾选|提交|编辑|删除|审核|流转|退款)|资格|状态前提/.test(text);
if (secStateMatrix) {
  const matrixTable = parseFirstTable(secStateMatrix);
  if (!matrixTable.rows.length) {
    err('「数据状态矩阵」缺少表格（必须列出正例/反例/边界/口径场景、数据编号、预期、覆盖 TC 与校验状态）');
  } else {
    const typeTexts = [];
    for (const row of matrixTable.rows) {
      stateMatrixChecked++;
      const scene = cell(row, '状态');
      const kind = cell(row, '类型');
      const dataRef = cell(row, '数据编号');
      const exp = cell(row, '预期');
      const tcRefs = cell(row, '覆盖用例').match(/TC-\d+/g) || [];
      const status = cell(row, '校验状态');
      const label = stripHtml(scene).slice(0, 30) || `第${stateMatrixChecked}行`;
      if (isEmptyValue(scene) || hasPlaceholder(scene)) err(`「数据状态矩阵」${label} 状态/场景为空或含占位符`);
      if (isEmptyValue(kind) || hasPlaceholder(kind)) err(`「数据状态矩阵」${label} 缺少类型（正例/反例/边界/口径）`);
      else if (!/正例|反例|边界|口径|正常|异常/.test(stripHtml(kind))) err(`「数据状态矩阵」${label} 类型需为 正例/反例/边界/口径`);
      else typeTexts.push(stripHtml(kind));
      const dRefs = dataRef.match(D_REF) || [];
      if (!dRefs.length) err(`「数据状态矩阵」${label} 缺少数据编号 D-xxx`);
      for (const d of dRefs) if (!dataIds.has(d)) err(`「数据状态矩阵」${label} 引用了未定义的测试数据 ${d}`);
      if (isEmptyValue(exp) || hasPlaceholder(exp)) err(`「数据状态矩阵」${label} 缺少预期`);
      if (!tcRefs.length) err(`「数据状态矩阵」${label} 未关联覆盖用例 TC-xxx`);
      for (const t of tcRefs) if (!tcIdsSeen.has(t)) err(`「数据状态矩阵」${label} 关联了不存在的用例 ${t}`);
      if (isEmptyValue(status) || hasPlaceholder(status)) {
        err(`「数据状态矩阵」${label} 缺少校验状态（只能填已验证/已覆盖）`);
      } else if (/阻塞|缺失|未验证|待补充|未执行|失败|待确认/.test(stripHtml(status)) || !/已验证|已覆盖|通过/.test(stripHtml(status))) {
        err(`「数据状态矩阵」${label} 校验状态为「${stripHtml(status).slice(0, 20)}」：阻塞/未验证/缺失项必须清零后才能提交（先换数据/造数/请用户确认）`);
      }
    }
    if (qualificationDetected) {
      if (!typeTexts.some((t) => /正例/.test(t))) err('「数据状态矩阵」涉及资格/状态前提，至少需要 1 行正例');
      if (!typeTexts.some((t) => /反例/.test(t))) err('「数据状态矩阵」涉及资格/状态前提，至少需要 1 行反例（拒绝态/非法状态）');
    }
  }
}

// ---------- 3.6 需求权威来源（TAPD/原型）采集记录 ----------
if (secSources) {
  const srcTable = parseFirstTable(secSources);
  const srcBody = secSources.lines.join('\n').replace(/<!--[\s\S]*?-->/g, '').trim();
  if (!srcTable.rows.length) {
    const hasFallback = /无\s*TAPD|无TAPD|无原型|未提供原型|原型.{0,12}(?:打不开|无法访问|未能访问|未获取)/.test(srcBody);
    if (!hasFallback || !/原因|因为|无法|不可用|未提供/.test(srcBody)) {
      err('「需求权威来源（TAPD/原型）采集记录」缺少表格（必须列出 story/子需求/字段/附件/原型渲染截图；确实无 TAPD/无原型时写明原因+用户确认）');
    } else if (!/用户确认|AskUserQuestion|已确认/.test(srcBody)) {
      err('「需求权威来源」无 TAPD/原型时须写明用户确认（AskUserQuestion）记录');
    }
  } else {
    for (const [idx, row] of srcTable.rows.entries()) {
      const item = cell(row, '来源项');
      const content = cell(row, '内容');
      const how = cell(row, '获取方式') || cell(row, '证据');
      const time = cell(row, '采集时间') || cell(row, '时间');
      const label = stripHtml(item).slice(0, 20) || `第${idx + 1}行`;
      if (isEmptyValue(item) || hasPlaceholder(item)) err(`「需求权威来源」${label} 来源项为空或含占位符`);
      if (isEmptyValue(content) || hasPlaceholder(content)) err(`「需求权威来源」${label} 缺少内容/摘要`);
      if (isEmptyValue(how) || hasPlaceholder(how)) err(`「需求权威来源」${label} 缺少获取方式/证据路径`);
      if (isEmptyValue(time) || hasPlaceholder(time)) err(`「需求权威来源」${label} 缺少采集时间`);
    }
    const all = srcTable.rows.map((r) => r.__cells.join(' ')).join('\n');
    const checks = [
      [/TAPD|story|需求单|需求ID/i, 'TAPD story 信息（story ID/标题/链接）'],
      [/子需求|子任务|get_stories_or_tasks|entity_relations|无子需求|无子story/i, '子需求采集（或无子需求说明）'],
      [/字段|验收标准|自定义字段|get_entity_custom_fields|get_stories_fields_info/i, '关键字段（验收标准/自定义字段）'],
      [/附件|get_entity_attachments|get_image|无附件/i, '附件清单（或无附件说明）'],
      [/原型|prototype|画板|无原型/i, '原型渲染截图（或无原型原因+用户确认）'],
    ];
    for (const [re, label] of checks) if (!re.test(all)) err(`「需求权威来源」缺少${label}`);
    const protoText = srcTable.rows.filter((r) => /原型|prototype|画板/i.test(r.__cells.join(' '))).map((r) => r.__cells.join(' ')).join('\n') || all;
    const protoFallback = /无原型|未提供原型|未提供.{0,6}原型|打不开|无法访问|未能访问|未获取/i.test(protoText);
    if (!protoFallback) {
      const refs = [...stripHtml(srcBody).matchAll(/test\/sources\/[^\s`'")|]+\.(?:png|jpe?g|webp|json)/gi)].map((m) => m[0]);
      if (!refs.length) err('「需求权威来源」原型项缺少渲染截图证据路径（如 test/sources/tapd-<storyId>/prototype-1.png）');
      for (const refPath of refs) {
        const abs = path.resolve(path.dirname(file), refPath);
        if (!fs.existsSync(abs)) err(`「需求权威来源」原型/来源截图证据文件不存在: ${refPath}`);
      }
    } else if (!/原因|因为|无法|不可用|未提供|不存在/i.test(protoText) || !/用户确认|AskUserQuestion|已确认/i.test(protoText)) {
      err('「需求权威来源」写明无原型/打不开时须写清原因与用户确认记录');
    }
  }
}

// ---------- 3.7 Oracle 反例检查 ----------
const p0TcIds = [];
for (const row of tcRows) {
  const id = (cell(row, '编号').match(/TC-\d+/) || [])[0];
  if (id && /^P0$/.test(stripHtml(cell(row, '优先级')))) p0TcIds.push(id);
}
if (secOracleCounter) {
  const ocTable = parseFirstTable(secOracleCounter);
  if (!ocTable.rows.length) {
    err('「Oracle 反例检查」缺少表格（每条 P0 用例须登记独立判定依据、可观察后置条件、错误实现反例、能区分错误实现=是）');
  } else {
    const seenP0 = new Set();
    for (const [idx, row] of ocTable.rows.entries()) {
      const cid = (cell(row, '用例').match(/TC-\d+/) || [])[0];
      const label = cid || `第${idx + 1}行`;
      const basis = cell(row, '依据');
      const post = cell(row, '后置');
      const counter = cell(row, '反例');
      const distinguish = cell(row, '区分');
      if (!cid) { err(`「Oracle 反例检查」${label} 缺少用例编号 TC-xxx`); continue; }
      if (!tcIdsSeen.has(cid)) err(`「Oracle 反例检查」引用了不存在的用例 ${cid}`);
      if (isEmptyValue(basis) || hasPlaceholder(basis)) {
        err(`「Oracle 反例检查」${cid} 缺少独立判定依据`);
      } else {
        const b = stripHtml(basis);
        const independent = /TAPD|原型|PRD|需求|权威|枚举|规则|真实数据|用户确认|截图|字段|story/i.test(b);
        if (!independent || (/design/i.test(b) && !independent)) err(`「Oracle 反例检查」${cid} 判定依据须来自 TAPD/原型/权威规则/真实数据，不能只用 design/代码`);
      }
      if (isEmptyValue(post) || hasPlaceholder(post)) {
        err(`「Oracle 反例检查」${cid} 缺少可观察后置条件`);
      } else if (!/状态|落库|回写|副作用|导出|一致性|页面|详情|列表|数据库|\bDB\b|刷新|持久化|文件|流水|金额|字段|消息|回调|统计|禁用|可见|请求体|错误码|业务码|返回码|拒绝|不返回|无.{0,4}数据|401|403|404/i.test(stripHtml(post))) {
        err(`「Oracle 反例检查」${cid} 可观察后置条件须为业务状态/落库/副作用/导出/页面等，不能只看 HTTP 200/成功提示`);
      }
      if (isEmptyValue(counter) || hasPlaceholder(counter) || stripHtml(counter).length < 6) {
        err(`「Oracle 反例检查」${cid} 缺少反例（须写清错误实现如何使本用例失败）`);
      }
      const dv = stripHtml(distinguish);
      if (!/^是/.test(dv) || /^否/.test(dv)) err(`「Oracle 反例检查」${cid} 能区分错误实现只能填「是」（当前: ${dv.slice(0, 20) || '空'}）`);
      if (p0TcIds.includes(cid)) seenP0.add(cid);
    }
    for (const p0 of p0TcIds) if (!seenP0.has(p0)) err(`P0 用例 ${p0} 未在「Oracle 反例检查」登记反例（须填独立判定依据/可观察后置条件/反例/能区分=是）`);
  }
}

// ---------- 3.8 独立评审记录 ----------
if (secIndependent) {
  const indTable = parseFirstTable(secIndependent);
  const indBody = secIndependent.lines.join('\n').replace(/<!--[\s\S]*?-->/g, '').trim();
  if (!indTable.rows.length) {
    err('「独立评审记录」缺少表格（须记录执行前用例评审 + 报告前证据复核两条独立子 Agent 评审）');
  } else {
    let hasCaseReview = false;
    let hasEvidenceReview = false;
    for (const [idx, row] of indTable.rows.entries()) {
      const stage = cell(row, '阶段');
      const stageText = stripHtml(stage);
      const reviewer = cell(row, '评审者') || cell(row, '评审人');
      const input = cell(row, '输入');
      const finding = cell(row, '发现');
      const action = cell(row, '采纳') || cell(row, '处理');
      const conclusion = cell(row, '结论') || cell(row, '结果');
      const label = stageText.slice(0, 20) || `第${idx + 1}行`;
      if (isEmptyValue(stage) || hasPlaceholder(stage)) err(`「独立评审记录」${label} 缺少评审阶段`);
      if (isEmptyValue(reviewer) || hasPlaceholder(reviewer)) err(`「独立评审记录」${label} 缺少评审者`);
      const selfCheck = /单\s*Agent|自检/i.test(`${reviewer} ${stageText}`);
      if (selfCheck) {
        if (!(/不可用|降级/i.test(`${reviewer} ${action} ${finding}`) && /用户确认|AskUserQuestion|已确认/i.test(indBody))) {
          err(`「独立评审记录」${label} 标注单 Agent 自检/降级时，须写明 Agent 不可用/降级原因并经用户确认（AskUserQuestion）`);
        }
      } else if (reviewer && !/子\s*Agent|Agent|独立/i.test(reviewer)) {
        err(`「独立评审记录」${label} 评审者须为独立子 Agent（Agent 工具独立上下文），降级须写原因+用户确认`);
      }
      if (isEmptyValue(input) || hasPlaceholder(input)) err(`「独立评审记录」${label} 缺少输入材料`);
      if (isEmptyValue(finding) || hasPlaceholder(finding)) err(`「独立评审记录」${label} 缺少主要发现`);
      if (isEmptyValue(action) || hasPlaceholder(action)) err(`「独立评审记录」${label} 缺少采纳/处理`);
      if (isEmptyValue(conclusion) || hasPlaceholder(conclusion)) {
        err(`「独立评审记录」${label} 缺少结论`);
      } else {
        const cv = stripHtml(conclusion);
        if (/不通过|未通过|失败|待处理|待修复|阻塞/.test(cv) && !/已补强|已修复|已采纳/.test(cv)) {
          err(`「独立评审记录」${label} 结论为「${cv.slice(0, 20)}」：未通过项必须处理完并更新结论后才能执行/提交`);
        } else if (!/通过|已补强|已采纳|已修复|一致/.test(cv)) {
          err(`「独立评审记录」${label} 结论须为 通过/已补强/不通过（当前: ${cv.slice(0, 20)}）`);
        }
      }
      if (/用例评审|用例|执行前/.test(stageText)) hasCaseReview = true;
      if (/证据复核|证据|报告前|报告/.test(stageText)) hasEvidenceReview = true;
    }
    if (!hasCaseReview) err('「独立评审记录」缺少「用例评审（执行前）」记录（独立子 Agent 评审 test-cases.md）');
    if (!hasEvidenceReview) err('「独立评审记录」缺少「证据复核（报告前）」记录（独立子 Agent 复核 test-report/证据）');
  }
}

// ---------- 4. 覆盖自检 ----------
if (secCoverage) {
  const cov = parseFirstTable(secCoverage);
  const dims = ['正常流程', '边界与校验', '异常与权限', '数据一致性', '回归影响', '幂等/并发'];
  const rowsText = cov.rows.map((r) => r.__cells.join(' '));
  if (!cov.rows.length) err('「覆盖自检」缺少表格');
  for (const dim of dims) {
    const idx = rowsText.findIndex((t) => t.includes(dim));
    if (idx === -1) { err(`「覆盖自检」缺少维度「${dim}」`); continue; }
    const cells = cov.rows[idx].__cells;
    const body = cells.slice(1).join(' ').trim();
    if (!body || /^(-|—|无)$/.test(stripHtml(body))) err(`「覆盖自检」维度「${dim}」未填写覆盖用例或 N/A 原因`);
    if (/N\/A|不适用/i.test(body) && !/原因|因|无此|不涉及|无相关/.test(body)) {
      err(`「覆盖自检」维度「${dim}」写 N/A/不适用 时必须写明原因`);
    }
    if (/待补|TBD|TODO/i.test(body)) err(`「覆盖自检」维度「${dim}」含待补充内容`);
  }
  // 资格/状态前提类用例提醒：不强制旧文件补行，但提示按 design.md《操作资格判定表》覆盖正反例
  if (/可勾选|可提交|可操作|可编辑|可删除|可审核|可流转|仅[^。；\n]{0,24}可(?:操作|勾选|提交|编辑|删除|审核|流转|退款)/.test(text)) {
    const hasQualRow = cov.rows.some((r) => /操作资格|状态前提|资格判定/.test(r.__cells.join(' ')));
    if (!hasQualRow) {
      warn('检测到操作资格/状态前提判定：建议在「覆盖自检」补充「操作资格/状态前提」维度，并按 design.md《操作资格判定表》覆盖各状态维度正例+反例（取消/未付款/关闭/过期/无权限等）');
    }
  }
}

// ---------- 4.5 负面/边界与数据一致性覆盖（强制） ----------
const tcCombinedText = (row) => stripHtml(row.__cells.join(' '));
const negativeRe = /反例|异常|负向|边界|非法|缺失|为空|空值|null|未登录|无权限|越权|不存在|重复|幂等|并发|取消|未付款|待支付|关闭|过期|删除|冻结|撤销|禁用|不可|失败|错误|拒绝|超限|越界|401|403|404|400|5\d\d/i;
const consistencyRe = /一致|相同|等于|合计|跨端|落库|回库|回读|\bDB\b|数据库|导出文件|刷新|重查|持久化|详情.{0,6}列表|列表.{0,6}详情|统计|回显|最终态/;
const uncoveredBodyForCheck = secUncovered ? secUncovered.lines.join('\n').replace(/<!--[\s\S]*?-->/g, '') : '';
for (const ac of acIds) {
  const acRows = tcRows.filter((row) => (cell(row, '关联验收点').match(/AC-\d+/g) || []).includes(ac));
  const hasNegative = acRows.some((row) => negativeRe.test(tcCombinedText(row)));
  if (!hasNegative) {
    const confirmedSkip = uncoveredBodyForCheck.includes(ac) && /确认|同意|AskUserQuestion/.test(uncoveredBodyForCheck);
    if (!confirmedSkip) err(`验收点 ${ac} 缺少负面/异常/边界用例（至少 1 条；确不适用须移入「未覆盖/待确认项」写明原因并经用户确认）`);
  }
}
const businessTextForCheck = `${tcRows.map(tcCombinedText).join('\n')}\n${acTable.rows.map((r) => stripHtml(r.__cells.join(' '))).join('\n')}`;
const needConsistency = /列表|详情|统计|导出|落库|回写|数据库|\bDB\b|订单|退款|回调|分页|状态流转|提交后|保存后|修改后/.test(businessTextForCheck);
if (needConsistency) {
  const consistencyRows = tcRows.filter((row) => consistencyRe.test(tcCombinedText(row)));
  if (!consistencyRows.length) err('需求涉及列表/详情/统计/导出/落库/写操作，缺少数据一致性/最终态用例（须断言跨端一致、落库/回读、导出内容或刷新后持久化）');
  if (secCoverage) {
    const covForConsistency = parseFirstTable(secCoverage);
    const consistencyRow = covForConsistency.rows.find((r) => r.__cells.join(' ').includes('数据一致性'));
    if (consistencyRow) {
      const consistencyBody = consistencyRow.__cells.slice(1).join(' ').trim();
      if (!/TC-\d+/.test(consistencyBody)) err('「覆盖自检」维度「数据一致性」须关联具体 TC-xxx');
      if (/N\/A|不适用/i.test(consistencyBody)) err('需求涉及列表/详情/统计/导出/落库/写操作时「覆盖自检」的「数据一致性」不得写 N/A');
    }
  }
}

// ---------- 4.6 改动分支 × 用例矩阵（强制） ----------
if (secDiffMatrix) {
  const dmTable = parseFirstTable(secDiffMatrix);
  const dmBody = secDiffMatrix.lines.join('\n').replace(/<!--[\s\S]*?-->/g, '').trim();
  const noDiffFallback = /无(?:代码)?(?:分支)?改动|无代码改动|无分支改动|无代码变更/.test(dmBody) && /原因|因为|纯文档|纯配置|仅文档|无代码/.test(dmBody);
  if (!dmTable.rows.length) {
    if (!noDiffFallback) err('「改动分支×用例矩阵」缺少表格（须按 git diff 逐个分支/条件/枚举/字段/SQL/公共逻辑波及面/前端交互登记并映射 TC；无代码改动须写明「无代码分支改动（原因：...）」）');
  } else {
    for (const [idx, row] of dmTable.rows.entries()) {
      const loc = cell(row, '改动位置') || cell(row, '位置');
      const type = cell(row, '类型');
      const point = cell(row, '改动点') || cell(row, '分支');
      const impact = cell(row, '影响面') || cell(row, '影响');
      const tcCell = cell(row, '覆盖用例') || cell(row, '用例');
      const label = stripHtml(loc).slice(0, 30) || `第${idx + 1}行`;
      if (isEmptyValue(loc) || hasPlaceholder(loc)) err(`「改动分支×用例矩阵」${label} 缺少改动位置（文件:行）`);
      if (isEmptyValue(type) || hasPlaceholder(type)) err(`「改动分支×用例矩阵」${label} 缺少改动类型（接口/分支/枚举/字段/SQL/公共逻辑/配置/前端等）`);
      else if (!/接口|分支|条件|枚举|字段|SQL|Mapper|公共|配置|缓存|任务|前端|路由|组件|样式|文案|校验/i.test(stripHtml(type))) err(`「改动分支×用例矩阵」${label} 改动类型无法识别（需标明接口/分支/枚举/字段/SQL/公共逻辑/配置/前端等）`);
      if (isEmptyValue(point) || hasPlaceholder(point)) err(`「改动分支×用例矩阵」${label} 缺少改动点/分支条件`);
      if (isEmptyValue(impact) || hasPlaceholder(impact)) err(`「改动分支×用例矩阵」${label} 缺少影响面（接口/页面/调用方）`);
      const tcs = stripHtml(tcCell).match(/TC-\d+/g) || [];
      if (!tcs.length) err(`「改动分支×用例矩阵」${label} 未关联覆盖用例 TC-xxx（条件两侧/枚举值/影响面均须覆盖或说明不可覆盖原因）`);
      for (const t of tcs) if (!tcIdsSeen.has(t)) err(`「改动分支×用例矩阵」${label} 关联了不存在的用例 ${t}`);
    }
    if (secChanges && !uiMode) {
      const chTable = parseFirstTable(secChanges);
      const dmAll = dmTable.rows.map((r) => r.__cells.join(' ')).join('\n');
      for (const row of chTable.rows) {
        const api = stripHtml(cell(row, '接口'));
        if (isEmptyValue(api) || /无改动接口|无接口改动/.test(api)) continue;
        const pathMatch = api.match(/\/[A-Za-z0-9_\-/{}.]+/);
        if (pathMatch && !dmAll.includes(pathMatch[0])) {
          err(`改动接口 ${pathMatch[0]} 未在「改动分支×用例矩阵」出现（须登记其改动分支/字段/影响面并关联 TC）`);
        }
      }
    }
  }
}

// ---------- 4.7 历史 bug 模式库适用性检查（强制） ----------
if (secBugPatterns) {
  const bpTable = parseFirstTable(secBugPatterns);
  if (!bpTable.rows.length) {
    err('「历史 bug 模式库适用性检查」缺少表格（须逐项填写 BP-01~BP-15 是否适用、对应用例或不适用原因）');
  } else {
    const seenBp = new Set();
    for (const row of bpTable.rows) {
      const id = (cell(row, '编号').match(/BP-\d+/) || [])[0];
      if (!id) continue;
      if (seenBp.has(id)) err(`「历史 bug 模式库」重复行: ${id}`);
      seenBp.add(id);
      const name = cell(row, '模式');
      const appliesRaw = stripHtml(cell(row, '适用') || cell(row, '是否适用'));
      const tcCell = cell(row, '用例') || cell(row, 'TC');
      const reason = cell(row, '原因') || cell(row, '说明');
      if (isEmptyValue(name) || hasPlaceholder(name)) err(`「历史 bug 模式库」${id} 缺少模式名称`);
      if (isEmptyValue(appliesRaw) || hasPlaceholder(appliesRaw)) {
        err(`「历史 bug 模式库」${id} 缺少是否适用（是/否）`);
      } else if (/^是|适用/.test(appliesRaw) && !/不适用|^否/.test(appliesRaw)) {
        const tcs = stripHtml(tcCell).match(/TC-\d+/g) || [];
        if (!tcs.length) err(`「历史 bug 模式库」${id} 适用但未关联对应用例 TC-xxx`);
        for (const t of tcs) if (!tcIdsSeen.has(t)) err(`「历史 bug 模式库」${id} 关联了不存在的用例 ${t}`);
      } else if (/^否|不适用/.test(appliesRaw)) {
        if (isEmptyValue(reason) || hasPlaceholder(reason)) err(`「历史 bug 模式库」${id} 不适用但未填写原因`);
      } else {
        err(`「历史 bug 模式库」${id} 「是否适用」须填 是/否（当前: ${appliesRaw.slice(0, 20)}）`);
      }
    }
    for (const id of requiredBugPatternIds) if (!seenBp.has(id)) err(`「历史 bug 模式库」缺少 ${id} 行（内置 BP-01~BP-15 与团队模式库全部 BP-xx 须逐项判定）`);
  }
}

// ---------- 5. 未覆盖/待确认项 ----------
if (secUncovered) {
  const body = secUncovered.lines.join('\n').replace(/<!--[\s\S]*?-->/g, '').trim();
  if (!body) err('「未覆盖/待确认项」为空（无则写「无」）');
  if (/待确认/.test(body) && !/用户已确认|确认结果|已澄清|已采纳|确认后/.test(body)) {
    warn('「未覆盖/待确认项」仍含「待确认」项，执行前须先用 AskUserQuestion 与用户确认并记录结论');
  }
}

// ---------- 6. 用户确认记录 ----------
if (secConfirm) {
  const body = secConfirm.lines.join('\n').replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ').trim();
  if (isEmptyValue(body) || hasPlaceholder(body)) {
    err('「用户确认记录」未填写（用例范围/预期/造数计划/写操作授权必须经 AskUserQuestion 确认后记录）');
  }
  const hasTC = /TC-\d+|用例|范围/.test(body);
  const hasData = /D-\d+|造数|测试数据/.test(body);
  const hasAsk = /AskUserQuestion|确认/.test(body);
  if (!hasTC || !hasData || !hasAsk) {
    err('「用户确认记录」需写清：确认时间与方式（AskUserQuestion）、确认的用例范围/优先级、确认的造数计划/授权范围与用户调整项');
  }
}

// ---------- 7. cases.json 联动校验 ----------
const BUILTIN_TEMPLATE_VARS = new Set(['zbId', 'accountId', 'encryptUserId', 'h5PageUrl', 'runId']);
function collectTemplateVars(value, out = new Set()) {
  if (typeof value === 'string') {
    const re = /\{\{\s*([\w.-]+)\s*\}\}/g;
    let m;
    while ((m = re.exec(value))) out.add(m[1]);
  } else if (Array.isArray(value)) {
    for (const v of value) collectTemplateVars(v, out);
  } else if (value && typeof value === 'object') {
    for (const k of Object.keys(value)) collectTemplateVars(value[k], out);
  }
  return out;
}
let casesChecked = 0;
const casesFileArg = args.cases && args.cases !== true ? String(args.cases) : null;
const autoCasesPath = path.join(path.dirname(file), 'test', 'cases.json');
const casesFile = casesFileArg ? path.resolve(casesFileArg) : (fs.existsSync(autoCasesPath) ? autoCasesPath : null);
if (casesFileArg && !fs.existsSync(casesFile)) {
  err(`--cases 指定的文件不存在: ${casesFile}`);
} else if (casesFile && fs.existsSync(casesFile)) {
  const relCases = path.relative(path.dirname(file), casesFile).replace(/\\/g, '/');
  let casesDoc = null;
  try { casesDoc = JSON.parse(fs.readFileSync(casesFile, 'utf8')); } catch (e) {
    err(`cases.json 解析失败 (${relCases}): ${e.message}`);
  }
  if (casesDoc) {
    const isArr = Array.isArray(casesDoc);
    const phases = [
      { name: 'baseline', list: !isArr && Array.isArray(casesDoc.baseline) ? casesDoc.baseline : [] },
      { name: 'setup', list: !isArr && Array.isArray(casesDoc.setup) ? casesDoc.setup : [] },
      { name: 'main', list: isArr ? casesDoc : (Array.isArray(casesDoc.cases) ? casesDoc.cases : null) },
      { name: 'cleanup', list: !isArr && Array.isArray(casesDoc.cleanup) ? casesDoc.cleanup : [] },
    ];
    if (!Array.isArray(phases[2].list)) {
      err(`cases.json 缺少 cases 数组 (${relCases})`);
      phases[2].list = [];
    }
    const seenCaseIds = new Set();
    const providedVars = new Set(BUILTIN_TEMPLATE_VARS);
    for (const phase of phases) {
      for (const c of phase.list) {
        if (!c || typeof c !== 'object') { err(`cases.json 存在非对象用例 (${relCases})`); continue; }
        const cid = c.id === undefined || c.id === null ? '' : String(c.id).trim();
        if (!cid) { err(`cases.json 存在缺少 id 的用例 (${relCases})`); continue; }
        casesChecked++;
        if (seenCaseIds.has(cid)) err(`cases.json 用例 ID 重复: ${cid}`);
        seenCaseIds.add(cid);
        if (phase.name === 'baseline' && c.write === true) {
          err(`cases.json baseline 用例 ${cid} 不允许 write:true（baseline 仅做只读基线断言）`);
        }
        if (!c.method || !c.path) err(`cases.json 用例 ${cid} 缺少 method 或 path`);
        if (/^TC-\d+$/i.test(cid) && !tcIdsSeen.has(cid)) {
          err(`cases.json 用例 ${cid} 在 test-cases.md 用例清单中不存在（编号不一致）`);
        }
        const row = tcRowById.get(cid);
        if (row) {
          const docWrite = /\[写\]|^是$|是/.test(cell(row, '是否写操作'));
          if (docWrite && c.write !== true) {
            err(`${cid} 在 test-cases.md 标为写操作，但 cases.json 未声明 "write":true（会绕过 runner 写操作门禁）`);
          }
          if (!docWrite && c.write === true) {
            warn(`${cid} 在 cases.json 声明 write:true，但 test-cases.md 未标为 [写]，请同步用例文档`);
          }
        }
        if (phase.name === 'main' && c.expect && typeof c.expect === 'object') {
          for (const issue of auditCaseExpect(cid, c.expect)) err(`${cid}（cases.json）${issue}`);
        }
        const refs = collectTemplateVars({ path: c.path, query: c.query, headers: c.headers, body: c.body, expect: c.expect });
        for (const v of refs) {
          if (!providedVars.has(v)) {
            err(`cases.json 用例 ${cid} 引用了未提供的模板变量 {{${v}}}（需为内置变量、setup 或前序用例 extract 提供）`);
          }
        }
        if (c.extract && typeof c.extract === 'object') {
          for (const k of Object.keys(c.extract)) providedVars.add(k);
        }
      }
    }
  }
}

// ---------- 输出 ----------
const result = {
  ok: errors.length === 0,
  file,
  stats: {
    ac: acIds.length,
    tc: tcRows.length,
    data: dataRows.length,
    oracle: oracleChecked,
    stateMatrix: stateMatrixChecked,
    cases: casesChecked,
    errors: errors.length,
    warnings: warnings.length,
  },
  errors,
  warnings,
};
if (args.json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`[reqsop-selftest] check-testcases file=${relFile} ac=${result.stats.ac} tc=${result.stats.tc} data=${result.stats.data} oracle=${result.stats.oracle} stateMatrix=${result.stats.stateMatrix} cases=${result.stats.cases}`);
  for (const w of warnings) console.log('[WARN] ' + w);
  for (const e of errors) console.log('[ERROR] ' + e);
  console.log(errors.length ? `[FAIL] ${errors.length} errors` : '[OK] test-cases 完整性校验通过');
}
process.exit(errors.length ? 1 : 0);
