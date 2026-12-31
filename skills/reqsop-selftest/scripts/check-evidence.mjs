#!/usr/bin/env node
/**
 * reqsop-selftest 证据完整性校验（零依赖）
 * 用法：node scripts/check-evidence.mjs --report <test-report.md> [--expect-run-id <runId>[,<runId>...]] [--forbid-blocked] [--json]
 *
 * 检查：
 *  1) 报告中反引号引用的 test/... 证据文件存在、非空；
 *  2) 图片/JSON 基本格式可读（PNG/JPEG 魔数、JSON 可解析）；
 *  3) 同一份报告里不同证据文件内容哈希不得完全相同（防止误截/复制错图，如弹窗/下拉已关闭仍当展开截图）；
 *  4) --expect-run-id 指定时（支持逗号分隔多个），报告必须包含每个期望的 runId；
 *  5) 证据 JSON 深度校验：证据内 runId 必须属于 --expect-run-id 集合，或该 runId 已在报告正文中注明（历史轮证据）；
 *     caseId 与文件名一致、证据 passed 与报告用例结果表的「通过/失败/阻塞」结论一致（防止旧证据/失败证据被写成通过）；
 *  6) 报告不含「证据核验」时给出 warning；
 *  7) --forbid-blocked：报告中存在「阻塞/未执行」用例（或当前轮 summary 的 blocked/notExecuted > 0）直接 ERROR。
 * 参数名支持 kebab-case 与 camelCase（如 --expect-run-id / --expectRunId）；未知参数或缺少取值直接报错退出（退出码 1）。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const BOOLEAN_OPTIONS = new Set(['help', 'json', 'forbid-blocked']);
const VALUE_OPTIONS = new Set(['report', 'expect-run-id']);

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
    let val;
    if (eq > -1) val = a.slice(eq + 1);
    else {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('-')) { val = next; i++; } else { errors.push(`参数 --${rawKey} 缺少取值`); continue; }
    }
    if (key === 'expect-run-id' && out[key]) out[key] = out[key] + ',' + val;
    else out[key] = val;
  }
  return { args: out, errors };
}

function usage() {
  console.log(`reqsop-selftest 证据完整性校验

用法:
  node scripts/check-evidence.mjs --report <需求目录>/test-report.md [--expect-run-id <runId>[,<runId>...]] [--forbid-blocked] [--json]

检查内容:
  - 报告引用的 test/... 文件存在且非空
  - PNG/JPEG 魔数、JSON 可解析
  - 不同证据文件不得同哈希（防止截图状态不对/重复复制）
  - 指定 --expect-run-id 时报告必须包含每个 runId，且证据 JSON 的 runId 必须属于期望集合或在报告正文中注明（历史轮）
  - 证据 JSON 的 caseId 与文件名一致，passed 与报告用例结果表的通过/失败/阻塞结论一致
  - --forbid-blocked：报告用例结果表存在阻塞/未执行，或当前轮 summary blocked/notExecuted>0 时报 ERROR（阻塞项必须清零）
  - 未知参数/缺少取值报错退出；参数名支持 kebab-case 与 camelCase`);
}

const parsedArgs = parseArgs(process.argv.slice(2));
const args = parsedArgs.args;
if (args.help) { usage(); process.exit(0); }
if (parsedArgs.errors.length) {
  for (const e of parsedArgs.errors) console.error('[ERROR] 参数错误: ' + e);
  console.error('提示: 运行 --help 查看可用参数');
  process.exit(1);
}
if (!args.report || args.report === true) {
  console.error('[ERROR] 缺少 --report <test-report.md>');
  usage();
  process.exit(1);
}
const reportPath = path.resolve(String(args.report));
if (!fs.existsSync(reportPath)) {
  console.error('[ERROR] 报告不存在: ' + reportPath);
  process.exit(1);
}
const reportDir = path.dirname(reportPath);
const markdown = fs.readFileSync(reportPath, 'utf8');
const errors = [];
const warnings = [];

const expectRunIds = [];
if (args['expect-run-id'] && args['expect-run-id'] !== true) {
  for (const rid of String(args['expect-run-id']).split(',').map((s) => s.trim()).filter(Boolean)) {
    if (!expectRunIds.includes(rid)) expectRunIds.push(rid);
  }
}
for (const rid of expectRunIds) {
  if (!markdown.includes(rid)) errors.push(`报告未包含期望的 runId: ${rid}`);
}
if (!/证据核验/.test(markdown)) warnings.push('报告未包含「证据核验」段落');

const refs = new Set();
const re = /`([^`\n]+)`/g;
let m;
while ((m = re.exec(markdown))) {
  let raw = m[1].trim();
  if (!raw.startsWith('test/')) continue;
  raw = raw.replace(/^\.\//, '').replace(/[),.;，。；]+$/, '');
  if (!raw || raw.includes('<') || raw.includes('*') || raw.includes('{') || raw.endsWith('/')) continue;
  if (!/\.[a-z0-9]{2,5}$/i.test(raw)) continue;
  refs.add(raw);
}
if (!refs.size) warnings.push('报告中未发现 test/... 证据引用');

// 解析报告中的用例结果行：id -> { resultText, refs: [] }
const tableRowMap = new Map();
for (const line of markdown.split(/\r?\n/)) {
  if (!/^\s*\|/.test(line)) continue;
  const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  if (cells.length < 2) continue;
  const idMatch = /^([A-Za-z]{1,4}-\d+)$/.exec(cells[0].replace(/`/g, '').trim());
  if (!idMatch) continue;
  const rowRefs = [];
  for (const c of cells) {
    const refMatch = /`(test\/[^`]+)`/.exec(c);
    if (refMatch) rowRefs.push(refMatch[1].trim());
  }
  const resultCell = cells.find((c) => /^(通过|失败|阻塞|未执行|未验证)/.test(c.replace(/\*\*/g, '').trim())) || '';
  tableRowMap.set(idMatch[1], { resultText: resultCell.replace(/\*\*/g, '').trim(), refs: rowRefs });
}

