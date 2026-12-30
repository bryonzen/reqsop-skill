#!/usr/bin/env node
/**
 * reqsop-skill 安装器（仿 OpenSpec 的 CLI 安装方式，零依赖，跨平台）
 *
 * 用法：
 *   reqsop init                 安装 skills / 命令别名 / 生成环境配置（默认命令）
 *   reqsop config [dir] [--cat] 输出生效配置文件路径 + 关键路径（docRepo.localPath/workspace.root/branch.author 等）；--cat 同时输出内容
 *   reqsop uninstall            卸载 reqsop-* skills 与 /rpx 命令别名
 *
 * 可选环境变量：
 *   REQSOP_TARGET   安装目标：codebuddy / claude / workbuddy / codex / dsh（或 deepseek）/ 自定义 skills 目录绝对路径（缺省时交互选择）
 *   REQSOP_CONFIG   显式指定配置文件路径（各 skill 读取配置时优先使用，调试用）
 *
 * 安装方式（npm，GitHub 主地址 / flycat 备用地址）：
 *   npm install -g git+https://github.com/bryonzen/reqsop-skill.git
 *   npm install -g git+https://git.flycat.tech/bryonz/reqsop-skill.git
 *   reqsop init
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const readline = require('readline');
const PKG_ROOT = path.resolve(__dirname, '..');
const SKILLS_SRC = path.join(PKG_ROOT, 'skills');
const COMMANDS_SRC = path.join(PKG_ROOT, 'commands', 'rpx');
const TEMPLATE_FILE = path.join(PKG_ROOT, 'reqsop-config.template.yaml');
// 公共配置目录（与 agent 产品无关，所有产品共用；Windows 下 os.homedir() 即用户目录）
const CONFIG_DIR = path.join(os.homedir(), '.reqsop');
const COMMON_CONFIG_FILE = path.join(CONFIG_DIR, 'reqsop-config.yaml');

// ---------- 基础工具 ----------
const C = { g: (s) => `\x1b[32m${s}\x1b[0m`, y: (s) => `\x1b[33m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m` };
const log = (s) => console.log(`[reqsop-skill] ${s}`);

function copyDir(src, dest) {
  fs.cpSync(src, dest, { recursive: true });
}

function md5File(file) {
  return crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex').toUpperCase();
}

// 递归收集命令别名：commands/rpx/selftest.md → /rpx:selftest；子目录 commands/rpx/selftest/dev.md → /rpx:selftest:dev
function collectCommandNames(dir, prefix = '') {
  const names = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      names.push(...collectCommandNames(full, prefix ? `${prefix}:${entry.name}` : entry.name));
    } else if (entry.name.endsWith('.md')) {
      const name = entry.name.slice(0, -3);
      names.push(`/rpx:${prefix ? `${prefix}:${name}` : name}`);
    }
  }
  return names;
}

// 问答：交互终端用 readline 逐问；管道/非终端场景预读全部 stdin 行作为应答队列（空行或无输入时用默认值）
let lineQueue = [];
let queueLoaded = false;

function loadPipedLines() {
  if (queueLoaded) return Promise.resolve();
  queueLoaded = true;
  if (process.stdin.isTTY) return Promise.resolve();
  return new Promise((resolve) => {
    let data = '';
    const done = () => { lineQueue = data.replace(/^\uFEFF/, '').split(/\r?\n/); resolve(); };
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { data += c; });
    process.stdin.once('end', done);
    if (process.stdin.readableEnded) done();
  });
}

async function ask(question, defaultValue) {
  const label = defaultValue ? `${question}：[${defaultValue}]` : `${question}：`;
  let answer = '';
  if (process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    answer = await new Promise((res) => rl.question(`${label} `, (a) => res(a || '')));
    rl.close();
  } else {
    await loadPipedLines();
    answer = lineQueue.length ? (lineQueue.shift() || '') : '';
    console.log(`${label} ${answer}`);
  }
  answer = (answer || '').trim();
  return answer || defaultValue || '';
}

// ---------- 目标解析 ----------
function resolveTarget(explicit) {
  if (explicit) {
    const t = explicit.toLowerCase();
    if (t === 'codebuddy') return path.join(os.homedir(), '.codebuddy', 'skills');
    if (t === 'claude') return path.join(os.homedir(), '.claude', 'skills');
    if (t === 'workbuddy') return path.join(os.homedir(), '.workbuddy', 'skills');
    if (t === 'codex') return path.join(os.homedir(), '.codex', 'skills');
    if (t === 'dsh' || t === 'deepseek') return path.join(os.homedir(), '.dsh', 'skills');
    return path.resolve(explicit);
  }
  return null; // 待交互选择
}

async function chooseTarget() {
  log('请选择安装目标产品：');
  log('  1) CodeBuddy Code (~/.codebuddy/skills)');
  log('  2) Claude Code (~/.claude/skills)');
  log('  3) WorkBuddy (~/.workbuddy/skills)');
  log('  4) Codex (~/.codex/skills)');
  log('  5) DeepSeek Harness (~/.dsh/skills)');
  log('  6) 自定义目录');
  const choice = (await ask('输入序号', '1')) || '1';
  if (choice === '2') return path.join(os.homedir(), '.claude', 'skills');
  if (choice === '3') return path.join(os.homedir(), '.workbuddy', 'skills');
  if (choice === '4') return path.join(os.homedir(), '.codex', 'skills');
  if (choice === '5') return path.join(os.homedir(), '.dsh', 'skills');
  if (choice === '6') {
    const dir = await ask('输入 skills 安装目录（绝对路径）');
    if (!dir) { log(C.r('错误：目录不能为空')); process.exit(1); }
    return path.resolve(dir);
  }
  return path.join(os.homedir(), '.codebuddy', 'skills');
}

// ---------- 配置模板填充 ----------
function parseBackupDefaults(backupFile) {
  const d = { localPath: '', remote: '', baseBranch: 'main', root: '', author: '', tapd: 'true', lang: 'zh-CN', autoMemory: 'true' };
  try {
    const c = fs.readFileSync(backupFile, 'utf8').split(/\r?\n/);
    const pick = (re) => { const m = c.find((l) => re.test(l)); return m ? m.replace(re, '').trim() : undefined; };
    // 注意：模板中除顶层 lang 外的键（localPath/remote/baseBranch/root/author/enabled/autoMemory）
    // 均带 2 空格缩进，模式必须允许前导空白，否则提取静默失败并回退内置默认值
    const v = pick(/^\s*localPath:/); if (v !== undefined) d.localPath = v;
    const v2 = pick(/^\s*remote:/); if (v2 !== undefined) d.remote = v2;
    const v3 = pick(/^\s*baseBranch:/); if (v3 !== undefined) d.baseBranch = v3;
    const v4 = pick(/^\s*root:/); if (v4 !== undefined) d.root = v4;
    const v5 = pick(/^\s*author:/); if (v5 !== undefined) d.author = v5;
    const v6 = pick(/^\s*lang:/); if (v6 !== undefined) d.lang = v6;
    const v7 = pick(/^\s*autoMemory:/); if (v7 !== undefined) d.autoMemory = v7;
    if (c.some((l) => /^\s*enabled:\s*true/.test(l))) d.tapd = 'true';
  } catch { /* 忽略备份解析失败，用内置默认 */ }
  return d;
}

