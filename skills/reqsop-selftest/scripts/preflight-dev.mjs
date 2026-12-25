#!/usr/bin/env node
/**
 * reqsop-selftest dev/接口环境预检脚本（零依赖）
 *
 * 在执行用例/写 test-cases.md 之前运行，快速暴露环境阻塞：
 *  - config 是否存在、必要 selftest 配置是否齐全
 *  - 管理台 admin token（selftest.auth.admin.accountId 调 get_token）是否有效/过期
 *  - H5 token（selftest.auth.h5.encryptUserId 调 get_wx_token）是否有效
 *  - dev 页面入口（管理台/H5）HTTP 是否可达
 *  - 本地接口自测 8080 端口是否监听（--mode api|both）
 *
 * 用法：
 *   node scripts/preflight-dev.mjs [--mode dev|api|both] [--config <file>] [--zb-id <id>]
 *                                  [--admin-url <url>] [--h5-url <url>] [--skip-admin] [--skip-h5]
 *                                  [--timeout <ms>] [--json]
 *
 * 输出只包含状态/错误信息，不打印 accountId、密码、token、userCookieNew 等敏感值。
 * 退出码：0=无阻塞（可能有 WARN）；1=存在阻塞项（含参数错误）。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import { buildAdminTicket } from './lib/liveticket.mjs';
import { ensurePlaywright, findChromeExecutable } from './lib/playwright-detect.mjs';

const BOOLEAN_OPTIONS = new Set(['help', 'json', 'skip-admin', 'skip-h5', 'no-auto-install']);
const VALUE_OPTIONS = new Set(['mode', 'config', 'zb-id', 'admin-url', 'h5-url', 'timeout']);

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
  console.log(`reqsop-selftest 环境预检（preflight-dev）
用法: node scripts/preflight-dev.mjs [--mode dev|api|both] [--config <file>] [--zb-id <id>]
                                     [--admin-url <url>] [--h5-url <url>] [--skip-admin] [--skip-h5]
                                     [--no-auto-install] [--timeout <ms>] [--json]
说明:
  - 默认 --mode dev：检查 admin/H5 token 与 dev 页面可达性；--mode api 检查本地接口端口；--mode both 全部检查
  - 不打印任何凭据/token；只输出 状态 + 可操作提示
  - 退出码 0=无阻塞（可有 WARN）；1=存在阻塞项`);
}

const parsedArgs = parseArgs(process.argv.slice(2));
const args = parsedArgs.args;
if (args.help) { usage(); process.exit(0); }
if (parsedArgs.errors.length) {
  for (const e of parsedArgs.errors) console.error('[ERROR] 参数错误: ' + e);
  console.error('提示: 运行 --help 查看可用参数');
  process.exit(1);
}

function getStr(v) { return v === undefined || v === null || v === true ? '' : String(v); }
const mode = (getStr(args.mode) || 'dev').toLowerCase();
if (!['dev', 'api', 'both'].includes(mode)) {
  console.error(`[ERROR] --mode 仅支持 dev|api|both，当前: ${getStr(args.mode)}`);
  process.exit(1);
}
let timeoutMs = 8000;
if (args.timeout !== undefined) {
  const n = Number(args.timeout);
  if (!Number.isFinite(n) || n < 500 || n > 60000) {
    console.error(`[ERROR] --timeout 需为 500~60000 的毫秒数，当前: ${getStr(args.timeout)}`);
    process.exit(1);
  }
  timeoutMs = n;
}
const skipAdmin = !!args['skip-admin'];
const skipH5 = !!args['skip-h5'];
const wantDev = mode === 'dev' || mode === 'both';
const wantApi = mode === 'api' || mode === 'both';

// ---------- config 解析（简版 YAML，仅标量映射；零依赖） ----------
function parseScalar(raw) {
  let s = String(raw || '').trim();
  if ((s.startsWith('"') && s.endsWith('"') && s.length >= 2) || (s.startsWith("'") && s.endsWith("'") && s.length >= 2)) {
    return s.slice(1, -1);
  }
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
    if (line.startsWith('- ') || line === '-') continue; // 列表项不在预检使用范围内
    const m = line.match(/^([^:#][^:]*):(?:\s*(.*))?$/);
    if (!m) continue;
    const key = m[1].trim();
    const val = (m[2] || '').trim();
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent.indent >= indent) continue;
    if (val === '') {
      parent.obj[key] = {};
      stack.push({ indent, obj: parent.obj[key] });
    } else {
      // 去除行尾注释（仅未加引号的值）
      const clean = /^["']/.test(val) ? val : val.replace(/\s+#.*$/, '');
      parent.obj[key] = parseScalar(clean);
    }
  }
  return root;
}

function resolveConfigPath(explicit) {
  if (explicit && explicit !== true) return path.resolve(String(explicit));
  if (process.env.REQSOP_CONFIG) return path.resolve(process.env.REQSOP_CONFIG);
  let dir = process.cwd();
  for (;;) {
    const candidate = path.join(dir, '.reqsop', 'reqsop-config.yaml');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  const home = path.join(os.homedir(), '.reqsop', 'reqsop-config.yaml');
  return fs.existsSync(home) ? home : null;
}

function httpRequest(method, urlStr, headers = {}, body, timeout = timeoutMs) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(urlStr); } catch (e) { reject(new Error('非法 URL: ' + urlStr)); return; }
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      method,
      headers,
      timeout,
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        if (data.length < 262144) data += chunk;
      });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error(`请求超时(${timeout}ms)`)));
    if (body !== undefined && body !== null) req.write(body);
    req.end();
  });
}

function postJson(url, headers, obj) {
  const body = JSON.stringify(obj);
  const h = { 'content-type': 'application/json;charset=UTF-8', accept: 'application/json, text/plain, */*', ...headers };
  return httpRequest('POST', url, h, body).then((r) => {
    let json = null;
    try { json = JSON.parse(r.body); } catch (e) { /* ignore */ }
    return { status: r.status, json };
  });
}

