param(
    [Parameter(Position = 0)]
    [string]$Command,
    [switch]$BackendOnly,
    [switch]$DryRun
)

if ($Command -eq 'serve') {
    & (Join-Path $PSScriptRoot 'scripts\start-ui.ps1') -BackendOnly:$BackendOnly -DryRun:$DryRun
    exit $LASTEXITCODE
}

Write-Error "Usage: agent serve"
exit 1
