# UI 脚本执行器用例模板（配合 scripts/ui-playwright-runner.mjs）

> 复制为 `<需求目录>/test/ui/<spec>.mjs`（或项目临时路径）后修改；一次脚本覆盖多条 TC，减少 MCP 往返。
> 运行：
> `node scripts/ui-playwright-runner.mjs --script <需求目录>/test/ui/<spec>.mjs --out <需求目录>/test/<runId>/ui-summary.json --evidence-dir <需求目录>/test/<runId> --evidence-prefix test/<runId> --run-id <runId>`
> 不要把真实账号密码/Token/手机号写入脚本，敏感值从 config 或环境变量读取并只写入浏览器。

```js
// 示例：H5 页面批量校验（按实际需求替换 URL/定位/断言）
export default async function run(ctx) {
  const { page, config, runId, zbId, recordCase, check, screenshot } = ctx;

  // 1) 登录态注入（示例：H5 用 config 中 encryptUserId；管理台用 accountId/userCookieNew，自行按 auth-and-token.md 读取）
  const selftest = (config && config.selftest) || {};
  const auth = (selftest.auth && selftest.auth.h5) || {};
  const encryptUserId = auth.encryptUserId || process.env.REQSOP_H5_ENCRYPT_USER_ID || '';
  if (encryptUserId) {
    await page.goto(`${selftest.h5BaseUrl || 'https://wx-dev.vzan.com'}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate((v) => {
      document.cookie = 'zbvz_userid=' + v + ';path=/';
      localStorage.setItem('zbvz_userid', v);
      localStorage.removeItem('Authorization');
      sessionStorage.removeItem('myUserInfo');
    }, encryptUserId);
  }

  // 2) 打开目标页
  await page.goto(`${selftest.h5BaseUrl || 'https://wx-dev.vzan.com'}/live/page/violation/fillInTheInfo?zbid=${zbId}&type=0`, { waitUntil: 'domcontentloaded' });

  // 3) 多条断言/用例；getByTestId 需 Vant 外层 testid 时用 page.locator('[data-testid=...]') 定位后代 input/textarea
  const checks = [];
  const submitBtn = page.locator('[data-testid="fill-in-the-info-submit-btn"]');
  await submitBtn.click();
  const toast = (await page.locator('.van-toast').first().textContent().catch(() => '') || '').trim();
  checks.push(check('未选择订单提交提示', '请选择订单', toast));

  // 4) 关键稳定态才截图（Toast 不用截图，读 .van-toast 文本即可）
  const shot = await screenshot(page, 'TC-001-no-order.png');
  recordCase({
    id: 'TC-001',
    type: 'UI',
    name: 'H5 填写举报信息-未选择订单校验',
    pageUrl: page.url(),
    checks,
    screenshots: [shot],
    notes: '由 ui-playwright-runner 一次执行',
  });

  // 5) 可选：监听接口响应业务码
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/v1/H5/complaintRecord/saveComplaintRecord')),
    submitBtn.click(),
  ]);
  const body = await resp.json().catch(() => ({}));
  recordCase({
    id: 'TC-002',
    type: 'UI',
    name: 'H5 提交接口业务码（如执行写操作需先获用户确认）',
    passed: false,
    status: '阻塞',
    blocked: true,
    notes: '示例占位：未获写操作授权时不提交，改为 code=0 时 passed:true',
    network: [{ url: resp.url(), httpStatus: resp.status(), code: body.code }],
  });
}
```
