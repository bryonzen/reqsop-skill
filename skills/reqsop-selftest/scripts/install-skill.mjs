#!/usr/bin/env node
/**
 * reqsop-selftest 安装/同步脚本（零依赖）
 * 把当前技能目录同步到本机 IDE skills 目录（默认 ~/.codebuddy/skills/reqsop-selftest），
 * 或仅校验安装副本与仓库是否一致（--check）。
 *
 * 用法：
 *   node scripts/install-skill.mjs [--target <dir>] [--check] [--dry-run] [--json]
 *
 * 选项：
 *   --target <dir>   目标技能目录（默认 ~/.codebuddy/skills/reqsop-selftest）
 *   --check          只比对不写入：有缺失/多余/内容不一致时退出码 1，一致退出码 0
 *   --dry-run        预览将复制/删除的文件，不实际写入
 *   --json           输出 JSON 结果
 *   --help           显示帮助
 *
 * 说明：同步前先运行 scripts/validate-skill.mjs 静态校验（失败则中止安装）；
 *       同步会删除目标目录中仓库已不存在的旧文件（仅限目标技能目录内部）。
 * 参数名支持 kebab-case 与 camelCase；未知参数/缺少取值直接报错退出码 1。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const skillRoot = path.resolve(path.dirname(__filename), '..');

const BOOLEAN_OPTIONS = new Set(['help', 'check', 'dry-run', 'json']);
const VALUE_OPTIONS = new Set(['target']);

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
    if (eq > -1) { out[key] = a.slice(eq + 1); continue; }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('-')) { out[key] = next; i++; } else { errors.push(`参数 --${rawKey} 缺少取值`); }
  }
  return { args: out, errors };
}

function usage() {
  console.log(`reqsop-selftest 安装/同步脚本

用法:
  node scripts/install-skill.mjs [--target <dir>] [--check] [--dry-run] [--json]

说明:
  - 默认目标：~/.codebuddy/skills/reqsop-selftest（可用 --target 指定）
  - 同步前先运行 validate-skill.mjs 静态校验，失败则中止
  - --check 仅比对缺失/多余/内容不一致文件，不一致退出码 1
  - --dry-run 仅预览，不写入/不删除`);
}

const parsedArgs = parseArgs(process.argv.slice(2));
const args = parsedArgs.args;
if (args.help) { usage(); process.exit(0); }
if (parsedArgs.errors.length) {
  for (const e of parsedArgs.errors) console.error('[ERROR] 参数错误: ' + e);
  console.error('提示: 运行 --help 查看可用参数');
  process.exit(1);
}

const defaultTarget = path.join(os.homedir(), '.codebuddy', 'skills', 'reqsop-selftest');
const targetRoot = path.resolve(args.target && args.target !== true ? String(args.target) : defaultTarget);
if (targetRoot === skillRoot) {
  console.error('[ERROR] --target 不能指向源技能目录本身: ' + targetRoot);
  process.exit(1);
}
if (fs.existsSync(targetRoot) && !fs.statSync(targetRoot).isDirectory()) {
  console.error('[ERROR] --target 不是目录: ' + targetRoot);
  process.exit(1);
}

function collectFiles(root) {
  const out = [];
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === '.DS_Store') continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile()) out.push(path.relative(root, full).replace(/\\/g, '/'));
    }
  }
  if (fs.existsSync(root)) walk(root);
  return out.sort();
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function buildManifest(root) {
  const map = new Map();
  for (const rel of collectFiles(root)) map.set(rel, sha256(path.join(root, rel)));
  return map;
}

if (!args.check && !args['dry-run']) {
  const v = spawnSync(process.execPath, [path.join(skillRoot, 'scripts', 'validate-skill.mjs')], { encoding: 'utf8' });
  if (v.status !== 0) {
    console.error('[ERROR] 静态校验未通过，中止同步:');
    console.error((v.stdout || '') + (v.stderr || ''));
    process.exit(1);
  }
}

const sourceManifest = buildManifest(skillRoot);
const targetManifest = fs.existsSync(targetRoot) ? buildManifest(targetRoot) : new Map();
const toCopy = [];
const toDelete = [];
for (const [rel, hash] of sourceManifest.entries()) {
  if (!targetManifest.has(rel) || targetManifest.get(rel) !== hash) toCopy.push(rel);
}
for (const rel of targetManifest.keys()) {
  if (!sourceManifest.has(rel)) toDelete.push(rel);
}

const upToDate = toCopy.length === 0 && toDelete.length === 0;
const result = {
  ok: upToDate,
  mode: args.check ? 'check' : (args['dry-run'] ? 'dry-run' : 'install'),
  source: skillRoot,
  target: targetRoot,
  sourceFiles: sourceManifest.size,
  targetFiles: targetManifest.size,
  toCopy,
  toDelete,
  copied: 0,
  deleted: 0,
};

if (!args.check && !args['dry-run']) {
  fs.mkdirSync(targetRoot, { recursive: true });
  for (const rel of toCopy) {
    const src = path.join(skillRoot, rel);
    const dst = path.join(targetRoot, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    result.copied++;
  }
  for (const rel of toDelete) {
    const dst = path.join(targetRoot, rel);
    if (fs.existsSync(dst)) fs.rmSync(dst, { force: true });
    result.deleted++;
  }
  // 清理删除文件后留下的空目录（仅目标目录内部）
  function pruneEmpty(dir) {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.isDirectory()) pruneEmpty(path.join(dir, ent.name));
    }
    if (dir !== targetRoot && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
  }
  pruneEmpty(targetRoot);
  result.ok = true;
}

if (args.json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`[reqsop-selftest] install-skill mode=${result.mode} source=${skillRoot}`);
  console.log(`[reqsop-selftest] target=${targetRoot} sourceFiles=${sourceManifest.size} targetFiles=${targetManifest.size}`);
  for (const rel of toDelete) console.log(`  - ${args['dry-run'] || args.check ? '多余' : '删除'}: ${rel}`);
  for (const rel of toCopy) console.log(`  - ${args['dry-run'] || args.check ? '待同步' : '已同步'}: ${rel}`);
  if (args.check) {
    console.log(upToDate ? '[OK] 安装副本与仓库一致' : `[DIFF] 安装副本与仓库不一致（待同步 ${toCopy.length}，多余 ${toDelete.length}）`);
  } else if (args['dry-run']) {
    console.log(upToDate ? '[OK] 已是最新，无需同步' : `[DRY-RUN] 将同步 ${toCopy.length} 个文件，删除 ${toDelete.length} 个多余文件`);
  } else {
    console.log(`[OK] 同步完成：复制 ${result.copied} 个文件，删除 ${result.deleted} 个多余文件`);
  }
}
process.exit(args.check && !upToDate ? 1 : 0);
