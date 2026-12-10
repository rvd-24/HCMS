<#
.SYNOPSIS
  Loads production settings from an env file into Google Secret Manager.

.DESCRIPTION
  Every KEY=VALUE line becomes a secret named KEY, labelled app=hcms. The deploy
  step mounts every secret with that label as an environment variable of the
  same name, so adding a setting later is just: add it to the file, run this
  again, redeploy.

  A secret is only given a new version when its value changed, so re-running
  is safe. Values are never printed.

.EXAMPLE
  ./deploy/push-secrets.ps1                       # reads secrets/cloudrun.env
  ./deploy/push-secrets.ps1 -EnvFile path/to/file
#>
param(
    [string]$EnvFile = "secrets/cloudrun.env"
)

$ErrorActionPreference = "Stop"

# Local-only settings that must not reach Cloud Run (paths are fixed by the image,
# PORT is set by Cloud Run itself).
$Skip = @("PORT", "PRESCRIPT_DATA_DIR", "PRESCRIPT_SECRETS_DIR", "PRESCRIPT_IMAGES_DIR")

# Without these the app silently falls back to SQLite / local disk, which Cloud
# Run wipes on every restart.
$Required = @("PRESCRIPT_DATABASE_URL", "PRESCRIPT_JWT_SECRET", "PRESCRIPT_SUPABASE_URL",
              "PRESCRIPT_SUPABASE_SERVICE_KEY", "PRESCRIPT_STORAGE_BUCKET")

if (-not (Test-Path $EnvFile)) { throw "Env file not found: $EnvFile" }

$project = (gcloud config get-value project 2>$null)
$account = (gcloud config get-value account 2>$null)
Write-Host "Project: $project   Account: $account"
$answer = Read-Host "Push secrets to this project? (y/N)"
if ($answer -ne "y") { Write-Host "Cancelled."; exit 1 }

# Parse KEY=VALUE lines; ignore blanks and comments; strip one pair of surrounding quotes.
$vars = [ordered]@{}
foreach ($line in Get-Content $EnvFile) {
    $trimmed = $line.Trim()
    if (-not $trimmed -or $trimmed.StartsWith("#")) { continue }
    $eq = $trimmed.IndexOf("=")
    if ($eq -lt 1) { continue }
    $key = $trimmed.Substring(0, $eq).Trim()
    $value = $trimmed.Substring($eq + 1).Trim()
    if ($value.Length -ge 2 -and (($value[0] -eq '"' -and $value[-1] -eq '"') -or ($value[0] -eq "'" -and $value[-1] -eq "'"))) {
        $value = $value.Substring(1, $value.Length - 2)
    }
    if ($key -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') { Write-Warning "Skipping invalid name: $key"; continue }
    if ($Skip -contains $key) { Write-Host "skip     $key (local only)"; continue }
    if (-not $value) { Write-Host "skip     $key (empty)"; continue }
    $vars[$key] = $value
}

$missing = $Required | Where-Object { -not $vars.Contains($_) }
if ($missing) { throw "Missing required settings: $($missing -join ', ')" }

$existing = @(gcloud secrets list --format="value(name)" 2>$null)
$tmp = New-TemporaryFile
try {
    foreach ($key in $vars.Keys) {
        # Write without a trailing newline: piping in PowerShell would add one.
        [System.IO.File]::WriteAllText($tmp, $vars[$key])

        if ($existing -notcontains $key) {
            gcloud secrets create $key --replication-policy=automatic --labels=app=hcms --data-file=$tmp --quiet 2>$null | Out-Null
            if ($LASTEXITCODE -ne 0) { throw "Failed to create secret $key" }
            Write-Host "created  $key"
            continue
        }

        $current = (gcloud secrets versions access latest --secret=$key 2>$null) -join "`n"
        if ($LASTEXITCODE -eq 0 -and $current -eq $vars[$key]) { Write-Host "same     $key"; continue }

        gcloud secrets versions add $key --data-file=$tmp --quiet 2>$null | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Failed to update secret $key" }
        gcloud secrets update $key --update-labels=app=hcms --quiet 2>$null | Out-Null
        Write-Host "updated  $key"
    }
}
finally {
    Remove-Item $tmp -ErrorAction SilentlyContinue
}

Write-Host "`nDone: $($vars.Count) settings. Delete $EnvFile once the deploy works, or keep it only on this machine (secrets/ is git-ignored)."
