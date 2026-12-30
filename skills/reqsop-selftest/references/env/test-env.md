# 自测环境与页面入口

> 供 reqsop-selftest 使用：两种自测形态、本地接口 8080 启动、测试直播间 ID、`selftest` 配置项、页面入口与证据路径、前端子需求归属。
> 登录账号、Token 接口与浏览器自动登录 Cookie 见 `references/env/auth-and-token.md`；接口测试脚本模板见 `references/templates/api-test-script-template.md`。

## 一、两种自测形态

| 形态 | 测试对象 | 主要工具 | 说明 |
|------|----------|----------|------|
| 本地接口自测 | 本地启动的后端服务接口（workspace 内项目，如 `userlive`、`livepage`、`imliveweb` 等，本机端口**固定 8080**：`http://127.0.0.1:8080`） | `curl` / HTTP 脚本（模板见 `references/templates/api-test-script-template.md`） | 不依赖浏览器；按被测接口所属端获取 token，断言 HTTP/业务码/关键字段/只读副作用；8080 未启动时按下方「本地接口自测：8080 端口检查与启动」处理 |
| dev 环境模拟点击浏览器自测 | dev 环境页面（管理后台 / H5） | Playwright MCP / `agent-browser` 等模拟点击 | 打开 dev 页面 → snapshot → 点击/填表/切页 → 截图与抓包断言；登录态按 `references/env/auth-and-token.md` 自动注入 Cookie 或人工登录 |

两种形态都适用于「需求自测」与「冒烟巡检」；用户可指定只跑其中一种：
- `/rpx:selftest` 默认执行本地接口自测。
- `/rpx:selftest:dev` 执行 dev 环境模拟点击浏览器自测（跳过本地 8080 接口自测）。
- 需要同时执行两种形态时，用 `/rpx:selftest 接口+UI` 或「全量」。

## 二、本地接口自测：8080 端口检查与启动

- **端口固定 8080**：本地接口测试地址为 `http://127.0.0.1:8080`（配置 `selftest.localApiPort`，默认 `8080`）。
- **执行前检查**：先确认 8080 是否已监听（例如 `curl -sS -o /dev/null -w "%{http_code}" http://127.0.0.1:8080/`，或 Windows `netstat -ano | findstr :8080` / Linux `lsof -i :8080`）。
- **8080 未启动时**：
  1. 根据需求文档/README「上线清单 → 发版项目」和被测接口所属项目，定位需要启动的后端应用（项目/模块）；在对应项目中用 Grep 查找 `@SpringBootApplication` 注解类，记录启动类全限定名与所在模块。
  2. 将「8080 未启动 + 需要启动的应用（项目/模块 + 启动类）」提示给用户，请求确认或让用户自行启动。
  3. 用户同意或授权自动启动时：运行该 `@SpringBootApplication` 注解类的 `main` 方法（如模块内 `mvn spring-boot:run -pl <module>` / `mvn -f <module>/pom.xml spring-boot:run`，或 IDE 启动配置），以后台进程运行并记录 PID 与启动日志路径；轮询 8080 就绪（或日志出现 `Started <Application>`）后再执行接口用例。**Windows 下若启动日志出现 `MalformedInputException` / `YAMLException`（Nacos 下发的 YAML 含中文，JVM 默认 GBK 解码失败），启动时加 JVM 参数 `-Dfile.encoding=UTF-8`**（如 `mvn spring-boot:run "-Dspring-boot.run.jvmArguments=-Dfile.encoding=UTF-8"`）。
  4. 启动失败或 8080 被其他进程占用：停下来向用户报告对应应用与端口占用情况，**不要强杀非本 skill 启动的进程**。**启动日志会打印 Nacos 完整配置（可能含 Redis/DB 密码等敏感信息），禁止把原始日志复制到 `test/`/报告/对话中，只摘取脱敏后的异常摘要。**
- **测试中途服务停止**：若服务中途被停止/启动任务被用户取消，**不要擅自重启**；将剩余用例标为「阻塞/未执行」并说明原因，向用户确认是重新启动还是先输出部分报告。
- **收尾**：本 skill 自动启动的服务在测试结束后按记录的 PID 停止（用户明确要求保留时除外），并清理临时日志；用户自行启动的服务不擅自停止。

