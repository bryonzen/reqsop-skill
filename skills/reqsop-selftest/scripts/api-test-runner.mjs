#!/usr/bin/env node
/**
 * reqsop-selftest 接口测试通用执行器（Node 16+，零第三方依赖）
 *
 * 用法：
 *   node scripts/api-test-runner.mjs --cases <cases.json> [options]
 *
 * 选项：
 *   --cases <file>          用例 JSON 文件（格式见 references/templates/api-test-cases.template.json）
 *   --base-url <url>        被测接口基地址，默认 http://127.0.0.1:<selftest.localApiPort 或 8080>
 *   --config <file>         指定 reqsop-config.yaml（默认按 REQSOP_CONFIG、向上 .reqsop、~/.reqsop 查找）
 *   --evidence-dir <dir>    证据目录，默认当前目录 test/
 *   --out <file>            可选：汇总 JSON 输出路径
 *   --only <ids>            仅执行指定用例 ID（逗号分隔，如 TC-001,TC-002）
 *   --priority <P0,P1>      仅执行指定优先级用例（按 case.priority 过滤）
 *   --tag <smoke,...>       仅执行包含指定 tags 的用例（case.tags 数组或字符串）
 *   --run-id <id>           指定运行批次号（默认自动生成；写入证据与 summary 便于追溯）
 *   --allow-host <hosts>    额外允许的非 dev/test/pre 主机（逗号分隔，显式确认非生产）
 *   --allow-non-test-host   显式允许访问任意 http(s) 主机（危险：仅用于确认过的测试/隔离环境）
 *   --allow-write           显式允许执行用例中的 write:true 写操作用例（需先获用户确认；也可用环境变量 REQSOP_ALLOW_WRITE=1）
 *   --junit <file>          可选：输出 JUnit XML 结果文件（便于 CI 展示）
 *   --help                  显示帮助
 *
 * 用例 auth 支持：admin / h5 / none；h5 可选 account（配置中账号名或 encryptUserId）。
 * 模板变量支持：{{zbId}} / {{accountId}} / {{encryptUserId}} / {{h5PageUrl}} / {{runId}} 以及前序用例 extract 保存的变量。
 * 用例文件顶层可带 setup: [case...]（前置造数，先于主用例执行；任一 setup 失败则主用例标阻塞不执行，cleanup 仍执行）
 * 用例文件顶层可带 cleanup: [case...]：在主用例结束后无论成败都会执行（用于恢复配置/清理测试数据），失败同样退出码 1。
 * 用例可声明 "write": true；runner 在未显式 --allow-write / REQSOP_ALLOW_WRITE=1 时拒绝执行并退出码 3（setup/cleanup 中的 write:true 同样受门禁约束）。
 * 安全护栏：默认只允许访问 localhost/127.0.0.1 及含 dev/test/pre/uat/sit/staging/sandbox/qa/gray 的主机；
 * 其它主机需显式 --allow-host 或 --allow-non-test-host，否则拒绝执行。
 * 凭证只在内存/请求头中使用，不打印、不落盘；响应证据会递归脱敏后写入证据目录。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';

const SENSITIVE_KEY = /^(authorization|cookie|set-cookie|token|.*token.*|password|passwd|pwd|secret|.*secret.*|accountid|encryptuserid|usercookienew|liveticket|phone|mobile|email)$/i;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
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

function printUsage() {
  console.log(`reqsop-selftest 接口测试执行器

用法:
  node scripts/api-test-runner.mjs --cases cases.json [--base-url http://127.0.0.1:8080] [--evidence-dir test] [--out summary.json] [--junit junit.xml]
    [--only TC-001,TC-002] [--priority P0,P1] [--tag smoke] [--run-id <id>] [--config reqsop-config.yaml]
    [--allow-host host1,host2] [--allow-non-test-host] [--allow-write]

用法要点:
  - 用例 JSON 格式见 references/templates/api-test-cases.template.json；顶层可带 setup 前置造数用例数组（失败则主用例阻塞）与 cleanup 清理用例数组（无论主用例成败都会执行）
  - auth: admin / h5 / none；h5 可用 account 指定配置中的账号名或 encryptUserId
  - 模板变量支持 {{zbId}}/{{accountId}}/{{encryptUserId}}/{{h5PageUrl}}/{{runId}} 与前序用例 extract 变量
  - 用例含 write:true 写操作时，必须显式 --allow-write（或 REQSOP_ALLOW_WRITE=1），否则拒绝执行（退出码 3）
  - 自动读取 config selftest 配置，按需获取并复用 token（处理 Authorization: Bearer 与 nbf 延迟）
  - 默认只允许访问 localhost/127.0.0.1 及 dev/test/pre/uat/sit/staging/sandbox/qa/gray 主机；其它主机需显式 --allow-host 或 --allow-non-test-host
  - 每次运行生成 runId 并写入证据与 summary；响应/请求证据脱敏后写入 <evidence-dir>/<用例ID>-response.json
  - 退出码：0=全部通过（含 cleanup），1=存在失败/错误/清理失败，2=主机护栏拒绝，3=写操作未授权
  - 断言 expect 支持 httpStatus / jsonPath / schema（含 additionalProperties:false）/ bodyContains / bodyNotContains`);
}

function makeRunId() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `${stamp}-${Math.random().toString(36).slice(2, 8)}`;
}

function parseCsvList(v) {
  if (v === undefined || v === null || v === true) return [];
  return String(v).split(',').map((s) => s.trim()).filter(Boolean);
}

function isNonProdHost(host, extraHosts = []) {
  const h = String(host || '').toLowerCase();
  if (!h) return false;
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]') return true;
  if (/(^|[.-])(dev|test|pre|uat|sit|staging|sandbox|qa|gray)([.-]|$)/i.test(h)) return true;
  return extraHosts.some((item) => {
    const p = String(item).toLowerCase();
    if (!p) return false;
    if (p.startsWith('*.')) return h.endsWith(p.slice(1));
    return h === p || h.endsWith('.' + p);
  });
}

function assertSafeUrl(label, urlStr, extraHosts, allowNonTestHost) {
  let u;
  try { u = new URL(String(urlStr)); } catch (e) { throw new Error(`${label} URL 非法: ${urlStr}`); }
  if (!/^https?:$/.test(u.protocol)) throw new Error(`${label} 仅支持 http/https: ${urlStr}`);
  if (allowNonTestHost) return u;
  if (!isNonProdHost(u.hostname, extraHosts)) {
    throw new Error(`[SAFETY] 拒绝访问疑似生产/非测试主机 ${u.hostname}（${label}）。请使用 dev/test/pre/localhost 域名，或确认非生产后显式传入 --allow-host ${u.hostname}（或 --allow-non-test-host）`);
  }
  return u;
}

function classifyFailure(failures, errorMessage) {
  if (errorMessage) {
    if (/timeout|ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND|socket hang up/i.test(errorMessage)) return 'network';
    if (/token|未登录|验证失败|401|403|权限|accountId|encryptUserId/i.test(errorMessage)) return 'auth';
    return 'runner';
  }
  const text = JSON.stringify(failures || []);
  if (/"check":"httpStatus"[^}]*"actual":40[13]/.test(text)) return 'auth';
  if (/暂未登录|验证失败|没有Token|Unauthorized|没有权限|暂无权限/.test(text)) return 'auth';
  if (/"check":"schema"/.test(text) || /type mismatch|path missing|required field missing|unexpected field/i.test(text)) return 'contract';
  if (/"check":"runner-error"/.test(text)) return 'runner';
  return 'assertion';
}

function xmlEscape(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function buildJunit(runId, results, cleanupResults, setupResults = []) {
  const all = [
    ...setupResults.map((r) => ({ r, phase: 'setup' })),
    ...results.map((r) => ({ r, phase: 'main' })),
    ...cleanupResults.map((r) => ({ r, phase: 'cleanup' })),
  ];
  const failures = all.filter((x) => !x.r.passed).length;
  const totalMs = all.reduce((sum, x) => sum + (x.r.durationMs || 0), 0);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="reqsop-selftest" tests="${all.length}" failures="${failures}" time="${(totalMs / 1000).toFixed(3)}">`,
    `  <testsuite name="selftest-${xmlEscape(runId)}" tests="${all.length}" failures="${failures}" errors="0" time="${(totalMs / 1000).toFixed(3)}">`,
  ];
  for (const { r, phase } of all) {
    const id = r.caseDef.id || '(no-id)';
    const name = `${phase === 'cleanup' ? '[cleanup] ' : phase === 'setup' ? '[setup] ' : r.blocked ? '[blocked] ' : ''}${id} ${r.caseDef.name || ''}`.trim();
    const time = ((r.durationMs || 0) / 1000).toFixed(3);
    if (r.passed) {
      lines.push(`    <testcase classname="reqsop-selftest.${phase}" name="${xmlEscape(name)}" time="${time}"/>`);
    } else {
      const msg = (r.failures || []).map((f) => typeof f === 'string' ? f : JSON.stringify(f)).join('; ').slice(0, 2000);
      const type = r.failureType || 'failure';
      lines.push(`    <testcase classname="reqsop-selftest.${phase}" name="${xmlEscape(name)}" time="${time}">`);
      lines.push(`      <failure type="${xmlEscape(type)}" message="${xmlEscape(msg)}">${xmlEscape(msg)}</failure>`);
      lines.push('    </testcase>');
    }
  }
  lines.push('  </testsuite>', '</testsuites>');
  return lines.join('\n') + '\n';
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) { if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd();
  }
  return line.trimEnd();
}

function parseInlineMap(text) {
  const out = {};
  const parts = [];
  let cur = '';
  let depth = 0;
  let quote = null;
  for (const ch of text) {
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '{' || ch === '[') depth++;
    if (ch === '}' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  for (const part of parts) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim().replace(/^["']|["']$/g, '');
    out[key] = parseScalar(part.slice(idx + 1).trim());
  }
  return out;
}

function parseScalar(raw) {
  const s = raw.trim();
  if (s === '') return '';
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'");
  }
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null' || s === '~') return null;
  if (/^-?\d+$/.test(s)) return Number(s);
  if (/^-?\d+\.\d+$/.test(s)) return Number(s);
  if (s.startsWith('{') && s.endsWith('}')) return parseInlineMap(s.slice(1, -1));
  if (s.startsWith('[') && s.endsWith(']')) {
    return s.slice(1, -1).split(',').map((x) => parseScalar(x)).filter((x) => x !== '');
  }
  return s;
}

function parseMapping(lines, i, indent) {
  const obj = {};
  while (i < lines.length) {
    const rawLine = lines[i];
    const content0 = stripComment(rawLine);
    if (!content0.trim()) { i++; continue; }
    const ind = rawLine.match(/^ */)[0].length;
    if (ind < indent) break;
    if (ind > indent) { i++; continue; }
    const content = content0.slice(ind).trim();
    if (content === '---' || content.startsWith('- ')) break;
    const m = content.match(/^([^:]+):(?:\s*(.*))?$/);
    if (!m) { i++; continue; }
    const key = m[1].trim().replace(/^["']|["']$/g, '');
    const rest = (m[2] || '').trim();
    if (rest !== '') { obj[key] = parseScalar(rest); i++; continue; }
    let j = i + 1;
    while (j < lines.length && !stripComment(lines[j]).trim()) j++;
    if (j >= lines.length) { obj[key] = null; i = j; break; }
    const nextRaw = lines[j];
    const nextInd = nextRaw.match(/^ */)[0].length;
    const nextContent = stripComment(nextRaw).slice(nextInd).trim();
    if (nextInd > indent && nextContent.startsWith('- ')) {
      const r = parseList(lines, j, nextInd);
      obj[key] = r.value; i = r.next;
    } else if (nextInd > indent) {
      const r = parseMapping(lines, j, nextInd);
      obj[key] = r.value; i = r.next;
    } else {
      obj[key] = null; i++;
    }
  }
  return { value: obj, next: i };
}

