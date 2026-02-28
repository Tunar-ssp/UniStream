$ErrorActionPreference = "Stop"

$root = $PSScriptRoot
if (-not (Test-Path (Join-Path $root "bin\server.exe"))) {
    $candidate = (Resolve-Path (Join-Path $PSScriptRoot "..") -ErrorAction SilentlyContinue)
    if ($candidate) {
        $candPath = $candidate.Path
        if (Test-Path (Join-Path $candPath "bin\server.exe")) {
            $root = $candPath
        }
    }
}

Set-Location -Path $root

Remove-Item -Force -ErrorAction SilentlyContinue url.txt
Remove-Item -Force -ErrorAction SilentlyContinue pids.txt
Remove-Item -Force -ErrorAction SilentlyContinue *.log

Remove-Item -Force -ErrorAction SilentlyContinue Run_UniStream_Silent.ps1
Remove-Item -Force -ErrorAction SilentlyContinue Run_UniStream_Silent.vbs

$port = 8080
if ($env:UNISTREAM_PORT) { $port = [int]$env:UNISTREAM_PORT }

$selectedPort = $port
for ($i = 0; $i -lt 20; $i++) {
    $inUse = $false
    try {
        $inUse = @(Get-NetTCPConnection -LocalPort $selectedPort -State Listen -ErrorAction SilentlyContinue).Count -gt 0
    } catch {
        try {
            $inUse = Test-NetConnection -ComputerName 127.0.0.1 -Port $selectedPort -InformationLevel Quiet
        } catch { $inUse = $false }
    }
    if (-not $inUse) { break }
    $selectedPort++
}
$port = $selectedPort

$fps = 60
if ($env:UNISTREAM_FPS) { $fps = [int]$env:UNISTREAM_FPS }

$bitrate = 8000
if ($env:UNISTREAM_BITRATE) { $bitrate = [int]$env:UNISTREAM_BITRATE }

$env:UNISTREAM_ENABLE_SHUTDOWN = "1"

if (-not (Test-Path (Join-Path $root "bin\server.exe"))) {
    throw "Missing bin\server.exe (run Pack_Portable.bat)."
}
if (-not (Test-Path (Join-Path $root "bin\unistream.exe"))) {
    throw "Missing bin\unistream.exe (run Pack_Portable.bat)."
}

$serverArgs = @("--host","0.0.0.0","--port","$port")
$serverExe = (Join-Path $root "bin\server.exe")
$serverProc = Start-Process -FilePath $serverExe -ArgumentList $serverArgs -WindowStyle Hidden -PassThru

$ready = $false
for ($i=0; $i -lt 60; $i++) {
    try {
        $ok = Test-NetConnection -ComputerName 127.0.0.1 -Port $port -InformationLevel Quiet
        if ($ok) { $ready = $true; break }
    } catch {}
    Start-Sleep -Milliseconds 200
}

if (-not $ready) {
    try { Stop-Process -Id $serverProc.Id -Force } catch {}
    throw "Server failed to start on port $port."
}

$wsUrl = "ws://127.0.0.1:$port/ws"
$streamerArgs = @($wsUrl,"--fps","$fps","--bitrate","$bitrate")
$streamerExe = (Join-Path $root "bin\unistream.exe")
$streamerProc = Start-Process -FilePath $streamerExe -ArgumentList $streamerArgs -WindowStyle Hidden -PassThru

$teacherUrl = "http://127.0.0.1:$port/?role=teacher"
try { Start-Process $teacherUrl } catch {}
