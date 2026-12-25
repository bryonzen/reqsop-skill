# UI 脚本执行器用例模板（配合 scripts/ui-playwright-runner.mjs）

> 复制为 `<需求目录>/test/ui/<spec>.mjs`（或项目临时路径）后修改；一次脚本覆盖多条 TC，减少 MCP 往返。
> 运行：
> `node scripts/ui-playwright-runner.mjs --script <需求目录>/test/ui/<spec>.mjs --out <需求目录>/test/<runId>/ui-summary.json --evidence-dir <需求目录>/test/<runId> --evidence-prefix test/<runId> --run-id <runId>`
> 调试/失败重跑可加 `--only TC-038,TC-044`（只执行指定用例，未选中 `runCase` 自动跳过）；`runCase` 异常会自动截图并在 notes 附带脚本错误行。
> 依赖自动探测（项目/全局/NODE_PATH/@playwright/cli 等，见 `scripts/lib/playwright-detect.mjs`）；都找不到时会自动 `npm install playwright-core` 到 `~/.reqsop/playwright`（仅 npm 包，不下载浏览器）；`preflight-dev.mjs --mode dev` 的 `playwrightRunner` 为 OK 即可用。
> 不要把真实账号密码/Token/手机号写入脚本，敏感值从 config 或环境变量读取并只写入浏览器；日志不打印 Cookie/Token。

## ctx 能力速查

| 能力 | 说明 |
|------|------|
| `ctx.auth.loginAdmin({ url })` | 按 config `selftest.auth.admin` 动态生成 liveticket（或静态兼容）、注入 Cookie、打开/整页 reload；仍跳 `#/login` 抛错 |
| `ctx.auth.loginH5(account, { url })` | `account` 可传账号名/`userId`/`{ encryptUserId }`（缺省用 config `encryptUserId`）；写 `zbvz_userid` Cookie+localStorage、清旧 Authorization 后打开目标页 |
| `ctx.auth.h5Accounts()` | 返回 config `selftest.auth.h5.accounts` 的 `name/role/userId`（不含凭据） |
| `ctx.runCase({ id, name, type }, fn)` | 单用例隔离：`fn` 返回 `{ checks, screenshots, notes, network, ... }`；抛异常自动记失败并截 `<id>-error.png`，不中断后续用例 |
| `ctx.waitForApi(matcher, action, { method, timeout })` | 等待匹配 URL（字符串/正则/函数）响应并解析 JSON，返回 `{ url, method, httpStatus, code, json }` |
| `ctx.watchApi(matcher, { method })` | 开始收集；`handle.items` 为响应数组，`handle.stop()` 结束（适合一次操作触发多个接口） |
| `ctx.getText(target, timeout)` / `ctx.waitForText(target, expected, timeout)` | 读元素文本（首个匹配）；等待文本包含或匹配正则 |
| `ctx.tableRows(target)` | 读取表格每行单元格文本二维数组（用于列头/行断言） |
| `ctx.check(name, expected, actual, passed)` | 断言对象；`recordCase` 未传 `passed` 时按 checks 自动判定 |
| `ctx.screenshot(page, filename)` | 关键稳定态截图，返回相对证据路径；不要让截图与关弹窗/切页并行 |

## 模板

```js
export default async function run(ctx) {
  const { page, runId, zbId, auth, runCase, check, screenshot, waitForApi, watchApi, tableRows, getText } = ctx;

  // 1) 登录态（示例：管理台；H5 用 await auth.loginH5('伟军', { url })）
  await auth.loginAdmin();

  // 2) 打开目标页
  const listUrl = `https://live-dev.vzan.com/admin/index.html?zbid=${zbId}#/Asset/AfterSalesComplaint`;
  await page.goto(listUrl, { waitUntil: 'domcontentloaded' });

  // 3) 一条用例一个 runCase：失败/异常不影响后续用例
  await runCase({ id: 'TC-033', name: '管理台售后投诉列表-汇总指标与接口一致', type: 'UI', pageUrl: listUrl }, async () => {
    const stats = await waitForApi('/v1/admin/complaintRecord/getStatistics', () => page.reload({ waitUntil: 'domcontentloaded' }));
    const headers = await tableRows('[data-testid="complaint-table"]');
    const checks = [
      check('接口业务码', 0, stats.code),
      check('表头包含订单金额', true, headers[0]?.some((h) => h.includes('订单金额')) ?? false),
    ];
    const shot = await screenshot(page, 'TC-033-summary.png');
    return {
      checks,
      network: [{ url: stats.url, httpStatus: stats.httpStatus, code: stats.code }],
      screenshots: [shot],
      notes: '由 ui-playwright-runner 一次执行',
    };
  });

  // 4) 交互 + 接口 + Toast：Toast 读 DOM 文本，不逐条截图
  await runCase({ id: 'TC-040', name: '批量退款弹窗订单号展示', type: 'UI' }, async () => {
    const catcher = watchApi('/batchRefundPage');
    await page.locator('[data-testid="complaint-batch-refund-btn"]').click();
    const dialog = page.locator('.el-dialog').filter({ hasText: '批量退款' }).first();
    await dialog.waitFor({ state: 'visible' });
    const rows = await tableRows('.el-dialog .el-table');
    catcher.stop();
    const api = catcher.items.find((r) => /batchRefundPage/.test(r.url));
    const checks = [
      check('弹窗打开', true, await dialog.isVisible()),
      check('订单号列非空', true, (rows[1]?.[0] || '').trim().length > 0),
      check('接口返回 orderNo', true, !!api?.json?.dataObj?.rows?.[0]?.orderNo),
    ];
    // 失败才截图（或只截关键稳定态）
    const shots = checks.some((c) => !c.passed) ? [await screenshot(page, 'TC-040-dialog.png')] : [];
    return {
      checks,
      network: api ? [{ url: api.url, httpStatus: api.httpStatus, code: api.code }] : [],
      screenshots: shots,
    };
  });

  // 5) 写操作示例（必须已获用户确认授权；未授权不要执行）
  await runCase({ id: 'TC-050', name: '批量退款真实提交（需授权）', type: 'UI' }, async () => {
    const clicked = await waitForApi('/v1/admin/complaintRecord/batchRefund', async () => {
      await page.locator('[data-testid="batch-refund-confirm-btn"]').click();
    });
    const detail = await waitForApi('/v1/admin/complaintRecord/detail', () => page.reload({ waitUntil: 'domcontentloaded' }));
    return {
      checks: [check('batchRefund code=0', 0, clicked.code)],
      network: [
        { url: clicked.url, httpStatus: clicked.httpStatus, code: clicked.code },
        { url: detail.url, httpStatus: detail.httpStatus, code: detail.code },
      ],
      notes: '写操作后果按确认范围记录/清理，不在脚本内自行扩大范围',
    };
  });
}
```

## 约定

- 用例编号全局递增，与 `test-cases.md` 一致；汇总 `ui-summary.json` 后运行 `scripts/report-backfill.mjs` 回填报告。
- 不把 `loginAdmin`/`loginH5` 的凭据写入日志、截图或报告；`ctx.auth` 返回值已脱敏。
- 写操作需用户在 `test-cases.md` 确认记录中授权；脚本注释标明「需授权」。
- 单个用例失败/异常用 `runCase` 隔离；不要用脚本顶层 `throw` 中断全部用例（除非登录等前置失败）。
