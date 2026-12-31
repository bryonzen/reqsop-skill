#!/usr/bin/env node
/**
 * reqsop-selftest 缺陷回流与回归覆盖校验脚本（零依赖）
 *
 * 用法：
 *   node scripts/check-bug-coverage.mjs --bug <需求目录>/bug.md --test-cases <需求目录>/test-cases.md
 *     [--report <需求目录>/test-report.md] [--fix] [--json]
 *
 * 校验内容（存在 bug.md 时强制）：
 *  1) 读取 bug.md 中所有 ### D-xxx 条目（标题/状态/TAPD/分类）；
 *  2) test-cases.md 必须有「缺陷回归映射」章节，每个 D-xxx 必须登记：
 *     关联用例 TC-xxx（TC 必须存在于测试用例清单）、修复前证据（红）、修复后证据（绿）、回归断言、状态；
 *  3) 回归断言禁止占位/弱断言（code=0/成功/字段存在/type:number/>=0 等）；
 *  4) 引用的 test/... 证据文件必须存在且非空；红/绿证据不得相同；已修复/已关闭缺陷须同时具备红/绿证据；
 *  5) 忽略/不适用缺陷须在状态中写明原因，未修复（待修复/已复现）缺陷允许绿色证据为「待修复」但须有红证据；
 *  6) --fix：为缺失 D-xxx 自动追加映射行骨架（待补充占位，仍会因未填而校验失败，直到补全回归用例与红绿证据）；
 *     章节不存在时自动追加「缺陷回归映射」骨架。
 *  7) --report 指定时，检查红/绿证据中引用的 test/... 路径是否在报告中出现（提醒同步回归记录）。
 */
import fs from 'node:fs';
import path from 'node:path';

const BOOLEAN_OPTIONS = new Set(['help', 'json', 'fix']);
const VALUE_OPTIONS = new Set(['bug', 'test-cases', 'report']);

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
      } else out[key] = true;
      continue;
    }
    let val;
    if (eq > -1) val = a.slice(eq + 1);
    else {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('-')) { val = next; i++; } else { errors.push(`参数 --${rawKey} 缺少取值`); continue; }
    }
    out[key] = val;
  }
  return { args: out, errors };
}
function usage() {
  console.log(`reqsop-selftest 缺陷回流与回归覆盖校验
用法: node scripts/check-bug-coverage.mjs --bug <bug.md> --test-cases <test-cases.md> [--report <test-report.md>] [--fix] [--json]
参数:
  --bug <file>        缺陷诊断/外部测试缺陷记录 bug.md（D-xxx 条目）
  --test-cases <file> 测试用例 test-cases.md（需包含「缺陷回归映射」表）
  --report <file>     可选，test-report.md；校验红/绿证据路径是否在报告中引用
  --fix               自动补「缺陷回归映射」章节/缺失 D-xxx 行骨架（占位仍会报错，需补全）
退出码: 0=通过（仅 WARN/无缺口）, 1=存在 ERROR/参数错误`);
}

const parsed = parseArgs(process.argv.slice(2));
const args = parsed.args;
if (args.help) { usage(); process.exit(0); }
if (parsed.errors.length) {
  for (const e of parsed.errors) console.error('[ERROR] 参数错误: ' + e);
  process.exit(1);
}
if (!args.bug || args.bug === true || !args['test-cases'] || args['test-cases'] === true) {
  console.error('[ERROR] 缺少 --bug <bug.md> 或 --test-cases <test-cases.md>');
  usage();
  process.exit(1);
}
const bugPath = path.resolve(String(args.bug));
const tcPath = path.resolve(String(args['test-cases']));
const reportPath = args.report && args.report !== true ? path.resolve(String(args.report)) : null;
for (const [label, p] of [['bug.md', bugPath], ['test-cases.md', tcPath]]) {
  if (!fs.existsSync(p)) { console.error(`[ERROR] ${label} 不存在: ${p}`); process.exit(1); }
}
if (reportPath && !fs.existsSync(reportPath)) { console.error(`[ERROR] test-report.md 不存在: ${reportPath}`); process.exit(1); }

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

function stripHtml(s) {
  return String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();
}
function hasPlaceholder(v) {
  const s = String(v || '').replace(/<br\s*\/?>/gi, '');
  return /待补充|待填写|待确认|待定|TBD|TODO|请填写/i.test(s) || /^\s*[-—]?\s*$/.test(stripHtml(s));
}
function isEmptyValue(v) { return !stripHtml(v) || /^(-|—|无)$/.test(stripHtml(v)); }

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

