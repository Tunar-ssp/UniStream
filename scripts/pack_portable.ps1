$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $root

Write-Host "[scripts] Packing UniStream_Portable" -ForegroundColor Cyan

$dst = Join-Path $root "UniStream_Portable"
$bin = Join-Path $dst "bin"

# Ensure bin exists
if (-not (Test-Path $bin)) {
    New-Item -ItemType Directory -Force -Path $bin | Out-Null
}

# 1. server.exe
$serverExe = Join-Path $root "dist\server.exe"
if (-not (Test-Path $serverExe)) {
    throw "Missing dist\server.exe. Run scripts\build_all.ps1 first."
}
Copy-Item -Force $serverExe (Join-Path $bin "server.exe")

# 2. streamer + DLLs
$streamerDir = Join-Path $root "streamer\build\Release"
if (-not (Test-Path $streamerDir)) {
    $streamerDir = Join-Path $root "streamer\build"
}

$streamerExe = Join-Path $streamerDir "unistream.exe"
if (Test-Path $streamerExe) {
    Copy-Item -Force $streamerExe (Join-Path $bin "unistream.exe")
    $dlls = @("datachannel.dll", "juice.dll", "libcrypto-3-x64.dll", "libssl-3-x64.dll", "libx264-164.dll", "srtp2.dll")
    foreach ($d in $dlls) {
        $p = Join-Path $streamerDir $d
        if (Test-Path $p) { Copy-Item -Force $p (Join-Path $bin $d) }
    }
} else {
    Write-Host "[scripts] WARNING: unistream.exe not found. Binary-only package skip." -ForegroundColor Yellow
}

# 3. Launchers
$vbsSrc = Join-Path $root "scripts\UniStream.vbs"
$ps1Src = Join-Path $root "scripts\UniStream.ps1"

if (Test-Path $vbsSrc) { Copy-Item -Force $vbsSrc (Join-Path $dst "UniStream.vbs") }
if (Test-Path $ps1Src) { Copy-Item -Force $ps1Src (Join-Path $bin "UniStream.ps1") }

# 4. Cleanup legacy launchers from project root or portable root
$cleanup = @("Start-UniStream.ps1", "UniStream.ps1")
foreach ($f in $cleanup) {
    $p1 = Join-Path $root $f
    $p2 = Join-Path $dst $f
    if (Test-Path $p1) { Remove-Item -Force $p1 }
    # Only remove from $dst if it's not the VBS we just meant to put there
    if ($f -ne "UniStream.vbs" -and (Test-Path $p2)) { Remove-Item -Force $p2 }
}

Write-Host "[scripts] Portable pack complete!" -ForegroundColor Green
Write-Host "[scripts] Launcher: $dst\UniStream.vbs" -ForegroundColor Cyan
