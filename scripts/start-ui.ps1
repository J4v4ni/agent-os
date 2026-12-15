# Start Agent OS: load provider keys (blind), boot the dsh web backend, run the Vite dev UI,
# and open the workbench already signed in.
#
# Usage:
#   scripts\start-ui.ps1                  backend + Vite dev UI + browser
#   scripts\start-ui.ps1 -BackendOnly     backend only; script exits after starting it
#   scripts\start-ui.ps1 -DryRun          print the plan; change nothing
#
# Sign-in contract: `dsh web` prints a launch URL carrying a one-time token. This script
# captures that token from the backend's own log and hands it to the Vite dev server as
# DSH_TOKEN; the dev proxy adds it to the /auth exchange, so the page signs itself in and
# nothing is typed. The token is never printed here, and it never enters the repository:
# the backend log lives in %TEMP%\agent-os.
#
# Secrets contract (hard rule): this script reads %USERPROFILE%\agent-os-secrets\env
# (KEY=VALUE lines, owner-only ACL) into THIS process's environment. Values are never
# printed, logged, or echoed - only the count and NAMES of loaded variables are reported.
#
# Exit 0 on success (or a clean dry run), 1 on a refused start (no dsh).

[CmdletBinding()]
param(
    [switch]$BackendOnly,
    [switch]$DryRun,
    [int]$BackendPort = 3080,
    [int]$DevPort = 1111
)

$ErrorActionPreference = 'Stop'
if ($BackendPort -le 0) { $BackendPort = 3080 }
if ($DevPort -le 0) { $DevPort = 1111 }
$repo = Split-Path $PSScriptRoot -Parent
$uiDir = Join-Path $repo 'ui'
$envFile = Join-Path $HOME 'agent-os-secrets\env'
$logDir = Join-Path $env:TEMP 'agent-os'
$backendLog = Join-Path $logDir 'backend.log'
$backendErrLog = Join-Path $logDir 'backend.err.log'

function Write-Step([string]$Msg) { Write-Output "start-ui: $Msg" }

function Get-LaunchToken([string[]]$Paths) {
    foreach ($path in $Paths) {
        if (-not (Test-Path $path)) { continue }
        $match = Select-String -Path $path -Pattern 'token=([A-Za-z0-9._~-]+)' -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if ($match) { return $match.Matches[0].Groups[1].Value }
    }
    return $null
}

# --- 1. Load secrets into this process's environment (blind) -----------------
$kvLines = @()
if (Test-Path $envFile) {
    $kvLines = @(Get-Content $envFile | Where-Object { $_.Contains('=') -and -not $_.TrimStart().StartsWith('#') })
}

if ($DryRun) {
    Write-Step "[dry-run] would load $($kvLines.Count) variable(s) from $envFile (values never printed)"
}
elseif ($kvLines.Count -gt 0) {
    $loaded = @()
    foreach ($line in $kvLines) {
        $idx = $line.IndexOf('=')
        $name = $line.Substring(0, $idx).Trim()
        $value = $line.Substring($idx + 1).Trim()
        if ($name) {
            Set-Item -Path "env:$name" -Value $value
            $loaded += $name
        }
    }
    Write-Step "loaded $($loaded.Count) env var(s) from $envFile : $($loaded -join ', ')"
}
elseif (Test-Path $envFile) {
    Write-Step "warning: $envFile exists but holds no KEY=VALUE lines - provider calls will fail with MISSING_CREDENTIAL until keys are added"
}
else {
    Write-Step "warning: no secrets file at $envFile - provider calls will fail with MISSING_CREDENTIAL until keys are added (see build/PROGRESS.md B6)"
}

# --- 2. Resolve dsh ------------------------------------------------------------
$dshCmd = (Get-Command dsh.cmd -ErrorAction SilentlyContinue).Source
if (-not $dshCmd) { $dshCmd = (Get-Command dsh -ErrorAction SilentlyContinue).Source }
if (-not $dshCmd) {
    Write-Error "start-ui: dsh not found on PATH (expected the pinned global install; see config/harness.json)"
    exit 1
}