function renderTemplate(values) {
  const rep = (line, key, val) => {
    // 仅替换「键: 值」的值部分（含行首缩进原样保留）；值可能含 $ 等字符，用函数替换避免特殊解析
    const re = new RegExp(`^(\\s*)${key}:.*$`);
    return line.replace(re, (m, indent) => `${indent}${key}: ${val}`);
  };
  return fs.readFileSync(TEMPLATE_FILE, 'utf8').split(/\r?\n/).map((line) => {
    let l = line;
    l = rep(l, 'localPath', values.localPath);
    l = rep(l, 'remote', values.remote);
    l = rep(l, 'baseBranch', values.baseBranch);
    l = rep(l, 'root', values.root);
    l = rep(l, 'author', values.author);
    l = rep(l, 'enabled', values.tapd);
    l = rep(l, 'autoMemory', values.autoMemory);
    l = l.replace(/^lang:.*$/, () => `lang: ${values.lang}`);
    return l;
  }).join('\n');
}

async function configureConfig(configFile, backupFile) {
  // 「需求文档仓库主分支」（默认 main）、「启用 TAPD」（默认 true）与「文档语言」（默认 zh-CN）有默认值，其余项不设默认值
  const d = backupFile ? parseBackupDefaults(backupFile)
    : { localPath: '', remote: '', baseBranch: 'main', root: '', author: '', tapd: 'true', lang: 'zh-CN', autoMemory: 'true' };

  log('环境配置交互填入（主分支默认 main、启用 TAPD 默认 true、文档语言默认 zh-CN，其余项回车将留空、需填写实际值；编码规范默认不配置，可稍后编辑配置文件的 spec.common，方法见文件内注释）');
  const localPath = (await ask('需求文档仓库本地路径', d.localPath)) || d.localPath;
  const remote = (await ask('需求文档仓库远程地址', d.remote)) || d.remote;
  const baseBranch = (await ask('需求文档仓库主分支', d.baseBranch)) || d.baseBranch;
  const root = (await ask('项目工作区根目录', d.root)) || d.root;
  const author = (await ask('author（功能分支前缀与文档目录层级名）', d.author)) || d.author;
  const tapd = ((await ask('启用 TAPD（true/false）', d.tapd)) || d.tapd).toLowerCase() === 'true' ? 'true' : 'false';
  const lang = (await ask('文档语言', d.lang)) || d.lang;
  // autoMemory 静默回填（默认 true），不新增交互提问
  const autoMemory = d.autoMemory || 'true';

  const content = renderTemplate({ localPath, remote, baseBranch, root, author, tapd, lang, autoMemory });
  fs.writeFileSync(configFile, content, 'utf8');
  fs.writeFileSync(`${configFile}.hash`, md5File(TEMPLATE_FILE), 'utf8');
}

