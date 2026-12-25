#!/usr/bin/env node
/**
 * reqsop-selftest 测试报告回填辅助（零依赖）
 * 读取 api-summary.json 或 ui-summary.json，自动回填：
 *   - test-report.md 用例结果表「证据」列（支持多证据路径）与可选「结果」列；缺失的用例行按 test-cases.md 自动追加
 *   - test-report.md 概览「统计项/数量」表（优先按回填后的报告结果表统计，兼容两种形态）
 *   - test-report.md 回归记录（自动推断或使用 --round，倒序插入/替换本轮 `### 第 N 轮` 记录块）
 *   - test-cases.md 用例表「证据规划」列（可选）
 *   - state.md 交接卡（存在或 --state 指定时：最后更新/阶段轮次/未关闭项测试结果）
 *   - --snippet 在 stdout 输出回归记录 Markdown 草稿；--dry-run 只预览不写文件
 * 不修改「用户补充」等用户维护章节。
 *
 * 用法：
 *   node scripts/report-backfill.mjs --summary <api-summary.json|ui-summary.json> [--report <test-report.md>]
 *     [--test-cases <test-cases.md>] [--state <state.md>] [--evidence-prefix <test/<runId>/>]
 *     [--update-result] [--round <N>] [--date <YYYY-MM-DD>] [--skip-round-record] [--skip-state]
 *     [--snippet] [--dry-run] [--json]
 *
 * 参数名支持 kebab-case 与 camelCase；未知参数或缺少取值直接报错退出（退出码 1）。
 */
import fs from 'node:fs';
import path from 'node:path';

const BOOLEAN_OPTIONS = new Set(['help', 'update-result', 'snippet', 'dry-run', 'json', 'skip-round-record', 'skip-state']);
const VALUE_OPTIONS = new Set(['summary', 'report', 'test-cases', 'state', 'evidence-prefix', 'round', 'date']);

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
    [--update-result] [--round <N>] [--date <YYYY-MM-DD>] [--skip-round-record] [--skip-state]
    [--snippet] [--dry-run] [--json]

回填内容:
  - test-report.md 用例结果表：证据列（支持多证据）/ 结果列（--update-result），缺失行按 test-cases.md 自动追加
  - test-report.md 概览统计表：按更新后的报告结果表自动统计（无报告时用 summary counts）
  - test-report.md 回归记录：本轮自动推断（或 --round）倒序插入/替换「第 N 轮」记录块（--skip-round-record 跳过）
  - test-cases.md 用例表：证据规划列（沿用 --evidence-prefix 生成路径）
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
  console.error('[ERROR] 至少指定 --report、--test-cases 或 --snippet 之一');
  process.exit(1);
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

if (reportText && !args['skip-round-record']) {
  const resRound = upsertRoundRecord(reportText, roundNo, snippet);
  if (resRound.changed) {
    reportText = resRound.text;
    roundRecordInfo = resRound.action;
    allChanges.push(`report: 回归记录（第 ${roundNo} 轮）${resRound.action === 'insert-top' ? '已插入顶部' : resRound.action === 'replace' ? '已替换同轮次' : '已追加章节'}`);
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
