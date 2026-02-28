$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $root

Write-Host "[scripts] Safe cleanup (keeps venv/)" -ForegroundColor Cyan

$paths = @(
    (Join-Path $root "dist"),
    (Join-Path $root "build"),
    (Join-Path $root "__pycache__"),
    (Join-Path $root ".pytest_cache"),
    (Join-Path $root ".mypy_cache"),
    (Join-Path $root "streamer\build"),
    (Join-Path $root "streamer\CMakeFiles"),
    (Join-Path $root "streamer\cmake-build-debug"),
    (Join-Path $root "streamer\cmake-build-release")
)

foreach ($p in $paths) {
    if (Test-Path $p) {
        Write-Host "Removing: $p" -ForegroundColor DarkGray
        Remove-Item -Recurse -Force $p
    }
}

Get-ChildItem -Path $root -Filter "*.spec" -File -ErrorAction SilentlyContinue | ForEach-Object {
    Write-Host "Removing: $($_.FullName)" -ForegroundColor DarkGray
    Remove-Item -Force $_.FullName
}

Write-Host "[scripts] Cleanup complete" -ForegroundColor Green
