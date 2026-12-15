# Refresh the code graph before a session compacts. (Windows port of pre-compact.sh)
#
# Why: compaction drops the code the agent had in context. The graph is the
# cheap way to get it back, but only if it is current. `graphify update`
# re-extracts changed files without calling a model, so this is safe to run
# on every compaction boundary, including on a machine with no API key.
#
# Usage:
#   scripts\pre-compact.ps1 D:\repos\shop-app        # one repo
#   scripts\pre-compact.ps1 D:\repos\a D:\repos\b    # several
#
# dsh has no pre-compaction shell hook: compaction is an internal capability
# seam (compaction/start, compaction/summary, compaction/end events). So the
# orchestrator must call this itself as part of its compaction step. Until the
# orchestrator exists, run it by hand before long tasks.
#
# Exit codes: 0 all refreshed (or skipped), 1 at least one repo failed.

[CmdletBinding()]
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$Repos
)

$ErrorActionPreference = 'Continue'

if (-not (Get-Command graphify -ErrorAction SilentlyContinue)) {
    Write-Error "pre-compact: graphify not found on PATH"
    exit 1
}

if (-not $Repos -or $Repos.Count -eq 0) {
    Write-Error "usage: pre-compact.ps1 <repo-path> [repo-path...]"
    exit 1
}

$failed = 0
foreach ($repo in $Repos) {
    if (-not (Test-Path $repo -PathType Container)) {
        Write-Warning "pre-compact: skip (not a directory): $repo"
        continue
    }
    # Only refresh repos that already have a graph. Building one is a deliberate,
    # slower action; compaction should never trigger it behind the owner's back.
    $graph = Join-Path $repo 'graphify-out\graph.json'
    if (-not (Test-Path $graph)) {
        Write-Output "pre-compact: skip (no graph yet): $repo"
        continue
    }
    Write-Output "pre-compact: updating graph in $repo"
    & graphify update $repo
    if ($LASTEXITCODE -eq 0) {
        Write-Output "pre-compact: ok $repo"
    } else {
        Write-Error "pre-compact: FAILED $repo"
        $failed = 1
    }
}

exit $failed
