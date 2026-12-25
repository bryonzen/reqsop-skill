#!/usr/bin/env node
/**
 * reqsop-selftest UI 脚本执行器（可选 playwright-core，一次脚本完成多条 UI 用例）
 *
 * 当环境可解析到 playwright-core / playwright（本地项目 node_modules、NODE_PATH 等）时，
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
 *           recordCase(entry), check(name, expected, actual, passed), screenshot(target, filename), log }
 *
 * 退出码：0=执行完成并写出 summary；1=参数/脚本执行错误；3=未找到 playwright-core/playwright（请降级 Playwright MCP）
 * 输出只包含状态，不打印 token/Cookie/accountId 明文。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const BOOLEAN_OPTIONS = new Set(['help', 'json', 'headed', 'fail-on-fail']);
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
  --project <dir>        解析 playwright-core 的项目目录（默认 cwd）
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

// ---------- 可选依赖 playwright-core ----------
function loadPlaywright(projectDir) {
  const candidates = Array.from(new Set([projectDir, process.cwd(), path.dirname(scriptPath)].filter(Boolean)));
  for (const dir of candidates) {
    try {
      const req = createRequire(path.join(dir, 'package.json'));
      for (const modName of ['playwright-core', 'playwright']) {
        try {
          const mod = req(modName);
          if (mod && (mod.chromium || mod.chrome)) return { mod, from: dir, modName };
        } catch (e) { /* try next */ }
      }
    } catch (e) { /* invalid dir */ }
  }
  return null;
}
const projectDir = args.project && args.project !== true ? path.resolve(String(args.project)) : process.cwd();
const loaded = loadPlaywright(projectDir);
if (!loaded) {
  console.error('[WARN] 未解析到 playwright-core/playwright（可 npm i -D playwright-core 或在 --project 指定已安装项目；也可设置 NODE_PATH）');
  console.error('提示: 降级使用 Playwright MCP 执行，并按 ui-summary.template.json 汇总 test/<runId>/ui-summary.json');
  process.exit(3);
}

function findChromeExecutable() {
  if (args['executable-path'] && args['executable-path'] !== true) return path.resolve(String(args['executable-path']));
  const envPath = process.env.CHROME_PATH || process.env.PW_CHROME_PATH || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  if (envPath && fs.existsSync(envPath)) return envPath;
  const candidates = [];
  if (process.platform === 'win32') {
    candidates.push('C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe');
    if (process.env.LOCALAPPDATA) candidates.push(path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'));
    if (process.env.LOCALAPPDATA) candidates.push(path.join(process.env.LOCALAPPDATA, 'Chromium/Application/chrome.exe'));
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium');
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  }
  return candidates.find((p) => fs.existsSync(p)) || '';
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
  const stack = [{ indent: -1, obj: root }];
  for (const raw of String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    const indent = raw.match(/^ */)[0].length;
    const line = raw.slice(indent);
    if (line.startsWith('- ')) continue;
    const m = line.match(/^([^:#][^:]*):(?:\s*(.*))?$/);
    if (!m) continue;
    const key = m[1].trim();
    const val = (m[2] || '').trim();
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    const parent = stack[stack.length - 1];
    if (val === '') { parent.obj[key] = {}; stack.push({ indent, obj: parent.obj[key] }); }
    else parent.obj[key] = parseScalar(/^["']/.test(val) ? val : val.replace(/\s+#.*$/, ''));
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
    const executablePath = findChromeExecutable();
    if (!executablePath) throw new Error('未找到本机 Chrome/Chromium，可用 --executable-path 或 CHROME_PATH 指定，或改用 --cdp');
    browser = await chromium.launch({ headless: !args.headed, executablePath });
  }
  const existingContext = browser.contexts() && browser.contexts()[0];
  const context = existingContext || await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(timeoutMs);
  page.setDefaultNavigationTimeout(timeoutMs);

  const mod = await import(pathToFileURL(scriptPath).href);
  const runFn = mod.default || mod.run;
  if (typeof runFn !== 'function') throw new Error('脚本必须 export default async function run(ctx)');
  const ctx = {
    page, context, browser, config, runId, date: dateStr, zbId, baseUrls, evidenceDir,
    recordCase, check, screenshot,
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
