<#
.SYNOPSIS
    Silent launcher for UniStream.
    Checks if server is active; if not, starts it hidden.
#>

$port = 8080
$url = "http://localhost:$port?role=teacher"
$binDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$serverExe = Join-Path $binDir "server.exe"
$streamerExe = Join-Path $binDir "unistream.exe"

# 1. Check if server is already running
$isRunning = $false
try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $connect = $tcp.BeginConnect("127.0.0.1", $port, $null, $null)
    $wait = $connect.AsyncWaitHandle.WaitOne(200, $false)
    if ($wait -and $tcp.Connected) {
        $isRunning = $true
    }
    $tcp.Close()
} catch {
    $isRunning = $false
}

if ($isRunning) {
    # Just redirect to browser
    Start-Process $url
    exit 0
}

# 2. Start server hidden
if (Test-Path $serverExe) {
    $env:UNISTREAM_ENABLE_SHUTDOWN = "1"
    Start-Process -FilePath $serverExe -ArgumentList "--host", "0.0.0.0", "--port", "$port" -WindowStyle Hidden
    Start-Sleep -Seconds 1
}

# 3. Start streamer hidden
if (Test-Path $streamerExe) {
    Start-Process -FilePath $streamerExe -ArgumentList "ws://localhost:$port/ws" -WindowStyle Hidden
}

# 4. Open browser
Start-Process $url
exit 0
