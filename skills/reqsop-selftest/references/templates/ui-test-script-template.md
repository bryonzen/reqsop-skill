# UI 用例固化脚本模板（Playwright Test）

> 用途：`/rpx:selftest:dev` 首测用 Playwright MCP 探索页面并记录可定位元素/断言后，把确认过的关键 UI 用例固化为可重复执行的 Playwright spec，回归直接跑脚本，避免每次重新盲点。
> 约束：凭证/登录态不得写死在 spec；截图、trace、storageState 可能含 Cookie/Token，不得提交文档仓库；需要脱敏或留存证据目录时按 `references/guide/evidence-review.md` 处理。
> 若需求目录/项目暂无 Playwright 依赖：先把 spec 与选择器固化到 `<需求目录>/test/ui/*.spec.ts`（或 `test-cases.md` 点击路径列），在具备 Playwright 的环境再接入；本次仍用 MCP 执行。

## 一、推荐目录与命令

```text
<需求目录>/test/
└── ui/
    ├── TC-001-admin-coin-setting.spec.ts
    ├── TC-002-admin-validity-dialog.spec.ts
    └── ...
```

```bash
# 运行（由 selftest 注入测试环境与登录态环境变量，不提交真实凭证）
RUN_ID=20261216-120000 \
SELFTEST_BASE_URL=https://live-dev.vzan.com \
SELFTEST_STORAGE_STATE=/tmp/reqsop-selftest-state.json \
npx playwright test test/ui/ --trace on --reporter=json,line --output test/ui-results/
```

## 二、spec 模板

```ts
import { test, expect, type Page } from '@playwright/test';

const RUN_ID = process.env.RUN_ID || 'local';
const ZB_ID = process.env.SELFTEST_ZB_ID || '792271987';
const BASE_URL = process.env.SELFTEST_BASE_URL || 'https://live-dev.vzan.com';

// 登录态由 runner/环境准备：
// - storageState 文件路径来自 SELFTEST_STORAGE_STATE（含 Cookie，不提交、不打印）；
// - 或按 references/env/auth-and-token.md 在页面上下文 addCookies（Cookie 值只来自本地配置/环境变量）。
test.use({
  storageState: process.env.SELFTEST_STORAGE_STATE || undefined,
  trace: 'retain-on-failure',
  screenshot: 'only-on-failure',
});

async function gotoAdmin(page: Page, hashPath: string) {
  await page.goto(`${BASE_URL}/admin/index.html?zbid=${ZB_ID}#${hashPath}`, { waitUntil: 'domcontentloaded' });
  // 若仍跳登录页，说明登录态失效：直接失败并提示补注入/人工登录，不绕过
  await expect(page).not.toHaveURL(/#\/login\b/, { timeout: 15_000 });
}

test.describe(`TC-001 管理台金币设置规则行（run ${RUN_ID}）`, () => {
  test('展示规则详情/更新时间/编辑按钮', async ({ page }) => {
    await gotoAdmin(page, '/Marketing/CoinMall/Index');

    // 定位优先级：role/name → label → placeholder → text → testid → 稳定短 CSS
    const baseTab = page.locator('.tab-sidebar .tab-item').filter({ hasText: '基础设置' });
    await baseTab.click();
    await expect(baseTab).toBeVisible();

    const ruleRow = page.locator('text=金币有效期').first();
    await expect(ruleRow).toBeVisible();
    await expect(page.getByText('规则详情')).toBeVisible();
    await expect(page.getByText('更新时间')).toBeVisible();
    await expect(page.getByText('操作', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '编辑' }).or(page.getByText('编辑', { exact: true }))).toBeVisible();

    await page.screenshot({ path: `test/TC-001-admin-coin-setting-${RUN_ID}.png`, fullPage: false });
  });
});

test.describe(`TC-002 金币有效期弹窗（run ${RUN_ID}）`, () => {
  test('选项/联动/范围限制/取消不生效', async ({ page }) => {
    await gotoAdmin(page, '/Marketing/CoinMall/Index');
    await page.locator('.tab-sidebar .tab-item').filter({ hasText: '基础设置' }).click();
    await page.getByText('编辑', { exact: true }).first().click();

    const dialog = page.locator('.el-dialog').filter({ hasText: '金币有效期' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('radio', { name: '永久有效' })).toBeChecked();

    await dialog.getByRole('radio', { name: /每笔金币获取/ }).check();
    const numInput = dialog.locator('input[role="spinbutton"]');
    await expect(numInput).toHaveValue('1');

    const unitSelect = dialog.locator('.el-select input');
    await unitSelect.click();
    await expect(page.locator('.el-select-dropdown__item').filter({ hasText: '年' })).toBeVisible();
    await page.locator('.el-select-dropdown__item').filter({ hasText: '年' }).click();

    await expect(numInput).toHaveAttribute('max', '3');
    await numInput.fill('4');
    await numInput.blur();
    await expect(numInput).toHaveValue('3');

    await dialog.getByRole('button', { name: '取消' }).click();
    await expect(dialog).toBeHidden();
  });
});
```

## 三、固化规则与禁忌

- **先探索后固化**：首测用 MCP `browser_snapshot`/`browser_find` 确认元素与文案，再把已通过的点击路径/断言固化进 spec；不要把未验证过的选择器直接写入脚本。
- **定位优先级**：`getByRole/getByLabel/getByPlaceholder/getByText` > `data-testid` > 稳定语义 class/属性（如 `.tab-sidebar .tab-item`）> 短 CSS；禁止超长 XPath、禁止 `nth-child` 链式依赖；弹窗内先限定 `dialog` 作用域再查子元素。
- **自动等待**：使用 Playwright web-first assertions（`expect(locator).toBeVisible()/toHaveText()/toHaveValue()`），禁止 `waitForTimeout(ms)` 固定 sleep；不要用 `page.evaluate(() => el.click())` 作为常规点击（仅限稳定定位失败时的最后兜底并在 `test-cases.md`/memory 记录原因）。
- **断言要覆盖正向与反向**：新增列/筛选项必须断言存在；删除的列/不展示字段必须断言不存在/不可见（如 `金币状态`、`expiredCoin`）。
- **数据前置**：需要业务数据时，按 `test-cases.md` 的数据计划准备；写操作造数/恢复由 runner/测试步骤按 `cleanup` 或 teardown 执行，不能依赖人工事后记得清理。
- **证据与 runId**：截图文名带 `TC-xxx` 与 `runId`（或运行目录带 `runId`），trace/screenshot 留在本地证据目录，不提交含 Cookie 的 storageState/trace；写入报告前脱敏。
- **CI/回归**：`npx playwright test test/ui/ --grep "TC-003"` 可按用例定向回归；输出 JSON 汇总后回填 `test-report.md` 的用例结果与证据路径。