// ---------- 配置查找（供 reqsop config 子命令使用） ----------
// 从 startDir 逐级向上查找项目级配置 .reqsop/reqsop-config.yaml（越近优先级越高），查找到文件系统根为止；
// 找不到返回 null（调用方回落公共配置 ~/.reqsop/reqsop-config.yaml）
function findProjectConfig(startDir) {
  let d = path.resolve(startDir);
  const root = path.parse(d).root;
  for (;;) {
    const candidate = path.join(d, '.reqsop', 'reqsop-config.yaml');
    if (fs.existsSync(candidate)) return candidate;
    if (d === root) return null;
    d = path.dirname(d);
  }
}

function resolveConfigFile(startDir) {
  if (process.env.REQSOP_CONFIG) return path.resolve(process.env.REQSOP_CONFIG);
  return findProjectConfig(startDir) || COMMON_CONFIG_FILE;
}

// ---------- init ----------
async function cmdInit() {
  if (!fs.existsSync(SKILLS_SRC) || !fs.existsSync(TEMPLATE_FILE)) {
    log(C.r('错误：未找到 skills/ 或 reqsop-config.template.yaml，请在完整仓库/包内运行'));
    process.exit(1);
  }

  let target = resolveTarget(process.env.REQSOP_TARGET);
  if (!target) target = await chooseTarget();

  // 安装 skills（同名覆盖）
  log(`安装 skills 到 ${target}`);
  fs.mkdirSync(target, { recursive: true });
  for (const name of fs.readdirSync(SKILLS_SRC)) {
    const src = path.join(SKILLS_SRC, name);
    if (!fs.statSync(src).isDirectory()) continue;
    const dest = path.join(target, name);
    fs.rmSync(dest, { recursive: true, force: true });
    copyDir(src, dest);
    log(`  已安装：${name}`);
  }

  // 安装 /rpx:xxx 命令别名
  const commandsDir = path.join(path.dirname(target), 'commands');
  if (fs.existsSync(COMMANDS_SRC)) {
    const rpxTarget = path.join(commandsDir, 'rpx');
    log(`安装命令别名到 ${path.join(commandsDir, 'rpx')}`);
    fs.mkdirSync(commandsDir, { recursive: true });
    fs.rmSync(rpxTarget, { recursive: true, force: true });
    copyDir(COMMANDS_SRC, rpxTarget);
    const cmdList = collectCommandNames(COMMANDS_SRC).join(' ');
    log(`  已安装：${cmdList}`);
  }

  // 安装 CLI 副本到公共配置目录（skills 通过 `node ~/.reqsop/bin/reqsop.js digest|section|index` 调用，不依赖全局 npm 安装）
  try {
    const cliDestDir = path.join(CONFIG_DIR, 'bin');
    fs.mkdirSync(cliDestDir, { recursive: true });
    fs.copyFileSync(__filename, path.join(cliDestDir, 'reqsop.js'));
    log(`  CLI 已同步：${path.join(cliDestDir, 'reqsop.js')}`);
  } catch (e) {
    log(C.y(`警告：同步 CLI 副本失败（${e.message}），digest/section 需依赖全局 reqsop 命令`));
  }

  // 生成环境配置（仅模板变化时备份重置；配置与产品解耦，统一放公共目录 ~/.reqsop/）
  const configDir = CONFIG_DIR;
  const configFile = COMMON_CONFIG_FILE;
  const hashFile = `${configFile}.hash`;
  const fingerprint = md5File(TEMPLATE_FILE);
  fs.mkdirSync(configDir, { recursive: true });

  if (fs.existsSync(configFile)) {
    const stored = fs.existsSync(hashFile) ? fs.readFileSync(hashFile, 'utf8').trim() : '';
    if (stored === fingerprint) {
      log(`环境配置已存在且模板未变化：${configFile}（保留用户配置）`);
    } else if (stored === '') {
      fs.writeFileSync(hashFile, fingerprint, 'utf8');
      log(`保留现有配置：${configFile}（已建立模板基线，之后的模板更新才会触发交互与备份）`);
    } else {
      const backup = `${configFile}.bak${Date.now()}`;
      fs.renameSync(configFile, backup);
      await configureConfig(configFile, backup);
      log(`已安装新配置并完成交互填入（原配置备份：${backup}，实际值可从备份参考）`);
    }
  } else {
    await configureConfig(configFile, null);
    log(`环境配置已生成：${configFile}（[待填写] 项可随时编辑补全）`);
  }

  log(C.g('安装完成。'));
}