// ---------- 解析 bug.md ----------
const bugText = fs.readFileSync(bugPath, 'utf8');
const bugs = [];
const headingRe = /^###\s+(D-\d+)\s+(.*)$/gm;
const heads = [];
let hm;
while ((hm = headingRe.exec(bugText))) heads.push({ id: hm[1], title: hm[2].trim(), start: hm.index, bodyStart: hm.index + hm[0].length });
for (let i = 0; i < heads.length; i++) {
  const bodyEnd = i + 1 < heads.length ? heads[i + 1].start : bugText.length;
  const body = bugText.slice(heads[i].bodyStart, bodyEnd);
  const fields = {};
  for (const line of body.split(/\r?\n/)) {
    if (!/^\s*\|/.test(line)) continue;
    const cells = splitRow(line);
    if (cells.length < 2) continue;
    const key = stripHtml(cells[0]);
    const val = cells.slice(1).join('|').trim();
    if (key && !/^-+$/.test(key) && fields[key] === undefined) fields[key] = val;
  }
  const statusRaw = stripHtml(fields['状态'] || '');
  let kind = 'unknown';
  if (/忽略|不适用|范围外|非缺陷/.test(statusRaw)) kind = 'ignored';
  else if (/已修复|已关闭/.test(statusRaw)) kind = 'fixed';
  else if (/待修复|待分类|已复现|需确认|待确认|已定案/.test(statusRaw)) kind = 'open';
  bugs.push({ id: heads[i].id, title: heads[i].title, status: statusRaw, kind, tapd: stripHtml(fields['TAPD'] || '') });
}
if (!bugs.length) {
  err('bug.md 中未解析到任何 ### D-xxx 缺陷条目（若确实无缺陷请移除该文件或手动确认，不执行 bug 覆盖校验）');
}

// ---------- 解析 test-cases.md 章节与缺陷回归映射 ----------
function findSectionRange(text, keyword) {
  const lines = text.split(/\r?\n/);
  let startLine = -1;
  let level = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = /^(#{1,4})\s+(.*)$/.exec(lines[i].trim());
    if (!m) continue;
    if (startLine < 0 && m[2].includes(keyword)) { startLine = i; level = m[1].length; continue; }
    if (startLine >= 0 && m[1].length <= level) return { lines, startLine, endLine: i };
  }
  return startLine >= 0 ? { lines, startLine, endLine: lines.length } : { lines, startLine: -1, endLine: -1 };
}

const tcTextOriginal = fs.readFileSync(tcPath, 'utf8');
let tcText = tcTextOriginal;
let mappingRange = findSectionRange(tcText, '缺陷回归映射');
if (mappingRange.startLine < 0 && args.fix) {
  const nl = /\r\n/.test(tcText) ? '\r\n' : '\n';
  const skeleton = [
    '',
    '## 缺陷回归映射（bug.md → TC）',
    '',
    '| 缺陷编号 | 关联用例 | 修复前证据（红） | 修复后证据（绿） | 回归断言 | 状态（已验证/不适用原因） |',
    '|----------|----------|------------------|------------------|----------|--------------------------|',
    '',
  ].join(nl);
  tcText = tcText.replace(/\s*$/, '') + nl + skeleton;
  fs.writeFileSync(tcPath, tcText, 'utf8');
  warnings.push('[FIX] 已追加章节「缺陷回归映射（bug.md → TC）」骨架，请补全映射与红/绿证据');
  mappingRange = findSectionRange(tcText, '缺陷回归映射');
}

// --fix 时若章节存在但缺少表格表头，补齐表头避免后续追加行无法解析
if (args.fix && mappingRange.startLine >= 0) {
  const sectionLines = mappingRange.lines.slice(mappingRange.startLine + 1, mappingRange.endLine);
  const hasHeader = sectionLines.some((l) => /^\s*\|/.test(l) && l.includes('缺陷编号'));
  if (!hasHeader) {
    const nl = /\r\n/.test(tcText) ? '\r\n' : '\n';
    const lines = tcText.split(/\r?\n/);
    const headerLines = [
      '',
      '| 缺陷编号 | 关联用例 | 修复前证据（红） | 修复后证据（绿） | 回归断言 | 状态（已验证/不适用原因） |',
      '|----------|----------|------------------|------------------|----------|--------------------------|',
    ];
    lines.splice(mappingRange.startLine + 1, 0, ...headerLines);
    tcText = lines.join(nl);
    fs.writeFileSync(tcPath, tcText, 'utf8');
    warnings.push('[FIX] 已为「缺陷回归映射」补齐表头');
    mappingRange = findSectionRange(tcText, '缺陷回归映射');
  }
}

