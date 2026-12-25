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

## 自动输入与交互（真实浏览器操作）

| 场景 | 推荐写法 |
|------|----------|
| 输入框/文本域 | `page.locator('[data-testid="xxx"] input, [data-testid="xxx"] textarea').first().fill('值')`；Vant 外层 testid 需定位后代 `input`/`textarea`；输入后按需 `press('Enter')`/`blur()` |
| 下拉/选择器 | 点击触发器（`[data-testid="xxx"]`/`.el-select`），等待选项可见后点击文案（`.el-select-dropdown__item`、`.van-picker__confirm` 等）；避免固定 sleep |
| 勾选/单选/开关 | 优先点击可操作 label 或原生 `input`；用 `isChecked()`/`isDisabled()` 断言状态再操作 |
| 文件上传 | 临时文件用 `page.locator('input[type=file]').setInputFiles(临时路径)`，用完清理；不要把敏感文件/真实证件入库 |
| 日期/范围选择 | 点击输入框 → 在日期面板点击具体日期/年份或直接 fill 可见格式；断言请求参数与回显 |
| 键盘/弹窗/新窗口 | `page.keyboard.press(...)`；`page.on('dialog', d => d.accept())`；`context.waitForEvent('page')`；iframe 用 `frameLocator` |
| Toast/校验提示 | 读 `.van-toast` / `.el-message` 文本断言，不截短暂 Toast 图 |

**脚本 API 易错点**
- `page.waitForRequest(pred)` 的 `pred` 收到 `Request`（用 `r.method()`）；`page.waitForResponse(pred)` 收到 `Response`（用 `r.request().method()`）。
- `response.json()` 是 Promise，必须 `await`（多次读取请先缓存结果）。
- 等待动作优先用 `waitForApi`/`waitForResponse`/`locator.waitFor`；操作前先等目标可见。
- 隐藏操作列/悬浮按钮（如 `.is-hidden` 内按钮）常规点击可能不触发，可先确认可见性，不得已用 `locator.evaluate(el => el.click())` 兜底并在 notes 说明。

## 人工输入与两阶段脚本

**适用**：短信/图形验证码、支付密码、扫码、人脸/第三方授权、真实付款等不能自动化、也不得绕过/伪造的输入；**优先使用测试环境固定验证码/沙箱账号/测试支付**；涉及付款、密码或用户确认时按约定停下来找用户，敏感值绝不写入脚本、日志、截图、报告。

**规则**
- 人工输入只发生在用户自己的浏览器窗口；脚本不读取/不打印/不保存输入的敏感值，敏感页面不截图（或打码）。
- 用例 `notes` 必须标注：`人工输入：<环节> 由用户在浏览器完成，脚本仅等待成功态并校验结果`；report 中同样区分「自动输入 / 人工输入 / 未覆盖」。
- 等待人工操作使用条件等待（成功页/URL/接口响应或指定元素出现），不用固定 sleep。

### 方式 A：同页人工暂停（推荐，会话状态不丢失）

用 `ctx.waitForManual(message, waitFn, { timeout })`：脚本自动填完前置步骤后在人工输入环节暂停等待；agent 以 `--headed`（或 `--cdp` 连接用户调试 Chrome）在后台运行脚本，立即用 `AskUserQuestion` 提示用户在已打开的浏览器中操作；用户完成后脚本自动继续并记录证据。

```js
await runCase({ id: 'TC-060', name: '支付/短信验证（人工输入）' }, async () => {
  // 1) 脚本自动完成前置输入与点击（真实浏览器操作）
  await page.locator('[data-testid="xxx-input"] input').first().fill('测试值');
  await page.locator('[data-testid="xxx-next-btn"]').click();
  // 2) 停在人工输入环节：用户在已打开的浏览器中输入验证码/支付密码
  const manual = await ctx.waitForManual(
    '请在已打开的浏览器中完成短信验证码/支付密码输入，完成后页面将自动继续',
    async ({ page, timeout }) => {
      await page.locator('[data-testid="pay-success"]').first().waitFor({ state: 'visible', timeout });
    },
    { timeout: 300000 },
  );
  // 3) 只断言语义结果与接口状态，不读取/记录敏感输入
  const detail = await ctx.waitForApi('/v1/.../detail', () => page.reload({ waitUntil: 'domcontentloaded' }));
  return {
    checks: [ctx.check('支付后状态', '已支付', detail.json?.dataObj?.statusStr)],
    notes: `人工输入：短信验证码/支付密码由用户在浏览器输入（等待 ${Math.round(manual.waitedMs / 1000)}s）；脚本仅校验结果`,
  };
});
```