function parseList(lines, i, indent) {
  const arr = [];
  while (i < lines.length) {
    const rawLine = lines[i];
    const content0 = stripComment(rawLine);
    if (!content0.trim()) { i++; continue; }
    const ind = rawLine.match(/^ */)[0].length;
    if (ind < indent) break;
    if (ind !== indent) { i++; continue; }
    const content = content0.slice(ind).trim();
    if (!content.startsWith('- ')) break;
    const rest = content.slice(2).trim();
    const m = rest.match(/^([^:]+):(?:\s*(.*))?$/);
    if (!m) { arr.push(parseScalar(rest)); i++; continue; }
    const item = {};
    const firstKey = m[1].trim();
    const firstVal = (m[2] || '').trim();
    if (firstVal !== '') { item[firstKey] = parseScalar(firstVal); i++; }
    else { item[firstKey] = null; i++; }
    let childIndent = null;
    while (i < lines.length) {
      const l2raw = lines[i];
      const l2 = stripComment(l2raw);
      if (!l2.trim()) { i++; continue; }
      const ind2 = l2raw.match(/^ */)[0].length;
      if (ind2 <= indent) break;
      if (childIndent === null) childIndent = ind2;
      if (ind2 < childIndent) break;
      const c2 = l2.slice(ind2).trim();
      const m2 = c2.match(/^([^:]+):(?:\s*(.*))?$/);
      if (!m2) { i++; continue; }
      const k2 = m2[1].trim();
      const v2 = (m2[2] || '').trim();
      if (v2 !== '') { item[k2] = parseScalar(v2); i++; continue; }
      let j = i + 1;
      while (j < lines.length && !stripComment(lines[j]).trim()) j++;
      if (j < lines.length) {
        const ni = lines[j].match(/^ */)[0].length;
        if (ni > ind2) {
          const r = stripComment(lines[j]).slice(ni).trim().startsWith('- ') ? parseList(lines, j, ni) : parseMapping(lines, j, ni);
          item[k2] = r.value; i = r.next;
        } else { item[k2] = null; i++; }
      } else { item[k2] = null; i = j; break; }
    }
    arr.push(item);
  }
  return { value: arr, next: i };
}