let mappingHeader = [];
const mappingRows = [];
if (mappingRange.startLine >= 0) {
  const tableLines = [];
  for (let i = mappingRange.startLine + 1; i < mappingRange.endLine; i++) {
    const line = mappingRange.lines[i];
    if (/^\s*\|.*\|\s*$/.test(line)) tableLines.push(line);
    else if (tableLines.length) break;
  }
  if (tableLines.length) {
    mappingHeader = splitRow(tableLines[0]);
    for (let i = 1; i < tableLines.length; i++) {
      const cells = splitRow(tableLines[i]);
      if (cells.every((c) => /^:?-{2,}:?$/.test(c) || c === '')) continue;
      const row = {};
      mappingHeader.forEach((h, idx) => { row[h] = cells[idx] !== undefined ? cells[idx] : ''; });
      row.__cells = cells;
      mappingRows.push(row);
    }
  }
}
function cell(row, namePart) {
  const key = Object.keys(row).find((k) => k.includes(namePart));
  return key !== undefined ? String(row[key] || '') : '';
}

// ---------- 解析 test-cases.md 中的 TC 清单编号 ----------
const tcRange = findSectionRange(tcText, '测试用例清单');
const tcIds = new Set();
if (tcRange.startLine >= 0) {
  for (let i = tcRange.startLine + 1; i < tcRange.endLine; i++) {
    const m = /^\s*\|\s*(TC-\d+)\s*\|/.exec(tcRange.lines[i]);
    if (m) tcIds.add(m[1]);
  }
}
if (!tcIds.size) warn('test-cases.md 中未解析到测试用例清单 TC-xxx（请确认章节结构，否则无法校验映射用例存在性）');

// ---------- 解析回归记录（可选 report 校验路径引用） ----------
const reportText = reportPath ? fs.readFileSync(reportPath, 'utf8') : '';

// ---------- 映射登记补齐（--fix） ----------
const mappedBugs = new Set();
for (const row of mappingRows) {
  const refs = `${cell(row, '缺陷编号')} ${row.__cells.join(' ')}`.match(/D-\d+/g) || [];
  for (const d of refs) mappedBugs.add(d);
}
if (args.fix && mappingRange.startLine >= 0) {
  const missing = bugs.filter((b) => !mappedBugs.has(b.id));
  if (missing.length) {
    const nl = /\r\n/.test(tcText) ? '\r\n' : '\n';
    let insertAt = mappingRange.endLine;
    // 插到章节末尾表格后（去掉尾部空行前）
    while (insertAt > mappingRange.startLine && tcText.split(/\r?\n/)[insertAt - 1]?.trim() === '') insertAt--;
    const lines = tcText.split(/\r?\n/);
    const newLines = missing.map((b) => `| ${b.id} | 待补充 TC-xxx | 待补充（修复前 FAIL 证据/复现记录） | 待补充（修复后 PASS 证据） | 待补充 | 待补充 |`);
    // 若表格无表头（刚建的骨架有），直接追加在表格末尾；否则也追加在章节末尾即可被 parseFirstTable 识别
    lines.splice(insertAt, 0, ...newLines);
    tcText = lines.join(nl);
    fs.writeFileSync(tcPath, tcText, 'utf8');
    warnings.push(`[FIX] 已为 ${missing.length} 个缺陷追加映射行骨架: ${missing.map((b) => b.id).join('、')}（请补全关联用例/红绿证据/回归断言）`);
    mappingRange = findSectionRange(tcText, '缺陷回归映射');
    // 重新解析映射行
    mappingRows.length = 0;
    const tableLines = [];
    for (let i = mappingRange.startLine + 1; i < mappingRange.endLine; i++) {
      const line = mappingRange.lines[i];
      if (/^\s*\|.*\|\s*$/.test(line)) tableLines.push(line);
      else if (tableLines.length) break;
    }
    if (tableLines.length) {
      mappingHeader = splitRow(tableLines[0]);
      for (let i = 1; i < tableLines.length; i++) {
        const cells = splitRow(tableLines[i]);
        if (cells.every((c) => /^:?-{2,}:?$/.test(c) || c === '')) continue;
        const row = {};
        mappingHeader.forEach((h, idx) => { row[h] = cells[idx] !== undefined ? cells[idx] : ''; });
        row.__cells = cells;
        mappingRows.push(row);
      }
    }
  }
}