const hashMap = new Map();
const parsedSummaryDocs = [];
let checked = 0;
for (const ref of refs) {
  const abs = path.resolve(reportDir, ref);
  if (!fs.existsSync(abs)) { errors.push(`证据文件不存在: ${ref}`); continue; }
  const stat = fs.statSync(abs);
  if (!stat.isFile()) { errors.push(`证据不是文件: ${ref}`); continue; }
  if (stat.size === 0) { errors.push(`证据文件为空: ${ref}`); continue; }
  checked++;
  const buf = fs.readFileSync(abs);
  const ext = path.extname(abs).toLowerCase();
  if (ext === '.png') {
    const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (buf.length < 8 || !buf.subarray(0, 8).equals(magic)) errors.push(`PNG 文件头异常: ${ref}`);
  } else if (ext === '.jpg' || ext === '.jpeg') {
    if (buf.length < 2 || buf[0] !== 0xff || buf[1] !== 0xd8) errors.push(`JPEG 文件头异常: ${ref}`);
  } else if (ext === '.json') {
    let json;
    try { json = JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, '')); } catch (e) { errors.push(`JSON 解析失败: ${ref} (${e.message})`); json = null; }
    if (json && typeof json === 'object' && !Array.isArray(json)) parsedSummaryDocs.push({ ref, json });
    if (json && typeof json === 'object' && !Array.isArray(json) && ('results' in json || 'cases' in json || 'caseId' in json || 'runId' in json || 'passed' in json)) {
      const isUiEvidenceName = /ui-(?:evidence|summary)/i.test(path.basename(ref));
      const isUiSummaryKind = String(json.kind || '').toLowerCase().includes('ui');
      const looksLikeUiSummary = (Array.isArray(json.results) || Array.isArray(json.cases)) && (
        isUiSummaryKind || isUiEvidenceName
        || (Array.isArray(json.cases) && json.cases.some((c) => c && typeof c === 'object' && ('checks' in c || 'domAssertions' in c)))
        || (Array.isArray(json.results) && json.results.some((c) => c && typeof c === 'object' && ('checks' in c || 'screenshots' in c)))
      );
      const looksLikeSingleEvidence = 'caseId' in json && ('passed' in json || 'runId' in json);
      const looksLikeRunnerEvidence = 'runId' in json && 'passed' in json;
      // 只对证据 JSON 深度校验，避免把 test/cases.json 等用例配置或 api-summary 轮次摘要误当 UI 汇总证据
      if (!looksLikeUiSummary && !looksLikeSingleEvidence && !looksLikeRunnerEvidence && !('runId' in json)) {
        // 非证据 JSON（如 cases.json）：不参与证据 runId/passed 校验
      } else {
      // runner / ui-summary / ui-evidence 生成的证据 JSON：深度校验
      const evRunId = json.runId === undefined || json.runId === null ? '' : String(json.runId);
      if (!evRunId) {
        errors.push(`证据缺少 runId: ${ref}`);
      } else if (expectRunIds.length && !expectRunIds.includes(evRunId) && !markdown.includes(evRunId)) {
        errors.push(`证据 runId 不在期望列表且未在报告正文注明: ${ref} (evidence.runId=${evRunId}, expect=${expectRunIds.join('|')})`);
      }
      const checkEntryAgainstRow = (cid, entry, where) => {
        const row = tableRowMap.get(cid);
        if (!row) {
          errors.push(`${where} 用例 ${cid} 在报告结果表中不存在 (${ref})`);
          return;
        }
        if (typeof entry.passed === 'boolean') {
          const isPassRow = /^通过/.test(row.resultText);
          const isFailRow = /^(失败|阻塞|未执行|未验证)/.test(row.resultText);
          if (isPassRow && entry.passed === false) errors.push(`报告结论为通过但证据为失败: 用例 ${cid} (${ref})`);
          if (isFailRow && entry.passed === true) errors.push(`报告结论为${row.resultText}但证据为通过: 用例 ${cid} (${ref})`);
        } else {
          errors.push(`${where} 用例 ${cid} 缺少 passed 布尔值 (${ref})`);
        }
      };
      const currentRunId = expectRunIds.length ? expectRunIds[0] : '';
      const isHistoricalEvidence = !!currentRunId && !!evRunId && evRunId !== currentRunId;
      // A) 汇总格式：ui-summary.json（results[]）或旧模板 ui-evidence.json（cases[]）
      if (looksLikeUiSummary) {
        const list = Array.isArray(json.results) ? json.results : json.cases;
        if (!list.length) errors.push(`汇总证据 ${ref} 的 results/cases 为空数组`);
        const seenIds = new Set();
        for (const item of list) {
          if (!item || typeof item !== 'object') { errors.push(`汇总证据 ${ref} 存在非对象条目`); continue; }
          const cid = String(item.id || item.caseId || '').trim();
          if (!cid) { errors.push(`汇总证据 ${ref} 存在缺少 id/caseId 的条目`); continue; }
          if (seenIds.has(cid)) errors.push(`汇总证据 ${ref} 用例编号重复: ${cid}`);
          seenIds.add(cid);
          if (!isHistoricalEvidence) checkEntryAgainstRow(cid, item, '汇总证据');
        }
      } else {
        // B) 单用例证据 JSON：caseId + passed
        const baseName = path.basename(ref).replace(/\.json$/i, '');
        if (json.caseId !== undefined && json.caseId !== null) {
          const cid = String(json.caseId);
          if (!baseName.startsWith(cid)) errors.push(`证据文件名与 caseId 不一致: ${ref} (caseId=${cid})`);
          if (!isHistoricalEvidence && tableRowMap.has(cid)) checkEntryAgainstRow(cid, json, '单用例证据');
        }
      }
      }
    }
  }
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  if (!hashMap.has(hash)) hashMap.set(hash, []);
  hashMap.get(hash).push(ref);
}