## 三、测试直播间 ID

- 配置文件 `selftest.zbId`，**默认 `792271987`**。
- 该值即测试直播间 ID，`zbId` / `liveId` / `lid` / `zid` 同值；未配置时按默认值使用，并在报告中注明。

## 四、配置项（`reqsop-config.yaml` → `selftest`）

```yaml
selftest:
  localApiPort: 8080                           # 本地接口自测端口固定 8080
  h5BaseUrl: https://wx-dev.vzan.com           # H5 测试域名（与管理台域名可能不同）
  h5Entry: /live/m/welfare/myCoinDetail?zbid=792271987  # 可选：具体需求页面入口，按需求文档/前端路由填写
  zbId: 792271987                              # 测试直播间 ID（zbId/liveId/lid/zid 同值）
  auth:
    baseUrl: https://liveauth-dev.vzan.com
    admin:
      tokenPath: /api/v1/login/get_token
      accountId: "<本地配置填写原始 accountId（UUID，与 UserCookieNew 同值）；兼容旧版 liveticket 快照>"
      securityLiveTicket: "<本地配置填写 dev AES 密钥，敏感，禁止提交仓库>"
      # 配置 securityLiveTicket 后动态生成 liveticket；未配置时 accountId 视为静态 liveticket（48h 过期）
      origin: https://live-dev.vzan.com
      # dev 页面自动登录 Cookie：liveticket=<当前可用liveticket>；UserCookieNew=accountId（同值，无需额外配 userCookieNew）
    h5:
      tokenPath: /api/v1/login/get_wx_token
      origin: https://wx-dev.vzan.com
      pageUrl: https://wx-dev.vzan.com/live/page/1275619184   # 按实际测试 H5 页面替换
      encryptUserId: <本地配置 encryptUserId>
      accounts:                                 # 可选测试账号（按角色/用户ID选择）
        - { name: 伟军, encryptUserId: <本地配置 encryptUserId>, role: 超管 代理员, userId: 150307851 }
        - { name: 益强, encryptUserId: <本地配置 encryptUserId>, role: 超管 管理员, userId: 372838716 }
        - { name: 佳鑫, encryptUserId: <本地配置 encryptUserId>, role: 普通用户, userId: 26793125 }
        - { name: 尹智, encryptUserId: <本地配置 encryptUserId>, role: 普通用户, userId: 373475595 }
        - { name: 丽兰, encryptUserId: <本地配置 encryptUserId>, role: 普通用户, userId: 349283250 }
  login:
    mode: manual
    credentialEnv: ""
    storageState: ""
    accountHint: ""
  db:
    tool: none
    readonlyUrlEnv: ""
    database: ""
```

> 真实 `userCookieNew` 等登录凭据只写本地 `~/.reqsop/reqsop-config.yaml`（该本地配置加入 `.gitignore`），仓库模板/文档只保留占位符；token 运行时获取，不落盘、不入库。

## 五、页面入口与证据路径

- **管理台（admin）**：`selftest.webBaseUrl` + `selftest.adminEntry`（如 `https://live-dev.vzan.com` + `/admin/index.html?zbid=792271987`），登录后可用 hash 路由直达页面（如 `#/Marketing/CoinMall/Index`）。
- **H5**：域名取 `selftest.h5BaseUrl`（dev 通常 `https://wx-dev.vzan.com`，与管理台可能是不同子域）；具体页面路径从需求文档/前端项目路由补齐，注意 history 路由 base（如 `vzanlivemobile` 的 `/live/m`）+ 查询参数 `zbid`（如 `https://wx-dev.vzan.com/live/m/welfare/myCoinDetail?zbid=792271987`）。
- **证据截图**：Playwright MCP 的 `browser_take_screenshot` 只能写当前工作区允许路径（如 `.playwright-mcp/`），不能直接写文档仓库绝对路径；先保存到工作区临时路径，再复制到 `<需求目录>/test/`，报告中用 `test/xxx.png` 引用。

## 六、前端子需求归属

