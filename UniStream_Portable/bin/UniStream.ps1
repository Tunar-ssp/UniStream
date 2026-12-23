# UniStream Portable Launcher
$ErrorActionPreference = "Continue"
$port = 8080
$url = "http://localhost:$($port)?role=teacher&share=false"
$binDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$serverExe = Join-Path $binDir "server.exe"
$streamerExe = Join-Path $binDir "unistream.exe"
$logFile = Join-Path $env:TEMP "unistream_portable_$(Get-Date -Format 'yyyyMMdd').log"

function Write-Log {
    param([string]$Message, [string]$Level = "INFO")
    $timestamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    $entry = "[$timestamp] [$Level] $Message"
    try { Add-Content -Path $logFile -Value $entry -EA Stop } catch { Write-Host $entry }
    if ($Level -eq "ERROR") { Write-Host $entry -ForegroundColor Red }
    elseif ($Level -eq "WARNING") { Write-Host $entry -ForegroundColor Yellow }
    else { Write-Host $entry -ForegroundColor Green }
}

function Test-Requirements {
    Write-Log "========== VALIDATING REQUIREMENTS =========="
    $allValid = $true
    if (-not (Test-Path $binDir)) { 
        Write-Log "ERROR: Bin directory not found: $binDir" "ERROR"; $allValid = $false 
    } else {
        Write-Log "Bin directory: $binDir"
    }
    if (-not (Test-Path $serverExe)) { 
        Write-Log "ERROR: server.exe not found" "ERROR"; $allValid = $false 
    } else {
        Write-Log "OK: server.exe found"
    }
    if (-not (Test-Path $streamerExe)) { 
        Write-Log "ERROR: unistream.exe not found" "ERROR"; $allValid = $false 
    } else {
        Write-Log "OK: unistream.exe found"
    }
    if (-not $allValid) {
        Write-Log "VALIDATION FAILED" "ERROR"
        exit 1
    }
    Write-Log "========== VALIDATION PASSED =========="
}

function Test-ServerRunning {
    Write-Log "Checking if server is running on port $port..."
    $isRunning = $false
    try {
        $tcp = New-Object System.Net.Sockets.TcpClient
        $tcp.ConnectAsync("127.0.0.1", $port).Wait(500)
        if ($tcp.Connected) { 
            $tcp.Close()
            Write-Log "OK: Server already running"
            return $true 
        }
        $tcp.Close()
    } catch { 
        Write-Log "Server check error"
    }
    Write-Log "Server is not running"
    return $false
}

function Start-UniStreamServices {
    Write-Log "========== STARTING SERVICES =========="
    try {
        Write-Log "Starting server.exe..."
        $env:UNISTREAM_ENABLE_SHUTDOWN = "1"
        $serverProcess = Start-Process -FilePath $serverExe -ArgumentList "--host", "0.0.0.0", "--port", "$port" -WindowStyle Hidden -PassThru -ErrorAction Stop
        Write-Log "OK: Server started (PID: $($serverProcess.Id))"
        # The streamer gives up if the server is not listening yet.
        Wait-ServiceReady | Out-Null
    } catch {
        Write-Log "ERROR: Failed to start server: $($_.Exception.Message)" "ERROR"
        return $false
    }
    try {
        Write-Log "Starting unistream.exe..."
        $streamerProcess = Start-Process -FilePath $streamerExe -ArgumentList "ws://localhost:$port/ws" -WindowStyle Hidden -PassThru -ErrorAction Stop
        Write-Log "OK: Streamer started (PID: $($streamerProcess.Id))"
    } catch {
        Write-Log "ERROR: Failed to start streamer: $($_.Exception.Message)" "ERROR"
        return $false
    }
    Write-Log "========== SERVICES STARTED =========="
    return $true
}

function Open-Browser {
    param([string]$Url)
    Write-Log "Opening browser: $Url"
    
    # Method 1: Direct launch (most reliable)
    try {
        Start-Process $Url -ErrorAction Stop
        Write-Log "OK: Browser opened"
        return $true
    } catch {
        Write-Log "Direct launch failed"
    }
    
    # Method 2: Using registry to find default browser
    try {
        $browserPath = (Get-ItemProperty -Path "Registry::HKEY_CLASSES_ROOT\http\shell\open\command" -ErrorAction Stop)."(Default)"
        if ($browserPath) {
            $browserPath = $browserPath -replace '"%1"', '' -replace '"', ''
            Start-Process -FilePath $browserPath.Trim() -ArgumentList $Url -WindowStyle Hidden -ErrorAction Stop
            Write-Log "OK: Browser opened via registry"
            return $true
        }
    } catch {
        Write-Log "Registry method failed"
    }
    
    # Method 3: Try common browsers
    $browsers = @(
        "C:\Program Files\Google\Chrome\Application\chrome.exe",
        "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        "C:\Program Files\Mozilla Firefox\firefox.exe",
        "C:\Program Files (x86)\Mozilla Firefox\firefox.exe",
        "C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
    )
    
    foreach ($browser in $browsers) {
        if (Test-Path $browser) {
            try {
                Start-Process -FilePath $browser -ArgumentList $Url -WindowStyle Hidden -ErrorAction Stop
                Write-Log "OK: Browser opened via $browser"
                return $true
            } catch {
                continue
            }
        }
    }
    
    Write-Log "WARNING: Could not open browser" "WARNING"
    return $false
}

function Wait-ServiceReady {
    param([int]$MaxAttempts = 30)
    Write-Log "Waiting for server..."
    $attempt = 0
    while ($attempt -lt $MaxAttempts) {
        try {
            $tcp = New-Object System.Net.Sockets.TcpClient
            $tcp.ConnectAsync("127.0.0.1", $port).Wait(500)
            if ($tcp.Connected) { $tcp.Close(); Write-Log "OK: Server ready"; return $true }
            $tcp.Close()
        } catch { }
        $attempt++
        if ($attempt -lt $MaxAttempts) { Start-Sleep -Seconds 1 }
    }
    Write-Log "WARNING: Server timeout" "WARNING"
    return $false
}

Write-Log "========== UniStream Launcher Starting =========="
Write-Log ""

Test-Requirements
Write-Log ""

# Check if server is already running
$serverRunning = Test-ServerRunning
Write-Log ""

if ($serverRunning -eq $true) {
    Write-Log "Server is already running - just opening browser"
    Open-Browser $url
    Write-Log "Exiting launcher"
    exit 0
}

Write-Log "Starting services..."
$result = Start-UniStreamServices
if ($result -eq $false) {
    Write-Log "Failed to start services!" "ERROR"
    exit 1
}

Write-Log ""
Write-Log "Services started, waiting 3 seconds for server..."
Start-Sleep -Seconds 3

Write-Log "Checking if server is ready..."
$ready = Wait-ServiceReady

Write-Log "Opening browser to $url..."
Open-Browser $url

Write-Log "Done!"
exit 0