function parseYaml(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  let first = 0;
  while (first < lines.length && !stripComment(lines[first]).trim()) first++;
  if (first >= lines.length) return {};
  const indent = lines[first].match(/^ */)[0].length;
  return parseMapping(lines, first, indent).value;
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

function redactString(s) {
  if (typeof s !== 'string') return s;
  return s
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '***')
    .replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, '138****5678')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '***@***');
}

function redact(value, key = '') {
  if (key && SENSITIVE_KEY.test(key)) return '***';
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value)) out[k] = redact(value[k], k);
    return out;
  }
  if (typeof value === 'string') return redactString(value);
  return value;
}

function renderTemplate(value, vars) {
  if (typeof value === 'string') {
    return value.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (m, key) => (key in vars ? String(vars[key]) : m));
  }
  if (Array.isArray(value)) return value.map((v) => renderTemplate(v, vars));
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value)) out[k] = renderTemplate(value[k], vars);
    return out;
  }
  return value;
}

function httpRequest(method, urlStr, headers, body, timeoutMs = 30000) {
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
      timeout: timeoutMs,
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('请求超时:' + method + ' ' + url.pathname)));
    if (body !== undefined && body !== null) req.write(body);
    req.end();
  });
}

function tryParseJson(text) {
  if (typeof text !== 'string') return undefined;
  const t = text.trim();
  if (!t) return undefined;
  try { return JSON.parse(t); } catch (e) { return undefined; }
}

function tokenWaitMs(token) {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return 0;
    const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    const nbf = Number(payload.nbf || payload.iat || 0);
    if (!nbf) return 0;
    return Math.max(0, nbf * 1000 + 500 - Date.now());
  } catch (e) { return 0; }
}

