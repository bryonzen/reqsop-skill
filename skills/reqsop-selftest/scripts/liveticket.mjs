#!/usr/bin/env node
/**
 * reqsop-selftest 生成当前可用的管理台 liveticket / Cookie 值（零依赖）
 *
 * 配置（本地 reqsop-config.yaml → selftest.auth.admin）：
 *   - 推荐：accountId=原始 accountId（UUID，与 userCookieNew 同值） + securityLiveTicket=dev 密钥
 *     → 动态生成 liveticket = Base64(AES/ECB/PKCS5Padding(accountId + "/" + 当前毫秒, securityLiveTicket))
 *   - 兼容：仅 accountId（静态 liveticket 快照，48h 过期）
 *
 * 用法：
 *   node scripts/liveticket.mjs [--config <file>] [--json] [--masked]
 *
 * 注意：默认输出包含 liveticket 明文（仅供立即注入浏览器 Cookie / 请求头使用），属敏感凭据；
 *      禁止写入 test-report.md、test/ 证据、脚本或文档仓库。--masked 只输出脱敏摘要。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { buildAdminTicket } from './lib/liveticket.mjs';

const BOOLEAN_OPTIONS = new Set(['help', 'json', 'masked']);
const VALUE_OPTIONS = new Set(['config']);

function parseArgs(argv) {
  const out = {}; const errors = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h') { out.help = true; continue; }
    if (!a.startsWith('--')) { errors.push(`无法识别的参数: ${a}`); continue; }
    const eq = a.indexOf('=');
    const rawKey = eq > -1 ? a.slice(2, eq) : a.slice(2);
    const key = rawKey.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
    if (!BOOLEAN_OPTIONS.has(key) && !VALUE_OPTIONS.has(key)) { errors.push(`未知参数: --${rawKey}`); continue; }
    if (BOOLEAN_OPTIONS.has(key)) { out[key] = true; continue; }
    if (eq > -1) { out[key] = a.slice(eq + 1); continue; }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('-')) { out[key] = next; i++; } else errors.push(`参数 --${rawKey} 缺少取值`);
  }
  return { args: out, errors };
}

function usage() {
  console.log(`reqsop-selftest 管理台 liveticket 生成器
用法: node scripts/liveticket.mjs [--config <reqsop-config.yaml>] [--json] [--masked]

  --json     输出 JSON：{ dynamic, accountId, userCookieNew, liveticket }
  --masked   仅输出脱敏摘要（不输出 liveticket 明文）
  --config   指定 reqsop-config.yaml（默认 REQSOP_CONFIG → 向上 .reqsop → ~/.reqsop）

用法：生成后立即注入浏览器 document.cookie='liveticket=<liveticket>;path=/;' 与
      document.cookie='UserCookieNew=<userCookieNew>;path=/;'；或用于 get_token 的 buid/accountId。
      输出含敏感凭据，禁止写入报告/证据/文档仓库。`);
}

const parsed = parseArgs(process.argv.slice(2));
const args = parsed.args;
if (args.help) { usage(); process.exit(0); }
if (parsed.errors.length) { for (const e of parsed.errors) console.error('[ERROR] ' + e); process.exit(1); }

function resolveConfigPath(explicit) {
  if (explicit && explicit !== true) return path.resolve(String(explicit));
  if (process.env.REQSOP_CONFIG) return path.resolve(process.env.REQSOP_CONFIG);
  let dir = process.cwd();
  for (;;) {
    const c = path.join(dir, '.reqsop', 'reqsop-config.yaml');
    if (fs.existsSync(c)) return c;
    const p = path.dirname(dir);
    if (p === dir) break;
    dir = p;
  }
  const home = path.join(os.homedir(), '.reqsop', 'reqsop-config.yaml');
  return fs.existsSync(home) ? home : null;
}
function parseScalar(raw) {
  let s = String(raw || '').trim();
  if ((s.startsWith('"') && s.endsWith('"') && s.length >= 2) || (s.startsWith("'") && s.endsWith("'") && s.length >= 2)) return s.slice(1, -1);
  if (/^(true|false)$/i.test(s)) return /^true$/i.test(s);
  if (/^(null|~)$/i.test(s)) return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}
function parseLiteYaml(text) {
  const root = {}; const stack = [{ indent: -1, obj: root }];
  for (const raw of String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    const indent = raw.match(/^ */)[0].length;
    const line = raw.slice(indent);
    if (line.startsWith('- ')) continue;
    const m = line.match(/^([^:#][^:]*):(?:\s*(.*))?$/);
    if (!m) continue;
    const key = m[1].trim(); const val = (m[2] || '').trim();
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent.indent >= indent) continue;
    if (val === '') { parent.obj[key] = {}; stack.push({ indent, obj: parent.obj[key] }); }
    else parent.obj[key] = parseScalar(/^["']/.test(val) ? val : val.replace(/\s+#.*$/, ''));
  }
  return root;
}

const configPath = resolveConfigPath(args.config);
if (!configPath || !fs.existsSync(configPath)) {
  console.error('[ERROR] 未找到 reqsop-config.yaml（可用 --config 指定）');
  process.exit(1);
}
let config;
try { config = parseLiteYaml(fs.readFileSync(configPath, 'utf8')); } catch (e) {
  console.error('[ERROR] 配置解析失败: ' + e.message); process.exit(1);
}
const admin = ((config.selftest || {}).auth || {}).admin || {};
let ticket;
try { ticket = buildAdminTicket(admin); } catch (e) {
  console.error('[ERROR] 生成 liveticket 失败: ' + e.message); process.exit(1);
}
if (!ticket.liveticket) {
  console.error('[ERROR] 未配置 selftest.auth.admin.accountId（或配置 accountId + securityLiveTicket）');
  process.exit(1);
}
const mask = (v) => { const s = String(v || ''); return s.length > 12 ? s.slice(0, 6) + '…' + s.slice(-6) : s; };
const out = {
  dynamic: ticket.dynamic,
  accountId: args.masked ? mask(ticket.accountId) : ticket.accountId,
  userCookieNew: args.masked ? mask(ticket.userCookieNew) : ticket.userCookieNew,
  liveticket: args.masked ? mask(ticket.liveticket) : ticket.liveticket,
};
if (args.json) {
  console.log(JSON.stringify(out));
} else if (args.masked) {
  console.log(`dynamic=${out.dynamic} accountId=${out.accountId} userCookieNew=${out.userCookieNew} liveticket=${out.liveticket}`);
} else {
  console.error('[WARN] 以下输出含敏感凭据（liveticket），仅用于立即注入浏览器/请求，禁止写入报告/证据/文档仓库');
  console.log(`dynamic=${out.dynamic}`);
  console.log(`liveticket=${out.liveticket}`);
  console.log(`userCookieNew=${out.userCookieNew}`);
  console.log(`accountId=${out.accountId}`);
}
