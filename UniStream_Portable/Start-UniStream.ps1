<#
.SYNOPSIS
    Start UniStream — launches the signaling server and opens the browser.

.DESCRIPTION
    One-click launcher for UniStream Portable.
    - Starts bin\server.exe on port 8080
    - Starts bin\unistream.exe (the screen streamer) if present
    - Opens the default browser to the studio page
#>

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$binDir = Join-Path $scriptDir "bin"

$port = 8080
$env:UNISTREAM_ENABLE_SHUTDOWN = "1"

Write-Host ""
Write-Host "  ╔══════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "  ║       UniStream Portable v2.0        ║" -ForegroundColor Cyan
Write-Host "  ╚══════════════════════════════════════╝" -ForegroundColor Cyan
Write-Host ""

# ── Start signaling server ───────────────────────────────────────
$serverExe = Join-Path $binDir "server.exe"
if (-not (Test-Path $serverExe)) {
    Write-Host "ERROR: server.exe not found in bin\" -ForegroundColor Red
    Read-Host "Press Enter to exit"
    exit 1
}

Write-Host "Starting signaling server on port $port..." -ForegroundColor Green
$serverProc = Start-Process -FilePath $serverExe `
    -ArgumentList "--host", "0.0.0.0", "--port", $port `
    -PassThru -WindowStyle Minimized

Start-Sleep -Seconds 2

# ── Start streamer (if available) ────────────────────────────────
$streamerExe = Join-Path $binDir "unistream.exe"
$streamerProc = $null
if (Test-Path $streamerExe) {
    Write-Host "Starting screen streamer..." -ForegroundColor Green
    $streamerProc = Start-Process -FilePath $streamerExe `
        -ArgumentList "ws://localhost:${port}/ws" `
        -PassThru -WindowStyle Minimized
} else {
    Write-Host "Streamer not found — server-only mode" -ForegroundColor Yellow
}

# ── Open browser ─────────────────────────────────────────────────
$url = "http://localhost:${port}?role=teacher"
Write-Host "Opening browser: $url" -ForegroundColor Cyan
Start-Process $url

Write-Host ""
Write-Host "UniStream is running. Press Ctrl+C or close this window to stop." -ForegroundColor Cyan
Write-Host ""

# ── Wait for server to exit ──────────────────────────────────────
try {
    $serverProc.WaitForExit()
} finally {
    if ($streamerProc -and -not $streamerProc.HasExited) {
        Write-Host "Stopping streamer..." -ForegroundColor Yellow
        $streamerProc.Kill()
    }
}

Write-Host "UniStream stopped." -ForegroundColor Gray
