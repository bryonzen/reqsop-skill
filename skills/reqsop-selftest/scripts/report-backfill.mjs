#!/usr/bin/env node
/**
 * reqsop-selftest 测试报告回填辅助（零依赖）
 * 读取 api-summary.json 或 ui-summary.json，自动回填：
 *   - test-report.md 用例结果表「证据」列（支持多证据路径）与可选「结果」列；缺失的用例行按 test-cases.md 自动追加
 *   - test-report.md 概览「统计项/数量」表（优先按回填后的报告结果表统计，兼容两种形态）
 *   - test-report.md 缺陷清单：--defects 批量新增/更新缺陷块，并自动重算「缺陷级别」汇总表
 *   - test-report.md 回归记录（自动推断或使用 --round，倒序插入/替换本轮 `### 第 N 轮` 记录块；已有更详细的同轮记录不覆盖）
 *   - test-cases.md 用例表「证据规划」列（可选）
 *   - tasks.md 索引表与任务子文件：--task-spec 批量写入/更新任务分组与 `- [ ] <id> 【测试修复|T-xxx】...` 条目
 *   - state.md 交接卡（存在或 --state 指定时：最后更新/阶段轮次/未关闭项测试结果）
 *   - --snippet 在 stdout 输出回归记录 Markdown 草稿；--dry-run 只预览不写文件
 * 不修改「用户补充」等用户维护章节。
 *
 * 用法：
 *   node scripts/report-backfill.mjs --summary <api-summary.json|ui-summary.json> [--report <test-report.md>]
 *     [--test-cases <test-cases.md>] [--state <state.md>] [--evidence-prefix <test/<runId>/>]
 *     [--defects <defects.json>] [--task-spec <task.json> --tasks <tasks.md>]
 *     [--update-result] [--round <N>] [--date <YYYY-MM-DD>] [--skip-round-record] [--skip-state]
 *     [--force-round-record] [--snippet] [--dry-run] [--json]
 *
 * 参数名支持 kebab-case 与 camelCase；未知参数或缺少取值直接报错退出（退出码 1）。
 */
import fs from 'node:fs';
import path from 'node:path';

const BOOLEAN_OPTIONS = new Set(['help', 'update-result', 'snippet', 'dry-run', 'json', 'skip-round-record', 'skip-state', 'force-round-record']);
const VALUE_OPTIONS = new Set(['summary', 'report', 'test-cases', 'state', 'evidence-prefix', 'round', 'date', 'defects', 'task-spec', 'tasks']);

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
  console.log(`reqsop-selftest 测试报告回填辅助

用法:
  node scripts/report-backfill.mjs --summary <api-summary.json|ui-summary.json> [--report <test-report.md>]
    [--test-cases <test-cases.md>] [--state <state.md>] [--evidence-prefix <test/<runId>/>]
    [--defects <defects.json>] [--task-spec <task.json> --tasks <tasks.md>]
    [--update-result] [--round <N>] [--date <YYYY-MM-DD>] [--skip-round-record] [--skip-state]
    [--force-round-record] [--snippet] [--dry-run] [--json]

回填内容:
  - test-report.md 用例结果表：证据列（支持多证据）/ 结果列（--update-result），缺失行按 test-cases.md 自动追加
  - test-report.md 概览统计表：按更新后的报告结果表自动统计（无报告时用 summary counts）
  - test-report.md 缺陷清单：--defects 批量 upsert 缺陷块并按缺陷块自动重算「缺陷级别」汇总表
  - test-report.md 回归记录：本轮自动推断（或 --round）倒序插入/替换「第 N 轮」记录块（已有更详细同轮记录保留，--force-round-record 强制覆盖；--skip-round-record 跳过）
  - test-cases.md 用例表：证据规划列（沿用 --evidence-prefix 生成路径）
  - tasks.md 与任务子文件：--task-spec 批量更新索引表行与任务子文件 '- [ ] <id> 【测试修复|T-xxx】...' 条目（幂等，已勾选状态保留）
  - state.md：最后更新日期/当前阶段轮次/未关闭项「测试结果（第 N 轮，runId）」（存在或 --state 指定；--skip-state 跳过）
  - --snippet 输出回归记录草稿；--dry-run 仅预览不写文件；不修改「用户补充」等章节`);
}

