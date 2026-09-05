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
#   2. 选择目标产品，拷贝 skills/* 到对应 skills 目录（同名 skill 会被覆盖）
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

# ---------- 生成环境配置（仅模板内容变化时才备份重置） ----------
New-Item -ItemType Directory -Force -Path $ConfigDir | Out-Null
$TemplateFile = Join-Path $RepoRoot "reqsop-config.template.md"
$HashFile = "$ConfigFile.hash"
$Fingerprint = (Get-FileHash $TemplateFile -Algorithm MD5).Hash
if (Test-Path $ConfigFile) {
    $Stored = ""
    if (Test-Path $HashFile) { $Stored = (Get-Content $HashFile -Raw).Trim() }
    if ($Stored -eq $Fingerprint) {
        Write-Host "[reqsop-skill] 环境配置已存在且模板未变化：$ConfigFile（保留用户配置）"
    } elseif ($Stored -eq "") {
        Set-Content -Path $HashFile -Value $Fingerprint
        Write-Host "[reqsop-skill] 保留现有配置：$ConfigFile（已建立模板基线，之后的模板更新才会触发备份重置）"
    } else {
        $Backup = "$ConfigFile.bak" + (Get-Date -Format "yyyyMMddHHmmss")
        Move-Item $ConfigFile $Backup
        Copy-Item $TemplateFile $ConfigFile
        Set-Content -Path $HashFile -Value $Fingerprint
        Write-Host "[reqsop-skill] 检测到配置模板已更新，原配置已备份为：$Backup"
        Write-Host "[reqsop-skill] 已安装新配置模板：$ConfigFile（请将备份中的实际值迁移到新配置）"
    }
} else {
    Copy-Item $TemplateFile $ConfigFile
    Set-Content -Path $HashFile -Value $Fingerprint
    Write-Host "[reqsop-skill] 已生成环境配置模板：$ConfigFile"
    Write-Host "[reqsop-skill] >>> 请编辑该文件填写实际配置，未配置前相关 skill 不会执行（如套件有此约定）。"
}

# ---------- 清理临时目录 ----------
if ($TmpDir -and (Test-Path $TmpDir)) { Remove-Item -Recurse -Force $TmpDir }

Write-Host "[reqsop-skill] 安装完成。"