function joinUrl(base, suffix) {
  if (!base) return '';
  if (!suffix) return base;
  if (/^https?:\/\//i.test(suffix)) return suffix;
  return String(base).replace(/\/+$/, '') + '/' + String(suffix).replace(/^\/+/, '');
}

const checks = [];
function addCheck(id, status, detail, hint) {
  checks.push({ id, status, detail, ...(hint ? { hint } : {}) });
}

const configPath = resolveConfigPath(args.config);
let config = null;
if (!configPath || !fs.existsSync(configPath)) {
  addCheck('config', 'blocked', '未找到 reqsop-config.yaml', '复制技能仓库 reqsop-config.template.yaml 为 ~/.reqsop/reqsop-config.yaml，或用 --config 指定；禁止用 Glob/Grep 递归找配置');
} else {
  try {
    config = parseLiteYaml(fs.readFileSync(configPath, 'utf8'));
    addCheck('config', 'ok', `已读取配置: ${configPath}`);
  } catch (e) {
    addCheck('config', 'blocked', `配置文件解析失败: ${e.message}`, '检查 YAML 格式或重新复制模板');
  }
}

const selftest = (config && config.selftest && typeof config.selftest === 'object') ? config.selftest : {};
const auth = (selftest.auth && typeof selftest.auth === 'object') ? selftest.auth : {};
const adminCfg = (auth.admin && typeof auth.admin === 'object') ? auth.admin : {};
const h5Cfg = (auth.h5 && typeof auth.h5 === 'object') ? auth.h5 : {};
const zbId = getStr(args['zb-id']) || getStr(selftest.zbId) || '792271987';

if (config) {
  if (!getStr(selftest.zbId) && !getStr(args['zb-id'])) {
    addCheck('zbId', 'warn', 'selftest.zbId 未配置，使用默认 792271987', '如需测试其他直播间，在 config 配置 selftest.zbId 或传 --zb-id');
  } else {
    addCheck('zbId', 'ok', `测试直播间 zbId=${zbId}`);
  }
  if (getStr(selftest.browserTool) === 'none') {
    addCheck('browserTool', 'warn', 'selftest.browserTool=none', '如用 dev 浏览器自测，请改为 playwright-mcp（默认）或其他可用工具');
  }
}

function checkPlaywrightRunner() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const ensured = ensurePlaywright({
    projectDir: process.cwd(),
    scriptDir: here,
    autoInstall: !args['no-auto-install'],
    log: (msg) => console.error('[reqsop-selftest] ' + msg),
  });
  const loaded = ensured.loaded;
  if (!loaded) {
    const reason = ensured.error ? `（自动安装失败: ${ensured.error}）` : (ensured.skipped ? '（已禁用自动安装）' : '');
    addCheck('playwrightRunner', 'warn', `未解析到 playwright-core/playwright${reason}，UI 自测将降级 Playwright MCP（工具往返多、耗时长）`,
      '可手动 `npm i -g playwright-core` 或设置 NODE_PATH/--project；默认会自动安装到 ~/.reqsop/playwright（需可访问 npm registry，可用 REQSOP_PLAYWRIGHT_DIR 指定目录）');
    return;
  }
  const installedNote = ensured.installed ? `；本次已自动安装到 ${ensured.dir}` : '';
  const chrome = findChromeExecutable();
  if (!chrome) {
    addCheck('playwrightRunner', 'warn', `ui-playwright-runner 可用（${loaded.modName}${installedNote}），但未找到本机 Chrome/Chromium`,
      '用 --executable-path / CHROME_PATH 指定浏览器，或用 --cdp 连接已启动的调试 Chrome');
  } else {
    addCheck('playwrightRunner', 'ok', `ui-playwright-runner 可用：${loaded.modName}（${loaded.from}）${installedNote}；本机 Chrome 已找到（UI 自测优先单脚本执行）`);
  }
}