// ---------- config ----------
// 轻量提取 config 关键路径（仅顶层与二级键），供 `reqsop config` 一条命令直接输出，避免上下文压缩后再搜索或整份读取配置
function readConfigPaths(file) {
  const keys = [
    'docRepo.localPath', 'docRepo.remote', 'docRepo.baseBranch',
    'workspace.root', 'branch.author', 'branch.namingTemplate',
    'tapd.enabled', 'lang',
  ];
  const result = {};
  let section = '';
  const stripValue = (raw) => {
    let v = (raw || '').trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    } else {
      v = v.replace(/\s+#.*$/, '').trim();
    }
    if (!v || /^<.*>$/.test(v)) return '';
    return v;
  };
  const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const top = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (top) {
      section = top[1];
      const v = stripValue(top[2]);
      if (keys.includes(section) && v) result[section] = v;
      continue;
    }
    const sub = line.match(/^\s+([A-Za-z0-9_-]+):\s*(.*)$/);
    if (sub && section) {
      const k = `${section}.${sub[1]}`;
      const v = stripValue(sub[2]);
      if (keys.includes(k) && v) result[k] = v;
    }
  }
  return result;
}

async function cmdConfig() {
  const args = process.argv.slice(3);
  const cat = args.includes('--cat');
  const dirArg = args.find((a) => !a.startsWith('--'));
  const startDir = dirArg ? path.resolve(dirArg) : process.cwd();

  const projectConfig = findProjectConfig(startDir);
  const effective = process.env.REQSOP_CONFIG
    ? path.resolve(process.env.REQSOP_CONFIG)
    : (projectConfig || COMMON_CONFIG_FILE);

  if (projectConfig) log(`项目级配置（整体替代公共配置）：${projectConfig}`);
  log(`生效配置文件：${effective}${process.env.REQSOP_CONFIG ? '（REQSOP_CONFIG 指定）' : ''}`);
  if (cat) {
    if (!fs.existsSync(effective)) {
      log(C.r(`错误：配置文件不存在：${effective}（可运行 reqsop init 生成，或复制 reqsop-config.template.yaml）`));
      process.exit(1);
    }
    process.stdout.write(fs.readFileSync(effective, 'utf8'));
    return;
  }
  if (fs.existsSync(effective)) {
    const paths = readConfigPaths(effective);
    for (const k of ['docRepo.localPath', 'docRepo.remote', 'docRepo.baseBranch', 'workspace.root', 'branch.author', 'branch.namingTemplate', 'tapd.enabled', 'lang']) {
      if (paths[k]) console.log(`${k}: ${paths[k]}`);
    }
  } else {
    log(C.r(`错误：配置文件不存在：${effective}（可运行 reqsop init 生成，或复制 reqsop-config.template.yaml）`));
  }
}

// ---------- 文档摘要辅助（digest / section / index，供 AI 省上下文按需切片读取） ----------
function readLinesSafe(file) {
  try { return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/); } catch { return null; }
}

function parseHeadings(lines) {
  const hs = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,6})\s+(.+?)\s*$/);
    if (m) hs.push({ line: i, level: m[1].length, text: m[2].replace(/\s+#+\s*$/, '') });
  }
  return hs;
}

// 取标题包含 text 的章节正文（标题行到下一个同级或更高级标题前）；找不到返回 null
function extractSection(text, headingText) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const hs = parseHeadings(lines);
  const idx = hs.findIndex((h) => h.text.includes(headingText));
  if (idx < 0) return null;
  const h = hs[idx];
  let end = lines.length;
  for (let j = idx + 1; j < hs.length; j++) {
    if (hs[j].level <= h.level) { end = hs[j].line; break; }
  }
  return { start: h.line + 1, end, content: lines.slice(h.line, end).join('\n').replace(/\s+$/, '') };
}

