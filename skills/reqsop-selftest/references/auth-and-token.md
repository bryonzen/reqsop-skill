# 测试账号与登录态（Token / Cookie）

> 供 reqsop-selftest 使用：被测端/项目与 token 接口对应关系、H5 测试账号、token 获取示例、Token 解析与使用、浏览器自动登录 Cookie 与登录态注入、错误识别、凭据存放。
> **红线**：token 运行时获取、只存内存/临时环境变量，不写入配置/脚本/报告/证据/文档仓库；报告与日志中只做脱敏引用（如 `Bearer eyJ***`）。`userCookieNew` 等登录凭据只写本地配置，仓库模板/文档只写占位符；**禁止使用生产账号、禁止伪造登录态**。

## 一、被测端、项目与 Token 接口对应关系

| 端 | 对应项目（示例） | 登录账号标识 | Token 获取接口 | 关键请求头 / 请求体 |
|----|------------------|--------------|----------------|---------------------|
| 管理后台 admin 接口 | `userlive` | `accountId`（配置 `selftest.auth.admin.accountId`） | `POST https://liveauth-dev.vzan.com/api/v1/login/get_token` | Header：`content-type: application/json;charset=UTF-8`、`origin: https://live-dev.vzan.com`、`referer: https://live-dev.vzan.com/`、`buid: <accountId>`、`lid: <zbId>`、`zbid: <zbId>`<br>Body：`{"accountId":"<accountId>","liveId":<zbId>}` |
| H5 页面 / h5 接口 | `livepage`、`imliveweb` | `encryptUserId`（配置 `selftest.auth.h5.encryptUserId`，默认伟军） | `POST https://liveauth-dev.vzan.com/api/v1/login/get_wx_token` | Header：`content-type: application/json;charset=UTF-8`、`origin: https://wx-dev.vzan.com`、`referer: https://wx-dev.vzan.com/`、`pageurl: <测试 H5 页面地址>`、`buid: <encryptUserId>`、`zbvz-userid: <encryptUserId>`、`x-requested-with: XMLHttpRequest`<br>Body：`{"encryptUserId":"<encryptUserId>"}` |

> 接口路径、method、关键头与 body 以上述为准；若服务端返回变化，以实际响应为准并向用户确认。认证服务基地址取 config `selftest.auth.baseUrl`（默认 `https://liveauth-dev.vzan.com`）。

## 二、H5 测试账号清单

来自 config `selftest.auth.h5.accounts`（需要不同角色时选对应 `encryptUserId`）：

| 姓名 | encryptUserId | 角色 | 用户ID |
|------|---------------|------|--------|
| 伟军 | `252C330024B82A9629BC0A7B5D2A3ACC` | 超管 代理员 | 150307851 |
| 益强 | `F5DCAFC7D19D97643B7CC003FD6C2F94` | 超管 管理员 | 372838716 |
| 佳鑫 | `CD92C4FC4AA3D3BC963FCBECEB59B54C` | 普通用户 | 26793125 |
| 尹智 | `7AF115E7E5A31A8A1D28EB427448076E` | 普通用户 | 373475595 |
| 丽兰 | `93D1EE0C9686BF2A84427598BA96F29E` | 普通用户 | 349283250 |

## 三、获取 Token 的请求示例

执行前把变量从 config 读入环境变量（示例中的 `ADMIN_ACCOUNT_ID` 等来自 config，不要写进脚本/仓库）：

```bash
AUTH_BASE="https://liveauth-dev.vzan.com"
ZB_ID="792271987"
ADMIN_ACCOUNT_ID="<config selftest.auth.admin.accountId>"

# 1) 后台 admin 接口 token（userlive 项目）
curl -sS -X POST "${AUTH_BASE}/api/v1/login/get_token" \
  -H "accept: application/json, text/plain, */*" \
  -H "content-type: application/json;charset=UTF-8" \
  -H "origin: https://live-dev.vzan.com" \
  -H "referer: https://live-dev.vzan.com/" \
  -H "buid: ${ADMIN_ACCOUNT_ID}" \
  -H "lid: ${ZB_ID}" \
  -H "zbid: ${ZB_ID}" \
  --data-raw "{\"accountId\":\"${ADMIN_ACCOUNT_ID}\",\"liveId\":${ZB_ID}}"

# 2) H5 token（livepage / imliveweb 项目）
H5_PAGE_URL="https://wx-dev.vzan.com/live/page/1275619184"
ENCRYPT_USER_ID="252C330024B82A9629BC0A7B5D2A3ACC"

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

- **dev 页面自动登录 Cookie（优先）**：打开 dev 页面后用 `browser_evaluate` 注入 config `selftest.auth.admin` 的登录 Cookie：
  - `document.cookie = 'liveticket=' + accountId + ';path=/;'`
  - `document.cookie = 'UserCookieNew=' + userCookieNew + ';path=/;'`
  - `accountId` 取 `selftest.auth.admin.accountId`，`userCookieNew` 取 `selftest.auth.admin.userCookieNew`；注入后刷新或重新打开目标页面（停在 `#/login` 时需重新导航到目标 URL）即可自动登录。
  - 若目标页面在其它子域（如 H5 的 `wx-dev.vzan.com`），需在该子域页面同样注入或复用该域已有会话 Cookie，仍被拦截再请用户手动登录。
  - Cookie 值只写入浏览器，禁止打印/写入报告与证据。
- **其它登录态注入**：用户提供 Cookie/Token 时优先经环境变量/临时变量传入，不写入仓库、报告、脚本：前端 localStorage/sessionStorage 的 token 用 `browser_evaluate` 写入后刷新校验；Header Token（如 `Authorization`）用 HTTP 脚本/带 Header 的请求验证接口并单独标注页面断言未执行；**HttpOnly Cookie 无法用 `document.cookie` 注入**，请用户在该浏览器实例内手动登录或由客户端用 storageState 配置复用。扫码登录页提示用户扫码完成，不自动绕过。不得伪造登录态。
- **登录态复用**：登录态文件路径/凭证环境变量名可登记在 config `selftest.login`；回归或再次执行前先校验登录态是否仍有效，失效再请用户重新登录，不在报告/日志打印 Cookie/Token 明文。

## 六、典型返回识别

- `code=1` + `暂未登录~`：未带 token、token 缺 `Bearer ` 前缀或已过期被拦截；
- `code=400` + `抱歉,验证失败！`：token 校验失败（常见为 `nbf` 未生效/时钟偏差、token 与环境不匹配）；
- `code=1` + `暂无权限`：已登录但无该直播间管理权限。

## 七、脱敏与凭据存放

- **脱敏**：报告、`test/` 证据、命令输出记录中 token 一律打码（如 `Bearer eyJ***`），禁止明文落盘/提交文档仓库。
- **凭据存放**：`userCookieNew` 等登录凭据属敏感信息，**仓库内配置模板与文档只写占位符**；真实值只写在本地 `~/.reqsop/reqsop-config.yaml`（或项目级本地配置）且该本地配置应加入 `.gitignore`，禁止提交、写入报告/证据；`accountId`/`encryptUserId` 按用户配置保存，同样不得外泄或写入报告。
