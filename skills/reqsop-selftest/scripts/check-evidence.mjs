#!/usr/bin/env node
/**
 * reqsop-selftest 证据完整性校验（零依赖）
 * 用法：node scripts/check-evidence.mjs --report <test-report.md> [--expect-run-id <runId>] [--json]
 *
 * 检查：
 *  1) 报告中反引号引用的 test/... 证据文件存在、非空；
 *  2) 图片/JSON 基本格式可读（PNG/JPEG 魔数、JSON 可解析）；
 *  3) 同一份报告里不同证据文件内容哈希不得完全相同（防止误截/复制错图，如弹窗/下拉已关闭仍当展开截图）；
 *  4) --expect-run-id 指定时，报告必须包含该 runId；
 *  5) 报告不含「证据核验」时给出 warning。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { out.help = true; continue; }
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq > -1) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) { out[a.slice(2)] = next; i++; } else { out[a.slice(2)] = true; }
  }
  return out;
}

function usage() {
  console.log(`reqsop-selftest 证据完整性校验

用法:
  node scripts/check-evidence.mjs --report <需求目录>/test-report.md [--expect-run-id <runId>] [--json]

检查内容:
  - 报告引用的 test/... 文件存在且非空
  - PNG/JPEG 魔数、JSON 可解析
  - 不同证据文件不得同哈希（防止截图状态不对/重复复制）
  - 指定 --expect-run-id 时报告必须包含 runId；无「证据核验」段落给 warning`);
}

const args = parseArgs(process.argv.slice(2));
if (args.help) { usage(); process.exit(0); }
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

if (args['expect-run-id'] && args['expect-run-id'] !== true) {
  const rid = String(args['expect-run-id']);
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

const hashMap = new Map();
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
    try { JSON.parse(buf.toString('utf8')); } catch (e) { errors.push(`JSON 解析失败: ${ref} (${e.message})`); }
  }
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  if (!hashMap.has(hash)) hashMap.set(hash, []);
  hashMap.get(hash).push(ref);
}

for (const [, files] of hashMap.entries()) {
  if (files.length > 1) {
    errors.push(`不同证据文件内容完全相同（疑似误截/复制错图）: ${files.join(' , ')}`);
  }
}

const result = { ok: errors.length === 0, report: reportPath, checked, uniqueFiles: refs.size, errors, warnings };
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
