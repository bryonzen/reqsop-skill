# 测试账号与登录态（Token / Cookie）

> 供 reqsop-selftest 使用：被测端/项目与 token 接口对应关系、H5 测试账号、token 获取示例、Token 解析与使用、浏览器自动登录 Cookie 与登录态注入、错误识别、凭据存放。
> **红线**：token 运行时获取、只存内存/临时环境变量，不写入配置/脚本/报告/证据/文档仓库；报告与日志中只做脱敏引用（如 `Bearer eyJ***`）。`userCookieNew` 等登录凭据只写本地配置，仓库模板/文档只写占位符；**禁止使用生产账号、禁止伪造登录态**。

## 一、被测端、项目与 Token 接口对应关系

| 端 | 对应项目（示例） | 登录账号标识 | Token 获取接口 | 关键请求头 / 请求体 |
|----|------------------|--------------|----------------|---------------------|
| 管理后台 admin 接口 | `userlive` | 管理台 `liveticket`（由原始 `accountId` + `securityLiveTicket` 动态生成，见下方说明） | `POST https://liveauth-dev.vzan.com/api/v1/login/get_token` | Header：`content-type: application/json;charset=UTF-8`、`origin: https://live-dev.vzan.com`、`referer: https://live-dev.vzan.com/`、`buid: <liveticket>`、`lid: <zbId>`、`zbid: <zbId>`<br>Body：`{"accountId":"<liveticket>","liveId":<zbId>}` |
| H5 页面 / h5 接口 | `livepage`、`imliveweb` | `encryptUserId`（配置 `selftest.auth.h5.encryptUserId`，默认伟军） | `POST https://liveauth-dev.vzan.com/api/v1/login/get_wx_token` | Header：`content-type: application/json;charset=UTF-8`、`origin: https://wx-dev.vzan.com`、`referer: https://wx-dev.vzan.com/`、`pageurl: <测试 H5 页面地址>`、`buid: <encryptUserId>`、`zbvz-userid: <encryptUserId>`、`x-requested-with: XMLHttpRequest`<br>Body：`{"encryptUserId":"<encryptUserId>"}` |

> 接口路径、method、关键头与 body 以上述为准；若服务端返回变化，以实际响应为准并向用户确认。认证服务基地址取 config `selftest.auth.baseUrl`（默认 `https://liveauth-dev.vzan.com`）。
>
> **管理台 `liveticket` 生成规则（vzan-live-service `LoginBapiServiceImpl#setLoginCookie`）**：
> `liveticket = VzanSecurity.aesEncrypt(accountId + "/" + System.currentTimeMillis(), securityLiveTicket)`
> 其中 `VzanSecurity.aesEncrypt` 为 `AES/ECB/PKCS5Padding` + Base64（密钥为 `securityLiveTicket` 的 UTF-8 字节，32 字节即 AES-256）；
> `UserCookieNew = accountId`（原始 UUID）。该 `liveticket` 有时效（userlive dev `LOGIN_COOKIE_EXPIRES_HOURS=48`）。
>
> **推荐本地配置**（避免 48h 后「凭证已过期」）：
> ```yaml
> selftest:
>   auth:
>     admin:
>       accountId: "<原始 accountId（UUID，与 UserCookieNew 同值）>"
>       securityLiveTicket: "<dev AES 密钥，敏感，仅本地配置>"
> ```
> 配置 `securityLiveTicket` 后，`scripts/preflight-dev.mjs` / `scripts/api-test-runner.mjs` / `scripts/liveticket.mjs` 会自动动态生成当前可用 `liveticket`；`UserCookieNew` 与 `accountId` 同值，无需额外配置 `userCookieNew`（仅旧版静态快照模式两者不同才需配）。
> **兼容旧配置**：只有 `accountId`（无 `securityLiveTicket`）时，`accountId` 视为静态 `liveticket` 快照，48h 后过期需重新复制登录态 Cookie。

## 二、H5 测试账号清单

来自 config `selftest.auth.h5.accounts`（需要不同角色时选对应 `encryptUserId`）：

| 姓名 | encryptUserId | 角色 | 用户ID |
|------|---------------|------|--------|
| 伟军 | `<本地配置 encryptUserId>` | 超管 代理员 | 150307851 |
| 益强 | `<本地配置 encryptUserId>` | 超管 管理员 | 372838716 |
| 佳鑫 | `<本地配置 encryptUserId>` | 普通用户 | 26793125 |
| 尹智 | `<本地配置 encryptUserId>` | 普通用户 | 373475595 |
| 丽兰 | `<本地配置 encryptUserId>` | 普通用户 | 349283250 |

