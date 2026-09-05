# reqsop-skill 安装脚本（Windows PowerShell）
#
# 用法一（网络安装，PowerShell 执行）：
#   Set-ExecutionPolicy Bypass -Scope Process -Force
#   iwr <仓库RAW地址>/install/install.ps1 -UseBasicParsing | iex
# 用法二（本地仓库执行）：
#   git clone <仓库地址>; cd reqsop-skill; .\install\install.ps1
#
# 可选环境变量：
#   REQSOP_TARGET  安装目标产品：codebuddy / claude / 自定义目录绝对路径（缺省时交互选择）
#
# 行为：
#   1. 定位仓库（网络执行时自动 clone 到临时目录）
#   2. 选择目标产品，拷贝 skills/* 到对应 skills 目录（同名 skill 会被覆盖），拷贝 commands/rpx/* 到对应 commands 目录（/rpx:xxx 命令别名）
#   3. 首次安装时在目标产品配置目录的 reqsop/ 子目录生成 reqsop-config.md；重装时仅当模板内容变化（指纹 hash 对比）才备份重置（*.bak+时间戳），否则保留用户配置

$ErrorActionPreference = "Stop"

$RepoSsh = if ($env:REQSOP_REPO_URL) { $env:REQSOP_REPO_URL } else { "ssh://git@git-vz.flycat.tech:222/skills/reqsop-skill.git" }
$RepoHttps = if ($env:REQSOP_REPO_URL) { $env:REQSOP_REPO_URL } else { "https://git-vz.flycat.tech/skills/reqsop-skill.git" }
$TmpDir = $null

# ---------- 定位仓库根目录 ----------
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = $null

