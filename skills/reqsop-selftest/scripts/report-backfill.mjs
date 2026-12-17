#!/usr/bin/env node
/**
 * reqsop-selftest 测试报告回填辅助（零依赖）
 * 读取 api-test-runner.mjs 生成的 summary JSON，自动回填：
 *   - test-report.md 概览「统计项/数量」表（用例总数/通过/失败/阻塞/未执行）
 *   - test-report.md 用例结果表的「证据」列路径（统一为最新轮证据）与可选「结果」列
 *   - test-cases.md 用例表的「证据」/「证据规划」列路径（可选）
 * 并可输出回归记录 Markdown 草稿（--snippet），不修改「用户补充」等其他内容。
 *
 * 用法：
 *   node scripts/report-backfill.mjs --summary <api-summary.json> [--report <test-report.md>] [--test-cases <test-cases.md>]
 *     [--evidence-prefix <test/<runId>/>] [--update-result] [--round <N>] [--date <YYYY-MM-DD>] [--snippet] [--dry-run] [--json]
 *
 * 参数名支持 kebab-case 与 camelCase；未知参数或缺少取值直接报错退出（退出码 1）。
 */
import fs from 'node:fs';
import path from 'node:path';

const BOOLEAN_OPTIONS = new Set(['help', 'update-result', 'snippet', 'dry-run', 'json']);
const VALUE_OPTIONS = new Set(['summary', 'report', 'test-cases', 'evidence-prefix', 'round', 'date']);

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
  node scripts/report-backfill.mjs --summary <api-summary.json> [--report <test-report.md>] [--test-cases <test-cases.md>]
    [--evidence-prefix <test/<runId>/>] [--update-result] [--round <N>] [--date <YYYY-MM-DD>] [--snippet] [--dry-run] [--json]

回填内容:
  - test-report.md 概览统计表（用例总数/通过/失败/阻塞/未执行）
  - test-report.md / test-cases.md 用例表「证据」列（指向本轮证据路径；--update-result 同时回填结果列）
  - --snippet 输出回归记录 Markdown 草稿（不改动报告）
  - --dry-run 仅预览不写文件；不修改「用户补充」等用户维护章节`);
}

function stripCell(cell) { return String(cell || '').trim().replace(/`/g, '').trim(); }

