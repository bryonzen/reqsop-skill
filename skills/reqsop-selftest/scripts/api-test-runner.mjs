#!/usr/bin/env node
/**
 * reqsop-selftest 接口测试通用执行器（Node 16+，零第三方依赖）
 *
 * 用法：
 *   node scripts/api-test-runner.mjs --cases <cases.json> [options]
 *
 * 选项：
 *   --cases <file>          用例 JSON 文件（格式见 references/api-test-cases.template.json）
 *   --base-url <url>        被测接口基地址，默认 http://127.0.0.1:<selftest.localApiPort 或 8080>
 *   --config <file>         指定 reqsop-config.yaml（默认按 REQSOP_CONFIG、向上 .reqsop、~/.reqsop 查找）
 *   --evidence-dir <dir>    证据目录，默认当前目录 test/
 *   --out <file>            可选：汇总 JSON 输出路径
 *   --only <ids>            仅执行指定用例 ID（逗号分隔，如 TC-001,TC-002）
 *   --help                  显示帮助
 *
 * 用例 auth 支持：admin / h5 / none；h5 可选 account（配置中账号名或 encryptUserId）。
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
  node scripts/api-test-runner.mjs --cases cases.json [--base-url http://127.0.0.1:8080] [--evidence-dir test] [--out summary.json] [--only TC-001,TC-002] [--config reqsop-config.yaml]

用法要点:
  - 用例 JSON 格式见 references/api-test-cases.template.json
  - auth: admin / h5 / none；h5 可用 account 指定配置中的账号名或 encryptUserId
  - 自动读取 config selftest 配置，按需获取并复用 token（处理 Authorization: Bearer 与 nbf 延迟）
  - 响应/请求证据脱敏后写入 <evidence-dir>/<用例ID>-response.json，退出码 0=全部通过，1=存在失败/错误`);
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
  const failures = evaluateExpectations(caseDef, res, parsed);
  const passed = failures.length === 0;
  const evidenceName = caseDef.evidence || (String(caseDef.id || 'case') + '-response.json');
  const evidencePath = ctx.evidenceDir ? path.join(ctx.evidenceDir, evidenceName) : null;
  if (evidencePath) {
    fs.mkdirSync(path.dirname(evidencePath), { recursive: true });
    const evidence = {
      caseId: caseDef.id,
      name: caseDef.name,
      priority: caseDef.priority,
      passed,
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
  if (args.only && args.only !== true) {
    const ids = new Set(String(args.only).split(',').map((s) => s.trim()).filter(Boolean));
    cases = cases.filter((c) => ids.has(String(c.id)));
  }
  const evidenceDir = args['evidence-dir'] && args['evidence-dir'] !== true
    ? path.resolve(String(args['evidence-dir']))
    : path.resolve('test');
  const outFile = args.out && args.out !== true ? path.resolve(String(args.out)) : null;

  const ctx = { selftest, zbId, baseUrl, evidenceDir, tokens: createTokenProvider(selftest, zbId) };
  console.log(`[reqsop-selftest] config=${configPath}`);
  console.log(`[reqsop-selftest] baseUrl=${baseUrl} zbId=${zbId} cases=${cases.length} evidenceDir=${evidenceDir}`);

  const results = [];
  for (const caseDef of cases) {
    try {
      const r = await runCase(caseDef, ctx);
      results.push(r);
      if (r.passed) {
        console.log(`[PASS] ${caseDef.id || '(no-id)'} ${caseDef.name || ''} (${r.durationMs}ms)`);
      } else {
        console.log(`[FAIL] ${caseDef.id || '(no-id)'} ${caseDef.name || ''} (${r.durationMs}ms)`);
        for (const f of r.failures) {
          console.log('       - ' + JSON.stringify(f));
        }
        if (r.evidencePath) console.log('       evidence: ' + r.evidencePath);
      }
    } catch (e) {
      const failResult = { caseDef, passed: false, failures: [{ check: 'runner-error', message: redactString(e.message || String(e)) }], durationMs: 0 };
      results.push(failResult);
      console.log(`[ERROR] ${caseDef.id || '(no-id)'} ${caseDef.name || ''}: ${redactString(e.message || String(e))}`);
    }
  }
  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;
  console.log(`[SUMMARY] total=${results.length} passed=${passedCount} failed=${failedCount} evidenceDir=${evidenceDir}`);
  if (outFile) {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    const summary = {
      casesFile,
      configPath,
      baseUrl,
      zbId,
      total: results.length,
      passed: passedCount,
      failed: failedCount,
      results: results.map((r) => ({
        id: r.caseDef.id,
        name: r.caseDef.name,
        priority: r.caseDef.priority,
        passed: r.passed,
        httpStatus: r.status,
        durationMs: r.durationMs,
        failures: r.failures,
        evidence: r.evidencePath ? path.relative(path.dirname(outFile), r.evidencePath) : null,
      })),
    };
    fs.writeFileSync(outFile, JSON.stringify(summary, null, 2), 'utf8');
  }
  process.exit(failedCount ? 1 : 0);
}

main().catch((e) => {
  console.error('[reqsop-selftest] 执行异常: ' + redactString(e && e.message ? e.message : String(e)));
  process.exit(1);
});
