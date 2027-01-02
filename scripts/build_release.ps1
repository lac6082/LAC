# -*- coding: utf-8 -*-
<#
.SYNOPSIS
  Build LAC Windows executables (full + lite) from this repository and print SHA256 hashes.

.DESCRIPTION
  Run from the repository root (or anywhere - the script locates the repo root from $PSScriptRoot):
      powershell -ExecutionPolicy Bypass -File .\scripts\build_release.ps1
      powershell -ExecutionPolicy Bypass -File .\scripts\build_release.ps1 -SkipInstall
#>
param(
    [string]$Python = "",
    [switch]$SkipInstall,
    [switch]$SkipFull,
    [switch]$SkipLite,
    [string]$Version = "2.7.0"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $Root

if (-not $Python) {
    $candidate = Join-Path $Root ".venv\Scripts\python.exe"
    if (Test-Path -LiteralPath $candidate) {
        $Python = $candidate
    } else {
        $cmd = Get-Command python -ErrorAction SilentlyContinue
        if (-not $cmd) { throw "Python not found. Pass -Python <path-to-python.exe>." }
        $Python = $cmd.Source
    }
}
if (-not (Test-Path -LiteralPath $Python)) { throw "Python executable not found: $Python" }

Write-Host "== LAC $Version release build =="
Write-Host "Repo root : $Root"
Write-Host "Python    : $Python"

if (-not $SkipInstall) {
    Write-Host "== Installing build dependencies =="
    & $Python -m pip install -r (Join-Path $Root "requirements.txt")
    if ($LASTEXITCODE -ne 0) { throw "pip install requirements failed" }
    & $Python -m pip install "pyinstaller==6.22.3"
    if ($LASTEXITCODE -ne 0) { throw "pip install pyinstaller failed" }
    if (-not $SkipFull) {
        # Full build bundles OCR; ignore failures for optional packages.
        & $Python -m pip install "rapidocr-onnxruntime" "onnxruntime" "opencv-python-headless" "pymupdf" "shapely" "pyclipper"
    }
}

if (-not $SkipFull) {
    Write-Host "== Building full LAC.exe =="
    & $Python -m PyInstaller --noconfirm (Join-Path $Root "LAC.spec")
    if ($LASTEXITCODE -ne 0) { throw "Full build failed" }
}

if (-not $SkipLite) {
    Write-Host "== Building lite LAC.exe =="
    & $Python -m PyInstaller --noconfirm --distpath (Join-Path $Root "dist_lite") --workpath (Join-Path $Root "build_lite") (Join-Path $Root "LAC-lite.spec")
    if ($LASTEXITCODE -ne 0) { throw "Lite build failed" }
}

$outputs = @()
if (Test-Path -LiteralPath (Join-Path $Root "dist\LAC.exe")) { $outputs += Join-Path $Root "dist\LAC.exe" }
if (Test-Path -LiteralPath (Join-Path $Root "dist_lite\LAC.exe")) { $outputs += Join-Path $Root "dist_lite\LAC.exe" }

Write-Host "== Build outputs =="
foreach ($f in $outputs) {
    $item = Get-Item -LiteralPath $f
    $hash = (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash.ToLower()
    Write-Host ("{0}  {1} MB  SHA256={2}" -f $f, [math]::Round($item.Length / 1MB, 1), $hash)
}