function splitTableLine(line) {
  const trimmed = line.trim();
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

function updateMarkdownTables(markdown, updateFn) {
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
  const lines = markdown.split(/\r?\n/);
  const changes = [];
  for (let i = 0; i < lines.length; i++) {
    const header = splitTableLine(lines[i]);
    if (!header) continue;
    const sep = splitTableLine(lines[i + 1] || '');
    if (!isSeparatorRow(sep)) continue;
    const context = { header };
    let j = i + 2;
    for (; j < lines.length; j++) {
      const cells = splitTableLine(lines[j]);
      if (!cells) break;
      const res = updateFn(cells, header, context, lines[j]);
      if (res && res.cells) {
        lines[j] = joinTableLine(res.cells);
        if (res.change) changes.push(res.change);
      }
    }
    i = j - 1;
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
  console.error('[ERROR] 缺少 --summary <api-summary.json>');
  usage();
  process.exit(1);
}
if ((!args.report || args.report === true) && (!args['test-cases'] || args['test-cases'] === true) && !args.snippet) {
  console.error('[ERROR] 至少指定 --report、--test-cases 或 --snippet 之一');
  process.exit(1);
}

const summaryPath = path.resolve(String(args.summary));
if (!fs.existsSync(summaryPath)) {
  console.error('[ERROR] summary 不存在: ' + summaryPath);
  process.exit(1);
}
let summary;
try { summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8')); } catch (e) {
  console.error('[ERROR] summary JSON 解析失败: ' + e.message);
  process.exit(1);
}
if (!summary || !Array.isArray(summary.results)) {
  console.error('[ERROR] summary 缺少 results 数组: ' + summaryPath);
  process.exit(1);
}
const summaryDir = path.dirname(summaryPath);
const runId = String(summary.runId || '');
const reportPath = args.report && args.report !== true ? path.resolve(String(args.report)) : null;
const casesPath = args['test-cases'] && args['test-cases'] !== true ? path.resolve(String(args['test-cases'])) : null;
const baseDirForRel = reportPath ? path.dirname(reportPath) : summaryDir;

const entries = new Map();
const collect = (arr) => {
  for (const r of (Array.isArray(arr) ? arr : [])) {
    if (!r || !r.id) continue;
    if (entries.has(String(r.id))) continue;
    entries.set(String(r.id), r);
  }
};
collect(summary.results);
collect(summary.setupResults);
collect(summary.cleanupResults);

const explicitPrefix = args['evidence-prefix'] && args['evidence-prefix'] !== true ? String(args['evidence-prefix']).replace(/\\/g, '/') : '';
const evidenceRefMap = new Map();
for (const [id, r] of entries.entries()) {
  if (!r.evidence) continue;
  const abs = path.resolve(summaryDir, String(r.evidence));
  let rel;
  if (explicitPrefix) {
    rel = explicitPrefix.replace(/\/?$/, '/') + path.basename(abs);
  } else {
    rel = path.relative(baseDirForRel, abs).replace(/\\/g, '/');
  }
  evidenceRefMap.set(id, rel);
}

const resultText = (r) => (r.blocked ? '阻塞' : (r.passed ? '通过' : '失败'));
const counts = {
  用例总数: Number(summary.total || summary.results.length),
  通过: Number(summary.passed || 0),
  失败: Number(summary.failed || 0),
  阻塞: Number(summary.blocked || 0),
  未执行: Number(summary.notExecuted || 0),
};

const allChanges = [];
const warnings = [];
let reportTextOut = null;
let casesTextOut = null;
let reportChanged = 0;
let casesChanged = 0;

if (reportPath) {
  if (!fs.existsSync(reportPath)) {
    console.error('[ERROR] 报告不存在: ' + reportPath);
    process.exit(1);
  }
  const original = fs.readFileSync(reportPath, 'utf8');
  const res1 = updateMarkdownTables(original, (cells, header, context) => {
    // 概览统计表
    if (header.length >= 2 && /统计项/.test(header[0]) && /数量/.test(header[1])) {
      const key = stripCell(cells[0]);
      if (key in counts && String(cells[1]).trim() !== String(counts[key])) {
        const old = cells[1];
        const next = cells.slice();
        next[1] = String(counts[key]);
        return { cells: next, change: `概览「${key}」: ${old} -> ${counts[key]}` };
      }
      return null;
    }
    // 用例结果表（含编号 + 证据列）
    const id = stripCell(cells[0]);
    if (!entries.has(id)) return null;
    const evIdx = header.findIndex((h) => /证据/.test(h) && !/证据核验/.test(h));
    if (evIdx === -1) return null;
    const next = cells.slice();
    let changed = false;
    const ref = evidenceRefMap.get(id);
    if (ref) {
      const want = '`' + ref + '`';
      if (next[evIdx] !== want) { next[evIdx] = want; changed = true; }
    }
    if (args['update-result']) {
      const rIdx = header.findIndex((h) => /结果|状态/.test(h) && !/是否/.test(h));
      if (rIdx > -1) {
        const want = resultText(entries.get(id));
        if (next[rIdx] !== want) { next[rIdx] = want; changed = true; }
      }
    }
    return changed ? { cells: next, change: `用例 ${id} 证据/结果更新` } : null;
  });
  reportTextOut = res1.text;
  reportChanged = res1.changes.length;
  allChanges.push(...res1.changes.map((c) => `report: ${c}`));
  if (!reportChanged) warnings.push('test-report.md 无需更新（统计与证据路径已是最新）');
}

if (casesPath) {
  if (!fs.existsSync(casesPath)) {
    console.error('[ERROR] test-cases.md 不存在: ' + casesPath);
    process.exit(1);
  }
  const original = fs.readFileSync(casesPath, 'utf8');
  const res2 = updateMarkdownTables(original, (cells, header) => {
    if (!(header.some((h) => /编号/.test(h)) && header.some((h) => /证据/.test(h) && !/证据核验/.test(h)))) return null;
    const id = stripCell(cells[0]);
    if (!entries.has(id)) return null;
    const evIdx = header.findIndex((h) => /证据/.test(h) && !/证据核验/.test(h));
    const ref = evidenceRefMap.get(id);
    if (!ref || evIdx === -1) return null;
    const want = '`' + ref + '`';
    if (cells[evIdx] === want) return null;
    const next = cells.slice();
    next[evIdx] = want;
    return { cells: next, change: `TC ${id} 证据规划更新` };
  });
  casesTextOut = res2.text;
  casesChanged = res2.changes.length;
  allChanges.push(...res2.changes.map((c) => `test-cases: ${c}`));
  if (!casesChanged) warnings.push('test-cases.md 无需更新');
}

const roundNo = args.round && args.round !== true ? String(args.round) : '';
const dateStr = args.date && args.date !== true ? String(args.date) : new Date().toISOString().slice(0, 10);
const failedIds = summary.results.filter((r) => !r.passed).map((r) => r.id);
const cleanupFailed = Number((summary.cleanup && summary.cleanup.failed) || 0);
const setupFailed = Number((summary.setup && summary.setup.failed) || 0);
const prefixShown = explicitPrefix || (evidenceRefMap.size ? path.dirname(Array.from(evidenceRefMap.values())[0]) + '/' : '');
const snippetLines = [
  `### 第 ${roundNo || 'N'} 轮（${dateStr}，runId \`${runId}\`）`,
  '',
  `- **回归范围/执行结果**：共 ${counts.用例总数} 条，通过 ${counts.通过}、失败 ${counts.失败}、阻塞 ${counts.阻塞}；setup 失败 ${setupFailed}、cleanup 失败 ${cleanupFailed}${failedIds.length ? `；失败用例：${failedIds.join('、')}` : '；无失败用例'}。`,
  `- **证据目录**：\`${prefixShown || 'test/'}\`（summary：\`${path.relative(baseDirForRel, summaryPath).replace(/\\/g, '/')}\`）。`,
  `- **数据与未覆盖项**：按实际执行情况补充测试数据遗留/恢复结果与未覆盖项（勿删除历史轮记录与「用户补充」）。`,
];
const snippet = snippetLines.join('\n');

if (!args['dry-run']) {
  if (reportPath && reportChanged) fs.writeFileSync(reportPath, reportTextOut, 'utf8');
  if (casesPath && casesChanged) fs.writeFileSync(casesPath, casesTextOut, 'utf8');
}

const result = {
  ok: true,
  runId,
  summary: summaryPath,
  counts,
  changedFiles: {
    report: reportPath ? (reportChanged && !args['dry-run']) : false,
    testCases: casesPath ? (casesChanged && !args['dry-run']) : false,
  },
  changes: allChanges,
  warnings,
  snippet,
};
if (args.json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`[reqsop-selftest] report-backfill summary=${summaryPath} runId=${runId}`);
  console.log(`[stats] total=${counts.用例总数} passed=${counts.通过} failed=${counts.失败} blocked=${counts.阻塞} reportChanges=${reportChanged} testCasesChanges=${casesChanged}${args['dry-run'] ? ' (dry-run)' : ''}`);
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