function stripCell(cell) { return String(cell || '').trim().replace(/`/g, '').trim(); }

function findResultCol(header) {
  const exact = header.findIndex((h) => /^(结果|测试结果|执行结果|状态|覆盖状态)$/.test(stripCell(h).replace(/\*\*/g, '')));
  if (exact > -1) return exact;
  return header.findIndex((h) => {
    const name = stripCell(h).replace(/\*\*/g, '');
    return /结果|状态/.test(name) && !/是否|预期|证据核验/.test(name);
  });
}

function splitTableLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed.startsWith('|')) return null;
  const inner = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return inner.split('|').map((c) => c.trim());
}

function isSeparatorRow(cells) {
  return Array.isArray(cells) && cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
}

function joinTableLine(cells) {
  return '| ' + cells.map((c) => String(c).trim()).join(' | ') + ' |';
}

function buildCommentMask(lines) {
  const masked = [];
  let inComment = false;
  for (const line of lines) {
    let out = '';
    let i = 0;
    while (i < line.length) {
      if (inComment) {
        const end = line.indexOf('-->', i);
        if (end === -1) { i = line.length; } else { inComment = false; i = end + 3; }
      } else {
        const start = line.indexOf('<!--', i);
        if (start === -1) { out += line.slice(i); i = line.length; } else { out += line.slice(i, start); inComment = true; i = start + 4; }
      }
    }
    masked.push(out);
  }
  return masked;
}

function parseTables(markdown) {
  const lines = markdown.split(/\r?\n/);
  const masked = buildCommentMask(lines);
  const tables = [];
  for (let i = 0; i < lines.length; i++) {
    const header = splitTableLine(masked[i]);
    if (!header) continue;
    const sep = splitTableLine(masked[i + 1] || '');
    if (!isSeparatorRow(sep)) continue;
    let end = i + 2;
    while (end < lines.length && splitTableLine(masked[end])) end++;
    const rows = [];
    for (let k = i + 2; k < end; k++) rows.push({ lineIndex: k, cells: splitTableLine(masked[k]) });
    tables.push({ header, startLine: i, endLine: end, rows });
    i = end - 1;
  }
  return tables;
}

function updateMarkdownTables(markdown, updateFn) {
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
  const lines = markdown.split(/\r?\n/);
  const changes = [];
  for (const table of parseTables(markdown)) {
    for (const row of table.rows) {
      const res = updateFn(row.cells, table.header);
      if (res && res.cells) {
        lines[row.lineIndex] = joinTableLine(res.cells);
        if (res.change) changes.push(res.change);
      }
    }
  }
  return { text: lines.join(eol), changes };
}

// ---------- 缺陷清单 / 任务回写辅助（--defects / --task-spec） ----------
const DEFECT_LABEL_ORDER = ['级别', '关联用例', '负责人', '位置', '复现步骤', '预期结果', '实际结果', '影响范围', '处理建议', '状态'];
const DEFECT_FIELD_ALIAS = {
  level: '级别', cases: '关联用例', relatedCases: '关联用例', owner: '负责人', location: '位置', steps: '复现步骤',
  expected: '预期结果', actual: '实际结果', impact: '影响范围', suggestion: '处理建议', status: '状态',
  级别: '级别', 关联用例: '关联用例', 负责人: '负责人', 位置: '位置', 复现步骤: '复现步骤',
  预期结果: '预期结果', 实际结果: '实际结果', 影响范围: '影响范围', 处理建议: '处理建议', 状态: '状态',
};

function defectCellValue(v) {
  return String(v ?? '').trim().replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|');
}

function findDefectSection(lines, masked) {
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s+/.test(masked[i]) && /缺陷清单|缺陷列表/.test(masked[i])) {
      let end = lines.length;
      for (let j = i + 1; j < lines.length; j++) if (/^##\s+/.test(masked[j])) { end = j; break; }
      return { start: i, end };
    }
  }
  return null;
}

function parseDefectBlocks(markdown) {
  const lines = String(markdown).split(/\r?\n/);
  const masked = buildCommentMask(lines);
  const section = findDefectSection(lines, masked);
  if (!section) return { section: null, blocks: [] };
  const blocks = [];
  let cur = null;
  for (let i = section.start + 1; i < section.end; i++) {
    const h = masked[i].match(/^###\s+(T-\d+)\b(.*)$/);
    if (h) {
      if (cur) cur.end = i;
      cur = { id: h[1], title: h[2].trim(), start: i, end: section.end, fields: new Map() };
      blocks.push(cur);
      continue;
    }
    if (cur && /^###\s+/.test(masked[i])) {
      cur.end = i;
      cur = null;
      continue;
    }
    if (!cur) continue;
    const cells = splitTableLine(masked[i]);
    if (!cells || cells.length < 2 || isSeparatorRow(cells)) continue;
    const label = stripCell(cells[0]).replace(/\*\*/g, '');
    if (!label || label === '项' || cur.fields.has(label)) continue;
    cur.fields.set(label, cells.slice(1).join(' | ').trim());
  }
  return { section, blocks };
}

function renderDefectBlockLines(id, title, fields) {
  const out = [`### ${id}${title ? ' ' + title : ''}`, '', '| 项 | 内容 |', '|----|------|'];
  for (const [label, val] of fields) out.push(`| ${label} | ${val} |`);
  return out;
}

function applyDefectsToReport(text, defects) {
  const changes = [];
  const warnings = [];
  let curText = text;
  for (const raw of defects) {
    if (!raw || typeof raw !== 'object') continue;
    const id = String(raw.id || raw.caseId || '').trim();
    if (!/^T-\d+$/.test(id)) throw new Error(`defects JSON 项缺少合法 id（T-001…）`);
    const eol = curText.includes('\r\n') ? '\r\n' : '\n';
    const lines = curText.split(/\r?\n/);
    const parsed = parseDefectBlocks(curText);
    if (!parsed.section) {
      warnings.push('未找到「## …缺陷清单」章节，跳过 --defects 写入');
      return { text: curText, changes, warnings };
    }
    const exist = parsed.blocks.find((b) => b.id === id);
    const fields = new Map();
    if (exist) for (const [k, v] of exist.fields) fields.set(k, v);
    let evidence = '';
    for (const [key, val] of Object.entries(raw)) {
      if (key === 'id' || key === 'title' || key === 'caseId') continue;
      if (key === 'evidence') { evidence = val; continue; }
      if (val === undefined || val === null || String(val).trim() === '') continue;
      const label = DEFECT_FIELD_ALIAS[key] || (/^[\u4e00-\u9fa5]/.test(key) ? key : '');
      if (!label) continue;
      fields.set(label, defectCellValue(val));
    }
    if (evidence !== undefined && evidence !== null && String(evidence).trim() !== '') {
      const ev = defectCellValue(evidence);
      const actualVal = fields.get('实际结果') || '';
      if (actualVal && !actualVal.includes(ev)) fields.set('实际结果', actualVal + '<br>证据：' + ev);
      else if (!actualVal) fields.set('实际结果', '证据：' + ev);
    }
    const ordered = new Map();
    for (const label of DEFECT_LABEL_ORDER) if (fields.has(label)) ordered.set(label, fields.get(label));
    for (const [label, val] of fields) if (!ordered.has(label)) ordered.set(label, val);
    const title = raw.title !== undefined ? String(raw.title).trim() : (exist ? exist.title : '');
    const blockLines = renderDefectBlockLines(id, title, ordered);
    if (exist) {
      let bEnd = exist.end;
      while (bEnd > exist.start + 1 && lines[bEnd - 1].trim() === '') bEnd--;
      const currentBlock = lines.slice(exist.start, bEnd).map((l) => l.replace(/\s+$/, ''));
      if (JSON.stringify(currentBlock) === JSON.stringify(blockLines)) continue;
      const rest = lines.slice(bEnd);
      const next = [...lines.slice(0, exist.start), ...blockLines];
      if (rest.length && rest[0].trim() !== '') next.push('');
      next.push(...rest);
      curText = next.join(eol);
      changes.push(`report: 缺陷 ${id} 已更新`);
    } else {
      let insertAt = parsed.section.end;
      while (insertAt > parsed.section.start + 1 && lines[insertAt - 1].trim() === '') insertAt--;
      const next = [...lines.slice(0, insertAt), '', ...blockLines, ...lines.slice(insertAt)];
      curText = next.join(eol);
      changes.push(`report: 缺陷 ${id} 已新增`);
    }
  }
  return { text: curText, changes, warnings };
}

function defectLevelCategory(text) {
  if (/阻断/.test(text)) return '阻断';
  if (/严重/.test(text)) return '严重';
  if (/建议/.test(text)) return '建议';
  return '待确认';
}

function defectStatusCategory(text) {
  const s = String(text || '');
  if (/已修复/.test(s)) return 'fixed';
  if (/忽略/.test(s)) return 'ignored';
  if (/待确认/.test(s) && !/采纳/.test(s)) return 'pending';
  return 'adopted';
}

function updateDefectSummaryTable(text, warnings) {
  const parsed = parseDefectBlocks(text);
  if (!parsed.blocks.length) return { text, changes: [] };
  const stats = {};
  for (const cat of ['阻断', '严重', '建议', '待确认']) stats[cat] = { total: 0, adopted: 0, ignored: 0, fixed: 0, pending: 0 };
  for (const b of parsed.blocks) {
    const cat = defectLevelCategory(b.fields.get('级别') || '');
    const st = defectStatusCategory(b.fields.get('状态') || '');
    stats[cat].total++;
    stats[cat][st]++;
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const tables = parseTables(text);
  const tbl = tables.find((t) => t.header.some((h) => /缺陷级别/.test(h)) && t.header.some((h) => /数量/.test(h)));
  if (!tbl) {
    warnings.push('未找到「缺陷级别」汇总表，未更新缺陷统计');
    return { text, changes: [] };
  }
  const header = tbl.header.map((h) => stripCell(h).replace(/\*\*/g, ''));
  const idx = {
    total: header.findIndex((h) => /^数量$/.test(h)),
    adopted: header.findIndex((h) => /采纳/.test(h)),
    ignored: header.findIndex((h) => /^忽略$/.test(h)),
    fixed: header.findIndex((h) => /^已修复$/.test(h)),
    pending: header.findIndex((h) => /待确认/.test(h)),
  };
  const changes = [];
  for (const row of tbl.rows) {
    const label = stripCell(row.cells[0] || '');
    let cat = '';
    if (/阻断/.test(label)) cat = '阻断';
    else if (/严重/.test(label)) cat = '严重';
    else if (/建议/.test(label)) cat = '建议';
    else if (/待确认|环境/.test(label)) cat = '待确认';
    if (!cat) continue;
    const s = stats[cat];
    const next = row.cells.slice();
    let changed = false;
    const set = (i, val) => {
      if (i > -1 && String(next[i]).trim() !== String(val)) { next[i] = String(val); changed = true; }
    };
    set(idx.total, s.total);
    set(idx.adopted, s.adopted);
    set(idx.ignored, s.ignored);
    set(idx.fixed, s.fixed);
    set(idx.pending, s.pending);
    if (changed) {
      lines[row.lineIndex] = joinTableLine(next);
      changes.push(`report: 缺陷汇总「${label}」已按缺陷清单重算`);
    }
  }
  return { text: lines.join(eol), changes };
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function applyTaskSpecToTasks(tasksPath, spec) {
  const changes = [];
  const warnings = [];
  const fileWrites = [];
  const tasksText = fs.readFileSync(tasksPath, 'utf8');
  const eol = tasksText.includes('\r\n') ? '\r\n' : '\n';
  const lines = tasksText.split(/\r?\n/);
  const tables = parseTables(tasksText);
  const table = tables.find((t) => t.header.some((h) => /^组$/.test(stripCell(h).replace(/\*\*/g, '')))
    && t.header.some((h) => /状态|子文件/.test(stripCell(h))));
  if (table) {
    const header = table.header.map((h) => stripCell(h).replace(/\*\*/g, ''));
    const col = (re) => header.findIndex((h) => re.test(h));
    const idxGroup = col(/^组$/);
    const rowMap = [
      [/模块/, spec.module],
      [/所属项目/, spec.project],
      [/负责人/, spec.owner],
      [/工时/, spec.effort !== undefined ? String(spec.effort) : undefined],
      [/依赖/, spec.dependencies],
      [/状态/, spec.status],
      [/子文件|文件/, spec.link !== undefined ? spec.link : (spec.file ? `[${spec.file}](${spec.file})` : undefined)],
    ];
    const groupStr = String(spec.group);
    const existRow = table.rows.find((r) => idxGroup > -1 && stripCell(r.cells[idxGroup]) === groupStr);
    if (existRow) {
      const next = existRow.cells.slice();
      let changed = false;
      for (const [re, val] of rowMap) {
        if (val === undefined || val === null || String(val).trim() === '') continue;
        const i = col(re);
        if (i > -1 && String(next[i]).trim() !== String(val).trim()) {
          next[i] = String(val).trim();
          changed = true;
        }
      }
      if (changed) {
        lines[existRow.lineIndex] = joinTableLine(next);
        changes.push(`tasks: 组 ${groupStr} 索引行已更新`);
      }
    } else if (spec.module !== undefined) {
      const cells = header.map((h) => {
        if (/^组$/.test(h)) return groupStr;
        for (const [re, val] of rowMap) {
          if (re.test(h) && val !== undefined && val !== null && String(val).trim() !== '') return String(val).trim();
        }
        return '-';
      });
      lines.splice(table.endLine, 0, joinTableLine(cells));
      changes.push(`tasks: 已新增组 ${groupStr} 索引行`);
    }
  } else {
    warnings.push('tasks.md 未找到任务索引表（含 组/状态 列），跳过索引表更新');
  }
  const tasksOut = lines.join(eol);
  let taskFileInfo = null;
  if (spec.file) {
    const taskFilePath = path.resolve(path.dirname(tasksPath), String(spec.file));
    const exists = fs.existsSync(taskFilePath);
    const origText = exists ? fs.readFileSync(taskFilePath, 'utf8') : '';
    const fEol = origText.includes('\r\n') ? '\r\n' : eol;
    const flines = exists ? origText.split(/\r?\n/) : [];
    if (!exists) {
      const title = spec.title || spec.module || '任务';
      flines.push(`# 组 ${spec.group}：${title}（负责人：${spec.owner || '-'} / 预估工时：${spec.effort !== undefined ? spec.effort : '-'} 人天）`, '');
      if (spec.intro) flines.push(...String(spec.intro).split(/\r?\n/), '');
      flines.push(`## ${spec.section || '1. 任务'}`, '');
    }
    const items = Array.isArray(spec.items) ? spec.items : [];
    for (const item of items) {
      if (!item || !item.id) continue;
      const id = String(item.id).trim();
      const tag = item.tag ? String(item.tag).trim() : '';
      const text = item.text !== undefined ? String(item.text).trim() : '';
      const lineRe = new RegExp(`^(\\s*-\\s*\\[[ xX]\\]\\s+)${escapeRegExp(id)}(?:\\s+|$)`);
      let hit = -1;
      for (let i = 0; i < flines.length; i++) if (lineRe.test(flines[i])) { hit = i; break; }
      if (hit > -1) {
        if (!tag && !text) continue;
        const m = flines[hit].match(lineRe);
        const newLine = `${m[1]}${id} ${tag}${text}`.replace(/\s+$/, '');
        if (newLine !== flines[hit]) flines[hit] = newLine;
      } else {
        const sectionName = spec.section || '';
        let secIdx = -1;
        for (let i = 0; i < flines.length; i++) {
          if (/^##\s+/.test(flines[i]) && (!sectionName || flines[i].replace(/^##\s+/, '').trim() === sectionName.trim())) {
            secIdx = i;
            break;
          }
        }
        if (secIdx === -1) {
          flines.push('', `## ${sectionName || '1. 任务'}`, '');
          secIdx = flines.length - 2;
        }
        let insertAt = flines.length;
        for (let i = secIdx + 1; i < flines.length; i++) if (/^##\s+/.test(flines[i])) { insertAt = i; break; }
        while (insertAt > secIdx + 1 && flines[insertAt - 1].trim() === '') insertAt--;
        const newLine = `- [ ] ${id}${tag || text ? ' ' + tag + text : ''}`.trimEnd();
        flines.splice(insertAt, 0, newLine);
      }
    }
    const joined = flines.join(fEol);
    const finalText = (!exists || origText.endsWith('\n')) ? joined.replace(/\s*$/, '') + fEol : joined;
    if (!exists || finalText !== origText) {
      fileWrites.push({ path: taskFilePath, text: finalText, existed: exists });
      changes.push(`task-file: ${spec.file} ${exists ? '已更新' : '已创建'}（条目 ${items.map((i) => i && i.id).filter(Boolean).join('、') || '无'}）`);
    }
    taskFileInfo = { path: taskFilePath, file: String(spec.file) };
  }
  return { tasksText: tasksOut, tasksChanged: tasksOut !== tasksText, fileWrites, changes, warnings, taskFileInfo };
}

const parsedArgs = parseArgs(process.argv.slice(2));
const args = parsedArgs.args;
if (args.help) { usage(); process.exit(0); }
if (parsedArgs.errors.length) {
  for (const e of parsedArgs.errors) console.error('[ERROR] 参数错误: ' + e);
  console.error('提示: 运行 --help 查看可用参数');
  process.exit(1);
}
if (!args.summary || args.summary === true) {
  console.error('[ERROR] 缺少 --summary <api-summary.json|ui-summary.json>');
  usage();
  process.exit(1);
}
if ((!args.report || args.report === true) && (!args['test-cases'] || args['test-cases'] === true) && !args.snippet) {
  if (!(args['task-spec'] && args['task-spec'] !== true)) {
    console.error('[ERROR] 至少指定 --report、--test-cases、--snippet 或 --task-spec 之一');
    process.exit(1);
  }
}
if (args.round !== undefined && args.round !== true) {
  const n = Number(args.round);
  if (!Number.isInteger(n) || n < 1) { console.error('[ERROR] --round 需为正整数'); process.exit(1); }
}
if (args.date && args.date !== true && !/^\d{4}-\d{2}-\d{2}$/.test(String(args.date))) {
  console.error('[ERROR] --date 需为 YYYY-MM-DD'); process.exit(1);
}

const summaryPath = path.resolve(String(args.summary));
if (!fs.existsSync(summaryPath)) {
  console.error('[ERROR] summary 不存在: ' + summaryPath);
  process.exit(1);
}
let summary;
try { summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8').replace(/^\uFEFF/, '')); } catch (e) {
  console.error('[ERROR] summary JSON 解析失败: ' + e.message);
  process.exit(1);
}
const rawResults = Array.isArray(summary)
  ? summary
  : (Array.isArray(summary.results) ? summary.results : (Array.isArray(summary.cases) ? summary.cases : null));
if (!rawResults) {
  console.error('[ERROR] summary 缺少 results/cases 数组: ' + summaryPath);
  process.exit(1);
}

const summaryDir = path.dirname(summaryPath);
const runId = String(summary.runId || '');
const reportPath = args.report && args.report !== true ? path.resolve(String(args.report)) : null;
const casesPath = args['test-cases'] && args['test-cases'] !== true ? path.resolve(String(args['test-cases'])) : null;
const stateArg = args.state && args.state !== true ? path.resolve(String(args.state)) : null;
const baseDirForRel = reportPath ? path.dirname(reportPath) : (casesPath ? path.dirname(casesPath) : summaryDir);
const isUiSummary = String(summary.kind || '').toLowerCase().includes('ui') || String(summary.executionMode || '').includes('playwright');

function readJsonFile(filePath, label) {
  if (!fs.existsSync(filePath)) { console.error(`[ERROR] ${label} 不存在: ${filePath}`); process.exit(1); }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    console.error(`[ERROR] ${label} JSON 解析失败: ${e.message}`);
    process.exit(1);
  }
}

let defectsSpec = null;
if (args.defects && args.defects !== true) {
  if (!reportPath) { console.error('[ERROR] --defects 需同时指定 --report <test-report.md>'); process.exit(1); }
  const data = readJsonFile(path.resolve(String(args.defects)), 'defects');
  const list = Array.isArray(data) ? data : (data && Array.isArray(data.defects) ? data.defects : null);
  if (!list) { console.error('[ERROR] defects JSON 需为数组或 { defects: [...] }'); process.exit(1); }
  defectsSpec = list;
}

let taskSpec = null;
let tasksPath = null;
if (args['task-spec'] && args['task-spec'] !== true) {
  if (!args.tasks || args.tasks === true) { console.error('[ERROR] --task-spec 需同时指定 --tasks <tasks.md>'); process.exit(1); }
  tasksPath = path.resolve(String(args.tasks));
  if (!fs.existsSync(tasksPath)) { console.error('[ERROR] tasks.md 不存在: ' + tasksPath); process.exit(1); }
  const data = readJsonFile(path.resolve(String(args['task-spec'])), 'task-spec');
  if (!data || typeof data !== 'object' || Array.isArray(data)) { console.error('[ERROR] task-spec JSON 需为对象'); process.exit(1); }
  if (data.group === undefined || data.group === null || String(data.group).trim() === '') { console.error('[ERROR] task-spec 缺少 group'); process.exit(1); }
  taskSpec = data;
}

function normalizeEntry(r) {
  if (!r || typeof r !== 'object') return null;
  const id = String(r.id ?? r.caseId ?? '').trim();
  if (!id) return null;
  return { ...r, id };
}

const entries = new Map();
const collect = (arr) => {
  for (const item of (Array.isArray(arr) ? arr : [])) {
    const r = normalizeEntry(item);
    if (!r) continue;
    if (entries.has(r.id)) continue;
    entries.set(r.id, r);
  }
};
collect(rawResults);
collect(summary.setupResults);
collect(summary.cleanupResults);
const mainEntries = [];
for (const item of rawResults) {
  const r = normalizeEntry(item);
  if (r && !mainEntries.some((x) => x.id === r.id)) mainEntries.push(r);
}

function resultText(r) {
  if (!r) return '未执行';
  if (r.blocked === true) return '阻塞';
  const st = String(r.status || '').trim();
  const stMatch = st.match(/(通过|失败|阻塞|未执行|未验证)/);
  if (stMatch) return stMatch[1] === '未验证' ? '阻塞' : stMatch[1];
  if (r.notExecuted === true || r.skipped === true) return '未执行';
  if (r.passed === true) return '通过';
  if (r.passed === false) return '失败';
  return '未执行';
}

function numOrUndef(v) { const n = Number(v); return Number.isFinite(n) ? n : undefined; }
function computeScopeCounts() {
  const src = (summary && typeof summary.summary === 'object' && summary.summary) || (summary && typeof summary.counts === 'object' && summary.counts) || summary || {};
  const pick = (keys) => { for (const k of keys) { const n = numOrUndef(src[k]); if (n !== undefined) return n; } return undefined; };
  let total = pick(['total', '用例总数', 'totalCount']);
  let passed = pick(['passed', '通过']);
  let failed = pick(['failed', '失败']);
  let blocked = pick(['blocked', '阻塞']);
  let notExecuted = pick(['notExecuted', 'not_executed', '未执行', 'unexecuted']);
  if ([total, passed, failed, blocked, notExecuted].every((x) => x === undefined)) {
    total = mainEntries.length;
    passed = mainEntries.filter((r) => resultText(r) === '通过').length;
    failed = mainEntries.filter((r) => resultText(r) === '失败').length;
    blocked = mainEntries.filter((r) => resultText(r) === '阻塞').length;
    notExecuted = mainEntries.filter((r) => resultText(r) === '未执行').length;
  }
  return {
    用例总数: total ?? mainEntries.length,
    通过: passed ?? mainEntries.filter((r) => resultText(r) === '通过').length,
    失败: failed ?? mainEntries.filter((r) => resultText(r) === '失败').length,
    阻塞: blocked ?? mainEntries.filter((r) => resultText(r) === '阻塞').length,
    未执行: notExecuted ?? mainEntries.filter((r) => resultText(r) === '未执行').length,
  };
}
const scopeCounts = computeScopeCounts();

const explicitPrefix = args['evidence-prefix'] && args['evidence-prefix'] !== true ? String(args['evidence-prefix']).replace(/\\/g, '/') : '';
const summaryRelFromReport = path.relative(baseDirForRel, summaryPath).replace(/\\/g, '/');

function resolveEvidenceRef(rawEv) {
  const cleaned = String(rawEv || '').trim().replace(/\\/g, '/');
  if (!cleaned) return null;
  if (explicitPrefix) {
    const base = explicitPrefix.replace(/\/?$/, '/');
    // 若原值是 test/<runId>/TC-xxx.png 形式，取其后半段避免重复；否则取 basename
    const m = cleaned.match(/^test\/[^/]+\/(.+)$/);
    return base + (m ? m[1] : path.basename(cleaned));
  }
  const candidates = [];
  if (path.isAbsolute(cleaned)) candidates.push(cleaned);
  candidates.push(path.resolve(summaryDir, cleaned));
  candidates.push(path.resolve(summaryDir, path.basename(cleaned)));
  if (reportPath) candidates.push(path.resolve(path.dirname(reportPath), cleaned));
  if (casesPath) candidates.push(path.resolve(path.dirname(casesPath), cleaned));
  const abs = candidates.find((p) => fs.existsSync(p)) || candidates[0];
  return path.relative(baseDirForRel, abs).replace(/\\/g, '/');
}

const evidenceRefMap = new Map();
for (const [id, r] of entries.entries()) {
  const raw = [];
  if (Array.isArray(r.evidence)) raw.push(...r.evidence.filter(Boolean));
  else if (r.evidence) raw.push(r.evidence);
  if (!raw.length && Array.isArray(r.evidenceFiles)) raw.push(...r.evidenceFiles.filter(Boolean));
  let refs = raw.map(resolveEvidenceRef).filter(Boolean);
  if (!refs.length && Array.isArray(r.screenshots) && r.screenshots.length) {
    refs = r.screenshots.slice(0, 2).map(resolveEvidenceRef).filter(Boolean);
  }
  if (!refs.length) {
    // 汇总证据：该用例无独立证据文件时回退引用 ui-summary/api-summary 本身
    const relSummary = summaryRelFromReport.startsWith('.') || summaryRelFromReport.startsWith('test/')
      ? summaryRelFromReport
      : (reportPath ? summaryRelFromReport : path.join('test', path.basename(summaryPath)).replace(/\\/g, '/'));
    refs = [relSummary];
  }
  evidenceRefMap.set(id, Array.from(new Set(refs)));
}
function renderEvidenceCell(id) {
  const refs = evidenceRefMap.get(id) || [];
  if (!refs.length) return '—';
  return refs.map((r) => '`' + r + '`').join('、');
}

// 读 test-cases.md 供新增报告行补齐字段
let tcRowMap = new Map();
if (casesPath && fs.existsSync(casesPath)) {
  const casesMd = fs.readFileSync(casesPath, 'utf8');
  for (const table of parseTables(casesMd)) {
    if (!(table.header.some((h) => /编号/.test(h)) && table.header.some((h) => /步骤/.test(h) || /预期/.test(h)))) continue;
    const idIdx = table.header.findIndex((h) => /编号/.test(h));
    for (const row of table.rows) {
      const id = stripCell(row.cells[idIdx]);
      if (!/^TC-\d+$/.test(id) || tcRowMap.has(id)) continue;
      const fields = new Map();
      table.header.forEach((h, idx) => fields.set(h.replace(/\*\*/g, '').trim(), row.cells[idx] || ''));
      tcRowMap.set(id, fields);
    }
  }
}
function pickTcField(id, patterns) {
  const fields = tcRowMap.get(id);
  if (!fields) return '';
  for (const key of fields.keys()) {
    if (patterns.some((p) => p.test(key))) return fields.get(key);
  }
  return '';
}

function statsFromReport(markdown) {
  const resultTable = parseTables(markdown).find((t) => t.header.some((h) => /编号/.test(h)) && t.header.some((h) => /证据/.test(h) && !/证据核验/.test(h)) && findResultCol(t.header) > -1);
  if (!resultTable) return null;
  const idIdx = resultTable.header.findIndex((h) => /编号/.test(h));
  const rIdx = findResultCol(resultTable.header);
  if (idIdx === -1 || rIdx === -1) return null;
  const counts = { 用例总数: 0, 通过: 0, 失败: 0, 阻塞: 0, 未执行: 0 };
  for (const row of resultTable.rows) {
    const id = stripCell(row.cells[idIdx]);
    if (!/^TC-\d+$/.test(id)) continue;
    counts.用例总数++;
    const res = stripCell(row.cells[rIdx]);
    if (/^通过/.test(res)) counts.通过++;
    else if (/^失败/.test(res)) counts.失败++;
    else if (/^(阻塞|未验证)/.test(res)) counts.阻塞++;
    else counts.未执行++;
  }
  return counts;
}

let reportText = null;
let casesText = null;
let reportChanged = false;
let casesChanged = false;
const allChanges = [];
const warnings = [];

// ---------- 1. 更新/追加 test-report.md 用例结果表 ----------
if (reportPath) {
  if (!fs.existsSync(reportPath)) { console.error('[ERROR] 报告不存在: ' + reportPath); process.exit(1); }
  let text = fs.readFileSync(reportPath, 'utf8');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const resultTable = parseTables(text).find((t) => t.header.some((h) => /编号/.test(h)) && t.header.some((h) => /证据/.test(h) && !/证据核验/.test(h)) && findResultCol(t.header) > -1);
  if (!resultTable) {
    warnings.push('未在 test-report.md 找到用例结果表（需含 编号/结果/证据 列），跳过结果表与概览统计回填');
  } else {
    const lines = text.split(/\r?\n/);
    const header = resultTable.header;
    const idIdx = header.findIndex((h) => /编号/.test(h));
    const evIdx = header.findIndex((h) => /证据/.test(h) && !/证据核验/.test(h));
    const rIdx = findResultCol(header);
    const seenIds = new Set();
    for (const row of resultTable.rows) {
      const id = stripCell(row.cells[idIdx]);
      if (!entries.has(id)) continue;
      seenIds.add(id);
      const next = row.cells.slice();
      let changed = false;
      if (evIdx > -1) {
        const want = renderEvidenceCell(id);
        if (next[evIdx] !== want) { next[evIdx] = want; changed = true; }
      }
      if (args['update-result'] && rIdx > -1) {
        const want = resultText(entries.get(id));
        if (next[rIdx] !== want) { next[rIdx] = want; changed = true; }
      }
      if (changed) {
        lines[row.lineIndex] = joinTableLine(next);
        allChanges.push(`report: 用例 ${id} 证据/结果列更新`);
      }
    }
    // 缺失的 summary 用例行按 test-cases.md 自动追加到结果表末尾
    const missing = mainEntries.filter((r) => !seenIds.has(r.id));
    if (missing.length) {
      const newLines = [];
      for (const entry of missing) {
        const cells = header.map((h) => {
          const name = h.replace(/\*\*/g, '').trim();
          if (/编号/.test(name)) return entry.id;
          if (/类型/.test(name) && !/投诉类型/.test(name)) return pickTcField(entry.id, [/类型/]) || entry.type || (isUiSummary ? 'UI' : '接口');
          if (/关联需求|关联接口|页面/.test(name)) return pickTcField(entry.id, [/关联接口\/页面/, /关联接口/, /页面/]) || entry.name || entry.pageUrl || '-';
          if (/前置条件/.test(name)) return pickTcField(entry.id, [/前置条件/]) || '-';
          if (/步骤/.test(name)) return pickTcField(entry.id, [/步骤/]) || '-';
          if (/预期结果/.test(name)) return pickTcField(entry.id, [/预期结果/]) || '-';
          if (/测试数据/.test(name)) return pickTcField(entry.id, [/测试数据/]) || '-';
          if (/是否写操作/.test(name)) return pickTcField(entry.id, [/是否写操作/]) || '否';
          if (/执行方式/.test(name)) return pickTcField(entry.id, [/执行方式/]) || entry.executionMode || summary.executionMode || (isUiSummary ? 'Playwright MCP' : 'api-runner');
          if (/结果/.test(name)) return resultText(entry);
          if (/证据/.test(name)) return renderEvidenceCell(entry.id);
          return '-';
        });
        if (!tcRowMap.has(entry.id)) warnings.push(`报告新增用例行 ${entry.id} 时未在 test-cases.md 找到同编号用例，已用占位值`);
        newLines.push(joinTableLine(cells));
        allChanges.push(`report: 新增用例结果行 ${entry.id}`);
      }
      lines.splice(resultTable.endLine, 0, ...newLines);
    }
    text = lines.join(eol);
    // 概览统计表：按回填后的报告结果表统计（兼容 api/ui 全量或部分轮次）
    const computed = statsFromReport(text) || scopeCounts;
    const resStats = updateMarkdownTables(text, (cells, h) => {
      if (!(h.length >= 2 && /统计项/.test(h[0]) && /数量/.test(h[1]))) return null;
      const key = stripCell(cells[0]);
      if (key in computed && String(cells[1]).trim() !== String(computed[key])) {
        const old = cells[1];
        const next = cells.slice();
        next[1] = String(computed[key]);
        return { cells: next, change: `概览「${key}」: ${old} -> ${computed[key]}` };
      }
      return null;
    });
    text = resStats.text;
    allChanges.push(...resStats.changes.map((c) => `report: ${c}`));
    // 仅显式 --date 时更新概览测试日期
    if (args.date && args.date !== true) {
      const dateLineRe = /^(-\s*\*\*测试日期\*\*：).*$/m;
      if (dateLineRe.test(text)) {
        const before = text;
        text = text.replace(dateLineRe, `$1${String(args.date)}`);
        if (text !== before) allChanges.push(`report: 测试日期更新为 ${args.date}`);
      }
    }
  }
  // 缺陷清单：--defects 批量 upsert + 按缺陷块自动重算汇总表（不依赖结果表是否存在）
  if (defectsSpec) {
    const defRes = applyDefectsToReport(text, defectsSpec);
    text = defRes.text;
    allChanges.push(...defRes.changes);
    warnings.push(...defRes.warnings);
  }
  const sumRes = updateDefectSummaryTable(text, warnings);
  text = sumRes.text;
  allChanges.push(...sumRes.changes);
  reportText = text;
}

// ---------- 2. 回归记录：推断轮次 + 生成/写入 ----------
const dateStr = args.date && args.date !== true
  ? String(args.date)
  : (/^\d{4}-\d{2}-\d{2}$/.test(String(summary.date || '')) ? String(summary.date) : new Date().toISOString().slice(0, 10));
let roundNo = args.round && args.round !== true ? String(args.round) : '';
function inferRound(text) {
  if (roundNo) return roundNo;
  if (!text) return '1';
  const roundHeadingRe = /^###\s*第\s*(\d+)\s*轮[^\n]*$/gm;
  const rounds = [];
  let sameRound = -1;
  let m;
  while ((m = roundHeadingRe.exec(text))) {
    const n = Number(m[1]);
    rounds.push(n);
    if (runId && m[0].includes(runId)) sameRound = n;
  }
  if (sameRound > -1) return String(sameRound);
  if (rounds.length) return String(Math.max(...rounds) + 1);
  const overview = text.match(/\*\*测试轮次\*\*：\s*第\s*(\d+)\s*轮/);
  if (overview) return overview[1];
  return '1';
}

// 延迟到读取报告后再推断轮次（见下方）；先准备 snippet 构造器
function buildSnippet(round, failedIds, blockedIds, prefixShown) {
  return [
    `### 第 ${round} 轮（${dateStr}，runId \`${runId}\`）`,
    '',
    `- **回归范围/执行结果**：共 ${scopeCounts.用例总数} 条，通过 ${scopeCounts.通过}、失败 ${scopeCounts.失败}、阻塞 ${scopeCounts.阻塞}、未执行 ${scopeCounts.未执行}${failedIds.length ? `；失败用例：${failedIds.join('、')}` : '；无失败用例'}${blockedIds.length ? `；阻塞用例：${blockedIds.join('、')}` : ''}。`,
    `- **证据目录**：\`${prefixShown || 'test/'}\`（\`${summaryRelFromReport.startsWith('test/') ? summaryRelFromReport : path.join('test', path.basename(summaryPath)).replace(/\\/g, '/')}\`）。`,
    '- **数据与未覆盖项**：按实际执行情况补充测试遗留/恢复与未覆盖项（勿删除历史轮记录与「用户补充」）。',
  ].join('\n');
}

function upsertRoundRecord(markdown, round, snippet) {
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
  const lines = markdown.split(/\r?\n/);
  const masked = buildCommentMask(lines);
  // 找回归记录章节
  let secStart = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s+/.test(masked[i]) && /回归记录/.test(masked[i])) { secStart = i; break; }
  }
  const snippetLines = snippet.split('\n');
  if (secStart === -1) {
    const appendLines = ['', '## 四、回归记录', '', ...snippetLines];
    const out = lines.join(eol).replace(/\s*$/, '') + eol + appendLines.join(eol) + eol;
    return { text: out, changed: true, action: 'append-section' };
  }
  let secEnd = lines.length;
  for (let i = secStart + 1; i < lines.length; i++) {
    if (/^##\s+/.test(masked[i])) { secEnd = i; break; }
  }
  // 已存在同轮次块则替换
  const headRe = new RegExp(`^###\\s*第\\s*${round}\\s*轮`);
  let existStart = -1;
  for (let i = secStart + 1; i < secEnd; i++) {
    if (headRe.test(masked[i])) { existStart = i; break; }
  }
  if (existStart > -1) {
    let existEnd = secEnd;
    for (let i = existStart + 1; i < secEnd; i++) {
      if (/^#{2,3}\s+/.test(masked[i])) { existEnd = i; break; }
    }
    const nextLines = [...lines.slice(0, existStart), ...snippetLines, '', ...lines.slice(existEnd)];
    return { text: nextLines.join(eol).replace(/\n{3,}/g, '\n\n'), changed: true, action: 'replace' };
  }
  // 插入到章节标题后（跳过标题后的空行与注释块）
  let insertAt = secStart + 1;
  while (insertAt < secEnd) {
    const raw = lines[insertAt];
    const isCommentLine = /^\s*<!--/.test(raw) || /^\s*--/.test(raw) || /^\s*$/.test(raw);
    if (!isCommentLine) break;
    // 跳过跨行 HTML 注释
    if (raw.includes('<!--') && !raw.includes('-->')) {
      while (insertAt < secEnd && !lines[insertAt].includes('-->')) insertAt++;
    }
    insertAt++;
  }
  const before = lines.slice(0, insertAt);
  const after = lines.slice(insertAt);
  const out = [...before, ...snippetLines, '', ...after].join(eol);
  return { text: out, changed: true, action: 'insert-top' };
}

const prefixShown = explicitPrefix || (evidenceRefMap.size ? path.dirname(Array.from(evidenceRefMap.values())[0][0]) + '/' : '');
let roundRecordInfo = null;
// 先基于当前 report 推断轮次（若报告已有结果行修改不影响轮次）
roundNo = inferRound(reportText || (reportPath && fs.existsSync(reportPath) ? fs.readFileSync(reportPath, 'utf8') : ''));
const failedIds = mainEntries.filter((r) => resultText(r) === '失败').map((r) => r.id);
const blockedIds = mainEntries.filter((r) => resultText(r) === '阻塞').map((r) => r.id);
const snippet = buildSnippet(roundNo, failedIds, blockedIds, prefixShown);

function getExistingRoundBlock(markdown, round) {
  const lines = markdown.split(/\r?\n/);
  const masked = buildCommentMask(lines);
  let secStart = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s+/.test(masked[i]) && /回归记录/.test(masked[i])) { secStart = i; break; }
  }
  if (secStart === -1) return null;
  let secEnd = lines.length;
  for (let i = secStart + 1; i < lines.length; i++) if (/^##\s+/.test(masked[i])) { secEnd = i; break; }
  const headRe = new RegExp(`^###\\s*第\\s*${round}\\s*轮`);
  let start = -1;
  for (let i = secStart + 1; i < secEnd; i++) if (headRe.test(masked[i])) { start = i; break; }
  if (start === -1) return null;
  let end = secEnd;
  for (let i = start + 1; i < secEnd; i++) if (/^#{2,3}\s+/.test(masked[i])) { end = i; break; }
  return { start, end, text: lines.slice(start, end).join('\n') };
}

if (reportText && !args['skip-round-record']) {
  const existing = getExistingRoundBlock(reportText, roundNo);
  const existingRich = existing && existing.text.split('\n').filter((l) => l.trim()).length > snippet.split('\n').filter((l) => l.trim()).length + 1;
  if (existingRich && !args['force-round-record']) {
    roundRecordInfo = 'kept-existing';
    allChanges.push(`report: 回归记录（第 ${roundNo} 轮）已有更详细记录，已保留不覆盖（--force-round-record 可强制替换）`);
  } else {
    const resRound = upsertRoundRecord(reportText, roundNo, snippet);
    if (resRound.changed) {
      reportText = resRound.text;
      roundRecordInfo = resRound.action;
      allChanges.push(`report: 回归记录（第 ${roundNo} 轮）${resRound.action === 'insert-top' ? '已插入顶部' : resRound.action === 'replace' ? '已替换同轮次' : '已追加章节'}`);
    }
  }
}

// ---------- 3. 更新 test-cases.md 证据规划列 ----------
if (casesPath) {
  if (!fs.existsSync(casesPath)) { console.error('[ERROR] test-cases.md 不存在: ' + casesPath); process.exit(1); }
  const original = fs.readFileSync(casesPath, 'utf8');
  const res2 = updateMarkdownTables(original, (cells, header) => {
    if (!(header.some((h) => /编号/.test(h)) && header.some((h) => /证据/.test(h) && !/证据核验/.test(h)))) return null;
    const idIdx = header.findIndex((h) => /编号/.test(h));
    const id = stripCell(cells[idIdx]);
    if (!entries.has(id)) return null;
    const evIdx = header.findIndex((h) => /证据/.test(h) && !/证据核验/.test(h));
    if (evIdx === -1) return null;
    const want = renderEvidenceCell(id);
    if (cells[evIdx] === want) return null;
    const next = cells.slice();
    next[evIdx] = want;
    return { cells: next, change: `TC ${id} 证据规划更新` };
  });
  casesText = res2.text;
  casesChanged = res2.changes.length > 0;
  allChanges.push(...res2.changes.map((c) => `test-cases: ${c}`));
  if (!res2.changes.length) warnings.push('test-cases.md 无需更新');
}

// ---------- 4. 更新 state.md ----------
const statePath = args['skip-state'] ? null : (stateArg || (reportPath && fs.existsSync(path.join(path.dirname(reportPath), 'state.md')) ? path.join(path.dirname(reportPath), 'state.md') : (casesPath && fs.existsSync(path.join(path.dirname(casesPath), 'state.md')) ? path.join(path.dirname(casesPath), 'state.md') : null)));
let stateText = null;
let stateChanged = false;
function buildStateSkeleton() {
  let reqName = '需求';
  const rp = reportPath || (casesPath ? path.join(path.dirname(casesPath), 'test-report.md') : null);
  if (rp && fs.existsSync(rp)) {
    const first = fs.readFileSync(rp, 'utf8').split(/\r?\n/)[0] || '';
    reqName = first.replace(/^#\s*/, '').replace(/测试报告\s*$/, '').trim() || reqName;
  }
  return [
    `# 交接卡：${reqName}`,
    `> 自动维护（供 rpx:recover / 各 rpx 命令快速恢复）；最后更新：${dateStr}（rpx:selftest 第 ${roundNo} 轮）`,
    '',
    '## 当前阶段',
    `- 阶段：开发自测（第 ${roundNo} 轮；形态：${isUiSummary ? 'UI' : '接口'}）`,
    '- 代码状态：待补充',
    '',
    '## 任务进度',
    '- 待补充',
    '',
    '## 未关闭项',
    '- 复查：待补充',
    `- 测试结果（第 ${roundNo} 轮，runId \`${runId}\`）：通过 ${scopeCounts.通过} / 失败 ${scopeCounts.失败} / 阻塞 ${scopeCounts.阻塞} / 未执行 ${scopeCounts.未执行}`,
    '- 缺陷：待补充',
    '',
    '## 关键约定/决策',
    '- 待补充',
    '',
    '## 文档指针',
    '- test-report.md、test-cases.md、未覆盖项',
    '',
    '## 下一步',
    '- 待补充',
    '',
  ].join('\n');
}
function updateStateText(original) {
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const lines = original.split(/\r?\n/);
  let changed = false;
  // 顶部最后更新
  const headerIdx = lines.findIndex((l) => /最后更新：/.test(l));
  if (headerIdx > -1) {
    const before = lines[headerIdx];
    lines[headerIdx] = before.replace(/最后更新：\d{4}-\d{2}-\d{2}（rpx:selftest 第 \d+ 轮[^）]*）/, `最后更新：${dateStr}（rpx:selftest 第 ${roundNo} 轮）`)
      .replace(/最后更新：\d{4}-\d{2}-\d{2}(?!（)/, `最后更新：${dateStr}`);
    if (lines[headerIdx] !== before) changed = true;
  }
  // 当前阶段轮次
  let curSec = '';
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i])) { curSec = lines[i]; continue; }
    if (/当前阶段/.test(curSec) && /^-\s*阶段：/.test(lines[i])) {
      const before = lines[i];
      lines[i] = before.replace(/第\s*\d+\s*轮/, `第 ${roundNo} 轮`);
      if (lines[i] !== before) changed = true;
    }
  }
  // 未关闭项：更新测试结果行（删旧插新）
  let secIdx = lines.findIndex((l) => /^##\s+/.test(l) && /未关闭项/.test(l));
  if (secIdx > -1) {
    let secEnd = lines.length;
    for (let i = secIdx + 1; i < lines.length; i++) if (/^##\s+/.test(lines[i])) { secEnd = i; break; }
    const kept = [];
    let removed = false;
    for (let i = secIdx + 1; i < secEnd; i++) {
      if (/^-\s*测试结果（/.test(lines[i])) { removed = true; continue; }
      kept.push(lines[i]);
    }
    // 插到 section 末尾（去掉尾部空行后）
    let tail = kept.length;
    while (tail > 0 && kept[tail - 1].trim() === '') tail--;
    const resultLine = `- 测试结果（第 ${roundNo} 轮，runId \`${runId}\`）：通过 ${scopeCounts.通过} / 失败 ${scopeCounts.失败} / 阻塞 ${scopeCounts.阻塞} / 未执行 ${scopeCounts.未执行}`;
    if (!kept.includes(resultLine)) {
      kept.splice(tail, 0, resultLine);
      lines.splice(secIdx + 1, secEnd - secIdx - 1, ...kept);
      changed = true;
    } else if (removed) {
      lines.splice(secIdx + 1, secEnd - secIdx - 1, ...kept);
      changed = true;
    }
  }
  return { text: lines.join(eol), changed };
}
if (statePath) {
  if (fs.existsSync(statePath)) {
    const orig = fs.readFileSync(statePath, 'utf8');
    const resSt = updateStateText(orig);
    stateText = resSt.text;
    stateChanged = resSt.changed;
    if (stateChanged) allChanges.push(`state: 更新最后更新/阶段轮次/未关闭项测试结果（第 ${roundNo} 轮）`);
    else warnings.push('state.md 无需更新');
  } else if (stateArg) {
    stateText = buildStateSkeleton();
    stateChanged = true;
    allChanges.push('state: 新建 state.md 骨架');
  } else {
    warnings.push('未找到 state.md，跳过更新（可用 --state 指定或创建）');
  }
}

// ---------- 5. 任务回写（--task-spec --tasks） ----------
let taskSpecResult = null;
let taskSpecChangedTasks = false;
if (taskSpec && tasksPath) {
  const resTask = applyTaskSpecToTasks(tasksPath, taskSpec);
  taskSpecResult = {
    tasksPath,
    tasksText: resTask.tasksText,
    tasksChanged: resTask.tasksChanged,
    fileWrites: resTask.fileWrites,
    taskFileInfo: resTask.taskFileInfo,
  };
  allChanges.push(...resTask.changes);
  warnings.push(...resTask.warnings);
}

// 未传 --report 时统计仍用 scopeCounts
const reportStatsForJson = reportText ? (statsFromReport(reportText) || scopeCounts) : scopeCounts;

if (!args['dry-run']) {
  if (reportPath && reportText !== null && reportText !== fs.readFileSync(reportPath, 'utf8')) {
    fs.writeFileSync(reportPath, reportText, 'utf8');
    reportChanged = true;
  } else if (reportPath) reportChanged = false;
  if (casesPath && casesText !== null && casesText !== fs.readFileSync(casesPath, 'utf8')) {
    fs.writeFileSync(casesPath, casesText, 'utf8');
    casesChanged = true;
  } else if (casesPath) casesChanged = false;
  if (statePath && stateText !== null) {
    const existed = fs.existsSync(statePath);
    const orig = existed ? fs.readFileSync(statePath, 'utf8') : null;
    if (!existed || stateText !== orig) { fs.writeFileSync(statePath, stateText, 'utf8'); stateChanged = true; } else stateChanged = false;
  }
  if (taskSpecResult) {
    if (taskSpecResult.tasksChanged) {
      fs.writeFileSync(taskSpecResult.tasksPath, taskSpecResult.tasksText, 'utf8');
      taskSpecChangedTasks = true;
    }
    for (const fw of taskSpecResult.fileWrites) {
      fs.mkdirSync(path.dirname(fw.path), { recursive: true });
      fs.writeFileSync(fw.path, fw.text, 'utf8');
    }
  }
} else {
  reportChanged = false;
  casesChanged = false;
  stateChanged = false;
}

const result = {
  ok: true,
  runId,
  summary: summaryPath,
  kind: isUiSummary ? 'ui' : 'api',
  round: Number(roundNo),
  date: dateStr,
  counts: reportStatsForJson,
  scopeCounts,
  evidenceCount: evidenceRefMap.size,
  roundRecord: roundRecordInfo,
  changedFiles: {
    report: reportPath ? (!args['dry-run'] && reportChanged) : false,
    testCases: casesPath ? (!args['dry-run'] && casesChanged) : false,
    state: statePath ? (!args['dry-run'] && stateChanged) : false,
  },
  defectUpdates: defectsSpec ? defectsSpec.map((d) => String((d && (d.id || d.caseId)) || '')).filter(Boolean) : [],
  taskSpec: taskSpecResult ? {
    tasks: taskSpecResult.tasksPath,
    tasksChanged: !args['dry-run'] && taskSpecChangedTasks,
    taskFile: taskSpecResult.taskFileInfo ? taskSpecResult.taskFileInfo.file : null,
    taskFileChanged: !args['dry-run'] && taskSpecResult.fileWrites.length > 0,
    entries: (Array.isArray(taskSpec.items) ? taskSpec.items : []).map((i) => i && i.id).filter(Boolean),
  } : null,
  changes: allChanges,
  warnings,
  snippet,
};
if (args.json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`[reqsop-selftest] report-backfill summary=${summaryPath} kind=${result.kind} runId=${runId} round=${roundNo}`);
  console.log(`[stats] total=${result.counts.用例总数} passed=${result.counts.通过} failed=${result.counts.失败} blocked=${result.counts.阻塞} notExecuted=${result.counts.未执行} reportChanges=${allChanges.filter((c) => c.startsWith('report:')).length} testCasesChanges=${allChanges.filter((c) => c.startsWith('test-cases:')).length} stateChanges=${allChanges.filter((c) => c.startsWith('state:')).length}${args['dry-run'] ? ' (dry-run)' : ''}`);
  for (const c of allChanges) console.log('  - ' + c);
  for (const w of warnings) console.log('[WARN] ' + w);
  if (args.snippet) {
    console.log('--- 回归记录草稿 ---');
    console.log(snippet);
    console.log('--- 草稿结束 ---');
  }
  console.log('[OK] report backfill done');
}
process.exit(0);