# --- 3. Backend ------------------------------------------------------------------
$patchFile = Join-Path $repo 'config\dsh-patch.yml'
$backendArgs = @('--profile', 'web', '--patch', "`"$patchFile`"", '--no-open', '--port', "$BackendPort",
                 '--trusted-host', "localhost:$DevPort", "127.0.0.1:$DevPort")
$busy = Get-NetTCPConnection -LocalPort $BackendPort -State Listen -ErrorAction SilentlyContinue
$token = $null
if ($busy) {
    $token = Get-LaunchToken @($backendLog, $backendErrLog)
    Write-Step "port $BackendPort already listening (backend already running) - not starting a second one"
    if ($token) { Write-Step "reusing the launch token from $backendLog" }
    else { Write-Step "warning: no launch token on disk for that backend; if the page asks to sign in, stop that backend and run this script again" }
}
elseif ($DryRun) {
    Write-Step "[dry-run] would start: $dshCmd $($backendArgs -join ' ')  (cwd $repo, log $backendLog)"
    Write-Step "[dry-run] would read the launch token from that log and pass it as DSH_TOKEN (never printed)"
}
else {
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null
    Remove-Item -Path $backendLog, $backendErrLog -ErrorAction SilentlyContinue
    $proc = Start-Process -FilePath $dshCmd -ArgumentList $backendArgs -WorkingDirectory $repo `
        -RedirectStandardOutput $backendLog -RedirectStandardError $backendErrLog -WindowStyle Hidden -PassThru
    for ($i = 0; $i -lt 240 -and -not $token; $i++) {
        if ($proc.HasExited) { break }
        Start-Sleep -Milliseconds 500
        $token = Get-LaunchToken @($backendLog, $backendErrLog)
    }
    if ($token) {
        for ($j = 0; $j -lt 20; $j++) {
            if (Get-NetTCPConnection -LocalPort $BackendPort -State Listen -ErrorAction SilentlyContinue) { break }
            Start-Sleep -Milliseconds 250
        }
        Write-Step "backend started on port $BackendPort - launch token captured (not printed); logs stay in $logDir"
    }
    else {
        Write-Step "error: backend failed to produce a launch token (exit $($proc.ExitCode)); see $backendErrLog"
        if (Test-Path $backendErrLog) { Get-Content $backendErrLog -Tail 15 }
        exit 1
    }
}

if ($token) { Set-Item -Path env:DSH_TOKEN -Value $token }

if ($BackendOnly) {
    Write-Step "done (-BackendOnly). Custom UI dev server not started."
    exit 0
}
if ($DryRun) {
    Write-Step "[dry-run] would run: npm run dev -- --port $DevPort --strictPort  (cwd $uiDir, with DSH_TOKEN)"
    Write-Step "[dry-run] would open http://localhost:$DevPort/ once it answers"
    Write-Step "dry run complete - nothing was started"
    exit 0
}

# --- 4. Frontend (Vite dev, foreground) -----------------------------------------
$devUrl = "http://localhost:1111/"
$openInChrome = {
    param($url)
    $chrome = (Get-Command chrome.exe -ErrorAction SilentlyContinue).Source
    if (-not $chrome) {
        foreach ($candidate in @(
            "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
            "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
            "$env:LocalAppData\Google\Chrome\Application\chrome.exe"
        )) {
            if (Test-Path $candidate) { $chrome = $candidate; break }
        }
    }
    if ($chrome) { Start-Process -FilePath $chrome -ArgumentList $url }
    else { Start-Process $url }
}

$devBusy = Get-NetTCPConnection -LocalPort $DevPort -State Listen -ErrorAction SilentlyContinue
if ($devBusy) {
    Write-Step "port $DevPort already listening (dev server already running) - opening $devUrl in Chrome"
    & $openInChrome $devUrl
    exit 0
}

Write-Step "starting Vite dev UI on $devUrl (Ctrl+C stops the dev server; the backend keeps running)"
$opener = Start-Job -ScriptBlock {
    param($url, $openBlock)
    for ($i = 0; $i -lt 120; $i++) {
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 1
            if ($response.StatusCode -eq 200) { break }
        }
        catch { }
        Start-Sleep -Milliseconds 300
    }
    $fn = [scriptblock]::Create($openBlock)
    & $fn $url
} -ArgumentList $devUrl, $openInChrome.ToString()

Push-Location $uiDir
try {
    & npm run dev -- --port $DevPort --strictPort
    exit $LASTEXITCODE
}
finally {
    Pop-Location
    Stop-Job $opener -ErrorAction SilentlyContinue
    Remove-Job $opener -Force -ErrorAction SilentlyContinue
}
