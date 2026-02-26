$ErrorActionPreference = "Stop"

$wsUrl = $env:UNISTREAM_WS_URL
if ([string]::IsNullOrWhiteSpace($wsUrl)) {
    $wsUrl = "ws://localhost:8080/ws"
}

Write-Host "--- Starting UniStream (Windows) ---"
Write-Host "Signaling HTTP: http://localhost:8080"
Write-Host "Teacher UI:     http://localhost:8080/?role=teacher"

$python = $env:PYTHON
if ([string]::IsNullOrWhiteSpace($python)) {
    $python = "python"
}

$serverProc = Start-Process -FilePath $python -ArgumentList @("-m","uvicorn","server:app","--host","0.0.0.0","--port","8080") -PassThru
Start-Sleep -Seconds 1

$exe = Join-Path -Path $PSScriptRoot -ChildPath "streamer\build\unistream.exe"
if (-not (Test-Path $exe)) {
    Write-Host "Streamer binary not found: $exe"
    Write-Host "Build it first from streamer\\build (cmake ..; cmake --build . --config Release)"
    Stop-Process -Id $serverProc.Id -Force
    exit 1
}

$streamerProc = Start-Process -FilePath $exe -ArgumentList @($wsUrl,"--fps","30","--bitrate","4000") -PassThru

Write-Host "Server PID:   $($serverProc.Id)"
Write-Host "Streamer PID: $($streamerProc.Id)"
Write-Host "Press Ctrl+C to stop."

try {
    Wait-Process -Id $serverProc.Id
} finally {
    if (!$serverProc.HasExited) { Stop-Process -Id $serverProc.Id -Force }
    if (!$streamerProc.HasExited) { Stop-Process -Id $streamerProc.Id -Force }
}
