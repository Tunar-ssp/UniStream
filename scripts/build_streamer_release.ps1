$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $root

Write-Host "[scripts] Building streamer Release" -ForegroundColor Cyan

cmake --build (Join-Path $root "streamer\build") --config Release
