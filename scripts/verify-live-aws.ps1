param(
  [string]$ApiUrl = "",
  [string]$Origin = "http://localhost:3000"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$EnvLocalPath = Join-Path $RepoRoot "frontend\.env.local"

if (-not $ApiUrl -and (Test-Path $EnvLocalPath)) {
  $line = Get-Content $EnvLocalPath | Where-Object { $_ -match "^NEXT_PUBLIC_API_URL=(.+)$" } | Select-Object -First 1
  if ($line) { $ApiUrl = ($line -split "=", 2)[1].Trim() }
}
if (-not $ApiUrl) {
  throw "Provide -ApiUrl or set NEXT_PUBLIC_API_URL in frontend\.env.local first."
}
$ApiUrl = $ApiUrl.TrimEnd("/")

Write-Host "1. Checking GET /health..." -ForegroundColor Cyan
$health = Invoke-RestMethod -Uri "$ApiUrl/health" -Method Get -TimeoutSec 15
Write-Host ("   OK status=" + $health.status + " region=" + $health.region) -ForegroundColor Green

Write-Host "2. Checking GET /zones (Patna weather grid)..." -ForegroundColor Cyan
$zones = Invoke-RestMethod -Uri "$ApiUrl/zones" -Method Get -TimeoutSec 15
Write-Host ("   OK zones=" + $zones.zones.Count + " gridPoints=" + $zones.gridPoints.Count + " source=" + $zones.source) -ForegroundColor Green

Write-Host "3. Checking GET /shelters (seeded Patna catalog)..." -ForegroundColor Cyan
$shelters = Invoke-RestMethod -Uri "$ApiUrl/shelters?lat=25.59333&lon=85.16667" -Method Get -TimeoutSec 15
Write-Host ("   OK shelters=" + $shelters.shelters.Count + " nearest=" + $shelters.shelters[0].name) -ForegroundColor Green

Write-Host "4. Verifying JWT auth protection on GET /incidents (expect 401)..." -ForegroundColor Cyan
$authRejected = $false
try {
  Invoke-WebRequest -UseBasicParsing -Uri "$ApiUrl/incidents" -Method Get -TimeoutSec 15 | Out-Null
} catch {
  $code = [int]$_.Exception.Response.StatusCode
  if ($code -ne 401) { throw }
  $authRejected = $true
  Write-Host ("   OK unauthenticated GET /incidents -> HTTP " + $code) -ForegroundColor Green
}
if (-not $authRejected) {
  throw "Expected HTTP 401 on unauthenticated GET /incidents."
}

Write-Host "5. Verifying CORS header for $Origin..." -ForegroundColor Cyan
$corsResp = Invoke-WebRequest -UseBasicParsing -Uri "$ApiUrl/health" -Headers @{ Origin = $Origin } -Method Get -TimeoutSec 15
$acao = @($corsResp.Headers["Access-Control-Allow-Origin"])
if ($acao.Count -ne 1 -or $acao[0] -cne $Origin) {
  throw "Expected Access-Control-Allow-Origin '$Origin' on GET /health. Received '$($acao -join ', ')'."
}
Write-Host ("   OK Access-Control-Allow-Origin=" + $acao) -ForegroundColor Green

Write-Host "`nAll live AWS smoke checks passed!" -ForegroundColor Green