## 三、获取 Token 的请求示例

执行前把变量从 config 读入环境变量（示例中的 `ADMIN_ACCOUNT_ID` 等来自 config，不要写进脚本/仓库）：

```bash
AUTH_BASE="https://liveauth-dev.vzan.com"
ZB_ID="792271987"

# 推荐：由 skill 按 config 动态生成当前 liveticket（含 accountId+securityLiveTicket；输出敏感，仅本次使用）
# 等价 Node 命令：node scripts/liveticket.mjs --json
LIVE_TICKET="<当前 liveticket：node scripts/liveticket.mjs --json 输出>"

# 1) 后台 admin 接口 token（userlive 项目；buid 与 body.accountId 均传 liveticket）
curl -sS -X POST "${AUTH_BASE}/api/v1/login/get_token" \
  -H "accept: application/json, text/plain, */*" \
  -H "content-type: application/json;charset=UTF-8" \
  -H "origin: https://live-dev.vzan.com" \
  -H "referer: https://live-dev.vzan.com/" \
  -H "buid: ${LIVE_TICKET}" \
  -H "lid: ${ZB_ID}" \
  -H "zbid: ${ZB_ID}" \
  --data-raw "{\"accountId\":\"${LIVE_TICKET}\",\"liveId\":${ZB_ID}}"

# 2) H5 token（livepage / imliveweb 项目）
H5_PAGE_URL="https://wx-dev.vzan.com/live/page/1275619184"
ENCRYPT_USER_ID="<本地配置 encryptUserId>"

curl -sS -X POST "${AUTH_BASE}/api/v1/login/get_wx_token" \
  -H "content-type: application/json;charset=UTF-8" \
  -H "origin: https://wx-dev.vzan.com" \
  -H "referer: https://wx-dev.vzan.com/" \
  -H "pageurl: ${H5_PAGE_URL}" \
  -H "buid: ${ENCRYPT_USER_ID}" \
  -H "zbvz-userid: ${ENCRYPT_USER_ID}" \
  -H "x-requested-with: XMLHttpRequest" \
  --data-raw "{\"encryptUserId\":\"${ENCRYPT_USER_ID}\"}"
```

## 四、Token 解析与使用约定

- **响应结构（实测）**：两个 token 接口成功时均返回 `{"isok":true,"code":0,"dataObj":{"token":"<jwt>","tokenExpires":"...",...}}`；**token 取 `dataObj.token`**（admin 另含 `ticket`，H5 另含 `vzUserId/encUserid`）。解析脚本只读取该字段，不要打印完整响应/token。
- **按需获取**：被测接口属于后台 admin 端（userlive）就取 admin token；属于 H5 端（livepage/imliveweb）就取 H5 token；优先用 `selftest.auth` 配置并缓存到当次运行的临时环境变量，不跨会话持久化。
- **解析**：把 `dataObj.token` 放入内存变量或环境变量；若接口返回结构变化，先打印脱敏后的键名确认字段，不猜字段。
- **HTTP 脚本使用**：业务接口请求头使用 **`Authorization: Bearer <token>`**（实测本地 admin/H5 接口均如此）；只传裸 token 会返回 `{"isok":false,"code":1,"msg":"暂未登录~"}`，需带 `Bearer ` 前缀。
- **时钟偏差重试**：token 的 `nbf` 可能比本机时间晚数秒，获取后立即调用会返回 `{"code":400,"msg":"抱歉,验证失败！"}`；获取 token 后等待约 4~5 秒再请求，或遇 400/验证失败时等待 4~5 秒重试一次再判失败。
- **失败处理**：获取 token 失败或接口返回异常时，先向用户确认账号/环境/配置（`zbId`、`accountId`、`encryptUserId`、`pageUrl`），仍失败则请用户提供 token（经环境变量传入）或手动登录；不得猜测账号或使用生产账号。

## 五、浏览器自动登录与登录态注入

