$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $root

Write-Host "[scripts] Packing UniStream_Portable" -ForegroundColor Cyan

cmd /c (Join-Path $root "Pack_Portable.bat")