function headingTree(text, maxLevel = 3, limit = 80) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const hs = parseHeadings(lines).filter((h) => h.level <= maxLevel);
  const out = hs.slice(0, limit).map((h) => `${'  '.repeat(h.level - 1)}- L${h.line + 1} ${'#'.repeat(h.level)} ${h.text}`);
  if (hs.length > limit) out.push(`  ...（其余 ${hs.length - limit} 个标题见 index 子命令）`);
  return out.join('\n');
}

function clampBlock(body, maxLines = 200) {
  const arr = body.split(/\r?\n/);
  if (arr.length <= maxLines) return body;
  return `${arr.slice(0, maxLines).join('\n')}\n...（已截断，共 ${arr.length} 行，按需用 section 子命令读取完整章节）`;
}

function getDocRepoLocalPath(startDir) {
  try {
    const cfg = resolveConfigFile(startDir);
    if (!fs.existsSync(cfg)) return null;
    const m = fs.readFileSync(cfg, 'utf8').match(/^\s*localPath:\s*["']?([^"'\r\n#]+?)["']?\s*(?:#.*)?$/m);
    return m ? m[1].trim() : null;
  } catch { return null; }
}

function searchDirsByName(root, name, depth = 0, hits = []) {
  if (depth > 4 || hits.length >= 20) return hits;
  let entries = [];
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return hits; }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    if (e.name === '.git' || e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const full = path.join(root, e.name);
    if (e.name.includes(name)) hits.push(full);
    searchDirsByName(full, name, depth + 1, hits);
  }
  return hits;
}

function locateRequirementDir(arg, startDir = process.cwd()) {
  if (!arg) return null;
  const p = path.resolve(arg);
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) return p;
  const repo = getDocRepoLocalPath(startDir);
  if (repo) {
    const rel = path.join(repo, arg);
    if (fs.existsSync(rel) && fs.statSync(rel).isDirectory()) return rel;
    const hits = searchDirsByName(repo, arg).sort();
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) return { ambiguous: hits };
  }
  return null;
}

// 解析「### R-001 ...」类似条目的状态行（表格 `| 状态 | ... |` 或 `- 状态：...`）
function collectEntryStatuses(text, prefix) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const out = [];
  let cur = null;
  for (const line of lines) {
    const hm = line.match(new RegExp(`^#{2,4}\\s+(${prefix}-\\d+)\\b(.*)$`));
    if (hm) {
      if (cur) out.push(cur);
      cur = { id: hm[1], title: hm[2].trim(), result: '' };
      continue;
    }
    if (cur) {
      if (/^#{1,2}\s/.test(line)) { out.push(cur); cur = null; continue; }
      const sm = line.match(/^\|\s*状态\s*\|\s*(.+?)\s*\|/);
      if (sm) cur.result = sm[1].replace(/<br\s*\/?>/gi, '；').replace(/\*\*/g, '').trim();
    }
  }
  if (cur) out.push(cur);
  return out;
}