- 运行（后台/有头，保证 agent 等待期间可与用户对话）：`--headed`（或先按你的 Chrome 调试模式规则启动 `--remote-debugging-port=9222 --remote-allow-origins=* --user-data-dir=<profile>` 后加 `--cdp http://127.0.0.1:9222`；每次启动外部 Chrome 前先按规则用 AskUserQuestion 选 profile）。使用 `--cdp` 时默认结束会 `browser.close()`，可加 `--keep-open` 保留浏览器窗口。
- 脚本运行在后台时，agent 随后用 `AskUserQuestion` 告知用户「浏览器已打开，请完成 xxx，完成后告诉我」，不要自行向脚本发送密码/验证码。

### 方式 B：两阶段脚本（prepare → 用户操作 → verify）

适合人工环节耗时较长、跨页面操作或用户需使用自己的浏览器/手机场景；服务端状态持久化后，第二阶段重新登录做只读验证。

**阶段 1 `prepare.mjs`**：自动登录/填写前置内容并停在人工输入前（不尝试输入验证码/密码；结果仅作交接证据，不上报为 TC 最终结论）：
```js
export default async function run(ctx) {
  const { page } = ctx;
  await ctx.auth.loginAdmin(); // 或 auth.loginH5()
  await page.goto('https://live-dev.vzan.com/...'); // 打开并填到人工环节之前
  await page.locator('[data-testid="xxx-input"] input').first().fill('测试值');
  // 把页面留在人工输入前；若脚本无法保持浏览器，请用 --cdp 连接用户调试 Chrome 并加 --keep-open
  console.log('PREP_READY: 请在浏览器中完成短信验证码/支付密码输入，然后运行 verify.mjs');
  ctx.recordCase({
    id: 'TC-060', type: 'UI', name: '准备阶段（人工输入前）',
    passed: false, status: '阻塞', blocked: true,
    notes: '准备阶段完成，等待用户人工输入；最终结果以 verify.mjs/ui-summary.json 为准',
  });
}
```
运行：`node scripts/ui-playwright-runner.mjs --script .../prepare.mjs --cdp http://127.0.0.1:9222 --keep-open --out .../prepare-summary.json --run-id <runId>-prep ...`（或 `--headed` 在后台配合 `ctx.waitForManual`）。
**人工步骤**：agent 用 `AskUserQuestion` 告知用户在浏览器完成输入，用户确认完成（本地敏感输入不落盘）。
**阶段 2 `verify.mjs`**：全新登录，只读打开成功页或查询接口，断言服务端结果并写入正式 `ui-summary.json`：
```js
export default async function run(ctx) {
  const { page, runCase, check, waitForApi } = ctx;
  await ctx.auth.loginAdmin(); // 重新登录，不依赖上一阶段浏览器
  await runCase({ id: 'TC-060', name: '人工输入后结果验证' }, async () => {
    const detail = await waitForApi('/v1/.../detail', () => page.goto('https://live-dev.vzan.com/...'));
    const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    return {
      checks: [
        check('接口业务码', 0, detail.json?.code),
        check('页面展示成功状态', true, body.includes('支付成功') || body.includes('已支付')),
      ],
      notes: '人工输入：短信验证码/支付密码由用户在浏览器完成；本阶段仅只读验证结果',
    };
  });
}
```
运行：`node scripts/ui-playwright-runner.mjs --script .../verify.mjs --out <需求目录>/test/<runId>/ui-summary.json --evidence-dir <需求目录>/test/<runId> --evidence-prefix test/<runId> --run-id <runId> ...`，然后 `report-backfill.mjs` 回填。

## 约定

- 用例编号全局递增，与 `test-cases.md` 一致；汇总 `ui-summary.json` 后运行 `scripts/report-backfill.mjs` 回填报告。
- 不把 `loginAdmin`/`loginH5` 的凭据写入日志、截图或报告；`ctx.auth` 返回值已脱敏。
- 写操作需用户在 `test-cases.md` 确认记录中授权；脚本注释标明「需授权」。
- 单个用例失败/异常用 `runCase` 隔离；不要用脚本顶层 `throw` 中断全部用例（除非登录等前置失败）。
