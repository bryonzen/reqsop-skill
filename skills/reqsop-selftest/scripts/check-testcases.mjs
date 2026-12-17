#!/usr/bin/env node
/**
 * reqsop-selftest 测试用例完整性校验脚本（零依赖）
 *
 * 用法：
 *   node scripts/check-testcases.mjs --file <需求目录>/test-cases.md [--json]
 *
 * 校验内容（ERROR 必须修复后才能进入执行/提交报告）：
 *  1) 必备章节：验收点矩阵 / 测试用例清单 / 改动接口清单 / 测试数据来龙去脉与造数计划 / 覆盖自检 / 未覆盖/待确认项 / 用户确认记录
 *  2) AC 与 TC 双向追踪：每个 AC 至少关联 1 条 TC；每条 TC 至少关联 1 个已存在 AC；编号不重复、格式正确
 *  2.5) 改动接口清单：git diff 改动的每个接口都必须登记并关联已存在 TC（无接口改动须写明原因）
 *  3) TC 字段完整：优先级(P0/P1/P2)、预期结果精确非占位（禁止略/待补充/同上/TBD/空）、步骤非空；
 *     UI 用例必须写到入口/可定位操作；[写] 用例必须有恢复方式且写入「写操作与数据恢复计划」
 *  4) 测试数据计划：D-xxx 被用例引用必须存在；写数据项必须有造数前基线、造数方法、造数后校验、恢复/清理、清理后校验
 *  5) 覆盖自检：六维度（正常流程/边界与校验/异常与权限/数据一致性/回归影响/幂等并发）逐项有覆盖或 N/A+原因
 *  6) 用户确认记录：已记录用户对用例范围、预期、造数计划与写操作授权的确认（强制门禁）
 *  7) 未覆盖/待确认项 章节存在且非空
 */
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') { out.json = true; continue; }
    if (a === '--help' || a === '-h') { out.help = true; continue; }
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq > -1) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) { out[key] = next; i++; } else { out[key] = true; }
  }
  return out;
}

function usage() {
  console.log(`reqsop-selftest 测试用例完整性校验
用法: node scripts/check-testcases.mjs --file <需求目录>/test-cases.md [--json]
退出码: 0=通过（可能有 WARN）, 1=存在 ERROR`);
}

const args = parseArgs(process.argv.slice(2));
if (args.help) { usage(); process.exit(0); }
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
const text = fs.readFileSync(file, 'utf8');
const errors = [];
const warnings = [];
const relFile = path.basename(file);

function err(msg) { errors.push(msg); }
function warn(msg) { warnings.push(msg); }

// ---------- 解析章节与表格 ----------
const lines = text.split(/\r?\n/);
const sections = [];
let cur = { title: '', lines: [] };
for (const line of lines) {
  const m = /^#{1,4}\s+(.*)$/.exec(line.trim());
  if (m) {
    if (cur.title) sections.push(cur);
    cur = { title: m[1].trim(), lines: [] };
  } else {
    cur.lines.push(line);
  }
}
if (cur.title) sections.push(cur);

function findSection(keyword) {
  return sections.find((s) => s.title.includes(keyword)) || null;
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
  return /<[^>]*[\u4e00-\u9fa5A-Za-z0-9]/.test(s) || /待补充|待填写|TBD|TODO|同上|略/i.test(s);
}

const VAGUE_RE = /^(页面正常|页面正常显示|正常显示|正常|功能正常|功能可用|无异常|符合预期|工作正常|展示正常|正常加载|OK)$/;

// ---------- 1. 必备章节 ----------
const secAC = findSection('验收点矩阵');
const secTC = findSection('测试用例清单');
const secChanges = findSection('改动接口清单');
const secData = findSection('测试数据来龙去脉');
const secCoverage = findSection('覆盖自检');
const secUncovered = findSection('未覆盖');
const secConfirm = findSection('用户确认');
const secWritePlan = findSection('写操作与数据恢复');
const secUiPath = findSection('UI 页面入口');

if (!secAC) err('缺少章节「一、验收点矩阵」');
if (!secTC) err('缺少章节「二、测试用例清单」');
if (!secChanges) err('缺少章节「改动接口清单」（本地接口自测须按 git diff 逐个登记改动接口并关联 TC；确实无接口改动则写「无改动接口（原因：...）」）');
if (!secData) err('缺少章节「三、测试数据来龙去脉与造数计划」');
if (!secCoverage) err('缺少章节「四、覆盖自检」（六维度逐项说明覆盖或 N/A+原因）');
if (!secUncovered) err('缺少章节「未覆盖/待确认项」');
if (!secConfirm) err('缺少章节「用户确认记录」（用例与造数计划必须经用户确认后执行）');

// ---------- 2. AC / TC 双向追踪 ----------
const acTable = parseFirstTable(secAC);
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
  const tcRefs = cell(row, '关联用例').match(/TC-\d+/g) || [];
  if (!tcRefs.length) err(`${id} 的「关联用例」为空，若确无对应用例请移入「未覆盖/待确认项」并写明原因`);
}
if (!acIds.length) err('验收点矩阵为空（至少应提取 1 个 AC）');

const tcTable = parseFirstTable(secTC);
if (!tcTable.header.length) err('「测试用例清单」缺少表格');
const tcRows = [];
const tcIdsSeen = new Set();
const acCoveredByTC = new Set();
const D_REF = /D-\d+/g;

for (const row of tcTable.rows) {
  const idCell = cell(row, '编号');
  const id = (idCell.match(/TC-\d+/) || [])[0];
  if (!id) continue; // 示例/说明行
  if (tcIdsSeen.has(id)) { err(`用例编号重复: ${id}`); continue; }
  tcIdsSeen.add(id);
  tcRows.push(row);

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
    if (isEmptyValue(baseline)) err(`${id} 为写操作造数，缺少「造数前基线（脱敏）」（用于恢复核对）`);
    if (isEmptyValue(cleanup)) err(`${id} 为写操作造数，缺少「恢复/清理」方式`);
    if (isEmptyValue(cleanupCheck)) err(`${id} 为写操作造数，缺少「清理后校验」`);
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

// ---------- 输出 ----------
const result = {
  ok: errors.length === 0,
  file,
  stats: {
    ac: acIds.length,
    tc: tcRows.length,
    data: dataRows.length,
    errors: errors.length,
    warnings: warnings.length,
  },
  errors,
  warnings,
};
if (args.json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`[reqsop-selftest] check-testcases file=${relFile} ac=${result.stats.ac} tc=${result.stats.tc} data=${result.stats.data}`);
  for (const w of warnings) console.log('[WARN] ' + w);
  for (const e of errors) console.log('[ERROR] ' + e);
  console.log(errors.length ? `[FAIL] ${errors.length} errors` : '[OK] test-cases 完整性校验通过');
}
process.exit(errors.length ? 1 : 0);