function cmdDigest() {
  const args = process.argv.slice(3);
  const maxIdx = args.indexOf('--max');
  const maxUnfinished = maxIdx >= 0 ? (parseInt(args[maxIdx + 1], 10) || 60) : 60;
  const target = args.find((a, i) => !a.startsWith('--') && !(maxIdx >= 0 && i === maxIdx + 1));
  if (!target) {
    console.log('用法：reqsop digest <需求目录或需求名> [--max N]');
    process.exit(1);
  }
  const located = locateRequirementDir(target);
  if (!located) {
    console.log(C.r(`未找到需求目录：${target}（可传需求目录绝对/相对路径，或文档仓库内可唯一匹配的需求名）`));
    process.exit(1);
  }
  if (located.ambiguous) {
    console.log(C.r(`匹配到多个需求目录，请指定完整目录路径：\n${located.ambiguous.join('\n')}`));
    process.exit(1);
  }
  const dir = located;
  const out = [];
  out.push(`# 需求上下文摘要：${path.basename(dir)}`);
  out.push(`目录：${dir}`);
  out.push('');

  // 文件清单
  const known = ['state.md', 'README.md', 'design.md', 'apidoc-frontend.md', 'apidoc-backend.md', 'tasks.md', 'review.md', 'test-report.md', 'test-cases.md', 'bug.md'];
  const files = known.map((f) => path.join(dir, f)).filter((f) => fs.existsSync(f));
  out.push('## 文件体量（行/大小）');
  for (const f of files) {
    const st = fs.statSync(f);
    const lines = readLinesSafe(f) || [];
    out.push(`- ${path.basename(f)}: ${lines.length} 行 / ${(st.size / 1024).toFixed(1)}KB`);
  }
  const tasksDir = path.join(dir, 'tasks');
  if (fs.existsSync(tasksDir)) {
    for (const f of fs.readdirSync(tasksDir).filter((x) => x.endsWith('.md')).sort()) {
      const p = path.join(tasksDir, f);
      const lines = readLinesSafe(p) || [];
      out.push(`- tasks/${f}: ${lines.length} 行 / ${(fs.statSync(p).size / 1024).toFixed(1)}KB`);
    }
  }

  // state.md 交接卡
  const stateFile = path.join(dir, 'state.md');
  if (fs.existsSync(stateFile)) {
    out.push('', '## 交接卡 state.md', clampBlock(fs.readFileSync(stateFile, 'utf8').trim(), 120));
  } else {
    out.push('', '## 交接卡 state.md', '（尚未生成；按 rpx 命令收尾约定维护）');
  }

  // README
  const readmeFile = path.join(dir, 'README.md');
  if (fs.existsSync(readmeFile)) {
    const rt = fs.readFileSync(readmeFile, 'utf8');
    const intro = extractSection(rt, '需求简介');
    const release = extractSection(rt, '发版项目');
    const other = extractSection(rt, '其他配置');
    out.push('', '## README 要点');
    if (intro) out.push(clampBlock(intro.content, 30));
    if (release) out.push(clampBlock(release.content, 25));
    if (other) out.push(clampBlock(other.content, 30));
    if (!intro && !release && !other) out.push(clampBlock(rt.trim(), 40));
  }

  // design.md：章节目录 + 用户补充 + 涉及项目清单（不输出全文）
  const designFile = path.join(dir, 'design.md');
  if (fs.existsSync(designFile)) {
    const dt = fs.readFileSync(designFile, 'utf8');
    out.push('', '## design.md 章节目录（用 section 子命令切片读取）');
    out.push(headingTree(dt, 3, 70));
    const projects = extractSection(dt, '涉及项目清单');
    if (projects) {
      out.push('', '## 涉及项目清单');
      out.push(clampBlock(projects.content, 25));
    }
    const userAdd = extractSection(dt, '用户补充');
    if (userAdd) {
      const body = userAdd.content.split(/\r?\n/).filter((l) => l.trim() && !/^\s*<!--/.test(l) && !/本章节由用户手写/.test(l) && !/其中内容视为最高优先级/.test(l));
      out.push('', '## design.md 用户补充（最高优先级）');
      out.push(body.length ? clampBlock(body.join('\n'), 60) : '（无手写内容）');
    }
  }

  // tasks
  const tasksFile = path.join(dir, 'tasks.md');
  if (fs.existsSync(tasksFile)) {
    const tt = fs.readFileSync(tasksFile, 'utf8');
    out.push('', '## tasks.md 主索引（分配看板）');
    out.push(clampBlock(tt.trim(), 60));
    if (fs.existsSync(tasksDir)) {
      out.push('', '## tasks 子文件进度');
      const unfinished = [];
      for (const f of fs.readdirSync(tasksDir).filter((x) => x.endsWith('.md')).sort()) {
        const p = path.join(tasksDir, f);
        const lines = readLinesSafe(p) || [];
        const done = lines.filter((l) => /^\s*-\s*\[x\]/i.test(l)).length;
        const todo = lines.filter((l) => /^\s*-\s*\[\s\]/.test(l)).length;
        out.push(`- ${f}：已完成 ${done} / 待办 ${todo}`);
        for (const l of lines) {
          if (/^\s*-\s*\[\s\]/.test(l)) unfinished.push(`  - ${f} | ${l.trim().replace(/^-\s*\[\s\]\s*/, '')}`);
        }
      }
      if (unfinished.length) {
        out.push('', '### 未完成任务', ...unfinished.slice(0, maxUnfinished));
        if (unfinished.length > maxUnfinished) out.push(`  ...（共 ${unfinished.length} 条，其余按需读子文件）`);
      } else {
        out.push('', '### 未完成任务', '（无）');
      }
    }
  }

  // review.md：总览 + 问题状态 + 用户补充
  const reviewFile = path.join(dir, 'review.md');
  if (fs.existsSync(reviewFile)) {
    const rt = fs.readFileSync(reviewFile, 'utf8');
    out.push('', '## review.md 要点');
    const overview = extractSection(rt, '审查结论总览');
    if (overview) out.push(clampBlock(overview.content, 30));
    const sts = collectEntryStatuses(rt, 'R').map((e) => `- ${e.id} ${e.title.slice(0, 50)} → ${e.result || '（未标注状态）'}`);
    if (sts.length) out.push('', '### 问题状态', ...sts.slice(0, 40));
    const ua = extractSection(rt, '用户补充');
    if (ua) {
      const body = ua.content.split(/\r?\n/).filter((l) => l.trim() && !/^\s*<!--/.test(l) && !/用户手写区/.test(l));
      if (body.length) out.push('', '### review 用户补充', clampBlock(body.join('\n'), 30));
    }
  }

  // test-report.md：总览/统计 + 未覆盖项 + 用户补充（不输出用例明细表）
  const trFile = path.join(dir, 'test-report.md');
  if (fs.existsSync(trFile)) {
    const tt = fs.readFileSync(trFile, 'utf8');
    out.push('', '## test-report.md 要点');
    const overview = extractSection(tt, '测试概览');
    if (overview) out.push(clampBlock(overview.content, 28));
    const defects = extractSection(tt, '缺陷清单');
    if (defects) out.push('', '### 缺陷清单', clampBlock(defects.content, 20));
    const uncover = extractSection(tt, '未覆盖/待确认项');
    if (uncover) out.push('', '### 未覆盖/待确认项', clampBlock(uncover.content, 25));
    const ua = extractSection(tt, '用户补充');
    if (ua) {
      const body = ua.content.split(/\r?\n/).filter((l) => l.trim() && !/^\s*<!--/.test(l) && !/用户手写/.test(l));
      if (body.length) out.push('', '### test-report 用户补充', clampBlock(body.join('\n'), 30));
    }
  }

  // bug.md：状态条目
  const bugFile = path.join(dir, 'bug.md');
  if (fs.existsSync(bugFile)) {
    const bt = fs.readFileSync(bugFile, 'utf8');
    out.push('', '## bug.md 要点');
    const overview = extractSection(bt, '概览') || extractSection(bt, '总览');
    if (overview) out.push(clampBlock(overview.content, 20));
    const sts = collectEntryStatuses(bt, 'D').map((e) => `- ${e.id} ${e.title.slice(0, 50)} → ${e.result || '（未标注状态）'}`);
    if (sts.length) out.push('', '### Bug 状态', ...sts.slice(0, 40));
    else out.push(clampBlock(bt.trim(), 30));
    const ua = extractSection(bt, '用户补充');
    if (ua) {
      const body = ua.content.split(/\r?\n/).filter((l) => l.trim() && !/^\s*<!--/.test(l) && !/用户手写/.test(l));
      if (body.length) out.push('', '### bug 用户补充', clampBlock(body.join('\n'), 30));
    }
  }

  // apidoc：仅目录
  for (const name of ['apidoc-frontend.md', 'apidoc-backend.md']) {
    const f = path.join(dir, name);
    if (!fs.existsSync(f)) continue;
    const t = fs.readFileSync(f, 'utf8');
    out.push('', `## ${name} 章节目录`);
    out.push(headingTree(t, 4, 50));
  }

  // memory：最近 2 个文件全文，更早仅列文件名
  const memDir = path.join(dir, 'memory');
  if (fs.existsSync(memDir)) {
    const memFiles = fs.readdirSync(memDir).filter((x) => /^\d{4}-\d{2}-\d{2}-.*\.md$/.test(x)).sort().reverse();
    out.push('', '## memory/ 跨会话记忆');
    if (!memFiles.length) out.push('（无）');
    memFiles.slice(0, 2).forEach((f, i) => {
      out.push(`### 最近记忆 ${i === 0 ? '（最新）' : ''}：${f}`);
      out.push(clampBlock(fs.readFileSync(path.join(memDir, f), 'utf8').trim(), 50));
    });
    if (memFiles.length > 2) out.push(`\n更早记忆（需要时再读）：${memFiles.slice(2).join('、')}`);
  }

  process.stdout.write(`${out.join('\n')}\n`);
}

