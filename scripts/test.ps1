$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $root

Write-Host "[scripts] Running tests" -ForegroundColor Cyan

$python = $env:PYTHON
if ([string]::IsNullOrWhiteSpace($python)) { $python = "python" }

& $python -m pip install -r (Join-Path $root "requirements.txt")
& $python -m pytest -q
