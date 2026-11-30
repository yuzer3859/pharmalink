<#
.SYNOPSIS
  Starts the PharmaLink staging demo: the backend stack (Docker project pharmalink-staging) and the
  three apps, each in its own window, then opens them in the browser (Work 192).

.DESCRIPTION
  Run it from anywhere:  powershell -ExecutionPolicy Bypass -File ops\staging\demo.ps1
  It only starts things; it never deletes data. Close an app's window to stop that app, and stop the
  stack with:  docker compose -f compose.staging.yml --env-file backend/.env.staging stop

  Needs: Docker Desktop running, Node.js 22, and backend/.env.staging (see ops/staging/README.md).
  The first run installs each app's packages (npm ci), which takes a few minutes.
#>
param(
  # Do not open the browser at the end.
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root

function Say($text) { Write-Host "  $text" }
function Test-Port($port) {
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $client.Connect('127.0.0.1', $port)
    $client.Close()
    return $true
  } catch { return $false }
}

Write-Host ''
Write-Host 'PharmaLink staging demo' -ForegroundColor Cyan

# 1. Preconditions.
if (-not (Test-Path 'backend/.env.staging')) {
  throw 'backend/.env.staging is missing. Create it first: node ops/staging/rehearse-clean-install.mjs --init-env'
}
docker info --format '{{.ServerVersion}}' *> $null
if ($LASTEXITCODE -ne 0) { throw 'Docker is not running. Start Docker Desktop and run this again.' }

# 2. The backend stack (this project only).
Say 'Starting the backend stack (pharmalink-staging)...'
docker compose -f compose.staging.yml --env-file backend/.env.staging up -d --pull never postgres redis minio backend | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'The backend stack did not start. See: docker compose -f compose.staging.yml --env-file backend/.env.staging logs backend' }
$ready = $false
for ($i = 0; $i -lt 60; $i++) {
  try {
    $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/health/ready' -TimeoutSec 3
    if ($health.data.status -eq 'ok') { $ready = $true; break }
  } catch { }
  Start-Sleep -Seconds 2
}
if (-not $ready) { throw 'The backend did not become ready within two minutes.' }
Say 'Backend ready at http://127.0.0.1:3000'

# 3. The three apps, each in its own window. Opened on localhost: the backend only accepts localhost pages.
$apps = @(
  @{ Name = 'Customer app'; Dir = 'app'; Port = 5173; Env = '$env:VITE_PAYMENTS_TEST_MODE=''true''; ' },
  @{ Name = 'Portals (pharmacy, facility, doctor, admin, finance)'; Dir = 'web'; Port = 5174; Env = '' },
  @{ Name = 'Driver app'; Dir = 'driver'; Port = 5175; Env = '' }
)
foreach ($a in $apps) {
  if (Test-Port $a.Port) {
    Say "$($a.Name) already running on port $($a.Port)"
    continue
  }
  $dir = Join-Path $root $a.Dir
  $install = if (Test-Path (Join-Path $dir 'node_modules')) { '' } else { 'npm ci --no-audit --no-fund; ' }
  $command = "`$Host.UI.RawUI.WindowTitle = 'PharmaLink - $($a.Name)'; Set-Location '$dir'; $install`$env:VITE_API_BASE_URL='http://127.0.0.1:3000'; $($a.Env)npx vite --port $($a.Port) --strictPort --host localhost"
  Start-Process powershell -ArgumentList '-NoExit', '-Command', $command | Out-Null
  Say "Starting $($a.Name) on http://localhost:$($a.Port)"
}

# 4. Wait for them, then open the browser.
foreach ($a in $apps) {
  for ($i = 0; $i -lt 150 -and -not (Test-Port $a.Port); $i++) { Start-Sleep -Seconds 2 }
}
Write-Host ''
Write-Host 'Ready:' -ForegroundColor Green
Say 'Customer app   http://localhost:5173   demo.customer@staging.pharmalink.test'
Say 'Portals        http://localhost:5174   owner.bole@ (pharmacy), facility.hospital@ / facility.lab@ (facility), doctor.hana@ (doctor), admin@ / finance@'
Say 'Driver app     http://localhost:5175   driver.walk@staging.pharmalink.test'
Say 'Guide          ops/staging/demo-guide.md'
Write-Host ''
if (-not $NoBrowser) {
  Start-Process 'http://localhost:5173'
  Start-Process 'http://localhost:5174'
  Start-Process 'http://localhost:5175'
}