async function checkAdminToken() {
  if (skipAdmin) { addCheck('adminToken', 'skip', '已按 --skip-admin 跳过'); return; }
  if (!config) { addCheck('adminToken', 'blocked', '无配置，无法检查 admin token'); return; }
  const tokenPath = getStr(adminCfg.tokenPath) || '/api/v1/login/get_token';
  const base = getStr(auth.baseUrl);
  const accountId = getStr(adminCfg.accountId);
  if (!base || !accountId) {
    addCheck('adminToken', 'blocked', 'selftest.auth.baseUrl 或 selftest.auth.admin.accountId 未配置',
      '填写本地 config selftest.auth.admin.accountId（推荐原始 accountId + securityLiveTicket）后重试');
    return;
  }
  let ticket;
  try {
    ticket = buildAdminTicket(adminCfg);
  } catch (e) {
    addCheck('adminToken', 'blocked', `生成 admin liveticket 失败: ${e.message}`,
      '检查 selftest.auth.admin.accountId（原始 accountId）与 securityLiveTicket（AES 密钥）是否正确');
    return;
  }
  const credential = String(ticket.liveticket || '').trim();
  if (!credential) {
    addCheck('adminToken', 'blocked', '无法生成 admin liveticket（accountId 为空或为占位符）',
      '在本地 config 配置 selftest.auth.admin.accountId 与 securityLiveTicket');
    return;
  }
  if (!ticket.dynamic) {
    addCheck('adminTicketMode', 'warn', 'admin 使用静态 accountId（liveticket 快照），userlive dev 有效期 48h，过期会返回「凭证已过期」',
      '推荐改为 selftest.auth.admin.accountId=原始 accountId（UUID，与 UserCookieNew 同值）+ securityLiveTicket=dev AES 密钥，由 skill 动态生成 liveticket');
  }
  const origin = getStr(adminCfg.origin) || getStr(selftest.webBaseUrl) || '';
  const headers = {
    accept: 'application/json, text/plain, */*',
    'content-type': 'application/json;charset=UTF-8',
    buid: credential,
    lid: zbId,
    zbid: zbId,
  };
  if (origin) { headers.origin = origin; headers.referer = origin.replace(/\/+$/, '') + '/'; }
  try {
    const r = await postJson(joinUrl(base, tokenPath), headers, { accountId: credential, liveId: Number(zbId) });
    const j = r.json || {};
    const token = j.dataObj && typeof j.dataObj === 'object' ? j.dataObj.token : '';
    if (r.status >= 200 && r.status < 300 && j.isok === true && Number(j.code) === 0 && token) {
      addCheck('adminToken', 'ok', `admin get_token 成功（${ticket.dynamic ? '已用 securityLiveTicket 动态生成 liveticket' : '静态 liveticket'}；token 已脱敏不输出）`);
    } else {
      const msg = String(j.msg || j.Msg || `HTTP ${r.status}`).slice(0, 80);
      addCheck('adminToken', 'blocked', `admin get_token 不可用: ${msg}`,
        ticket.dynamic
          ? '请确认 selftest.auth.admin.accountId（原始 accountId，与 UserCookieNew 同值）与 securityLiveTicket（dev 密钥）是否正确/属于当前环境；确认后重试或改用人工登录'
          : '若为「凭证/凭证已过期」：旧版静态 liveticket 快照已过期；推荐配置 securityLiveTicket + 原始 accountId 动态生成，或重新复制当前登录态 liveticket/Cookie；不要反复重试旧值');
    }
  } catch (e) {
    addCheck('adminToken', 'blocked', `admin get_token 请求失败: ${e.message}`,
      '检查网络/环境地址或稍后重试；持续失败请向用户确认环境与账号');
  }
}

