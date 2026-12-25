/**
 * reqsop-selftest playwright-core / playwright 依赖探测（零依赖）
 *
 * 目标：不仅查项目本地 node_modules，还自动发现常见全局/共享安装位置，避免
 *   「全局有 playwright-core，但 ui-playwright-runner 解析不到而降级 Playwright MCP」。
 * 找不到时（且未禁用自动安装）会用 npm 把 playwright-core 装到用户级目录
 *   ~/.reqsop/playwright（可用 REQSOP_PLAYWRIGHT_DIR 覆盖；REQSOP_PLAYWRIGHT_AUTO_INSTALL=0 禁用）。
 * 搜索顺序：--project 目录 → cwd → 脚本目录 → 自动安装目录 → NODE_PATH → 当前 node 所在目录及其
 *   node_modules / npm 全局 root（含 @playwright/cli、@playwright/mcp、agent-browser 等嵌套位置）。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

function uniqueDirs(list) {
  return Array.from(new Set(list.filter(Boolean).map((p) => path.resolve(String(p)))));
}

export function getAutoInstallDir() {
  if (process.env.REQSOP_PLAYWRIGHT_DIR) return path.resolve(String(process.env.REQSOP_PLAYWRIGHT_DIR));
  return path.join(os.homedir(), '.reqsop', 'playwright');
}

export function getPlaywrightSearchDirs({ projectDir, scriptDir } = {}) {
  const dirs = [];
  if (projectDir) dirs.push(projectDir);
  dirs.push(process.cwd());
  if (scriptDir) dirs.push(scriptDir);
  dirs.push(getAutoInstallDir());
  if (process.env.NODE_PATH) {
    for (const p of String(process.env.NODE_PATH).split(path.delimiter)) if (p) dirs.push(p);
  }
  const execDir = path.dirname(process.execPath);
  dirs.push(execDir);
  const globalRoots = [];
  const addRoot = (p) => { if (p) globalRoots.push(p); };
  addRoot(path.join(execDir, 'node_modules'));
  addRoot(path.join(execDir, '..', 'lib', 'node_modules'));
  addRoot(path.join(execDir, '..', 'node_modules'));
  if (process.env.npm_config_prefix) {
    addRoot(path.join(process.env.npm_config_prefix, 'node_modules'));
    addRoot(path.join(process.env.npm_config_prefix, 'lib', 'node_modules'));
  }
  if (process.env.APPDATA) addRoot(path.join(process.env.APPDATA, 'npm', 'node_modules'));
  addRoot('/usr/local/lib/node_modules');
  addRoot('/usr/lib/node_modules');
  addRoot('/opt/homebrew/lib/node_modules');
  for (const root of globalRoots) {
    dirs.push(root);
    // 常见嵌套依赖位置：包目录（createRequire 查 <pkg>/node_modules）及其 node_modules 目录（直接按路径加载）
    for (const pkg of ['@playwright/cli', '@playwright/mcp', '@playwright/playwright', 'agent-browser', 'playwright', 'playwright-core']) {
      dirs.push(path.join(root, pkg));
      dirs.push(path.join(root, pkg, 'node_modules'));
    }
  }
  return uniqueDirs(dirs);
}

/**
 * 尝试加载 playwright-core / playwright。
 * @returns {{ mod: any, from: string, modName: string } | null}
 */
export function loadPlaywright({ projectDir, scriptDir } = {}) {
  for (const dir of getPlaywrightSearchDirs({ projectDir, scriptDir })) {
    if (!fs.existsSync(dir)) continue;
    let req;
    try {
      req = createRequire(path.join(dir, 'package.json'));
    } catch (e) {
      continue;
    }
    for (const modName of ['playwright-core', 'playwright']) {
      try {
        const mod = req(modName);
        if (mod && (mod.chromium || mod.chrome)) return { mod, from: dir, modName };
      } catch (e) { /* try next */ }
    }
    // dir 本身是 node_modules 目录时，createRequire(dir/package.json) 不会查 <dir>/<pkg>，补一次绝对路径加载
    for (const modName of ['playwright-core', 'playwright']) {
      const direct = path.join(dir, modName);
      if (!fs.existsSync(direct)) continue;
      try {
        const mod = req(direct);
        if (mod && (mod.chromium || mod.chrome)) return { mod, from: dir, modName };
      } catch (e) { /* try next */ }
    }
  }
  return null;
}

