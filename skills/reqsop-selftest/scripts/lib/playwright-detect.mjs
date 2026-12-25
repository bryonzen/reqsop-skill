/**
 * reqsop-selftest playwright-core / playwright 依赖探测（零依赖）
 *
 * 目标：不仅查项目本地 node_modules，还自动发现常见全局/共享安装位置，避免
 *   「全局有 playwright-core，但 ui-playwright-runner 解析不到而降级 Playwright MCP」。
 * 搜索顺序：--project 目录 → cwd → 脚本目录 → NODE_PATH → 当前 node 所在目录及其
 *   node_modules / npm 全局 root（含 @playwright/cli、@playwright/mcp、agent-browser 等嵌套位置）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

function uniqueDirs(list) {
  return Array.from(new Set(list.filter(Boolean).map((p) => path.resolve(String(p)))));
}

export function getPlaywrightSearchDirs({ projectDir, scriptDir } = {}) {
  const dirs = [];
  if (projectDir) dirs.push(projectDir);
  dirs.push(process.cwd());
  if (scriptDir) dirs.push(scriptDir);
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

export function findChromeExecutable(explicitPath) {
  if (explicitPath && explicitPath !== true) return path.resolve(String(explicitPath));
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