function resolveH5EncryptUserId(selftest, account) {
  const h5 = (selftest.auth && selftest.auth.h5) || {};
  if (!account) {
    if (!h5.encryptUserId) throw new Error('config 缺少 selftest.auth.h5.encryptUserId');
    return String(h5.encryptUserId);
  }
  const accounts = Array.isArray(h5.accounts) ? h5.accounts : [];
  const byName = accounts.find((a) => a && (a.name === account));
  if (byName && byName.encryptUserId) return String(byName.encryptUserId);
  const byId = accounts.find((a) => a && a.encryptUserId === account);
  if (byId) return String(byId.encryptUserId);
  return String(account);
}

function createTokenProvider(selftest, zbId) {
  const cache = new Map();
  const auth = selftest.auth || {};
  const base = String(auth.baseUrl || 'https://liveauth-dev.vzan.com').replace(/\/+$/, '');

  async function fetchAdminToken() {
    const admin = auth.admin || {};
    const accountId = admin.accountId;
    if (!accountId || String(accountId).startsWith('<')) {
      throw new Error('config 缺少 selftest.auth.admin.accountId');
    }
    const origin = String(admin.origin || selftest.webBaseUrl || 'https://live-dev.vzan.com').replace(/\/+$/, '');
    const tokenPath = admin.tokenPath || '/api/v1/login/get_token';
    const payload = JSON.stringify({ accountId: String(accountId), liveId: Number(zbId) });
    const headers = {
      'accept': 'application/json, text/plain, */*',
      'content-type': 'application/json;charset=UTF-8',
      'origin': origin,
      'referer': origin + '/',
      'buid': String(accountId),
      'lid': String(zbId),
      'zbid': String(zbId),
      'content-length': Buffer.byteLength(payload),
    };
    const res = await httpRequest('POST', base + tokenPath, headers, payload);
    const json = tryParseJson(res.body);
    if (!json || (json.code !== 0 && json.isok !== true) || !json.dataObj || !json.dataObj.token) {
      throw new Error('获取 admin token 失败: http=' + res.status + ' code=' + (json && json.code) + ' msg=' + (json && (json.msg || json.Msg)));
    }
    return json.dataObj.token;
  }

  async function fetchH5Token(encryptUserId) {
    const h5 = auth.h5 || {};
    const origin = String(h5.origin || selftest.h5BaseUrl || 'https://wx-dev.vzan.com').replace(/\/+$/, '');
    const tokenPath = h5.tokenPath || '/api/v1/login/get_wx_token';
    const pageUrl = h5.pageUrl || (selftest.h5BaseUrl || origin) + (selftest.h5Entry || '/live/page/1275619184');
    const payload = JSON.stringify({ encryptUserId: String(encryptUserId) });
    const headers = {
      'content-type': 'application/json;charset=UTF-8',
      'origin': origin,
      'referer': origin + '/',
      'pageurl': String(pageUrl),
      'buid': String(encryptUserId),
      'zbvz-userid': String(encryptUserId),
      'x-requested-with': 'XMLHttpRequest',
      'content-length': Buffer.byteLength(payload),
    };
    const res = await httpRequest('POST', base + tokenPath, headers, payload);
    const json = tryParseJson(res.body);
    if (!json || (json.code !== 0 && json.isok !== true) || !json.dataObj || !json.dataObj.token) {
      throw new Error('获取 H5 token 失败: http=' + res.status + ' code=' + (json && json.code) + ' msg=' + (json && (json.msg || json.Msg)));
    }
    return json.dataObj.token;
  }

  async function getToken(kind, caseDef) {
    if (kind === 'admin') {
      if (!cache.has('admin')) {
        const token = await fetchAdminToken();
        const wait = tokenWaitMs(token);
        if (wait > 0) await sleep(Math.min(wait, 15000));
        cache.set('admin', token);
      }
      return cache.get('admin');
    }
    if (kind === 'h5') {
      const encryptUserId = resolveH5EncryptUserId(selftest, caseDef.account);
      const key = 'h5:' + encryptUserId;
      if (!cache.has(key)) {
        const token = await fetchH5Token(encryptUserId);
        const wait = tokenWaitMs(token);
        if (wait > 0) await sleep(Math.min(wait, 15000));
        cache.set(key, token);
      }
      return cache.get(key);
    }
    return null;
  }

  return { getToken };
}

function getPath(obj, expr) {
  const parts = String(expr).replace(/\[(\d+)\]/g, '.$1').split('.').filter((s) => s !== '');
  let cur = obj;
  for (const p of parts) {
    if (cur === null || cur === undefined) return { found: false, value: undefined };
    if (typeof cur !== 'object') return { found: false, value: undefined };
    if (!(p in cur)) return { found: false, value: undefined };
    cur = cur[p];
  }
  return { found: true, value: cur };
}