function cmdSection() {
  const args = process.argv.slice(3);
  const file = args[0];
  const heading = args[1];
  if (!file || !heading) {
    console.log('用法：reqsop section <文件> <标题关键词>');
    process.exit(1);
  }
  const fp = path.resolve(file);
  const text = readLinesSafe(fp);
  if (!text) {
    console.log(C.r(`文件不存在或不可读：${fp}`));
    process.exit(1);
  }
  const sec = extractSection(text.join('\n'), heading);
  if (!sec) {
    console.log(C.r(`未找到包含「${heading}」的标题；可用 reqsop index <文件> 查看目录`));
    process.exit(1);
  }
  console.log(`<!-- ${path.basename(fp)} L${sec.start}-L${sec.end} -->`);
  process.stdout.write(`${sec.content}\n`);
}

function cmdIndex() {
  const file = process.argv[3];
  if (!file) {
    console.log('用法：reqsop index <文件> [--level N]');
    process.exit(1);
  }
  const fp = path.resolve(file);
  const lines = readLinesSafe(fp);
  if (!lines) {
    console.log(C.r(`文件不存在或不可读：${fp}`));
    process.exit(1);
  }
  const li = process.argv.indexOf('--level');
  const level = li >= 0 ? (parseInt(process.argv[li + 1], 10) || 3) : 3;
  console.log(headingTree(lines.join('\n'), level, 200));
}