// 收集 summary 证据用于 --forbid-blocked（上面循环中解析的 json 保存在 parsedSummaryDocs）
for (const [, files] of hashMap.entries()) {
  if (files.length > 1) {
    errors.push(`不同证据文件内容完全相同（疑似误截/复制错图）: ${files.join(' , ')}`);
  }
}

if (args['forbid-blocked']) {
  const blockedRows = [];
  for (const [cid, row] of tableRowMap.entries()) {
    if (/^(阻塞|未执行|未验证)/.test(String(row.resultText || ''))) blockedRows.push(`${cid}(${row.resultText})`);
  }
  if (blockedRows.length) {
    errors.push(`--forbid-blocked：报告用例结果表仍有 ${blockedRows.length} 条阻塞/未执行/未验证用例：${blockedRows.slice(0, 12).join('、')}${blockedRows.length > 12 ? ' 等' : ''}；请先造数/授权/换环境清零后再提交`);
  }
  const currentRunId = expectRunIds.length ? expectRunIds[0] : '';
  for (const doc of (parsedSummaryDocs || [])) {
    const j = doc.json || {};
    if (currentRunId && String(j.runId || '') !== currentRunId) continue;
    const b = Number(j.blocked || 0);
    const n = Number(j.notExecuted || 0);
    if (b > 0 || n > 0) {
      errors.push(`--forbid-blocked：当前轮 ${doc.ref} 存在阻塞=${b}、未执行=${n}（必须清零）`);
      continue;
    }
    if (Array.isArray(j.results)) {
      const bad = j.results.filter((x) => x && (x.blocked || /阻塞|未执行|未验证/.test(String(x.status || ''))));
      if (bad.length) errors.push(`--forbid-blocked：当前轮 ${doc.ref} 有 ${bad.length} 条阻塞/未执行结果（${bad.slice(0, 8).map((x) => x.id || x.caseId || '?').join('、')}）`);
    }
  }
}

const result = {
  ok: errors.length === 0,
  report: reportPath,
  checked,
  uniqueFiles: refs.size,
  expectRunIds,
  errors,
  warnings,
};
if (args.json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`[reqsop-selftest] check evidence report=${reportPath}`);
  console.log(`[stats] refs=${refs.size} checked=${checked}`);
  for (const w of warnings) console.log(`[WARN] ${w}`);
  for (const e of errors) console.log(`[ERROR] ${e}`);
  console.log(errors.length ? `[FAIL] ${errors.length} errors` : '[OK] evidence check passed');
}
process.exit(errors.length ? 1 : 0);