- **脚本 runner 快捷方式**：用 `scripts/ui-playwright-runner.mjs` 时直接调用 `await ctx.auth.loginAdmin()`（动态/静态 liveticket 注入 + 整页 reload + 登录页校验）或 `await ctx.auth.loginH5('伟军', { url })`（按 config 账号名/userId/encryptUserId 写 `zbvz_userid` Cookie+localStorage 并清旧 Authorization）；返回值脱敏，不打印凭据。Playwright MCP 方式仍按下方步骤手动注入。
- **dev 页面自动登录 Cookie（优先）**：打开 dev 页面后用 `browser_evaluate` 注入 config `selftest.auth.admin` 对应的登录 Cookie：
  - 若配置了 `securityLiveTicket`：先用 `node scripts/liveticket.mjs --json` 生成**当前** `liveticket`（`json.liveticket`）与 `userCookieNew`（`json.userCookieNew`，默认等于 `accountId`）；
  - `document.cookie = 'liveticket=' + liveticket + ';path=/;'`
  - `document.cookie = 'UserCookieNew=' + userCookieNew + ';path=/;'`（推荐模式下 `userCookieNew` 即 `selftest.auth.admin.accountId`）
  - 兼容旧配置无 `securityLiveTicket` 时：`liveticket` 即 `selftest.auth.admin.accountId` 静态快照（48h 过期）；`userCookieNew` 取 `selftest.auth.admin.userCookieNew`（未配则默认同 `accountId`）。注入后刷新或重新打开目标页面（停在 `#/login` 时需重新导航到目标 URL）即可自动登录。
  - 若目标页面在其它子域（如 H5 的 `wx-dev.vzan.com`），需在该子域页面同样注入或复用该域已有会话 Cookie，仍被拦截再请用户手动登录。
  - Cookie 值（含 `liveticket.mjs` 输出）只写入浏览器，禁止打印/写入报告、证据或命令输出记录。
- **其它登录态注入**：用户提供 Cookie/Token 时优先经环境变量/临时变量传入，不写入仓库、报告、脚本：前端 localStorage/sessionStorage 的 token 用 `browser_evaluate` 写入后刷新校验；Header Token（如 `Authorization`）用 HTTP 脚本/带 Header 的请求验证接口并单独标注页面断言未执行；**HttpOnly Cookie 无法用 `document.cookie` 注入**，请用户在该浏览器实例内手动登录或由客户端用 storageState 配置复用。扫码登录页提示用户扫码完成，不自动绕过。不得伪造登录态。
- **登录态复用**：登录态文件路径/凭证环境变量名可登记在 config `selftest.login`；回归或再次执行前先校验登录态是否仍有效，失效再请用户重新登录，不在报告/日志打印 Cookie/Token 明文。

## 六、典型返回识别

- `code=1` + `暂未登录~`：未带 token、token 缺 `Bearer ` 前缀或已过期被拦截；
- `code=400` + `抱歉,验证失败！`：token 校验失败（常见为 `nbf` 未生效/时钟偏差、token 与环境不匹配）；
- `code=1` + `暂无权限`：已登录但无该直播间管理权限。

## 七、脱敏与凭据存放

- **脱敏**：报告、`test/` 证据、命令输出记录中 token 一律打码（如 `Bearer eyJ***`），禁止明文落盘/提交文档仓库。
- **凭据存放**：`userCookieNew` 等登录凭据属敏感信息，**仓库内配置模板与文档只写占位符**；真实值只写在本地 `~/.reqsop/reqsop-config.yaml`（或项目级本地配置）且该本地配置应加入 `.gitignore`，禁止提交、写入报告/证据；`accountId`/`encryptUserId` 按用户配置保存，同样不得外泄或写入报告。

## 八、dev 浏览器自动登录实战与常见踩坑

> 适用于 `/rpx:selftest:dev`（管理台 `live-dev.vzan.com` + H5 `wx-dev.vzan.com`）。执行前先跑 `node scripts/preflight-dev.mjs --mode dev`（见 `references/env/test-env.md` §七），一次暴露 token 过期/页面不可达。

### 8.1 管理台（userlive）

1. 打开目标页面 URL → `browser_evaluate` 检查 `location.hash` 是否被重定向到 `#/login`。
2. 未登录则注入 config `selftest.auth.admin` 的 Cookie：
   - 推荐配置（`accountId` 原始 UUID + `securityLiveTicket`）：运行 `node scripts/liveticket.mjs --json` 取当前 `liveticket` 与 `userCookieNew`（默认=accountId）；
   - 兼容旧配置（仅静态 `accountId` 快照，48h 过期）：`liveticket=accountId`、`userCookieNew=userCookieNew`；
   - `document.cookie = 'liveticket=' + liveticket + ';path=/;'` 与 `document.cookie = 'UserCookieNew=' + userCookieNew + ';path=/;'`；
   - 重新导航到目标 URL（hash 变化不会自动刷新时直接 `browser_navigate` 到完整 URL）。
