#!/usr/bin/env node
/**
 * reqsop-selftest UI 脚本执行器（可选 playwright-core，一次脚本完成多条 UI 用例）
 *
 * 当环境可解析到 playwright-core / playwright（项目 node_modules、全局安装、NODE_PATH、
 * @playwright/cli 等嵌套目录，自动探测见 scripts/lib/playwright-detect.mjs）时，
 * 用一次性 Node 脚本执行多条 UI 用例，避免 Playwright MCP 每步一次往返；结果写为
 * <out>/ui-summary.json（results 数组），可直接交给 scripts/report-backfill.mjs 回填报告。
 *
 * 用法：
 *   node scripts/ui-playwright-runner.mjs --script <spec.mjs> [--out <ui-summary.json>]
 *     [--evidence-dir <dir>] [--run-id <runId>] [--evidence-prefix <test/<runId>>]
 *     [--config <reqsop-config.yaml>] [--zb-id <id>] [--project <dir>] [--cdp <http://127.0.0.1:9222>]
 *     [--executable-path <chrome.exe>] [--headed] [--timeout <ms>] [--fail-on-fail] [--json]
 *
 * 脚本约定（CommonJS 或 ESM 均可，推荐 ESM）：
 *   export default async function run(ctx) { ... }
 *   ctx = { page, context, browser, config, runId, date, zbId, baseUrls, evidenceDir,
 *           auth: { loginAdmin(opts), loginH5(account, opts), h5Accounts() },
 *           recordCase(entry), runCase(meta, fn), check(name, expected, actual, passed),
 *           screenshot(target, filename), getText(target, timeout), waitForText(target, expected, timeout),
 *           tableRows(target), waitForApi(matcher, action, opts), watchApi(matcher, opts), locator(target),
 *           downloadAndParse(trigger, opts), nextPage(selector, opts), getComputedStyle(target, props),
 *           verifyStyle(target, expected), pollUntil(fn, opts), log }
 *
 * 退出码：0=执行完成并写出 summary；1=参数/脚本执行错误；3=未找到 playwright-core/playwright 且自动安装失败（请降级 Playwright MCP）
 * 输出只包含状态，不打印 token/Cookie/accountId 明文。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { ensurePlaywright, findChromeExecutable } from './lib/playwright-detect.mjs';
import { buildAdminTicket } from './lib/liveticket.mjs';
import { parseXlsxBuffer, parseCsvText } from './lib/xlsx-lite.mjs';

const BOOLEAN_OPTIONS = new Set(['help', 'json', 'headed', 'fail-on-fail', 'no-auto-install']);
const VALUE_OPTIONS = new Set(['script', 'out', 'evidence-dir', 'evidence-prefix', 'run-id', 'config', 'zb-id', 'project', 'cdp', 'executable-path', 'timeout']);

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
    if (eq > -1) { out[key] = a.slice(eq + 1); continue; }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('-')) { out[key] = next; i++; } else { errors.push(`参数 --${rawKey} 缺少取值`); }
  }
  return { args: out, errors };
}

function usage() {
  console.log(`reqsop-selftest UI 脚本执行器（playwright-core 可选）
用法: node scripts/ui-playwright-runner.mjs --script <spec.mjs> [--out <ui-summary.json>] [options]

选项:
  --script <file>         UI 用例脚本（export default async function run(ctx)）
  --out <file>            ui-summary.json 输出路径（默认 test/<runId>/ui-summary.json）
  --evidence-dir <dir>    截图/输出目录（默认 dirname(--out)）
  --evidence-prefix <p>   截图的相对路径前缀（如 test/<runId>；默认相对 cwd 路径）
  --run-id <id>          runId（默认当前时间 YYYYMMDD-HHmmss）
  --config <file>        reqsop-config.yaml（传给脚本 ctx.config）
  --zb-id <id>           测试直播间 ID（默认 config selftest.zbId 或 792271987）
  --project <dir>        优先解析 playwright-core 的项目目录（默认 cwd；同时自动探测全局安装/NODE_PATH/@playwright/cli 等）
  --no-auto-install      未找到 playwright-core 时不自动安装（默认自动安装到 ~/.reqsop/playwright）
  --cdp <url>            连接已有 Chrome CDP（如 http://127.0.0.1:9222），与 launch 二选一
  --executable-path <p>  本机 Chrome 可执行文件（launch 模式；也读 CHROME_PATH）
  --headed               有头启动（launch 模式）
  --timeout <ms>         page 默认超时（默认 30000）
  --fail-on-fail         存在失败/阻塞用例时退出码 1
  --json                 输出 JSON 结果摘要
  --help                 显示帮助

退出码：0=成功写出 summary；1=参数/脚本错误；3=未找到 playwright-core/playwright（改用 Playwright MCP）`);
}

const parsedArgs = parseArgs(process.argv.slice(2));
const args = parsedArgs.args;
if (args.help) { usage(); process.exit(0); }
if (parsedArgs.errors.length) {
  for (const e of parsedArgs.errors) console.error('[ERROR] 参数错误: ' + e);
  console.error('提示: 运行 --help 查看可用参数');
  process.exit(1);
}
if (!args.script || args.script === true) {
  console.error('[ERROR] 缺少 --script <file>');
  usage();
  process.exit(1);
}
const scriptPath = path.resolve(String(args.script));
if (!fs.existsSync(scriptPath)) {
  console.error('[ERROR] 脚本不存在: ' + scriptPath);
  process.exit(1);
}
let timeoutMs = 30000;
if (args.timeout !== undefined) {
  const n = Number(args.timeout);
  if (!Number.isFinite(n) || n < 500 || n > 300000) { console.error('[ERROR] --timeout 需为 500~300000 毫秒'); process.exit(1); }
  timeoutMs = n;
}
const now = new Date();
const runId = args['run-id'] && args['run-id'] !== true
  ? String(args['run-id'])
  : `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const outPath = args.out && args.out !== true ? path.resolve(String(args.out)) : path.resolve('test', runId, 'ui-summary.json');
const evidenceDir = args['evidence-dir'] && args['evidence-dir'] !== true ? path.resolve(String(args['evidence-dir'])) : path.dirname(outPath);
fs.mkdirSync(evidenceDir, { recursive: true });

// ---------- 可选依赖 playwright-core（缺失时自动安装到用户级目录） ----------
const projectDir = args.project && args.project !== true ? path.resolve(String(args.project)) : process.cwd();
const ensured = ensurePlaywright({
  projectDir,
  scriptDir: path.dirname(scriptPath),
  autoInstall: !args['no-auto-install'],
  log: (msg) => console.error('[reqsop-selftest] ' + msg),
});
const loaded = ensured.loaded;
if (!loaded) {
  const reason = ensured.error ? `；自动安装失败: ${ensured.error}` : (ensured.skipped ? '；已禁用自动安装' : '');
  console.error('[WARN] 未解析到 playwright-core/playwright（已探测项目/全局/NODE_PATH/@playwright/cli 与自动安装目录' + reason + '）');
  console.error('提示: 降级使用 Playwright MCP 执行，并按 ui-summary.template.json 汇总 test/<runId>/ui-summary.json；也可手动 `npm i -g playwright-core`');
  process.exit(3);
}
if (ensured.installed) {
  console.error(`[reqsop-selftest] playwright-core 已自动安装到 ${ensured.dir}（后续运行直接复用，无需重复安装）`);
}

// ---------- 配置（简版 YAML 映射解析，只传脚本用） ----------
function parseScalar(raw) {
  let s = String(raw || '').trim();
  if ((s.startsWith('"') && s.endsWith('"') && s.length >= 2) || (s.startsWith("'") && s.endsWith("'") && s.length >= 2)) return s.slice(1, -1);
  if (/^(true|false)$/i.test(s)) return /^true$/i.test(s);
  if (/^(null|~)$/i.test(s)) return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}
function parseLiteYaml(text) {
  const root = {};
  const stack = [{ indent: -1, obj: root, key: null, parent: null }];
  for (const raw of String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    const indent = raw.match(/^ */)[0].length;
    const line = raw.slice(indent);
    if (line.startsWith('- ') || line === '-') {
      while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
      let frame = stack[stack.length - 1];
      if (!Array.isArray(frame.obj)) {
        const arr = [];
        if (frame.parent && frame.key !== null) frame.parent[frame.key] = arr;
        else if (frame.obj && typeof frame.obj === 'object') {
          // 根层列表不支持，跳过
          continue;
        }
        frame.obj = arr;
      }
      const rest = line === '-' ? '' : line.slice(2).trim();
      if (!rest) {
        const item = {};
        frame.obj.push(item);
        stack.push({ indent, obj: item, key: null, parent: null });
        continue;
      }
      const itemMatch = !/^https?:\/\//i.test(rest) && rest.match(/^([^:#][^:]*):(?:\s*(.*))?$/);
      if (itemMatch) {
        const item = {};
        const key = itemMatch[1].trim();
        const val = (itemMatch[2] || '').trim();
        item[key] = val === '' ? {} : parseScalar(/^["']/.test(val) ? val : val.replace(/\s+#.*$/, ''));
        frame.obj.push(item);
        stack.push({ indent, obj: item, key: null, parent: null });
      } else {
        frame.obj.push(parseScalar(/^["']/.test(rest) ? rest : rest.replace(/\s+#.*$/, '')));
      }
      continue;
    }
    const m = line.match(/^([^:#][^:]*):(?:\s*(.*))?$/);
    if (!m) continue;
    const key = m[1].trim();
    const val = (m[2] || '').trim();
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    const frame = stack[stack.length - 1];
    if (Array.isArray(frame.obj)) continue;
    if (val === '') {
      const child = {};
      frame.obj[key] = child;
      stack.push({ indent, obj: child, key, parent: frame.obj });
    } else {
      frame.obj[key] = parseScalar(/^["']/.test(val) ? val : val.replace(/\s+#.*$/, ''));
    }
  }
  return root;
}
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
const configPath = resolveConfigPath(args.config);
let config = {};
if (configPath && fs.existsSync(configPath)) {
  try { config = parseLiteYaml(fs.readFileSync(configPath, 'utf8')); } catch (e) { console.error('[WARN] config 解析失败，继续以空配置执行: ' + e.message); }
}
const selftest = (config && config.selftest) || {};
const zbId = String((args['zb-id'] && args['zb-id'] !== true ? args['zb-id'] : '') || selftest.zbId || '792271987');
const baseUrls = { admin: selftest.webBaseUrl || '', h5: selftest.h5BaseUrl || '' };
const evidencePrefix = args['evidence-prefix'] && args['evidence-prefix'] !== true
  ? String(args['evidence-prefix']).replace(/\\/g, '/').replace(/\/+$/, '')
  : '';

const recorded = [];
function recordCase(entry) {
  if (!entry || typeof entry !== 'object') throw new Error('recordCase 需要对象');
  const data = { ...entry };
  if (!data.id && data.caseId) data.id = data.caseId;
  if (!data.id) throw new Error('recordCase 缺少 id');
  if (Array.isArray(data.checks) && data.passed === undefined) {
    data.passed = data.checks.every((c) => !c || c.passed !== false);
  }
  if (data.passed === undefined) data.passed = false;
  if (!data.status) data.status = data.blocked ? '阻塞' : (data.passed ? '通过' : '失败');
  recorded.push(data);
  return data;
}
function check(name, expected, actual, passed) {
  const ok = passed === undefined ? String(expected) === String(actual) : !!passed;
  return { name, expected, actual, passed: ok };
}
async function screenshot(target, filename) {
  const safeName = String(filename || `shot-${Date.now()}.png`).replace(/[^\w.-]/g, '_');
  const abs = path.join(evidenceDir, safeName.endsWith('.png') ? safeName : safeName + '.png');
  await target.screenshot({ path: abs });
  if (evidencePrefix) return `${evidencePrefix}/${path.basename(abs)}`;
  return path.relative(process.cwd(), abs).replace(/\\/g, '/');
}

let browser = null;
let exitCode = 0;
try {
  const { chromium } = loaded.mod;
  if (args.cdp && args.cdp !== true) {
    browser = await chromium.connectOverCDP(String(args.cdp));
  } else {
    const executablePath = findChromeExecutable(args['executable-path'] && args['executable-path'] !== true ? String(args['executable-path']) : '');
    if (!executablePath) throw new Error('未找到本机 Chrome/Chromium，可用 --executable-path 或 CHROME_PATH 指定，或改用 --cdp');
    browser = await chromium.launch({ headless: !args.headed, executablePath });
  }
  const existingContext = browser.contexts() && browser.contexts()[0];
  const context = existingContext || await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(timeoutMs);
  page.setDefaultNavigationTimeout(timeoutMs);

  const selftestCfg = (config && config.selftest && typeof config.selftest === 'object') ? config.selftest : {};
  const authCfg = (selftestCfg.auth && typeof selftestCfg.auth === 'object') ? selftestCfg.auth : {};
  const adminCfg = (authCfg.admin && typeof authCfg.admin === 'object') ? authCfg.admin : {};
  const h5Cfg = (authCfg.h5 && typeof authCfg.h5 === 'object') ? authCfg.h5 : {};

  function joinUrl(base, suffix) {
    if (!base) return '';
    if (!suffix) return base;
    if (/^https?:\/\//i.test(suffix)) return suffix;
    return String(base).replace(/\/+$/, '') + '/' + String(suffix).replace(/^\/+/, '');
  }
  function sameHost(a, b) {
    try { return new URL(a).host === new URL(b).host; } catch (e) { return false; }
  }

  async function loginAdmin(opts = {}) {
    const webBase = selftestCfg.webBaseUrl || '';
    const targetUrl = opts.url || (webBase && sameHost(page.url(), webBase) && !/#\/login(\?|$)/.test(page.url())
      ? page.url()
      : joinUrl(webBase, selftestCfg.adminEntry || ''));
    if (!targetUrl) throw new Error('loginAdmin 需要 opts.url 或 config selftest.webBaseUrl');
    const ticket = buildAdminTicket(adminCfg, Date.now());
    const credential = String(ticket.liveticket || '').trim();
    if (!credential) throw new Error('loginAdmin 无法生成 liveticket：请在 config 配置 selftest.auth.admin.accountId（推荐同时配置 securityLiveTicket）');
    const u = new URL(targetUrl);
    await context.addCookies([
      { name: 'liveticket', value: credential, domain: u.hostname, path: '/' },
      { name: 'UserCookieNew', value: ticket.userCookieNew || ticket.accountId || credential, domain: u.hostname, path: '/' },
    ]);
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    // 整页 reload 让前端模块重新捕获 buid（仅 hash 跳转可能拿到 old/undefined buid）
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    if (/#\/login(\?|$)/.test(page.url())) {
      throw new Error('管理台自动登录失败：仍停留在 #/login（请先运行 scripts/preflight-dev.mjs 或检查 config selftest.auth.admin）');
    }
    return { ok: true, dynamic: !!ticket.dynamic, url: page.url() };
  }

  function h5Accounts() {
    return (Array.isArray(h5Cfg.accounts) ? h5Cfg.accounts : [])
      .filter((a) => a && typeof a === 'object')
      .map((a) => ({ name: a.name, role: a.role, userId: a.userId }));
  }

  async function loginH5(account, opts = {}) {
    let chosen = account && typeof account === 'object' ? account : null;
    let meta = null;
    let encryptUserId = '';
    if (chosen) {
      encryptUserId = String(chosen.encryptUserId || '').trim();
      meta = chosen;
    } else if (account) {
      const key = String(account);
      const accounts = Array.isArray(h5Cfg.accounts) ? h5Cfg.accounts : [];
      const found = accounts.find((a) => a && typeof a === 'object'
        && (String(a.name) === key || String(a.userId) === key || String(a.encryptUserId) === key));
      if (found) { meta = found; encryptUserId = String(found.encryptUserId || '').trim(); }
      else encryptUserId = key;
    } else {
      encryptUserId = String(h5Cfg.encryptUserId || '').trim();
    }
    if (!encryptUserId) throw new Error('loginH5 缺少 encryptUserId（config selftest.auth.h5.encryptUserId/accounts 或传账号名）');
    const h5Base = selftestCfg.h5BaseUrl || h5Cfg.origin || '';
    const bootUrl = h5Base || (opts.url ? new URL(opts.url).origin + '/' : '');
    if (!bootUrl) throw new Error('loginH5 需要 config selftest.h5BaseUrl 或 opts.url');
    if (!sameHost(page.url(), bootUrl)) await page.goto(bootUrl, { waitUntil: 'domcontentloaded' });
    let host = '';
    try { host = new URL(bootUrl).hostname; } catch (e) { /* ignore */ }
    if (host) await context.addCookies([{ name: 'zbvz_userid', value: encryptUserId, domain: host, path: '/' }]);
    await page.evaluate((v) => {
      try { document.cookie = 'zbvz_userid=' + v + ';path=/'; } catch (e) { /* ignore */ }
      try { localStorage.setItem('zbvz_userid', v); localStorage.removeItem('Authorization'); } catch (e) { /* ignore */ }
      try { sessionStorage.removeItem('myUserInfo'); } catch (e) { /* ignore */ }
    }, encryptUserId);
    const targetUrl = opts.url || page.url();
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    return { ok: true, account: meta ? (meta.name || 'custom') : 'custom', userId: meta ? meta.userId : undefined, url: page.url() };
  }

  // ---------- 常用 DOM / 接口 / 用例辅助 ----------
  const loc = (target) => (typeof target === 'string' ? page.locator(target) : target);
  async function getText(target, timeout = 3000) {
    const l = loc(target).first();
    const t = await l.innerText({ timeout }).catch(() => null);
    if (t !== null) return String(t).trim();
    const c = await l.textContent({ timeout }).catch(() => '');
    return String(c || '').trim();
  }
  async function waitForText(target, expected, timeout = timeoutMs) {
    const l = loc(target);
    const deadline = Date.now() + timeout;
    let actual = '';
    while (Date.now() <= deadline) {
      actual = await getText(l, 500).catch(() => '');
      const ok = expected instanceof RegExp ? expected.test(actual) : String(actual).includes(String(expected));
      if (ok) return { ok: true, actual };
      await page.waitForTimeout(200);
    }
    return { ok: false, actual };
  }
  async function tableRows(target) {
    const l = loc(target).first();
    return await l.evaluate((el) => Array.from(el.querySelectorAll('tr'))
      .map((tr) => Array.from(tr.querySelectorAll('th,td')).map((td) => (td.innerText || '').trim())));
  }
  function matchUrl(url, matcher) {
    if (typeof matcher === 'function') return !!matcher(url);
    if (matcher instanceof RegExp) return matcher.test(url);
    return String(url).includes(String(matcher));
  }
  async function waitForApi(matcher, action, opts = {}) {
    const timeout = Number(opts.timeout) > 0 ? Number(opts.timeout) : timeoutMs;
    const respPromise = page.waitForResponse((r) => matchUrl(r.url(), matcher)
      && (!opts.method || r.request().method() === String(opts.method).toUpperCase()), { timeout });
    const [resp] = await Promise.all([respPromise, typeof action === 'function' ? action() : Promise.resolve(action)]);
    let json = null;
    try { json = await resp.json(); } catch (e) { /* ignore non-json */ }
    return { url: resp.url(), method: resp.request().method(), httpStatus: resp.status(), code: json ? json.code : undefined, json };
  }
  function watchApi(matcher, opts = {}) {
    const items = [];
    const handler = async (resp) => {
      try {
        if (!matchUrl(resp.url(), matcher)) return;
        if (opts.method && resp.request().method() !== String(opts.method).toUpperCase()) return;
        let json = null;
        try { json = await resp.json(); } catch (e) { /* ignore */ }
        items.push({ url: resp.url(), method: resp.request().method(), httpStatus: resp.status(), code: json ? json.code : undefined, json });
      } catch (e) { /* ignore */ }
    };
    page.on('response', handler);
    return { items, stop: () => page.off('response', handler) };
  }

  // ---------- P1 新增：下载解析 / 分页翻页 / 样式检查 / 最终态轮询 ----------
  function sanitizeFileName(name) {
    return String(name || `download-${Date.now()}`).replace(/[\\/:*?"<>|]/g, '_').replace(/[^\w.\-\u4e00-\u9fa5]/g, '_');
  }
  async function downloadAndParse(trigger, opts = {}) {
    const timeout = Number(opts.timeout) > 0 ? Number(opts.timeout) : timeoutMs;
    const downloadPromise = page.waitForEvent('download', { timeout });
    const actionPromise = typeof trigger === 'function' ? Promise.resolve(trigger()) : Promise.resolve(trigger);
    const [download] = await Promise.all([downloadPromise, actionPromise]);
    const suggested = download.suggestedFilename() || `download-${Date.now()}`;
    const filename = sanitizeFileName(opts.filename || suggested);
    const abs = path.join(evidenceDir, filename);
    await download.saveAs(abs);
    const buf = fs.readFileSync(abs);
    const ext = path.extname(filename).toLowerCase();
    const result = {
      filename,
      path: evidencePrefix ? `${evidencePrefix}/${path.basename(abs)}` : path.relative(process.cwd(), abs).replace(/\\/g, '/'),
      size: buf.length,
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
      format: ext.replace('.', '') || 'bin',
      rows: [],
    };
    try {
      if (ext === '.xlsx') {
        const parsed = parseXlsxBuffer(buf);
        result.sheets = parsed.sheets;
        result.rows = opts.sheetIndex !== undefined ? (parsed.sheets[opts.sheetIndex]?.rows || []) : parsed.rows;
      } else if (ext === '.csv' || ext === '.tsv' || ext === '.txt') {
        const text = buf.toString('utf8');
        result.text = ext === '.txt' ? text : undefined;
        result.rows = ext === '.txt'
          ? text.split(/\r?\n/).filter((l) => l !== '').map((l) => l.split('\t'))
          : parseCsvText(text, ext === '.tsv' ? '\t' : ',');
      } else if (ext === '.json') {
        result.json = JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, ''));
        result.rows = Array.isArray(result.json) ? result.json : (Array.isArray(result.json?.rows) ? result.json.rows : []);
      } else if (ext === '.xls') {
        result.warning = '旧版 .xls 未内置解析，请校验文件非空/大小或导出 xlsx 后校验内容';
      } else {
        result.text = buf.toString('utf8').slice(0, 4000);
      }
    } catch (e) {
      result.parseError = String(e && e.message ? e.message : e);
    }
    return result;
  }

  async function nextPage(selector, opts = {}) {
    const timeout = Number(opts.timeout) > 0 ? Number(opts.timeout) : 5000;
    const target = loc(selector).first();
    const read = async () => {
      if (opts.rowsSelector) return await tableRows(opts.rowsSelector);
      if (opts.contentSelector) return await getText(opts.contentSelector, 1000);
      return await getText('body', 1000);
    };
    const before = await read();
    let api = null;
    if (opts.apiMatcher) {
      api = await waitForApi(opts.apiMatcher, () => target.click({ timeout: timeoutMs }), { timeout });
    } else {
      await target.click({ timeout: timeoutMs });
    }
    const deadline = Date.now() + timeout;
    let after = await read();
    while (Date.now() < deadline) {
      if (JSON.stringify(after) !== JSON.stringify(before)) break;
      await page.waitForTimeout(Math.min(200, Number(opts.interval) > 0 ? Number(opts.interval) : 200));
      after = await read();
    }
    return {
      before,
      after,
      changed: JSON.stringify(before) !== JSON.stringify(after),
      same: JSON.stringify(before) === JSON.stringify(after),
      api: api ? { url: api.url, httpStatus: api.httpStatus, code: api.code, json: api.json } : null,
    };
  }

  async function getComputedStyle(target, props) {
    const wanted = Array.isArray(props) ? props : (props ? [props] : ['color', 'backgroundColor', 'fontSize', 'fontWeight', 'display', 'visibility']);
    const l = loc(target).first();
    return await l.evaluate((node, propsList) => {
      const cs = window.getComputedStyle(node);
      const style = {};
      for (const p of propsList) style[p] = cs[p] || '';
      const rect = node.getBoundingClientRect();
      const visible = !!(rect.width > 0 && rect.height > 0) && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
      return {
        tag: node.tagName ? node.tagName.toLowerCase() : '',
        className: typeof node.className === 'string' ? node.className : (node.getAttribute('class') || ''),
        text: (node.innerText || node.textContent || '').trim().slice(0, 200),
        disabled: node.disabled === true || node.getAttribute('aria-disabled') === 'true',
        visible,
        style,
      };
    }, wanted);
  }

  async function verifyStyle(target, expected = {}) {
    const actual = await getComputedStyle(target, Object.keys(expected).filter((k) => !['className', 'text', 'tag', 'disabled', 'visible'].includes(k)));
    const checks = [];
    for (const [key, expectedVal] of Object.entries(expected)) {
      const actualVal = key === 'className' ? actual.className
        : key === 'visible' ? actual.visible
          : key === 'disabled' ? actual.disabled
            : key === 'text' ? actual.text
              : key === 'tag' ? actual.tag
                : actual.style[key];
      let ok;
      if (expectedVal instanceof RegExp) ok = expectedVal.test(String(actualVal));
      else if (typeof expectedVal === 'boolean') ok = actualVal === expectedVal;
      else ok = String(actualVal) === String(expectedVal);
      checks.push({ name: `样式/状态 ${key}`, expected: expectedVal instanceof RegExp ? expectedVal.toString() : expectedVal, actual: actualVal, passed: ok });
    }
    return { passed: checks.every((c) => c.passed), actual, checks };
  }

  async function pollUntil(fn, opts = {}) {
    const timeout = Number(opts.timeout) > 0 ? Number(opts.timeout) : timeoutMs;
    const interval = Number(opts.interval) > 0 ? Number(opts.interval) : 1000;
    const start = Date.now();
    let attempts = 0;
    let lastValue;
    let lastError = null;
    while (Date.now() - start <= timeout) {
      attempts++;
      try {
        const v = await fn({ attempt: attempts, elapsedMs: Date.now() - start });
        lastValue = v;
        const ok = (v && typeof v === 'object' && 'ok' in v) ? !!v.ok : !!v;
        if (ok) return { ok: true, value: v, attempts, elapsedMs: Date.now() - start, lastError: null };
      } catch (e) {
        lastError = String(e && e.message ? e.message : e);
      }
      if (Date.now() - start + interval > timeout) break;
      await page.waitForTimeout(interval);
    }
    return { ok: false, value: lastValue, attempts, elapsedMs: Date.now() - start, lastError };
  }
  async function runCase(meta, fn) {
    const info = (meta && typeof meta === 'object') ? { ...meta } : { id: String(meta) };
    const { screenshotOnFail, ...metaRest } = info;
    const id = String(metaRest.id || metaRest.caseId || '');
    try {
      if (!id) throw new Error('runCase 缺少 id');
      const data = (await fn({ page, context, check, screenshot, getText, waitForText, tableRows, waitForApi, watchApi, downloadAndParse, nextPage, getComputedStyle, verifyStyle, pollUntil })) || {};
      const entry = { type: 'UI', ...metaRest, ...data };
      if (!entry.pageUrl) entry.pageUrl = page.url();
      if (!Array.isArray(entry.checks)) entry.checks = [];
      if (entry.passed === undefined) {
        entry.passed = entry.status ? /通过/.test(String(entry.status)) : entry.checks.every((c) => !c || c.passed !== false);
      }
      if (!entry.status) entry.status = entry.blocked ? '阻塞' : (entry.passed ? '通过' : '失败');
      return recordCase(entry);
    } catch (e) {
      const shots = [];
      if (screenshotOnFail !== false) {
        try { shots.push(await screenshot(page, `${id}-error.png`)); } catch (err) { /* ignore */ }
      }
      return recordCase({
        type: 'UI',
        ...metaRest,
        pageUrl: metaRest.pageUrl || page.url(),
        checks: [],
        passed: false,
        status: '失败',
        screenshots: shots,
        notes: `脚本异常: ${String(e && e.message ? e.message : e)}`.slice(0, 500),
      });
    }
  }

  const mod = await import(pathToFileURL(scriptPath).href);
  const runFn = mod.default || mod.run;
  if (typeof runFn !== 'function') throw new Error('脚本必须 export default async function run(ctx)');
  const ctx = {
    page, context, browser, config, runId, date: dateStr, zbId, baseUrls, evidenceDir,
    auth: { loginAdmin, loginH5, h5Accounts },
    recordCase, runCase, check, screenshot, getText, waitForText, tableRows, waitForApi, watchApi, locator: loc,
    downloadAndParse, nextPage, getComputedStyle, verifyStyle, pollUntil,
    log: (...a) => console.log('[script]', ...a),
  };
  const returned = await runFn(ctx);
  if (Array.isArray(returned)) {
    for (const r of returned) if (r && (r.id || r.caseId)) recordCase(r);
  }
  if (!recorded.length) throw new Error('脚本未记录任何用例结果（请调用 ctx.recordCase(...)）');

  const counts = { total: recorded.length, passed: 0, failed: 0, blocked: 0, notExecuted: 0 };
  for (const r of recorded) {
    if (r.status === '阻塞' || r.blocked) counts.blocked++;
    else if (r.status === '未执行') counts.notExecuted++;
    else if (r.passed === true) counts.passed++;
    else counts.failed++;
  }
  const summary = {
    kind: 'ui-summary',
    runId,
    date: dateStr,
    executionMode: 'playwright-core',
    script: path.relative(process.cwd(), scriptPath).replace(/\\/g, '/'),
    environment: `zbId=${zbId}; ${loaded.modName}@${loaded.from}`,
    total: counts.total,
    passed: counts.passed,
    failed: counts.failed,
    blocked: counts.blocked,
    notExecuted: counts.notExecuted,
    results: recorded,
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(summary, null, 2), 'utf8');
  if (args.json) {
    console.log(JSON.stringify({ ok: true, out: outPath, runId, counts, results: recorded.map((r) => ({ id: r.id, status: r.status, passed: r.passed })) }, null, 2));
  } else {
    console.log(`[reqsop-selftest] ui-playwright-runner runId=${runId} out=${outPath}`);
    console.log(`[stats] total=${counts.total} passed=${counts.passed} failed=${counts.failed} blocked=${counts.blocked} notExecuted=${counts.notExecuted}`);
    for (const r of recorded) console.log(`  - ${r.id}: ${r.status || (r.passed ? '通过' : '失败')}`);
    console.log('[OK] ui-summary 已生成；可运行 report-backfill.mjs 回填报告');
  }
  if (args['fail-on-fail'] && (counts.failed > 0 || counts.blocked > 0)) exitCode = 1;
} catch (e) {
  console.error('[ERROR] ui-playwright-runner 执行失败: ' + (e && e.message ? e.message : e));
  exitCode = 1;
} finally {
  try { if (browser) await browser.close(); } catch (e) { /* ignore close error */ }
}
process.exit(exitCode);
