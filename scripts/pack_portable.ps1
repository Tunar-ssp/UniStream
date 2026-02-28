$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $root

Write-Host "[scripts] Packing UniStream_Portable" -ForegroundColor Cyan

$dst = Join-Path $root "UniStream_Portable"
$bin = Join-Path $dst "bin"

if (-not (Test-Path $bin)) {
    New-Item -ItemType Directory -Force -Path $bin | Out-Null
}

# ── server.exe ───────────────────────────────────────────────────
$serverExe = Join-Path $root "dist\server.exe"
if (-not (Test-Path $serverExe)) {
    throw "Missing dist\server.exe. Run scripts\build_server_exe.ps1 first."
}
Copy-Item -Force $serverExe (Join-Path $bin "server.exe")

# ── streamer binary + DLLs ───────────────────────────────────────
$streamerDir = Join-Path $root "streamer\build\Release"
if (-not (Test-Path $streamerDir)) {
    $streamerDir = Join-Path $root "streamer\build"
}

$streamerExe = Join-Path $streamerDir "unistream.exe"
if (-not (Test-Path $streamerExe)) {
    Write-Host "[scripts] WARNING: Streamer binary not found at $streamerExe - skipping streamer files" -ForegroundColor Yellow
    Write-Host "[scripts] The portable package will only include the signaling server." -ForegroundColor Yellow
} else {
    Copy-Item -Force $streamerExe (Join-Path $bin "unistream.exe")

    $requiredDlls = @(
        "datachannel.dll",
        "juice.dll",
        "libcrypto-3-x64.dll",
        "libssl-3-x64.dll",
        "libx264-164.dll",
        "srtp2.dll"
    )

    foreach ($name in $requiredDlls) {
        $p = Join-Path $streamerDir $name
        if (Test-Path $p) {
            Copy-Item -Force $p (Join-Path $bin $name)
        } else {
            Write-Host "[scripts] WARNING: Optional DLL not found: $p" -ForegroundColor Yellow
        }
    }
}

# ── Copy launcher ────────────────────────────────────────────────
$launcherSrc = Join-Path $root "UniStream_Portable\Start-UniStream.ps1"
if (-not (Test-Path $launcherSrc)) {
    # Will be created by the build process
    Write-Host "[scripts] Launcher not found; skipping copy" -ForegroundColor Yellow
}

Write-Host "[scripts] Portable pack complete: $dst" -ForegroundColor Green
