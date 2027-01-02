# LAC 发布包代码签名脚本（需自备代码签名证书）
# 用法示例：
#   1) 使用 PFX 证书：
#      $env:LAC_PFX_PATH = "D:\certs\lac.pfx"; $env:LAC_PFX_PASSWORD = "密码"; .\sign_release.ps1
#   2) 使用已安装到证书存储的证书：
#      $env:LAC_CERT_THUMBPRINT = "证书指纹"; .\sign_release.ps1
# 未配置证书时脚本只做检查并给出说明，不会修改任何文件。
param(
    [string]$Root = $PSScriptRoot,
    [string]$PfxPath = $env:LAC_PFX_PATH,
    [string]$PfxPassword = $env:LAC_PFX_PASSWORD,
    [string]$Thumbprint = $env:LAC_CERT_THUMBPRINT,
    [string]$TimestampUrl = "http://timestamp.digicert.com"
)
$ErrorActionPreference = "Stop"
$root = $Root
$targets = @(
    (Join-Path $root "dist\LAC.exe"),
    (Join-Path $root "dist_lite\LAC.exe"),
    (Join-Path $root "installer_out\LAC-Setup-2.5.0.exe"),
    (Join-Path $root "installer_out\LAC-Setup-2.5.0-Lite.exe")
) | Where-Object { Test-Path -LiteralPath $_ }

if (-not $targets) { Write-Host "没有找到可签名的发布文件。"; exit 1 }

$signtool = $null
$candidates = @(
    "C:\Program Files (x86)\Windows Kits\10\bin\10.0.22621.0\x64\signtool.exe",
    "C:\Program Files (x86)\Windows Kits\10\bin\10.0.26100.0\x64\signtool.exe"
)
foreach ($c in $candidates) { if (Test-Path -LiteralPath $c) { $signtool = $c; break } }
if (-not $signtool) {
    $cmd = Get-Command signtool.exe -ErrorAction SilentlyContinue
    if ($cmd) { $signtool = $cmd.Source }
}
if (-not $signtool) {
    Write-Host "未找到 signtool.exe。请安装 Windows SDK 后重试，或安装证书后手动签名。"
    Write-Host "目标文件："; $targets | ForEach-Object { Write-Host "  $_" }
    exit 2
}

if ($PfxPath) {
    if (-not (Test-Path -LiteralPath $PfxPath)) { throw "找不到 PFX 证书：$PfxPath" }
    foreach ($f in $targets) {
        & $signtool sign /fd SHA256 /tr $TimestampUrl /td SHA256 /f $PfxPath /p $PfxPassword $f
        if ($LASTEXITCODE -ne 0) { throw "签名失败：$f" }
    }
} elseif ($Thumbprint) {
    foreach ($f in $targets) {
        & $signtool sign /fd SHA256 /tr $TimestampUrl /td SHA256 /sha1 $Thumbprint $f
        if ($LASTEXITCODE -ne 0) { throw "签名失败：$f" }
    }
} else {
    Write-Host "未提供签名证书。当前环境没有可用的代码签名证书，无法消除 Windows SmartScreen 的“未知发布者”提示。"
    Write-Host "请设置 LAC_PFX_PATH + LAC_PFX_PASSWORD 或 LAC_CERT_THUMBPRINT 后重新运行本脚本。"
    Write-Host "待签名文件："; $targets | ForEach-Object { Write-Host "  $_" }
    exit 0
}

foreach ($f in $targets) {
    & $signtool verify /pa $f
    if ($LASTEXITCODE -ne 0) { throw "签名校验失败：$f" }
}
Write-Host "签名并校验完成：$($targets.Count) 个文件。"