3. 仍停在 `#/login`：先跑 `node scripts/preflight-dev.mjs --mode dev` 或直接 POST `get_token` 核对：
   - `msg=凭证已过期`：若是旧版静态 `accountId` 快照，说明超过 48h 有效期，请用户更新本地 config（推荐改为 `accountId` 原始 UUID + `securityLiveTicket`）；若已配置 `securityLiveTicket` 仍报错，请核对 `accountId`/`securityLiveTicket` 是否属于当前 dev 环境；**不要反复注入/重试旧值**；
   - 用 `AskUserQuestion` 请用户更新本地配置、提供有效登录态，或确认「本轮跳过管理台」；
   - 用户选择跳过时，将管理台相关 UI 用例统一标「阻塞/未执行（管理台登录凭证过期/用户选择本轮跳过）」，不伪造登录态。
4. 管理台页面慢/每次 click 返回大段 snapshot：关键断言优先一次 `browser_evaluate` 批量读取多个 DOM 文本/属性，不逐个元素多次 snapshot。

### 8.2 H5（livepage：填写举报信息/进度详情等）

1. H5（livepage）用 Cookie `zbvz_userid`（`cookieKey = process.env.VUE_APP_COOKIE_NAME || 'zbvz_userid'`）作为用户票据，并用 `get_wx_token` 换取 `localStorage.Authorization`（对象含 token/tokenExpires/vzUserId/encuserid）；`useAuth.js` 在 cookie 与 token `vzUserId` 不一致或临近过期时会自动重取。
2. 通过 `browser_evaluate` 写入登录态并刷新（**不打印值**）：
   ```js
   document.cookie = 'zbvz_userid=' + encryptUserId + ';path=/';
   localStorage.setItem('zbvz_userid', encryptUserId);
   localStorage.removeItem('Authorization');
   sessionStorage.removeItem('myUserInfo');
   ```
   然后 `browser_navigate` 到目标 H5 URL（history base 由 `isLocal()?'dev':'live'` 决定，dev 域为 `/live/page/...`）。
3. **切换测试账号**：重复上一步替换 `encryptUserId` 并重新导航即可；切换后重新打开订单弹窗数据才会对应新账号。
4. 页面入口形态：`https://wx-dev.vzan.com/live/page/violation/fillInTheInfo?zbid=<zbId>&type=0`；进度详情 `https://wx-dev.vzan.com/live/page/violation/progress/<id>?zbid=<zbId>`（`detail.vue` 读取 `route.query.zbId || zbid`）。

### 8.3 页面执行易坑（本套件实测）

- **input/textarea 的 `data-testid` 常在外层 Vant `van-field`**：如 `[data-testid="fill-in-the-info-content-input"]` 是 div，`browser_type`/`fill` 需定位其后代 `[data-testid="..."] textarea` 或 `[data-testid="..."] input`；先 `browser_evaluate` 列 `textarea,input` 的 placeholder/parent testid 再定位。
- **Toast 停留很短**：Vant `$toast` 可能在 MCP 往返截图前已消失；断言用 `browser_evaluate` 读 `.van-toast` innerText（写入 `ui-summary.json`），截图仅用于稳定态页面；不要为每条 Toast 都截图。
- **页面会预填表单**：H5 `fillInTheInfo` 的 `getLastRecord` 会用历史投诉记录回填联系人姓名/手机号（如 `测试` / `138****0000`）；测「请输入姓名」需先清空该输入框再提交。
- **重复投诉前端可能前置拦截**：`orderPopup.onConfirm` 会先调 `topicHasCompaint`，命中已有投诉单时直接在订单弹窗确认阶段弹出「当前订单已有投诉单…」（取消/查看投诉单）并跳 `progress/:id`，不一定会走到 `saveComplaintRecord` 的 `code=12`；验证重复提示以实际弹窗与是否新增记录为准。
- **H5 提交请求字段**：`saveComplaintRecord` 交易纠纷提交时 `productIds` 来自所选订单 `detailLs.map(id)`（订单明细 id，不是商品 id），`orderPayAmount = order.payAmount`；若有历史 H5 详情页未展示新增字段，先看 `apidoc-frontend.md` 表述是否强制，未写清时用 `AskUserQuestion` 请用户确认是否记观察项，不直接判后端缺陷。
- **Mock/覆盖：不要用 `browser_evaluate` 直接改页面数据绕过真实点击**（除登录态注入外）；写操作（提交/撤销/退款）必须先经用户确认授权，撤销类清理也需在报告记录遗留。

