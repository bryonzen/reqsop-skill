#!/usr/bin/env node
/**
 * reqsop-selftest 静态校验脚本（Skill 维护用，零依赖）
 * 用法：node scripts/validate-skill.mjs [--json]
 * 检查项：
 *  1) SKILL.md frontmatter（name/description）与行数（<=500）
 *  2) Markdown 中引用的 references/ scripts/ evals/ 相对路径文件是否存在
 *  3) 所有 JSON 文件可解析；evals.json / references/templates/api-test-cases.template.json 结构基本校验
 *  4) 所有 scripts/*.mjs 通过 node --check
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const skillRoot = path.resolve(path.dirname(__filename), '..');
const errors = [];
const warnings = [];
const stats = {};

function rel(p) { return path.relative(skillRoot, p).replace(/\\/g, '/'); }

// 1. SKILL.md
const skillFile = path.join(skillRoot, 'SKILL.md');
if (!fs.existsSync(skillFile)) {
  errors.push('缺少 SKILL.md');
} else {
  const text = fs.readFileSync(skillFile, 'utf8');
  const lines = text.split(/\r?\n/);
  stats.skillLines = lines.length;
  if (!/^---\r?\n/.test(text)) errors.push('SKILL.md 缺少 frontmatter 起始 ---');
  const fmEnd = text.indexOf('\n---', 4);
  const fm = fmEnd > -1 ? text.slice(0, fmEnd) : '';
  if (!/^name:\s*\S+/m.test(fm)) errors.push('SKILL.md frontmatter 缺少 name');
  if (!/^description:\s*\S+/m.test(fm)) errors.push('SKILL.md frontmatter 缺少 description');
  if (lines.length > 500) errors.push(`SKILL.md 行数 ${lines.length} 超过 500 行，建议移到 references/`);
}

// 2. 收集 Markdown + 检查内部路径引用
function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.git') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}
const allFiles = walk(skillRoot);
const mdFiles = allFiles.filter((f) => f.endsWith('.md'));
const refs = new Set();
for (const f of mdFiles) {
  const text = fs.readFileSync(f, 'utf8');
  const re = /`((?:references|scripts|evals)\/[^`\s]+)`/g;
  let m;
  while ((m = re.exec(text))) {
    let target = m[1].replace(/[),.;，。；]+$/, '');
    if (!target || target.includes('<') || target.includes('*') || target.endsWith('/')) continue;
    if (/\.(md|json|mjs)$/.test(target) || target.split('/').length >= 2) {
      if (!refs.has(target)) {
        refs.add(target);
        if (!fs.existsSync(path.join(skillRoot, target))) {
          // 仅对具体文件扩展名报错，避免把示例目录当链接
          if (/\.(md|json|mjs)$/.test(target)) errors.push(`${rel(f)} 引用的路径不存在: ${target}`);
        }
      }
    }
  }
}
stats.checkedRefs = refs.size;

// 3. JSON 校验
const jsonFiles = allFiles.filter((f) => f.endsWith('.json'));
for (const f of jsonFiles) {
  try {
    const data = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (rel(f) === 'evals/evals.json') {
      if (!data || !Array.isArray(data.cases) || data.cases.length === 0) errors.push('evals/evals.json 缺少非空 cases');
      const ids = new Set();
      for (const c of (data.cases || [])) {
        if (!c.id) errors.push('evals.json 存在用例缺少 id');
        else if (ids.has(c.id)) errors.push(`evals.json 重复 id: ${c.id}`);
        else ids.add(c.id);
        if (!c.prompt) errors.push(`evals.json 用例 ${c.id} 缺少 prompt`);
        if (typeof c.expected_trigger !== 'boolean') errors.push(`evals.json 用例 ${c.id} expected_trigger 应为 boolean`);
        for (const k of ['must_include', 'must_not']) {
          if (c[k] !== undefined && !Array.isArray(c[k])) errors.push(`evals.json 用例 ${c.id} 的 ${k} 应为数组`);
        }
      }
      stats.evalCases = (data.cases || []).length;
    }
    if (rel(f) === 'references/templates/api-test-cases.template.json') {
      if (!Array.isArray(data.cases) || data.cases.length === 0) errors.push('references/templates/api-test-cases.template.json 缺少 cases');
      if (data.cleanup !== undefined && !Array.isArray(data.cleanup)) errors.push('references/templates/api-test-cases.template.json 的 cleanup 应为数组');
      if (data.setup !== undefined && !Array.isArray(data.setup)) errors.push('references/templates/api-test-cases.template.json 的 setup 应为数组');
    }
  } catch (e) {
    errors.push(`JSON 解析失败 ${rel(f)}: ${e.message}`);
  }
}
stats.jsonFiles = jsonFiles.length;

// 4. JS 脚本语法校验
const jsFiles = allFiles.filter((f) => f.endsWith('.mjs') || f.endsWith('.js'));
for (const f of jsFiles) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) errors.push(`JS 语法检查失败 ${rel(f)}: ${(r.stderr || '').split('\n')[0]}`);
}
stats.scriptFiles = jsFiles.length;

// 输出
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ ok: errors.length === 0, errors, warnings, stats }, null, 2));
} else {
  console.log(`[reqsop-selftest] validate skill root=${skillRoot}`);
  console.log(`[stats] ${JSON.stringify(stats)}`);
  for (const w of warnings) console.log(`[WARN] ${w}`);
  for (const e of errors) console.log(`[ERROR] ${e}`);
  console.log(errors.length ? `[FAIL] ${errors.length} errors` : '[OK] static validation passed');
}
process.exit(errors.length ? 1 : 0);
