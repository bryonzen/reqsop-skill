# reqsop-skill 安装脚本（Windows PowerShell）
#
# 用法一（网络安装，PowerShell 执行）：
#   Set-ExecutionPolicy Bypass -Scope Process -Force
#   iwr <仓库RAW地址>/install/install.ps1 -UseBasicParsing | iex
# 用法二（本地仓库执行）：
#   git clone <仓库地址>; cd reqsop-skill; .\install\install.ps1
#
# 行为：
#   1. 定位仓库（网络执行时自动 clone 到临时目录）
#   2. 拷贝 skills/* 到 ~\.codebuddy\skills\（同名 skill 会被覆盖）
#   3. 首次安装时生成 ~\.codebuddy\reqsop-config.md（从 reqsop-config.template.md），需手动填写

$ErrorActionPreference = "Stop"

$RepoSsh = if ($env:REQSOP_REPO_URL) { $env:REQSOP_REPO_URL } else { "ssh://git@git-vz.flycat.tech:222/bryonz/reqsop-skill.git" }
$RepoHttps = if ($env:REQSOP_REPO_URL) { $env:REQSOP_REPO_URL } else { "https://git-vz.flycat.tech/bryonz/reqsop-skill.git" }
$SkillsDir = Join-Path $HOME ".codebuddy\skills"
$ConfigFile = Join-Path $HOME ".codebuddy\reqsop-config.md"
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
    Write-Host "[reqsop] 网络安装：clone 仓库到 $TmpDir"
    git clone --depth 1 $RepoSsh $TmpDir 2>$null
    if (-not (Test-Path $TmpDir)) { git clone --depth 1 $RepoHttps $TmpDir }
    if (-not (Test-Path $TmpDir)) {
        Write-Host "[reqsop] 错误：仓库 clone 失败，请检查网络/权限"
        exit 1
    }
    $RepoRoot = $TmpDir
}

# ---------- 安装 skills ----------
Write-Host "[reqsop] 安装 skills 到 $SkillsDir"
New-Item -ItemType Directory -Force -Path $SkillsDir | Out-Null
Get-ChildItem -Directory (Join-Path $RepoRoot "skills") | ForEach-Object {
    $target = Join-Path $SkillsDir $_.Name
    if (Test-Path $target) { Remove-Item -Recurse -Force $target }
    Copy-Item -Recurse -Force $_.FullName $target
    Write-Host "[reqsop]   已安装：$($_.Name)"
}

# ---------- 生成环境配置 ----------
if (Test-Path $ConfigFile) {
    Write-Host "[reqsop] 环境配置已存在：$ConfigFile（跳过生成）"
} else {
    Copy-Item (Join-Path $RepoRoot "reqsop-config.template.md") $ConfigFile
    Write-Host "[reqsop] 已生成环境配置模板：$ConfigFile"
    Write-Host "[reqsop] >>> 请编辑该文件填写实际配置（文档仓库、分支命名模板、规范文档等），未配置前 req-* skill 不会执行。"
}

# ---------- 清理临时目录 ----------
if ($TmpDir -and (Test-Path $TmpDir)) { Remove-Item -Recurse -Force $TmpDir }

Write-Host "[reqsop] 安装完成。"