// ---------- 校验映射 ----------
if (!mappingHeader.length && mappingRange.startLine >= 0) {
  // 章节存在但还没有表头（刚 fix 时已建；如果仍无表头则补）
  if (!args.fix) err('「缺陷回归映射」缺少表格（表头应含：缺陷编号 | 关联用例 | 修复前证据（红） | 修复后证据（绿） | 回归断言 | 状态）');
}
if (mappingRange.startLine < 0 && !args.fix) {
  err('test-cases.md 缺少「缺陷回归映射（bug.md → TC）」章节：存在 bug.md 时每个 D-xxx 必须登记回归 TC 与红/绿证据');
}

const bugMap = new Map(bugs.map((b) => [b.id, b]));
const STRONG_RE = /(?:=|==|equals|等于|为\s*[-+]?\d|\d+(?:\.\d+)?\s*(?:分|元|%|条|单|个|次|天|小时|页)|\d{3,}|[<>]=?\s*\d+|≥\s*[1-9]|≤\s*-?[1-9]|显示|展示|不显示|包含|含|禁用|可用|不可勾选|可勾选|可提交|不可提交|一致|相同|最终|落库|回写|status|refundStatus|orderRefundAmount)/i;
const WEAK_RE = /^(?:code\s*=\s*0|isok\s*=\s*true|成功|返回成功|字段存在|存在|正常|无异常|符合预期)$/i;
function stripWeakExpectation(s) {
  return String(s || '')
    .replace(/HTTP\s*(?:状态码)?\s*200/gi, '')
    .replace(/\bcode\s*[=:：]\s*0\b/gi, '')
    .replace(/\bisok\s*[=:：]\s*true\b/gi, '')
    .replace(/成功|字段存在|存在|正常|无异常|符合预期/gi, '')
    .replace(/\btype\s*[:：=]\s*(?:number|string|boolean|array|object)\b/gi, '')
    .replace(/\bminimum\s*[:：=]\s*0\b/gi, '')
    .replace(/(?:≥|>=)\s*0(?:\.0+)?/g, '')
    .replace(/[，,。；;、：:\s（）()\[\]{}"'`*\-—]/g, '');
}
function checkEvidenceRef(refCell, label, bugId) {
  const text = stripHtml(refCell);
  if (hasPlaceholder(text)) {
    err(`${bugId} 的${label}为空或含占位符（需填写修复前/后证据，如 test/<runId>/... 或复现记录）`);
    return;
  }
  const refs = Array.from(text.matchAll(/(?:^|[\s`（(])(test\/[^\s`）),，。；;]+)/g)).map((m) => m[1].replace(/[),.;，。；]+$/, ''));
  for (const ref of refs) {
    if (ref.includes('<') || ref.includes('*') || ref.includes('{')) continue;
    const abs = path.resolve(path.dirname(tcPath), ref);
    if (!fs.existsSync(abs)) {
      err(`${bugId} 的${label}引用证据文件不存在: ${ref}`);
    } else if (fs.statSync(abs).size === 0) {
      err(`${bugId} 的${label}引用证据文件为空: ${ref}`);
    }
    if (reportPath && !reportText.includes(ref)) {
      warn(`${bugId} 的${label}证据 ${ref} 未在 test-report.md 中引用，请同步回归记录`);
    }
  }
}