function typeMatches(value, expected) {
  if (expected === 'null') return value === null;
  if (expected === 'array') return Array.isArray(value);
  if (expected === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (expected === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (expected === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  return typeof value === expected;
}

function safeActual(pathExpr, value) {
  const last = String(pathExpr).split('.').pop().replace(/\[.*\]$/, '');
  if (SENSITIVE_KEY.test(last)) return '***';
  if (typeof value === 'string') return redactString(value).slice(0, 500);
  if (typeof value === 'object' && value !== null) return redact(value);
  return value;
}

function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b) return false;
  if (a && b && typeof a === 'object') return JSON.stringify(a) === JSON.stringify(b);
  return false;
}

function validateSchema(value, schema, pathPrefix, failures) {
  if (!schema || typeof schema !== 'object') return;
  const fail = (reason) => failures.push({
    check: 'schema',
    path: pathPrefix || '$',
    reason,
    expected: schema.type || (Array.isArray(schema.required) ? 'required:' + schema.required.join(',') : undefined),
    actual: pathPrefix ? safeActual(pathPrefix, value) : (value === undefined ? '<missing>' : '(root)'),
  });
  if (schema.type) {
    const expectedTypes = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!expectedTypes.some((t) => typeMatches(value, t))) { fail('type mismatch: expected ' + expectedTypes.join('|')); return; }
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((x) => deepEqual(value, x))) { fail('enum mismatch'); return; }
  if (Array.isArray(schema.required) && value && typeof value === 'object' && !Array.isArray(value)) {
    for (const k of schema.required) {
      if (!(k in value)) failures.push({ check: 'schema', path: pathPrefix ? pathPrefix + '.' + k : k, reason: 'required field missing', actual: '<missing>' });
    }
  }
  if (schema.additionalProperties === false && value && typeof value === 'object' && !Array.isArray(value)) {
    const allowed = Object.keys(schema.properties || {});
    for (const k of Object.keys(value)) {
      if (!allowed.includes(k)) failures.push({ check: 'schema', path: pathPrefix ? pathPrefix + '.' + k : k, reason: 'unexpected field not allowed', actual: '<extra>' });
    }
  }
  if (schema.properties && value && typeof value === 'object' && !Array.isArray(value)) {
    for (const k of Object.keys(schema.properties)) {
      if (k in value) validateSchema(value[k], schema.properties[k], pathPrefix ? pathPrefix + '.' + k : k, failures);
    }
  }
  if (schema.items && Array.isArray(value)) {
    value.forEach((item, i) => validateSchema(item, schema.items, `${pathPrefix || '$'}[${i}]`, failures));
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) fail('expected >= ' + schema.minimum);
    if (schema.maximum !== undefined && value > schema.maximum) fail('expected <= ' + schema.maximum);
  }
}

function evaluateExpectations(caseDef, res, parsed) {
  const failures = [];
  const expect = caseDef.expect || {};
  if (expect.httpStatus !== undefined) {
    const exp = Array.isArray(expect.httpStatus) ? expect.httpStatus : [expect.httpStatus];
    if (!exp.includes(res.status)) failures.push({ check: 'httpStatus', expected: expect.httpStatus, actual: res.status });
  }
  const jsonPath = Array.isArray(expect.jsonPath) ? expect.jsonPath : [];
  if (jsonPath.length && parsed === undefined) {
    failures.push({ check: 'response-json', message: '响应不是合法 JSON，无法进行 jsonPath 断言' });
  } else if (jsonPath.length) {
    for (const check of jsonPath) {
      const pathExpr = check.path;
      const found = getPath(parsed, pathExpr);
      const fail = (reason) => failures.push({
        check: 'jsonPath', path: pathExpr, reason,
        expected: Object.fromEntries(Object.entries(check).filter(([k]) => k !== 'path')),
        actual: found.found ? safeActual(pathExpr, found.value) : '<missing>',
      });
      if (check.exists !== undefined) {
        if (check.exists && !found.found) { fail('expected path exists'); continue; }
        if (check.exists === false && found.found) { fail('expected path not exists'); continue; }
      } else if (!found.found) {
        fail('path missing');
        continue;
      }
      const v = found.value;
      if (check.notNull && (v === null || v === undefined)) { fail('expected not null'); continue; }
      if ('equals' in check && !deepEqual(v, check.equals)) { fail('equals mismatch'); continue; }
      if ('notEquals' in check && deepEqual(v, check.notEquals)) { fail('notEquals mismatch'); continue; }
      if (check.type && !typeMatches(v, check.type)) { fail('type mismatch: expected ' + check.type); continue; }
      if (check.isArray !== undefined && Array.isArray(v) !== check.isArray) { fail('isArray mismatch'); continue; }
      if (check.gte !== undefined && !(typeof v === 'number' && v >= check.gte)) { fail('expected >= ' + check.gte); continue; }
      if (check.lte !== undefined && !(typeof v === 'number' && v <= check.lte)) { fail('expected <= ' + check.lte); continue; }
      if (check.gt !== undefined && !(typeof v === 'number' && v > check.gt)) { fail('expected > ' + check.gt); continue; }
      if (check.lt !== undefined && !(typeof v === 'number' && v < check.lt)) { fail('expected < ' + check.lt); continue; }
      if (Array.isArray(check.in) && !check.in.some((x) => deepEqual(v, x))) { fail('expected in ' + JSON.stringify(check.in)); continue; }
    }
  }
  const rawBody = res.body || '';
  if (expect.schema) {
    if (parsed === undefined) failures.push({ check: 'schema', path: '$', reason: '响应不是合法 JSON，无法进行 schema 校验' });
    else validateSchema(parsed, expect.schema, '', failures);
  }
  for (const s of (Array.isArray(expect.bodyContains) ? expect.bodyContains : [])) {
    if (!rawBody.includes(s)) failures.push({ check: 'bodyContains', expected: s, message: '响应文本不包含期望内容' });
  }
  for (const s of (Array.isArray(expect.bodyNotContains) ? expect.bodyNotContains : [])) {
    if (rawBody.includes(s)) failures.push({ check: 'bodyNotContains', expected: '不包含 ' + s, message: '响应文本包含禁止内容' });
  }
  return failures;
}

