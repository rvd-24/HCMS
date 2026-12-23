#requires -Version 7
<#
.SYNOPSIS
  Creates the WhatsApp templates in Twilio and submits them to WhatsApp for approval.

.DESCRIPTION
  Reads backend/prescript/messaging/templates.json. With no switch it only checks the templates
  and sends nothing. Templates that fail a check or were already submitted are
  skipped, so re-running is safe.

  Credentials come from TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN, as environment
  variables or in .env. Use the Twilio account that owns the WhatsApp sender.

  A submitted template can't be edited, and a rejected name can't be reused for
  30 days: to resubmit, fix the text and change "name" (e.g. add _v2).

.EXAMPLE
  ./deploy/push-whatsapp-templates.ps1                     # check only
  ./deploy/push-whatsapp-templates.ps1 -Only T5 -Submit    # submit one
  ./deploy/push-whatsapp-templates.ps1 -Submit             # submit all that are ready
  ./deploy/push-whatsapp-templates.ps1 -Except T1,T7,T8 -Submit
  ./deploy/push-whatsapp-templates.ps1 -Status             # show approval status
#>
param(
    [string[]]$Only,
    [string[]]$Except,
    [switch]$Submit,
    [switch]$Status,
    [string]$ApiBase = "https://content.twilio.com/v1"
)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$config = Get-Content (Join-Path $root "backend/prescript/messaging/templates.json") -Raw -Encoding utf8 | ConvertFrom-Json

$templates = @($config.templates)
$unknown = @($Only) + @($Except) | Where-Object { $_ -and $_ -notin $templates.id }
if ($unknown) { throw "Unknown template: $($unknown -join ', ')" }
if ($Only) { $templates = @($templates | Where-Object { $_.id -in $Only }) }
if ($Except) { $templates = @($templates | Where-Object { $_.id -notin $Except }) }

function Get-Setting([string]$Name) {
    $value = [Environment]::GetEnvironmentVariable($Name)
    $envFile = Join-Path $root ".env"
    if (-not $value -and (Test-Path $envFile)) {
        $line = Get-Content $envFile | Where-Object { $_ -match "^\s*$Name\s*=" } | Select-Object -Last 1
        if ($line) { $value = $line.Substring($line.IndexOf("=") + 1).Trim().Trim('"', "'") }
    }
    if (-not $value) { throw "$Name is not set (environment or .env)" }
    return $value
}

function Invoke-Twilio([string]$Method, [string]$Url, $Body) {
    $request = @{ Method = $Method; Uri = $Url; Headers = $headers }
    if ($Body) {
        $request.Body = $Body | ConvertTo-Json -Depth 10
        $request.ContentType = "application/json; charset=utf-8"
    }
    Invoke-RestMethod @request
}

# Fills in the clinic's values and returns the problems that would block approval.
function Test-Template($Template) {
    foreach ($item in $config.clinic.PSObject.Properties) {
        $token = "[$($item.Name)]"
        if ($Template.body.Contains($token)) {
            if ($item.Value) { $Template.body = $Template.body.Replace($token, $item.Value) }
            else { "fill in '$($item.Name)' under clinic in templates.json" }
        }
    }
    $body = $Template.body
    $used = @([regex]::Matches($body, '\{\{(\d+)\}\}') | ForEach-Object { [int]$_.Groups[1].Value } | Sort-Object -Unique)
    $samples = @($Template.samples.PSObject.Properties.Name | ForEach-Object { [int]$_ } | Sort-Object)
    $words = @(($body -replace '\{\{\d+\}\}', ' ') -split '\s+' | Where-Object { $_ -match '\w' }).Count

    if ($Template.name -cnotmatch '^[a-z0-9_]+$') { "name may only use a-z, 0-9 and _" }
    if ($body.Length -gt 1024) { "body is $($body.Length) characters (max 1024)" }
    if (($used -join ',') -ne ((1..$used.Count) -join ',')) { "variables must be numbered 1, 2, 3 with no gaps" }
    if (($used -join ',') -ne ($samples -join ',')) { "samples don't match the variables in the body" }
    if ($body -match '^\W*\{\{\d+\}\}|\{\{\d+\}\}\W*$') { "body can't start or end with a variable" }
    if ($body -match '\}\}\W*\{\{') { "two variables need words between them" }
    if ($words -lt 2 * $used.Count + 1) { "too few words for $($used.Count) variables" }
    foreach ($button in $Template.buttons) {
        if ($button.title.Length -gt 20) { "button '$($button.title)' is over 20 characters" }
    }
}

# Returns the WhatsApp approval record, or $null if it was never submitted.
function Get-Approval([string]$Sid) {
    try { $approval = (Invoke-Twilio GET "$ApiBase/Content/$Sid/ApprovalRequests").whatsapp }
    catch {
        if ($_.Exception.Response.StatusCode.value__ -eq 404) { return $null }
        throw
    }
    if (-not $approval.status -or $approval.status -eq "unsubmitted") { return $null }
    return $approval
}

if (-not $Status) {
    $ready = @()
    foreach ($t in $templates) {
        $problems = @(Test-Template $t)
        if (-not $problems) { $ready += $t }
        Write-Host ("{0,-4} {1,-36} {2}" -f $t.id, $t.name, ($problems ? ("SKIP: " + ($problems -join "; ")) : "ready"))
    }
    if (-not $Submit) { Write-Host "`nChecked only, nothing sent. Add -Submit to send for approval."; return }
    if (-not $ready) { throw "No template is ready to submit." }
    $templates = $ready
}

$accountSid = Get-Setting "TWILIO_ACCOUNT_SID"
$pair = "${accountSid}:$(Get-Setting 'TWILIO_AUTH_TOKEN')"
$headers = @{ Authorization = "Basic " + [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes($pair)) }

if ($Submit) {
    $answer = Read-Host "`nSubmit $($templates.Count) template(s) ($($templates.id -join ', ')) from Twilio account $accountSid to WhatsApp? (y/N)"
    if ($answer -ne "y") { Write-Host "Cancelled."; exit 1 }
}

$existing = @{}
$url = "$ApiBase/Content?PageSize=100"
while ($url) {
    $page = Invoke-Twilio GET $url
    foreach ($content in $page.contents) { $existing[$content.friendly_name] = $content }
    $url = $page.meta.next_page_url
}

foreach ($t in $templates) {
    $label = "{0,-4} {1,-36}" -f $t.id, $t.name
    $content = $existing[$t.name]
    $approval = $content ? (Get-Approval $content.sid) : $null

    if ($approval) {
        $reason = $approval.rejection_reason ? " - $($approval.rejection_reason)" : ""
        Write-Host "$label $($approval.status) as $($approval.category) $($content.sid)$reason"
        continue
    }
    if ($Status) { Write-Host "$label not submitted"; continue }

    if ($content -and $content.types.'twilio/quick-reply'.body -cne $t.body) {
        Write-Warning "$($t.id) skipped: Twilio already has a '$($t.name)' with different text. Delete it there or change the name."
        continue
    }
    if (-not $content) {
        $content = Invoke-Twilio POST "$ApiBase/Content" @{
            friendly_name = $t.name
            language      = $config.language
            variables     = $t.samples
            types         = @{ "twilio/quick-reply" = @{ body = $t.body; actions = @($t.buttons) } }
        }
    }
    $result = Invoke-Twilio POST "$ApiBase/Content/$($content.sid)/ApprovalRequests/whatsapp" @{ name = $t.name; category = $t.category }
    Write-Host "$label $($result.status) $($content.sid)"
}