// ---------- uninstall ----------
async function cmdUninstall() {
  let target = resolveTarget(process.env.REQSOP_TARGET);
  if (!target) {
    log('请选择卸载目标产品：');
    log('  1) CodeBuddy Code (~/.codebuddy/skills)');
    log('  2) Claude Code (~/.claude/skills)');
    log('  3) WorkBuddy (~/.workbuddy/skills)');
    log('  4) Codex (~/.codex/skills)');
    log('  5) DeepSeek Harness (~/.dsh/skills)');
    log('  6) 自定义目录');
    const choice = (await ask('输入序号', '1')) || '1';
    const targets = {
      1: path.join(os.homedir(), '.codebuddy', 'skills'),
      2: path.join(os.homedir(), '.claude', 'skills'),
      3: path.join(os.homedir(), '.workbuddy', 'skills'),
      4: path.join(os.homedir(), '.codex', 'skills'),
      5: path.join(os.homedir(), '.dsh', 'skills'),
    };
    if (targets[choice]) {
      target = targets[choice];
    } else if (choice === '6') {
      const dir = await ask('输入 skills 安装目录（绝对路径）');
      if (!dir) { log(C.r('错误：目录不能为空')); process.exit(1); }
      target = path.resolve(dir);
    } else {
      target = targets[1];
    }
  }

  let removed = 0;
  if (fs.existsSync(target)) {
    for (const name of fs.readdirSync(target)) {
      if (name.startsWith('reqsop-')) {
        fs.rmSync(path.join(target, name), { recursive: true, force: true });
        log(`  已卸载：${name}`);
        removed++;
      }
    }
  }
  const rpx = path.join(path.dirname(target), 'commands', 'rpx');
  if (fs.existsSync(rpx)) {
    fs.rmSync(rpx, { recursive: true, force: true });
    log('  已卸载：/rpx 命令别名');
  }
  log(`  保留公共配置目录：${CONFIG_DIR}（所有产品共用，如需彻底清理请手动删除）`);
  log(removed > 0 ? '卸载完成。' : '未发现 reqsop-* skills。');
}

// ---------- 入口 ----------
async function main() {
  const cmd = (process.argv[2] || 'init').toLowerCase();
  if (cmd === 'uninstall') { await cmdUninstall(); return; }
  if (cmd === 'config') { await cmdConfig(); return; }
  if (cmd === 'digest') { cmdDigest(); return; }
  if (cmd === 'section') { cmdSection(); return; }
  if (cmd === 'index') { cmdIndex(); return; }
  if (cmd === 'init' || cmd === 'update') { await cmdInit(); return; }
  if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
    console.log('用法：reqsop [init|config|digest|section|index|uninstall]');
    console.log('  init                 安装 skills / /rpx 命令别名 / 生成环境配置（默认）');
    console.log('  config [dir] [--cat] 输出 dir（缺省当前目录）生效的配置文件路径；--cat 同时输出内容');
    console.log('  digest <需求目录或需求名> [--max N]  输出需求上下文精简摘要（供 rpx:recover / 各 skill 省上下文恢复）');
    console.log('  section <文件> <标题关键词>          按标题提取文档片段（避免整文件读取）');
    console.log('  index <文件> [--level N]             输出文档标题目录与行号');
    console.log('  uninstall            卸载 skills 与 /rpx 命令别名（保留公共配置 ~/.reqsop/）');
    console.log('环境变量：REQSOP_TARGET=codebuddy|claude|workbuddy|codex|dsh|<skills 目录绝对路径> 跳过交互选择；');
    console.log('          REQSOP_CONFIG=<配置文件路径> 显式指定配置（各 skill 读取时优先使用）');
    return;
  }
  log(C.r(`未知命令：${cmd}（可用：init / config / digest / section / index / uninstall / --help）`));
  process.exit(1);
}

main().catch((e) => { log(C.r(`安装失败：${e.message}`)); process.exit(1); });