async function checkH5Token() {
  if (skipH5) { addCheck('h5Token', 'skip', '已按 --skip-h5 跳过'); return; }
  if (!config) { addCheck('h5Token', 'blocked', '无配置，无法检查 H5 token'); return; }
  const tokenPath = getStr(h5Cfg.tokenPath) || '/api/v1/login/get_wx_token';
  const base = getStr(auth.baseUrl);
  const encryptUserId = getStr(h5Cfg.encryptUserId);
  if (!base || !encryptUserId) {
    addCheck('h5Token', 'blocked', 'selftest.auth.baseUrl 或 selftest.auth.h5.encryptUserId 未配置',
      '在本地 config 填写 H5 测试账号 encryptUserId；无可用测试账号时向用户确认');
    return;
  }
  const origin = getStr(h5Cfg.origin) || getStr(selftest.h5BaseUrl) || '';
  const pageUrl = getStr(h5Cfg.pageUrl) || getStr(selftest.h5BaseUrl) || '';
  const headers = {
    'content-type': 'application/json;charset=UTF-8',
    buid: encryptUserId,
    'zbvz-userid': encryptUserId,
    'x-requested-with': 'XMLHttpRequest',
  };
  if (origin) { headers.origin = origin; headers.referer = origin.replace(/\/+$/, '') + '/'; }
  if (pageUrl) headers.pageurl = pageUrl;
  try {
    const r = await postJson(joinUrl(base, tokenPath), headers, { encryptUserId });
    const j = r.json || {};
    const token = j.dataObj && typeof j.dataObj === 'object' ? j.dataObj.token : '';
    if (r.status >= 200 && r.status < 300 && j.isok === true && Number(j.code) === 0 && token) {
      addCheck('h5Token', 'ok', 'H5 get_wx_token 成功（token 已脱敏不输出）');
    } else {
      const msg = String(j.msg || j.Msg || `HTTP ${r.status}`).slice(0, 80);
      addCheck('h5Token', 'blocked', `H5 get_wx_token 不可用: ${msg}`,
        '向用户确认 H5 测试账号 encryptUserId（config selftest.auth.h5.accounts）或稍后重试');
    }
  } catch (e) {
    addCheck('h5Token', 'blocked', `H5 get_wx_token 请求失败: ${e.message}`,
      '检查网络/环境地址或稍后重试；持续失败请向用户确认环境与账号');
  }
}

