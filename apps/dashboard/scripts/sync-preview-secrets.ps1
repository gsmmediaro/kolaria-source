# Sync secrets from apps/dashboard/.dev.vars into kolaria-dashboard-preview.
# Never prints secret values. Usage:
#   pwsh ./scripts/sync-preview-secrets.ps1 [-PreviewUrl https://....workers.dev]
param(
  [string]$PreviewUrl = "",
  [string]$Config = "wrangler.preview.jsonc",
  [string]$DevVarsPath = ".dev.vars"
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot\..

if (-not (Test-Path $DevVarsPath)) {
  throw "Missing $DevVarsPath"
}

$pairs = @{}
Get-Content -LiteralPath $DevVarsPath | ForEach-Object {
  $line = $_.Trim()
  if (-not $line -or $line.StartsWith("#")) { return }
  $eq = $line.IndexOf("=")
  if ($eq -lt 1) { return }
  $key = $line.Substring(0, $eq).Trim()
  $val = $line.Substring($eq + 1)
  if ($val.StartsWith('"') -and $val.EndsWith('"')) {
    $val = $val.Substring(1, $val.Length - 2)
  }
  $pairs[$key] = $val
}

if ($PreviewUrl) {
  $pairs["APP_URL"] = $PreviewUrl
  $pairs["NEXT_PUBLIC_APP_URL"] = $PreviewUrl
  $pairs["NEXT_PUBLIC_SITE_URL"] = $PreviewUrl
  $pairs["NEXT_PUBLIC_WORKOS_REDIRECT_URI"] = "$PreviewUrl/callback"
  $pairs["WORKFLOW_BASE_URL"] = $PreviewUrl
  $pairs["TURNSTILE_HOSTNAMES"] = ([uri]$PreviewUrl).Host
}

# Always mark this as Cloudflare runtime.
$pairs["NEXTJS_ENV"] = "cloudflare"

$synced = 0
$failed = @()
foreach ($key in ($pairs.Keys | Sort-Object)) {
  $value = $pairs[$key]
  if ([string]::IsNullOrEmpty($value)) {
    Write-Host "skip empty $key"
    continue
  }
  try {
    $value | bunx wrangler secret put $key --config $Config 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
      # Fallback: some wrangler builds want the value on stdin via echo
      $tmp = New-TemporaryFile
      Set-Content -LiteralPath $tmp -Value $value -NoNewline
      Get-Content -LiteralPath $tmp -Raw | bunx wrangler secret put $key --config $Config | Out-Null
      Remove-Item -LiteralPath $tmp -Force
    }
    if ($LASTEXITCODE -eq 0) {
      Write-Host "ok $key"
      $synced++
    } else {
      $failed += $key
      Write-Host "fail $key"
    }
  } catch {
    $failed += $key
    Write-Host "fail $key"
  }
}

Write-Host "synced=$synced failed=$($failed.Count)"
if ($failed.Count -gt 0) {
  Write-Host ("failed_keys=" + ($failed -join ","))
  exit 1
}