if (Test-Path (Join-Path $ScriptDir "..\reqsop-config.template.md")) {
    # 本地仓库内执行
    $RepoRoot = (Resolve-Path (Join-Path $ScriptDir "..")).Path
} else {
    # 网络执行：clone 到临时目录
    $TmpDir = Join-Path $env:TEMP ("reqsop-skill-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
    Write-Host "[reqsop-skill] 网络安装：clone 仓库到 $TmpDir"
    git clone --depth 1 $RepoSsh $TmpDir 2>$null
    if (-not (Test-Path $TmpDir)) { git clone --depth 1 $RepoHttps $TmpDir }
    if (-not (Test-Path $TmpDir)) {
        Write-Host "[reqsop-skill] 错误：仓库 clone 失败，请检查网络/权限"
        exit 1
    }
    $RepoRoot = $TmpDir
}

# ---------- 选择安装目标产品 ----------
$Target = $env:REQSOP_TARGET
if ($Target -and $Target -ieq "codebuddy") { $Target = Join-Path $HOME ".codebuddy\skills" }
if ($Target -and $Target -ieq "claude") { $Target = Join-Path $HOME ".claude\skills" }
if (-not $Target) {
    Write-Host "[reqsop-skill] 请选择安装目标产品："
    Write-Host "  1) CodeBuddy Code (~\.codebuddy\skills)"
    Write-Host "  2) Claude Code (~\.claude\skills)"
    Write-Host "  3) 自定义目录"
    $choice = Read-Host "输入序号 [默认 1]"
    if (-not $choice) { $choice = "1" }
    switch ($choice) {
        "1" { $Target = Join-Path $HOME ".codebuddy\skills" }
        "2" { $Target = Join-Path $HOME ".claude\skills" }
        "3" {
            $Target = Read-Host "输入 skills 安装目录（绝对路径）"
            if (-not $Target) { Write-Host "[reqsop-skill] 错误：目录不能为空"; exit 1 }
        }
        default { $Target = Join-Path $HOME ".codebuddy\skills" }
    }
}
$SkillsDir = $Target
$ConfigDir = Join-Path (Split-Path -Parent $SkillsDir) "reqsop"
$ConfigFile = Join-Path $ConfigDir "reqsop-config.md"

# ---------- 安装 skills ----------
Write-Host "[reqsop-skill] 安装 skills 到 $SkillsDir"
New-Item -ItemType Directory -Force -Path $SkillsDir | Out-Null
Get-ChildItem -Directory (Join-Path $RepoRoot "skills") | ForEach-Object {
    $target = Join-Path $SkillsDir $_.Name
    if (Test-Path $target) { Remove-Item -Recurse -Force $target }
    Copy-Item -Recurse -Force $_.FullName $target
    Write-Host "[reqsop-skill]   已安装：$($_.Name)"
}

# ---------- 安装 /rpx:xxx 命令别名（commands/rpx -> 目标产品 commands 目录） ----------
$CommandsDir = Join-Path (Split-Path -Parent $SkillsDir) "commands"
$RpxCommandsSource = Join-Path $RepoRoot "commands\rpx"
if (Test-Path $RpxCommandsSource) {
    Write-Host "[reqsop-skill] 安装命令别名到 $CommandsDir\rpx"
    New-Item -ItemType Directory -Force -Path $CommandsDir | Out-Null
    $RpxCommandsTarget = Join-Path $CommandsDir "rpx"
    if (Test-Path $RpxCommandsTarget) { Remove-Item -Recurse -Force $RpxCommandsTarget }
    Copy-Item -Recurse -Force $RpxCommandsSource $RpxCommandsTarget
    Write-Host "[reqsop-skill]   已安装：/rpx:explore /rpx:design /rpx:apply /rpx:resume /rpx:commit"
}

# ---------- 生成环境配置（交互式填入，回车使用默认值；仅模板内容变化时才备份重置） ----------
New-Item -ItemType Directory -Force -Path $ConfigDir | Out-Null
$TemplateFile = Join-Path $RepoRoot "reqsop-config.template.md"
$HashFile = "$ConfigFile.hash"
$Fingerprint = (Get-FileHash $TemplateFile -Algorithm MD5).Hash

# 交互填入环境配置：每项回车使用默认值；默认值优先取自备份配置，否则用内置默认
function Configure-Config {
    param([string]$Backup)
    $dLocal = ""; $dRemote = ""; $dBranch = "main"; $dWs = ""; $dUser = ""; $dTapd = "false"; $dWsid = ""; $dLang = "zh-CN"
    if ($Backup -and (Test-Path $Backup)) {
        $c = Get-Content $Backup
        $m = $c | Select-String '^- 本地路径：(.*)$'
        if ($m) { $dLocal = $m.Matches[0].Groups[1].Value.Trim() }
        $m = $c | Select-String '^- 远程地址：(.*)$'
        if ($m) { $dRemote = $m.Matches[0].Groups[1].Value.Trim() }
        $m = $c | Select-String '^- 主分支：(.*)$'
        if ($m) { $dBranch = $m.Matches[0].Groups[1].Value.Trim() }
        $m = $c | Select-String '^- 工作区根目录'
        if ($m) { $dWs = ($m.Line -replace '^- 工作区根目录[^：]*：', '').Trim() }
        $m = $c | Select-String '^- 文档语言：(.*)$'
        if ($m) { $dLang = $m.Matches[0].Groups[1].Value.Trim() }
        $m = $c | Select-String '^- workspace_id：(.*)$'
        if ($m) { $dWsid = $m.Matches[0].Groups[1].Value.Trim() }
        if ($c | Select-String '^- enabled：true') { $dTapd = "true" }
    }
    $gu = git config --get user.name 2>$null
    if ($gu) { $dUser = ($gu -replace '[@&|]', '').Trim() }
    Write-Host "[reqsop-skill] 环境配置交互填入（直接回车使用 [ ] 内默认值；编码规范默认不配置，可稍后编辑配置文件第 4 节）"
    $v = Read-Host "需求文档仓库本地路径 [$dLocal]"
    if ($v) { $dLocal = $v }
    $v = Read-Host "需求文档仓库远程地址 [$dRemote]"
    if ($v) { $dRemote = $v }
    $v = Read-Host "需求文档仓库主分支 [$dBranch]"
    if ($v) { $dBranch = $v }
    $v = Read-Host "项目工作区根目录 [$dWs]"
    if ($v) { $dWs = $v }
    $v = Read-Host "分支命名模板中的用户名 {user} [$dUser]"
    if ($v) { $dUser = $v }
    $v = Read-Host "启用 TAPD（true/false） [$dTapd]"
    if ($v) { $dTapd = $v }
    if ($dTapd -eq "true") {
        $v = Read-Host "TAPD workspace_id [$dWsid]"
        if ($v) { $dWsid = $v }
    }
    $v = Read-Host "文档语言 [$dLang]"
    if ($v) { $dLang = $v }
    Get-Content $TemplateFile | ForEach-Object {
        $line = $_
        $line = $line -replace '^- 本地路径：.*$', "- 本地路径：$dLocal"
        $line = $line -replace '^- 远程地址：.*$', "- 远程地址：$dRemote"
        $line = $line -replace '^- 主分支：.*$', "- 主分支：$dBranch"
        $line = $line -replace '^- 工作区根目录.*$', "- 工作区根目录：$dWs"
        $line = $line -replace '^- 功能分支命名模板：.*$', "- 功能分支命名模板：{$dUser}/{feature|hotfix}_{yyyyMMdd}_{需求名}（{user}=$dUser）"
        $line = $line -replace '^- 环境分支清单.*$', "- 环境分支清单：master, pre, dev, test"
        $line = $line -replace '^- commit 格式：.*$', "- commit 格式：{type}: {需求名} #{短ID}-{描述}"
        $line = $line -replace '^- commit type 枚举：.*$', "- commit type 枚举：feat, fix, chore, log, refactor"
        $line = $line -replace '^- enabled：.*$', "- enabled：$dTapd"
        $line = $line -replace '^- workspace_id：.*$', "- workspace_id：$dWsid"
        $line = $line -replace '^- 文档语言：.*$', "- 文档语言：$dLang"
        $line
    } | Set-Content -Path $ConfigFile
    Set-Content -Path $HashFile -Value $Fingerprint
}

if (Test-Path $ConfigFile) {
    $Stored = ""
    if (Test-Path $HashFile) { $Stored = (Get-Content $HashFile -Raw).Trim() }
    if ($Stored -eq $Fingerprint) {
        Write-Host "[reqsop-skill] 环境配置已存在且模板未变化：$ConfigFile（保留用户配置）"
    } elseif ($Stored -eq "") {
        Set-Content -Path $HashFile -Value $Fingerprint
        Write-Host "[reqsop-skill] 保留现有配置：$ConfigFile（已建立模板基线，之后的模板更新才会触发交互与备份）"
    } else {
        $Backup = "$ConfigFile.bak" + (Get-Date -Format "yyyyMMddHHmmss")
        Move-Item $ConfigFile $Backup
        Configure-Config $Backup
        Write-Host "[reqsop-skill] 已安装新配置并完成交互填入（原配置备份：$Backup，实际值可从备份参考）"
    }
} else {
    Configure-Config ""
    Write-Host "[reqsop-skill] 环境配置已生成：$ConfigFile（[待填写] 项可随时编辑补全）"
}

# ---------- 清理临时目录 ----------
if ($TmpDir -and (Test-Path $TmpDir)) { Remove-Item -Recurse -Force $TmpDir }

Write-Host "[reqsop-skill] 安装完成。"