async function checkPage(id, label, url) {
  if (!url) {
    addCheck(id, 'warn', `${label} 入口 URL 未配置`, '可在 config 配置 selftest.webBaseUrl/adminEntry 或 h5BaseUrl/h5Entry，或用参数指定页面 URL');
    return;
  }
  try {
    const r = await httpRequest('GET', url, { accept: 'text/html,application/xhtml+xml' });
    if (r.status >= 200 && r.status < 400) addCheck(id, 'ok', `${label} 可达 (HTTP ${r.status}): ${url}`);
    else addCheck(id, 'warn', `${label} 返回 HTTP ${r.status}: ${url}`, '入口可能不完整或未部署；可用 --admin-url/--h5-url 指定具体页面，或向用户确认部署状态');
  } catch (e) {
    addCheck(id, 'blocked', `${label} 不可达: ${url}（${e.message}）`, '确认 dev 环境域名/网络与页面部署状态；或向用户确认入口');
  }
}

async function checkLocalApi() {
  if (!wantApi) return;
  const port = Number(getStr(selftest.localApiPort) || 8080);
  if (!Number.isInteger(port) || port <= 0) {
    addCheck('localApi', 'blocked', `selftest.localApiPort 非法: ${getStr(selftest.localApiPort)}`, '本地接口自测端口固定 8080');
    return;
  }
  const url = `http://127.0.0.1:${port}/`;
  try {
    const r = await httpRequest('GET', url, {}, undefined, 3000);
    addCheck('localApi', 'ok', `本地端口 ${port} 已有响应 (HTTP ${r.status})`);
  } catch (e) {
    const refused = /ECONNREFUSED|connect/i.test(e.message || '');
    addCheck('localApi', 'blocked', `本地端口 ${port} 不可用: ${e.message}`,
      refused ? '本地接口未启动：按技能说明启动对应 @SpringBootApplication（Windows 加 -Dfile.encoding=UTF-8）或请用户自行启动' : '检查 8080 端口占用/防火墙');
  }
}

if (wantDev) {
  checkPlaywrightRunner();
  await checkAdminToken();
  await checkH5Token();
  if (!skipAdmin) {
    const adminUrl = getStr(args['admin-url']) || joinUrl(getStr(selftest.webBaseUrl), getStr(selftest.adminEntry));
    await checkPage('adminPage', '管理台页面', adminUrl);
  } else addCheck('adminPage', 'skip', '已按 --skip-admin 跳过');
  if (!skipH5) {
    const h5Url = getStr(args['h5-url']) || getStr(selftest.h5Entry) || getStr(selftest.h5BaseUrl);
    await checkPage('h5Page', 'H5 页面', h5Url);
  } else addCheck('h5Page', 'skip', '已按 --skip-h5 跳过');
}
await checkLocalApi();

const blockers = checks.filter((c) => c.status === 'blocked');
const warnings = checks.filter((c) => c.status === 'warn');
const result = {
  ok: blockers.length === 0,
  mode,
  zbId,
  configPath: configPath || null,
  blockers: blockers.length,
  warnings: warnings.length,
  checks,
};

if (args.json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`[reqsop-selftest] preflight mode=${mode} zbId=${zbId} config=${configPath || '(未找到)'}`);
  for (const c of checks) {
    const tag = c.status === 'ok' ? 'OK' : c.status === 'warn' ? 'WARN' : c.status === 'blocked' ? 'BLOCKED' : 'SKIP';
    console.log(`[${tag}] ${c.id}: ${c.detail}`);
    if (c.hint && (c.status === 'blocked' || c.status === 'warn')) console.log(`        提示: ${c.hint}`);
  }
  console.log(blockers.length
    ? `[FAIL] 存在 ${blockers.length} 个阻塞项、${warnings.length} 个警告：请先按提示处理（登录失效/账号缺失可 AskUserQuestion 请用户处理）`
    : `[OK] 预检通过（warnings=${warnings.length}）`);
}
process.exit(blockers.length ? 1 : 0);
