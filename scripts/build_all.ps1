$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $root

Write-Host "[scripts] Build all" -ForegroundColor Cyan

$python = $env:PYTHON
if ([string]::IsNullOrWhiteSpace($python)) { $python = "python" }

# ── 1. Build server.exe (PyInstaller) ────────────────────────────
& (Join-Path $root "scripts\build_server_exe.ps1")

if (-not (Test-Path (Join-Path $root "dist\server.exe"))) {
    throw "Server build did not produce dist\server.exe"
}

# ── 2. Configure + build native streamer (Release) ──────────────
$skipStreamer = $env:UNISTREAM_SKIP_STREAMER_BUILD

if ([string]::IsNullOrWhiteSpace($skipStreamer) -or $skipStreamer -eq "0") {
    $buildDir = Join-Path $root "streamer\build"
    if (Test-Path $buildDir) {
        Write-Host "[scripts] Clearing old CMake build cache" -ForegroundColor Yellow
        Remove-Item -Force -Recurse $buildDir
    }
    New-Item -ItemType Directory -Force -Path $buildDir | Out-Null

    # Auto-detect vcpkg toolchain
    $cmakeExtra = @()
    $vcpkgRoot = $env:VCPKG_ROOT
    if ([string]::IsNullOrWhiteSpace($vcpkgRoot) -and (Test-Path "C:\Users\Tunar\vcpkg")) {
        $vcpkgRoot = "C:\Users\Tunar\vcpkg"
    }

    if (-not [string]::IsNullOrWhiteSpace($vcpkgRoot)) {
        $toolchain = Join-Path $vcpkgRoot "scripts\buildsystems\vcpkg.cmake"
        if (Test-Path $toolchain) {
            Write-Host "[scripts] Using vcpkg toolchain: $toolchain" -ForegroundColor Green
            $cmakeExtra += "-DCMAKE_TOOLCHAIN_FILE=$toolchain"
        } else {
            Write-Host "[scripts] VCPKG_ROOT is set but toolchain not found at $toolchain" -ForegroundColor Yellow
        }
    } else {
        Write-Host "[scripts] VCPKG_ROOT not set; CMake will use system-installed libs" -ForegroundColor Yellow
    }

    Write-Host "[scripts] Configuring CMake with UNISTREAM_NO_CONSOLE=ON"
    $cmakeExtra += "-DUNISTREAM_NO_CONSOLE=ON"
    cmake -S (Join-Path $root "streamer") -B $buildDir @cmakeExtra
    if ($LASTEXITCODE -ne 0) { throw "CMake configure failed (streamer)" }

    cmake --build $buildDir --config Release
    if ($LASTEXITCODE -ne 0) { throw "CMake build failed (streamer)" }
} else {
    Write-Host "[scripts] Skipping streamer build (UNISTREAM_SKIP_STREAMER_BUILD=$skipStreamer)" -ForegroundColor Yellow
}

Write-Host "[scripts] Build complete" -ForegroundColor Green
