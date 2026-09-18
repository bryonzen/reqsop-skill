#!/usr/bin/env node
/**
 * reqsop-skill 安装器（仿 OpenSpec 的 CLI 安装方式，零依赖，跨平台）
 *
 * 用法：
 *   reqsop init                 安装 skills / 命令别名 / 生成环境配置（默认命令）
 *   reqsop uninstall [--purge]  卸载 reqsop-* skills 与 /rpx 命令别名（--purge 连配置目录一起删除）
 *
 * 可选环境变量：
 *   REQSOP_TARGET   安装目标：codebuddy / claude / 自定义 skills 目录绝对路径（缺省时交互选择）
 *   REQSOP_REPO_URL 安装源 git 仓库地址（reqsop init --from-git 时 clone 用）
 *
 * 安装方式（npm）：
 *   npm install -g git+https://git-vz.flycat.tech/skills/reqsop-skill.git
 *   reqsop init
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const readline = require('readline');
const { execSync } = require('child_process');

const PKG_ROOT = path.resolve(__dirname, '..');
const SKILLS_SRC = path.join(PKG_ROOT, 'skills');
const COMMANDS_SRC = path.join(PKG_ROOT, 'commands', 'rpx');
const TEMPLATE_FILE = path.join(PKG_ROOT, 'reqsop-config.template.yaml');

// ---------- 基础工具 ----------
const C = { g: (s) => `\x1b[32m${s}\x1b[0m`, y: (s) => `\x1b[33m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m` };
const log = (s) => console.log(`[reqsop-skill] ${s}`);

function copyDir(src, dest) {
  fs.cpSync(src, dest, { recursive: true });
}

function md5File(file) {
  return crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex').toUpperCase();
}

function gitUserName() {
  try {
    const v = execSync('git config --get user.name', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return v ? v.replace(/[@&|]/g, '').trim() : '';
  } catch { return ''; }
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
  const label = defaultValue ? `${question} [${defaultValue}]` : question;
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
    return path.resolve(explicit);
  }
  return null; // 待交互选择
}

async function chooseTarget() {
  log('请选择安装目标产品：');
  log('  1) CodeBuddy Code (~/.codebuddy/skills)');
  log('  2) Claude Code (~/.claude/skills)');
  log('  3) 自定义目录');
  const choice = (await ask('输入序号', '1')) || '1';
  if (choice === '2') return path.join(os.homedir(), '.claude', 'skills');
  if (choice === '3') {
    const dir = await ask('输入 skills 安装目录（绝对路径）');
    if (!dir) { log(C.r('错误：目录不能为空')); process.exit(1); }
    return path.resolve(dir);
  }
  return path.join(os.homedir(), '.codebuddy', 'skills');
}

// ---------- 配置模板填充 ----------
function parseBackupDefaults(backupFile) {
  const d = { localPath: '', remote: '', baseBranch: 'main', root: '', author: '', tapd: 'false', lang: 'zh-CN', autoMemory: 'true' };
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
  const d = backupFile ? parseBackupDefaults(backupFile)
    : { localPath: '', remote: '', baseBranch: 'main', root: '', author: '', tapd: 'false', lang: 'zh-CN', autoMemory: 'true' };
  const gu = gitUserName();
  if (gu) d.author = gu;

  log('环境配置交互填入（直接回车使用 [ ] 内默认值；编码规范默认不配置，可稍后编辑配置文件的 spec.common，方法见文件内注释）');
  const localPath = (await ask('需求文档仓库本地路径', d.localPath)) || d.localPath;
  const remote = (await ask('需求文档仓库远程地址', d.remote)) || d.remote;
  const baseBranch = (await ask('需求文档仓库主分支', d.baseBranch)) || d.baseBranch;
  const root = (await ask('项目工作区根目录', d.root)) || d.root;
  const author = (await ask('author（功能分支前缀与文档目录层级名）', d.author)) || d.author;
  const tapd = ((await ask('启用 TAPD（true/false）', d.tapd)) || d.tapd).toLowerCase() === 'true' ? 'true' : 'false';
  const lang = (await ask('文档语言', d.lang)) || d.lang;
  // autoMemory 静默回填（与 install/install.sh 的 ${d_amem:-true} 行为一致），不新增交互提问
  const autoMemory = d.autoMemory || 'true';

  const content = renderTemplate({ localPath, remote, baseBranch, root, author, tapd, lang, autoMemory });
  fs.writeFileSync(configFile, content, 'utf8');
  fs.writeFileSync(`${configFile}.hash`, md5File(TEMPLATE_FILE), 'utf8');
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
    log('  已安装：/rpx:explore /rpx:design /rpx:apply /rpx:resume /rpx:recover /rpx:commit');
  }

  // 生成环境配置（仅模板变化时备份重置）
  const configDir = path.join(path.dirname(target), 'reqsop');
  const configFile = path.join(configDir, 'reqsop-config.yaml');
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
    const oldMd = path.join(configDir, 'reqsop-config.md');
    if (fs.existsSync(oldMd)) {
      log(C.y(`检测到旧版配置 ${oldMd}：配置格式已升级为 YAML（reqsop-config.yaml），旧文件保留原处，确认迁移完成后可手动删除。`));
    }
    await configureConfig(configFile, null);
    log(`环境配置已生成：${configFile}（[待填写] 项可随时编辑补全）`);
  }

  log(C.g('安装完成。'));
}

// ---------- uninstall ----------
async function cmdUninstall() {
  const purge = process.argv.includes('--purge');
  let target = resolveTarget(process.env.REQSOP_TARGET);
  if (!target) {
    log('请选择卸载目标产品：');
    log('  1) CodeBuddy Code (~/.codebuddy/skills)');
    log('  2) Claude Code (~/.claude/skills)');
    const choice = (await ask('输入序号', '1')) || '1';
    target = choice === '2'
      ? path.join(os.homedir(), '.claude', 'skills')
      : path.join(os.homedir(), '.codebuddy', 'skills');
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
  const configDir = path.join(path.dirname(target), 'reqsop');
  if (purge && fs.existsSync(configDir)) {
    fs.rmSync(configDir, { recursive: true, force: true });
    log('  已删除配置目录（--purge）');
  } else {
    log(`  保留配置目录：${configDir}（如需彻底卸载使用 reqsop uninstall --purge）`);
  }
  log(removed > 0 ? '卸载完成。' : '未发现 reqsop-* skills。');
}

// ---------- 入口 ----------
async function main() {
  const cmd = (process.argv[2] || 'init').toLowerCase();
  if (cmd === 'uninstall') { await cmdUninstall(); return; }
  if (cmd === 'init' || cmd === 'update') { await cmdInit(); return; }
  if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
    console.log('用法：reqsop [init|uninstall] [--purge]');
    console.log('  init                 安装 skills / /rpx 命令别名 / 生成环境配置（默认）');
    console.log('  uninstall [--purge]  卸载（--purge 连配置目录一起删除）');
    console.log('环境变量 REQSOP_TARGET=codebuddy|claude|<skills 目录绝对路径> 可跳过交互选择');
    return;
  }
  log(C.r(`未知命令：${cmd}（可用：init / uninstall / --help）`));
  process.exit(1);
}

main().catch((e) => { log(C.r(`安装失败：${e.message}`)); process.exit(1); });
