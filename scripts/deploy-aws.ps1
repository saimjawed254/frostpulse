param(
  [string]$StackName = "frostpulse-dev",
  [string]$Region = "us-east-1",
  [string]$FrontendOrigin = "http://localhost:3000",
  [string]$SecondaryFrontendOrigin = "",
  [string]$BillingAlertEmail = "",
  [string]$AdminInviteCode = "",
  [ValidateSet("true", "false")]
  [string]$EnableWeatherSimulator = "false",
  [switch]$WriteFrontendEnv
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$TemplatePath = Join-Path $RepoRoot "infra\template.yaml"
$BuildDir = Join-Path $RepoRoot ".aws-sam\build"
$BuiltTemplate = Join-Path $BuildDir "template.yaml"
$EnvLocalPath = Join-Path $RepoRoot "frontend\.env.local"

# Ensure freshly installed user AWS CLI & local .venv SAM CLI are resolved even before terminal restart
$extraPaths = @(
  "$env:LOCALAPPDATA\Programs\Amazon\AWSCLIV2",
  "C:\Program Files\Amazon\AWSCLIV2",
  (Join-Path $RepoRoot ".venv\sam\Scripts"),
  "C:\Program Files\Amazon\AWSSAMCLI\bin"
) | Where-Object { Test-Path $_ }
if ($extraPaths.Count -gt 0) {
  $env:PATH = (($extraPaths -join ";") + ";" + $env:PATH)
}

if (-not (Get-Command aws -ErrorAction SilentlyContinue)) {
  throw "AWS CLI v2 is not installed or not in PATH. Install it and run 'aws configure' first."
}
if (-not (Get-Command sam -ErrorAction SilentlyContinue)) {
  throw "AWS SAM CLI is not installed or not in PATH. Run 'python -m venv .venv\sam; .\.venv\sam\Scripts\pip install aws-sam-cli' or install SAM CLI."
}

function Invoke-CheckedCli {
  param(
    [string]$Command,
    [string[]]$Arguments
  )
  & $Command @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "$Command $($Arguments[0]) failed (exit $LASTEXITCODE)."
  }
}

Write-Host "1. Verifying AWS identity..." -ForegroundColor Cyan
Invoke-CheckedCli aws @("sts", "get-caller-identity", "--region", $Region, "--output", "json") | Out-Null

Write-Host "2. Validating and building SAM stack ($StackName in $Region)..." -ForegroundColor Cyan
Invoke-CheckedCli sam @("validate", "--lint", "-t", $TemplatePath, "--region", $Region)
Invoke-CheckedCli sam @("build", "-t", $TemplatePath, "--build-dir", $BuildDir)
if (-not (Test-Path -LiteralPath $BuiltTemplate -PathType Leaf)) {
  throw "SAM build did not produce $BuiltTemplate."
}

$overrides = @(
  "FrontendOrigin=$FrontendOrigin",
  "EnableWeatherSimulator=$EnableWeatherSimulator"
)
if ($SecondaryFrontendOrigin) { $overrides += "SecondaryFrontendOrigin=$SecondaryFrontendOrigin" }
if ($BillingAlertEmail) { $overrides += "BillingAlertEmail=$BillingAlertEmail" }
if ($AdminInviteCode) { $overrides += "AdminInviteCode=$AdminInviteCode" }

Write-Host "3. Deploying SAM stack (Zero-VPC, 18 RCU / 17 WCU Free Tier, 7-day logs)..." -ForegroundColor Cyan
Invoke-CheckedCli sam (@(
  "deploy", "--template-file", $BuiltTemplate,
  "--stack-name", $StackName,
  "--region", $Region,
  "--capabilities", "CAPABILITY_IAM",
  "--resolve-s3",
  "--no-confirm-changeset",
  "--no-fail-on-empty-changeset",
  "--parameter-overrides"
) + $overrides)

$stackJson = Invoke-CheckedCli aws @("cloudformation", "describe-stacks", "--stack-name", $StackName, "--region", $Region, "--output", "json") | ConvertFrom-Json
$outputs = @{}
foreach ($o in $stackJson.Stacks[0].Outputs) {
  $outputs[$o.OutputKey] = $o.OutputValue
}

$httpUrl = $outputs["HttpApiUrl"]
$wsUrl = $outputs["WebSocketUrl"]
Write-Host "`nDeployed successfully!" -ForegroundColor Green
Write-Host "  HttpApiUrl   : $httpUrl"
Write-Host "  WebSocketUrl : $wsUrl"

Write-Host "4. Seeding initial Patna weather grid via WeatherPollerFunction..." -ForegroundColor Cyan
$pollerRes = Invoke-CheckedCli aws @("cloudformation", "list-stack-resources", "--stack-name", $StackName, "--region", $Region, "--output", "json") | ConvertFrom-Json
$pollerId = ($pollerRes.StackResourceSummaries | Where-Object { $_.LogicalResourceId -eq "WeatherPollerFunction" }).PhysicalResourceId
if ($pollerId) {
  $tmpOut = [System.IO.Path]::GetTempFileName()
  try {
    $invokeResult = Invoke-CheckedCli aws @("lambda", "invoke", "--function-name", $pollerId, "--region", $Region, $tmpOut) | ConvertFrom-Json
    if ($invokeResult.FunctionError) {
      throw "Weather poller invocation failed: $(Get-Content -LiteralPath $tmpOut -Raw)"
    }
    Get-Content -LiteralPath $tmpOut
  } finally {
    Remove-Item -LiteralPath $tmpOut -Force
  }
}

Write-Host "5. Triggering initial GET /shelters to seed Patna shelters..." -ForegroundColor Cyan
Invoke-RestMethod -Uri "$httpUrl/shelters" -Method Get | Out-Null
Write-Host "   GET /health check:" -ForegroundColor Cyan
Invoke-RestMethod -Uri "$httpUrl/health" -Method Get | ConvertTo-Json -Compress

if ($WriteFrontendEnv) {
  $envBody = @"
NEXT_PUBLIC_API_URL=$httpUrl
NEXT_PUBLIC_WS_URL=$wsUrl
NEXT_PUBLIC_USE_MOCK=false
NEXT_PUBLIC_ENABLE_JUDGE_DEMO=false
NEXT_PUBLIC_ENABLE_WEATHER=true
NEXT_PUBLIC_ENABLE_AI_VOICE=true
NEXT_PUBLIC_ENABLE_SOS_DISPATCH=true
"@
  Set-Content -Path $EnvLocalPath -Value $envBody -Encoding UTF8
  Write-Host "`nUpdated $EnvLocalPath for live AWS local testing (`npm run dev`)." -ForegroundColor Green
} else {
  Write-Host "`nRun with -WriteFrontendEnv to overwrite frontend\.env.local automatically." -ForegroundColor Yellow
}