function isTokenVerifyFailure(res) {
  const json = tryParseJson(res.body);
  if (!json) return false;
  const msg = String(json.msg || json.Msg || '');
  if (json.code === 400 && /验证失败/.test(msg)) return true;
  if ((json.code === 1 || json.code === 401) && /暂未登录|没有Token/.test(msg)) return true;
  return false;
}

async function runCase(caseDef, ctx) {
  const started = Date.now();
  const selftest = ctx.selftest;
  const vars = {
    zbId: ctx.zbId,
    accountId: (selftest.auth && selftest.auth.admin && selftest.auth.admin.accountId) || '',
    encryptUserId: (selftest.auth && selftest.auth.h5 && selftest.auth.h5.encryptUserId) || '',
    h5PageUrl: (selftest.auth && selftest.auth.h5 && selftest.auth.h5.pageUrl) || '',
    runId: ctx.runId || '',
    ...(ctx.vars || {}),
  };
  const authKind = String(caseDef.auth || 'none').toLowerCase();
  const method = String(caseDef.method || 'GET').toUpperCase();
  const renderedPath = renderTemplate(String(caseDef.path || '/'), vars);
  const query = caseDef.query ? renderTemplate(caseDef.query, vars) : null;
  let url = ctx.baseUrl.replace(/\/+$/, '') + (renderedPath.startsWith('/') ? renderedPath : '/' + renderedPath);
  if (query && typeof query === 'object') {
    const usp = new URLSearchParams();
    for (const k of Object.keys(query)) {
      if (query[k] !== undefined && query[k] !== null) usp.append(k, String(query[k]));
    }
    const qs = usp.toString();
    if (qs) url += (url.includes('?') ? '&' : '?') + qs;
  }
  const headers = {
    'accept': 'application/json, text/plain, */*',
    ...renderTemplate(caseDef.headers || {}, vars),
  };
  let body;
  if (caseDef.body !== undefined && caseDef.body !== null && method !== 'GET' && method !== 'HEAD') {
    const renderedBody = renderTemplate(caseDef.body, vars);
    if (typeof renderedBody === 'string') {
      body = renderedBody;
    } else if (String(caseDef.bodyType || '').toLowerCase() === 'form') {
      const usp = new URLSearchParams();
      for (const k of Object.keys(renderedBody)) {
        if (renderedBody[k] !== undefined && renderedBody[k] !== null) usp.append(k, String(renderedBody[k]));
      }
      body = usp.toString();
      if (!headers['content-type'] && !headers['Content-Type']) headers['content-type'] = 'application/x-www-form-urlencoded;charset=UTF-8';
    } else {
      body = JSON.stringify(renderedBody);
      if (!headers['content-type'] && !headers['Content-Type']) headers['content-type'] = 'application/json;charset=UTF-8';
    }
    headers['content-length'] = Buffer.byteLength(body);
  }
  if (authKind !== 'none') {
    const token = await ctx.tokens.getToken(authKind, caseDef);
    headers['Authorization'] = 'Bearer ' + token;
  }

  let res;
  let retried = false;
  for (;;) {
    res = await httpRequest(method, url, headers, body);
    if (!retried && authKind !== 'none' && isTokenVerifyFailure(res)) {
      retried = true;
      await sleep(5000);
      continue;
    }
    break;
  }
  const parsed = tryParseJson(res.body);
  const extractedKeys = [];
  if (caseDef.extract && typeof caseDef.extract === 'object' && parsed !== undefined) {
    ctx.vars = ctx.vars || {};
    for (const [varName, pathExpr] of Object.entries(caseDef.extract)) {
      const got = getPath(parsed, pathExpr);
      if (got.found) { ctx.vars[varName] = got.value; extractedKeys.push(varName); }
    }
  }
  const failures = evaluateExpectations(caseDef, res, parsed);
  const passed = failures.length === 0;
  const evidenceName = caseDef.evidence || (String(caseDef.id || 'case') + '-response.json');
  const evidencePath = ctx.evidenceDir ? path.join(ctx.evidenceDir, evidenceName) : null;
  if (evidencePath) {
    fs.mkdirSync(path.dirname(evidencePath), { recursive: true });
    const evidence = {
      runId: ctx.runId,
      phase: caseDef.__phase || 'main',
      caseId: caseDef.id,
      name: caseDef.name,
      priority: caseDef.priority,
      tags: caseDef.tags,
      write: caseDef.write === true,
      passed,
      failureType: passed ? null : classifyFailure(failures, null),
      durationMs: Date.now() - started,
      request: {
        method,
        url: redactString(url),
        headers: redact(headers),
        body: body ? redact(tryParseJson(body) !== undefined ? tryParseJson(body) : body) : null,
      },
      response: {
        httpStatus: res.status,
        body: parsed !== undefined ? redact(parsed) : redactString(res.body),
      },
      assertions: failures.length ? failures : [{ check: 'all', passed: true }],
      extracted: extractedKeys.length ? extractedKeys : undefined,
    };
    fs.writeFileSync(evidencePath, JSON.stringify(evidence, null, 2), 'utf8');
  }
  return { caseDef, passed, failures, url, method, status: res.status, durationMs: Date.now() - started, evidencePath };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { printUsage(); process.exit(0); }
  if (!args.cases || args.cases === true) {
    console.error('[ERROR] 缺少 --cases <cases.json>');
    printUsage();
    process.exit(1);
  }
  const configPath = resolveConfigPath(args.config);
  if (!configPath || !fs.existsSync(configPath)) {
    console.error('[ERROR] 未找到 reqsop-config.yaml，可用 --config 指定');
    process.exit(1);
  }
  const config = parseYaml(fs.readFileSync(configPath, 'utf8'));
  const selftest = config.selftest;
  if (!selftest || typeof selftest !== 'object') {
    console.error('[ERROR] 配置文件缺少 selftest 段: ' + configPath);
    process.exit(1);
  }
  const zbId = Number(args.zbId || selftest.zbId || 792271987);
  const baseUrl = args['base-url'] && args['base-url'] !== true
    ? String(args['base-url'])
    : 'http://127.0.0.1:' + Number(selftest.localApiPort || 8080);
  const runId = args['run-id'] && args['run-id'] !== true ? String(args['run-id']) : makeRunId();
  const allowNonTestHost = args['allow-non-test-host'] === true;
  const extraAllowedHosts = parseCsvList(args['allow-host']).concat(parseCsvList(process.env.REQSOP_ALLOWED_HOSTS));
  try {
    assertSafeUrl('baseUrl', baseUrl, extraAllowedHosts, allowNonTestHost);
    if (selftest.auth && typeof selftest.auth.baseUrl === 'string' && /^https?:\/\//i.test(selftest.auth.baseUrl)) {
      assertSafeUrl('auth.baseUrl', selftest.auth.baseUrl, extraAllowedHosts, allowNonTestHost);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  const casesFile = path.resolve(String(args.cases));
  if (!fs.existsSync(casesFile)) {
    console.error('[ERROR] 用例文件不存在: ' + casesFile);
    process.exit(1);
  }
  let casesDoc;
  try { casesDoc = JSON.parse(fs.readFileSync(casesFile, 'utf8')); } catch (e) {
    console.error('[ERROR] 用例 JSON 解析失败: ' + e.message);
    process.exit(1);
  }
  let cases = Array.isArray(casesDoc) ? casesDoc : casesDoc.cases;
  if (!Array.isArray(cases) || !cases.length) {
    console.error('[ERROR] 用例文件中没有 cases');
    process.exit(1);
  }
  const setupCases = !Array.isArray(casesDoc) && Array.isArray(casesDoc.setup) ? casesDoc.setup : [];
  const cleanupCases = !Array.isArray(casesDoc) && Array.isArray(casesDoc.cleanup) ? casesDoc.cleanup : [];
  if (args.only && args.only !== true) {
    const ids = new Set(String(args.only).split(',').map((s) => s.trim()).filter(Boolean));
    cases = cases.filter((c) => ids.has(String(c.id)));
  }
  if (args.priority && args.priority !== true) {
    const ps = new Set(String(args.priority).split(',').map((s) => s.trim().toUpperCase()).filter(Boolean));
    cases = cases.filter((c) => ps.has(String(c.priority || '').toUpperCase()));
  }
  if (args.tag && args.tag !== true) {
    const want = new Set(String(args.tag).split(',').map((s) => s.trim()).filter(Boolean));
    cases = cases.filter((c) => {
      const ct = Array.isArray(c.tags) ? c.tags.map(String) : (c.tags ? String(c.tags).split(',').map((s) => s.trim()) : []);
      return ct.some((t) => want.has(t));
    });
  }
  if (!cases.length) {
    console.error('[ERROR] 过滤后没有可执行用例');
    process.exit(1);
  }
  const writeCases = [...setupCases, ...cases, ...cleanupCases].filter((c) => c && c.write === true);
  const allowWrite = args['allow-write'] === true || process.env.REQSOP_ALLOW_WRITE === '1';
  if (writeCases.length && !allowWrite) {
    console.error(`[SAFETY] 用例包含 write:true 写操作 (${writeCases.map((c) => c.id || '(no-id)').join(', ')})；请先获用户确认并显式传 --allow-write（或设置环境变量 REQSOP_ALLOW_WRITE=1）后再执行`);
    process.exit(3);
  }
  const evidenceDir = args['evidence-dir'] && args['evidence-dir'] !== true
    ? path.resolve(String(args['evidence-dir']))
    : path.resolve('test');
  const outFile = args.out && args.out !== true ? path.resolve(String(args.out)) : null;
  const junitFile = args.junit && args.junit !== true ? path.resolve(String(args.junit)) : null;

  const ctx = { selftest, zbId, baseUrl, evidenceDir, runId, vars: {}, tokens: createTokenProvider(selftest, zbId) };
  console.log(`[reqsop-selftest] runId=${runId} config=${configPath}`);
  console.log(`[reqsop-selftest] baseUrl=${baseUrl} zbId=${zbId} cases=${cases.length} setup=${setupCases.length} cleanup=${cleanupCases.length} write=${writeCases.length} evidenceDir=${evidenceDir}`);

  async function executeCases(list, phase) {
    const out = [];
    for (const c of list) {
      const caseDef = { ...c, __phase: phase };
      try {
        const r = await runCase(caseDef, ctx);
        r.failureType = r.passed ? null : classifyFailure(r.failures, null);
        out.push(r);
        const tag = phase === 'cleanup' ? (r.passed ? '[CLEANUP PASS]' : '[CLEANUP FAIL]') : (r.passed ? '[PASS]' : '[FAIL]');
        console.log(`${tag} ${c.id || '(no-id)'} ${c.name || ''} (${r.durationMs}ms)${r.failureType ? ' type=' + r.failureType : ''}`);
        if (!r.passed) {
          for (const f of r.failures) console.log('       - ' + JSON.stringify(f));
          if (r.evidencePath) console.log('       evidence: ' + r.evidencePath);
        }
      } catch (e) {
        const msg = redactString(e.message || String(e));
        const failResult = { caseDef, passed: false, failures: [{ check: 'runner-error', message: msg }], failureType: classifyFailure(null, msg), durationMs: 0 };
        out.push(failResult);
        console.log(`[${phase === 'cleanup' ? 'CLEANUP ERROR' : 'ERROR'}] ${c.id || '(no-id)'} ${c.name || ''}: ${msg}`);
      }
    }
    return out;
  }

  const setupResults = setupCases.length ? await executeCases(setupCases, 'setup') : [];
  const setupFailed = setupResults.filter((r) => !r.passed);
  let results;
  if (setupFailed.length) {
    const failedIds = setupFailed.map((r) => r.caseDef.id || '(no-id)').join(', ');
    const message = `前置造数 setup 失败（${failedIds}），主用例未执行`;
    console.log(`[SETUP FAIL] ${message}`);
    results = cases.map((c) => {
      const caseDef = { ...c, __phase: 'main' };
      const r = {
        caseDef,
        passed: false,
        blocked: true,
        failures: [{ check: 'blocked', message }],
        failureType: 'blocked',
        durationMs: 0,
        status: null,
        evidencePath: null,
      };
      console.log(`[BLOCKED] ${c.id || '(no-id)'} ${c.name || ''} - ${message}`);
      return r;
    });
  } else {
    results = await executeCases(cases, 'main');
  }
  const cleanupResults = cleanupCases.length ? await executeCases(cleanupCases, 'cleanup') : [];
  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;
  const blockedCount = results.filter((r) => r.blocked === true).length;
  const setupFailedCount = setupFailed.length;
  const cleanupFailedCount = cleanupResults.filter((r) => !r.passed).length;
  console.log(`[SUMMARY] runId=${runId} total=${results.length} passed=${passedCount} failed=${failedCount} blocked=${blockedCount} setupFailed=${setupFailedCount} cleanupFailed=${cleanupFailedCount} evidenceDir=${evidenceDir}`);
  if (outFile) {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    const summary = {
      runId,
      timestamp: new Date().toISOString(),
      casesFile,
      configPath,
      baseUrl,
      zbId,
      total: results.length,
      passed: passedCount,
      failed: failedCount,
      blocked: blockedCount,
      setup: { total: setupResults.length, failed: setupFailedCount },
      cleanup: { total: cleanupResults.length, failed: cleanupFailedCount },
      results: results.map((r) => ({
        id: r.caseDef.id,
        name: r.caseDef.name,
        priority: r.caseDef.priority,
        write: r.caseDef.write === true,
        passed: r.passed,
        blocked: r.blocked === true,
        failureType: r.failureType || null,
        httpStatus: r.status,
        durationMs: r.durationMs,
        failures: r.failures,
        evidence: r.evidencePath ? path.relative(path.dirname(outFile), r.evidencePath) : null,
      })),
      setupResults: setupResults.map((r) => ({
        id: r.caseDef.id,
        name: r.caseDef.name,
        write: r.caseDef.write === true,
        passed: r.passed,
        failureType: r.failureType || null,
        httpStatus: r.status,
        durationMs: r.durationMs,
        failures: r.failures,
        evidence: r.evidencePath ? path.relative(path.dirname(outFile), r.evidencePath) : null,
      })),
      cleanupResults: cleanupResults.map((r) => ({
        id: r.caseDef.id,
        name: r.caseDef.name,
        write: r.caseDef.write === true,
        passed: r.passed,
        failureType: r.failureType || null,
        httpStatus: r.status,
        durationMs: r.durationMs,
        failures: r.failures,
        evidence: r.evidencePath ? path.relative(path.dirname(outFile), r.evidencePath) : null,
      })),
    };
    fs.writeFileSync(outFile, JSON.stringify(summary, null, 2), 'utf8');
  }
  if (junitFile) {
    fs.mkdirSync(path.dirname(junitFile), { recursive: true });
    fs.writeFileSync(junitFile, buildJunit(runId, results, cleanupResults, setupResults), 'utf8');
    console.log(`[JUNIT] ${junitFile}`);
  }
  process.exit(failedCount + setupFailedCount + cleanupFailedCount ? 1 : 0);
}

main().catch((e) => {
  console.error('[reqsop-selftest] 执行异常: ' + redactString(e && e.message ? e.message : String(e)));
  process.exit(1);
});