- 按 README「发版项目」/design「涉及项目」确认前端是否由独立子需求负责、是否在本次发版范围/已部署。
- 若前端不在本次发版范围或尚未上线，UI 缺口/失败在报告中标注「阻塞/待前端上线」并注明前端子需求 ID，不当作本次后端代码缺陷。

## 七、环境配置解析与预检（Step 0 配套）

**config 解析顺序（命中即用）**：
1. 环境变量 `REQSOP_CONFIG` 指定的路径；
2. 套件 CLI 可用时 `reqsop config` 输出的生效配置路径与关键路径（已全局安装直接 `reqsop config`；否则 Windows PowerShell 用 `node "$env:USERPROFILE\.reqsop\bin\reqsop.js" config`，Git Bash/macOS 用 `node "$HOME/.reqsop/bin/reqsop.js" config`，**不要写 `~`，PowerShell 不会展开**）；
3. 从当前工作目录逐级向上查找 `.reqsop/reqsop-config.yaml`（越近优先级越高）：
   - bash/zsh：`d="$(pwd)"; while :; do [ -f "$d/.reqsop/reqsop-config.yaml" ] && { echo "$d/.reqsop/reqsop-config.yaml"; break; }; [ "$d" = "/" ] && { echo "$HOME/.reqsop/reqsop-config.yaml"; break; }; d="$(dirname "$d")"; done`
   - Windows PowerShell：`$d=(Get-Location).Path; while($true){$c=Join-Path $d ".reqsop\reqsop-config.yaml"; if(Test-Path $c){$c;break}; $p=Split-Path $d; if($p -eq $d){Join-Path $env:USERPROFILE ".reqsop\reqsop-config.yaml";break}; $d=$p}`
4. 兜底 `~/.reqsop/reqsop-config.yaml`；
5. 仅以上均未命中时兼容旧路径：`<项目>/.codebuddy/reqsop/reqsop-config.yaml`、`reqsop/reqsop-config.yaml`、`~/.codebuddy/reqsop/reqsop-config.yaml`、`~/.claude/reqsop/reqsop-config.yaml`。**禁止用 Glob/Grep/find 递归搜索配置文件**。

**预检脚本（执行前先跑，避免写完整用例后才发现登录/环境阻塞）**：

```bash
node scripts/preflight-dev.mjs [--mode dev|api|both] [--zb-id <id>] [--admin-url <url>] [--h5-url <url>] [--skip-admin] [--skip-h5] [--json]
```

- `--mode dev`（默认）：读 config → 生成 admin `liveticket`（配置了 `securityLiveTicket` 则动态生成，否则用静态 `accountId`）并 POST `get_token` 校验、POST `get_wx_token` 校验 `selftest.auth.h5.encryptUserId`，检查 `playwrightRunner` 是否可解析 playwright-core（缺失时自动 `npm install playwright-core` 到 `~/.reqsop/playwright`，仅 npm 包不下载浏览器；`--no-auto-install` 禁用），并 GET 管理台/H5 页面 URL 是否可达。
- `--mode api`：额外/单独检查 `http://127.0.0.1:<selftest.localApiPort>`（默认 8080）是否监听。
- `--mode both`：dev + api 全量。
- 输出只含 `[OK]/[WARN]/[BLOCKED]/[SKIP]` 与中文提示，**不打印 accountId/token/userCookieNew**；存在阻塞项退出码 1。
- 使用建议：在 Step 2 读文档/写 `test-cases.md` **之前**运行；管理台 `BLOCKED: 凭证已过期` 时：
  - 旧版静态 `accountId` 快照（48h 过期）→ 请用户改为 `accountId`（原始 UUID）+ `securityLiveTicket`（dev 密钥，敏感仅本地配置），或重新复制当前登录态 liveticket；
  - 已配置 `securityLiveTicket` 仍失败 → 请用户核对 `accountId`/`securityLiveTicket` 是否属于当前 dev 环境；或确认「本轮跳过管理台」。
- 当前 `liveticket` 也可用 `node scripts/liveticket.mjs --json`（默认读 config）按 `setLoginCookie` 规则生成，用于浏览器 Cookie 注入或调试 get_token（敏感，禁止写入报告/证据）。

