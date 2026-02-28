$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $root

Write-Host "[scripts] Building server.exe" -ForegroundColor Cyan

$python = $env:PYTHON
if ([string]::IsNullOrWhiteSpace($python)) { $python = "python" }

& $python -m pip install -U pip
& $python -m pip install -U pyinstaller
& $python -m pip install -r (Join-Path $root "requirements.txt")

$staticSep = ";"
if ($IsLinux -or $IsMacOS) { $staticSep = ":" }

# Bundle the server/ package and the shim server.py
& $python -m PyInstaller --noconfirm --clean --onefile --name server `
  --add-data "static${staticSep}static" `
  --add-data "server${staticSep}server" `
  --hidden-import "server" `
  --hidden-import "server.api" `
  --hidden-import "server.config" `
  --hidden-import "server.state" `
  --hidden-import "server.security" `
  --hidden-import "server.routing" `
  --hidden-import "server.ws" `
  (Join-Path $root "server.py")

if ($LASTEXITCODE -ne 0) {
    throw "PyInstaller build failed"
}

Write-Host "Built: dist\server.exe" -ForegroundColor Green