const mappedIds = new Set();
for (const row of mappingRows) {
  const idCell = cell(row, '缺陷编号');
  const id = (idCell.match(/D-\d+/) || [])[0];
  if (!id) { err(`「缺陷回归映射」存在无法识别缺陷编号的行: ${stripHtml(row.__cells.join(' | ')).slice(0, 60)}`); continue; }
  if (mappedIds.has(id)) { err(`「缺陷回归映射」缺陷编号重复: ${id}`); continue; }
  mappedIds.add(id);
  const bug = bugMap.get(id);
  if (!bug) { warn(`「缺陷回归映射」包含 bug.md 中不存在的缺陷 ${id}`); continue; }

  const tcCell = cell(row, '关联用例');
  const tcRefs = tcCell.match(/TC-\d+/g) || [];
  const redCell = cell(row, '修复前证据');
  const greenCell = cell(row, '修复后证据');
  const assertion = cell(row, '回归断言');
  const statusCell = cell(row, '状态');

  const isIgnored = bug.kind === 'ignored' || /不适用|忽略|非缺陷/.test(stripHtml(statusCell));
  if (isIgnored) {
    if (!/原因|因为|由于|产品口径|不涉及|非缺陷|范围外/.test(stripHtml(statusCell))) {
      err(`${id} 为忽略/不适用缺陷，映射状态必须写明原因（如：不适用（产品口径已确认/非代码缺陷））`);
    }
    continue;
  }

  if (!tcRefs.length) {
    err(`${id}（${bug.status || '状态空'}）未在「缺陷回归映射」填写关联用例 TC-xxx`);
  } else {
    for (const t of tcRefs) {
      if (!tcIds.has(t)) err(`${id} 关联的用例 ${t} 不存在于 test-cases.md「测试用例清单」`);
    }
  }
  if (hasPlaceholder(assertion) || isEmptyValue(assertion)) {
    err(`${id} 缺少回归断言（须写精确断言/预期结果，不能留占位）`);
  } else {
    const cleaned = stripWeakExpectation(stripHtml(assertion));
    if (!cleaned || cleaned.length < 2 || !STRONG_RE.test(cleaned) || WEAK_RE.test(stripHtml(assertion))) {
      err(`${id} 回归断言过弱（code=0/成功/字段存在/type:number/>=0 等），须写精确值/数量关系/最终态断言`);
    }
  }

  checkEvidenceRef(redCell, '修复前证据（红）', id);
  if (bug.kind === 'fixed') {
    if (hasPlaceholder(statusCell) || isEmptyValue(statusCell)) err(`${id} 已修复/已关闭，映射状态不能为空或占位（需填已验证）`);
    else if (!/已验证|已覆盖|一致/.test(stripHtml(statusCell))) err(`${id} 已修复/已关闭，映射状态需为已验证`);
    checkEvidenceRef(greenCell, '修复后证据（绿）', id);
    const redRefs = (stripHtml(redCell).match(/test\/[^\s`）),，。；;]+/g) || []);
    const greenRefs = (stripHtml(greenCell).match(/test\/[^\s`）),，。；;]+/g) || []);
    if (redRefs.length && greenRefs.length && redRefs.sort().join('|') === greenRefs.sort().join('|')) {
      err(`${id} 修复前证据（红）与修复后证据（绿）不能是同一组文件，必须分别提供 FAIL/PASS 证据`);
    }
  } else if (bug.kind === 'open') {
    if (hasPlaceholder(statusCell)) err(`${id} 状态为未修复/已复现，映射状态不能为待补充（可填待修复）`);
    // 未修复缺陷允许绿色证据填「待修复/未修复」，但若填写了 test/ 路径也校验存在
    const greenText = stripHtml(greenCell);
    if (greenText && !/待修复|未修复|待验证|不适用/.test(greenText)) checkEvidenceRef(greenCell, '修复后证据（绿）', id);
  }
}

for (const bug of bugs) {
  if (!mappedIds.has(bug.id)) {
    err(`bug.md 缺陷 ${bug.id}（${bug.title.slice(0, 30)}；状态：${bug.status || '空'}）未在 test-cases.md「缺陷回归映射」登记回归用例/红绿证据${args.fix ? '' : '（可加 --fix 追加骨架）'}`);
  }
}

const result = {
  ok: errors.length === 0,
  bugFile: bugPath,
  testCasesFile: tcPath,
  reportFile: reportPath || '',
  bugs: bugs.length,
  mapped: mappedIds.size,
  errors,
  warnings,
};
if (args.json) console.log(JSON.stringify(result, null, 2));
else {
  console.log(`[reqsop-selftest] check-bug-coverage bug=${path.basename(bugPath)} bugs=${bugs.length} mapped=${mappedIds.size}`);
  for (const w of warnings) console.log('[WARN] ' + w);
  for (const e of errors) console.log('[ERROR] ' + e);
  console.log(errors.length ? `[FAIL] ${errors.length} errors` : '[OK] bug coverage check passed');
}
process.exit(errors.length ? 1 : 0);