/**
 * 把 playwright-core 安装到用户级目录（默认 ~/.reqsop/playwright）。
 * 仅安装 npm 包，不下载 Playwright 浏览器（runner 使用本机 Chrome/Chromium）。
 * @returns {{ ok: boolean, dir: string, error?: string }}
 */
export function installPlaywrightCore({ targetDir = getAutoInstallDir(), timeoutMs = 180000, log } = {}) {
  const dir = path.resolve(String(targetDir));
  try {
    fs.mkdirSync(dir, { recursive: true });
    const pkgFile = path.join(dir, 'package.json');
    if (!fs.existsSync(pkgFile)) {
      fs.writeFileSync(pkgFile, JSON.stringify({
        name: 'reqsop-playwright',
        private: true,
        description: 'reqsop-selftest 自动安装的 playwright-core（仅驱动本机 Chrome）',
      }, null, 2), 'utf8');
    }
  } catch (e) {
    return { ok: false, dir, error: `创建自动安装目录失败: ${e.message}` };
  }
  if (typeof log === 'function') {
    log(`未找到 playwright-core，正在自动安装到 ${dir}（仅安装 npm 包，不下载浏览器）...`);
  }
  const npmArgs = ['install', 'playwright-core', '--no-save', '--no-audit', '--no-fund', '--package-lock=false', '--loglevel=error', '--prefix', dir];
  const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  let result;
  try {
    if (fs.existsSync(npmCli)) {
      result = spawnSync(process.execPath, [npmCli, ...npmArgs], { cwd: dir, encoding: 'utf8', timeout: timeoutMs, windowsHide: true });
    } else {
      const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      result = spawnSync(npmCmd, npmArgs, {
        cwd: dir, encoding: 'utf8', timeout: timeoutMs, windowsHide: true, shell: process.platform === 'win32',
      });
    }
  } catch (e) {
    return { ok: false, dir, error: `执行 npm install 异常: ${e.message}` };
  }
  if (result.error) return { ok: false, dir, error: `执行 npm install 失败: ${result.error.message}` };
  if (result.status !== 0) {
    const errText = String(result.stderr || result.stdout || '').trim().split(/\r?\n/).slice(-3).join(' | ');
    return { ok: false, dir, error: `npm install 失败(exit ${result.status}): ${errText.slice(0, 300)}` };
  }
  try {
    const req = createRequire(path.join(dir, 'package.json'));
    const mod = req('playwright-core');
    if (mod && (mod.chromium || mod.chrome)) return { ok: true, dir };
  } catch (e) { /* ignore */ }
  return { ok: false, dir, error: 'npm install 完成但仍无法加载 playwright-core' };
}

/**
 * 解析 playwright-core：先查找已有安装；找不到且允许自动安装时安装到用户级目录再加载。
 * @returns {{ loaded: { mod:any, from:string, modName:string } | null, installed?: boolean, dir?: string, error?: string, skipped?: boolean }}
 */
export function ensurePlaywright({ projectDir, scriptDir, autoInstall = true, timeoutMs, log } = {}) {
  const existing = loadPlaywright({ projectDir, scriptDir });
  if (existing) return { loaded: existing, installed: false };
  const envDisabled = String(process.env.REQSOP_PLAYWRIGHT_AUTO_INSTALL ?? '').trim() === '0';
  if (!autoInstall || envDisabled) return { loaded: null, installed: false, skipped: true };
  const res = installPlaywrightCore({ targetDir: getAutoInstallDir(), timeoutMs, log });
  if (!res.ok) return { loaded: null, installed: false, dir: res.dir, error: res.error };
  const loaded = loadPlaywright({ projectDir: res.dir, scriptDir });
  if (!loaded) return { loaded: null, installed: false, dir: res.dir, error: '自动安装后仍无法加载 playwright-core' };
  return { loaded, installed: true, dir: res.dir };
}

export function findChromeExecutable(explicitPath) {  if (explicitPath && explicitPath !== true) return path.resolve(String(explicitPath));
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
