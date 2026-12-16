# 接口测试脚本模板与脱敏约定

> 供 reqsop-selftest 的 Step 4A（接口测试）使用。脚本由 AI 按需生成到临时目录或 `test/` 下（禁止提交含真实凭证的脚本到文档仓库），只做只读断言与脱敏证据落盘。
> 原则：**凭证只读环境变量、不写死；证据先脱敏再落盘；只读 SQL；不修改业务数据。**
> Token 获取：按被测接口所属端从 config `selftest.auth` 运行时获取——admin 接口（`userlive` 项目）用 `accountId` 调 `get_token`，H5 接口（`livepage`/`imliveweb` 项目）用 `encryptUserId` 调 `get_wx_token`；接口地址/请求头体/测试账号与默认 `zbId=792271987` 见 `references/env/auth-and-token.md`（环境/8080 见 `references/env/test-env.md`）。token 只放内存/临时环境变量，不写入脚本、报告、证据。**已确认两个接口的 token 均在响应 `dataObj.token`**；调用业务接口时请求头为 `Authorization: Bearer <token>`（裸 token 会报「暂未登录~」，无效/时钟未生效 token 可能返回 `code=400 抱歉,验证失败！`；token `nbf` 可能比本机时间晚数秒，首次 400 等待 4~5s 重试一次再判失败）。
> 本地接口自测：基地址固定 `http://127.0.0.1:8080`（config `selftest.localApiPort` 默认 `8080`）；执行前若 8080 未监听，按 `references/env/test-env.md` 的「本地接口自测：8080 端口检查与启动」提示对应应用或运行 `@SpringBootApplication` 启动类 `main` 方法后再测。

## 1. 环境变量约定（按需取用，不落盘）

| 环境变量 | 用途 | 说明 |
|----------|------|------|
| `SELFTEST_BASE_URL` | 接口基地址 | 未设置时用 config `selftest.apiBaseUrl`，仍缺则问用户 |
| `SELFTEST_TOKEN` | Authorization / token 值（如 `Bearer xxx`） | 用户提供或从登录态取得，只存在于执行环境 |
| `SELFTEST_COOKIE` | Cookie 字符串 | 同上；报告中只写引用方式，不写值 |
| `SELFTEST_ZBID` | 测试租户 ID（如 `792271987`） | 非敏感测试数据可写入报告 |

- 登录态来源优先读 config `selftest.login`（`credentialEnv` 指定的变量名 / `storageState` 文件路径）；缺失时向用户确认，**不得猜测或使用生产账号**。
- 凭证不得出现在脚本源码、命令历史、test-report.md、`test/` 证据、日志输出中；需要示例时用明显假数据（如 `Bearer eyJ***`）。

## 2. 最小脚本骨架（Python 标准库，无第三方依赖）

```python
import json, os, re, sys, urllib.request, urllib.error

BASE_URL = os.environ.get("SELFTEST_BASE_URL", "").rstrip("/")
TOKEN = os.environ.get("SELFTEST_TOKEN", "")
HEADERS = {"Content-Type": "application/json"}
if TOKEN:
    HEADERS["Authorization"] = TOKEN

SENSITIVE = [
    (re.compile(r"(?i)(authorization|cookie|token)\s*[:=]\s*[^\s,\"']+"), r"\1: ***"),
    (re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)"), "138****5678"),
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+"), "***@***"),
]

def redact(text: str) -> str:
    for pattern, repl in SENSITIVE:
        text = pattern.sub(repl, text)
    return text

def request(method: str, path: str, body=None):
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(BASE_URL + path, data=data, headers=HEADERS, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.status, resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")

if __name__ == "__main__":
    status, raw = request("GET", sys.argv[1])  # 例：/v1/...；只读接口
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        payload = None
    print(redact(f"http_status={status} body={raw[:2000]}"))
    # 断言示例（按用例预期改写）：status == 200 且 payload 业务 code / 关键字段符合预期
    # 脱敏后的证据写入 test/TC-xxx-response.json（仅落脱敏文本，不落 HEADERS/TOKEN）
```

## 3. curl 快速检查（只读）

```bash
curl -sS -o /tmp/selftest-body.json -w "http_status=%{http_code}\n" \
  -H "Authorization: ${SELFTEST_TOKEN}" \
  "${SELFTEST_BASE_URL}/v1/...?zbId=${SELFTEST_ZBID}"
```

- 保存证据前先脱敏（可复用上面的 `redact` 逻辑，或至少逐项替换 token/cookie/手机号/邮箱/内网 IP）。
- 写接口（POST/PUT/DELETE 等）仅用于 `[写]` 用例，且执行前必须已获用户确认并记录恢复方式。

## 4. 断言清单（逐条对照用例预期）

- HTTP 状态码（200/401/403/404/500 等）与响应结构可解析（JSON）。
- 业务码/提示信息（如 `code`/`isok`/`msg`），以及关键 `dataObj` 字段、列表/分页结构。
- 副作用只读校验：DB 查询只用 SELECT/SHOW/DESCRIBE/EXPLAIN；工具优先 config `selftest.db`（`mysql-mcp` 经 `ToolSearch`+`DeferExecuteTool` 调用；`mysql-cli` 从环境变量取只读连接串；未配置时问用户，不猜连接）。
- 每条证据文件命名含用例编号并写入 test-report.md「证据」列；没有证据不得标「通过」。
