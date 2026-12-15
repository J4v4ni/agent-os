# Mirror user-scope Agent Skills into dsh's own home root. (Windows port of link-skills.sh)
#
# Why both roots: dsh scans <dshHome>/skills (rank 400) unconditionally, and
# <agentsHome>/skills (rank 500) only when agentsHome resolves. Upstream
# installers (graphify, uipro) write to ~/.agents/skills, the shared standard.
# Linking keeps one copy of each skill while guaranteeing dsh sees it.
#
# Windows note: symlinks need admin or Developer Mode, so this uses directory
# JUNCTIONS, which need neither and are transparent to Node's fs. If a junction
# cannot be created the skill is copied instead and reported as such.
#
# dsh reads only name + description into the session catalog, so extra skills
# cost a line each, not their file size.
#
# Usage: scripts\link-skills.ps1            # link everything in ~/.agents/skills
#        scripts\link-skills.ps1 -List      # show what dsh will see, change nothing
#
# Exit 0 on success, 1 on failure.

[CmdletBinding()]
param(
    [switch]$List
)

$ErrorActionPreference = 'Stop'
$src = Join-Path $HOME '.agents\skills'
$dst = Join-Path $HOME '.dsh\skills'

if (-not (Test-Path $src)) {
    Write-Error "link-skills: no skills directory at $src"
    exit 1
}

if ($List) {
    if (Test-Path $dst) {
        Get-ChildItem $dst -Directory | ForEach-Object { $_.Name }
    } else {
        Write-Output "(nothing at $dst yet)"
    }
    exit 0
}

New-Item -ItemType Directory -Path $dst -Force | Out-Null

# Remove a stray link left by an earlier failed run (a bare link named
# "skills" pointing at the whole source tree).
$stray = Join-Path $dst 'skills'
if ((Test-Path $stray) -and ((Get-Item $stray).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    Remove-Item $stray -Force
    Write-Output "link-skills: removed stray link $stray"
}

$existing = @{}
if (Test-Path $dst) {
    Get-ChildItem $dst -Directory | ForEach-Object { $existing[$_.Name] = $_.FullName }
}

$count = 0
$copied = 0
Get-ChildItem $src -Directory | ForEach-Object {
    if (-not (Test-Path (Join-Path $_.FullName 'SKILL.md'))) { return }   # not a skill
    $target = Join-Path $dst $_.Name

    if ($existing.ContainsKey($_.Name)) {
        $item = Get-Item $target -Force
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            # Re-point an existing link/junction to the current source.
            Remove-Item $target -Force -Recurse
        } else {
            # A real directory sits there (pre-link install). Leave it alone:
            # overwriting someone's real skill copy is not this script's call.
            Write-Output "  keep  $($_.Name) (real directory already present)"
            return
        }
    }

    try {
        New-Item -ItemType Junction -Path $target -Target $_.FullName | Out-Null
        $count++
    } catch {
        Copy-Item $_.FullName -Destination $target -Recurse
        $copied++
        Write-Output "  copy  $($_.Name) (junction failed: $($_.Exception.Message))"
    }
}

Write-Output "link-skills: linked $count skill(s), copied $copied, into $dst"

$broken = 0
Get-ChildItem $dst -Directory | ForEach-Object {
    if (Test-Path (Join-Path $_.FullName 'SKILL.md')) {
        Write-Output "  ok    $($_.Name)"
    } else {
        Write-Output "  BROKEN $($_.Name) (no SKILL.md resolves)"
        $broken++
    }
}

if ($broken -gt 0) { exit 1 }
exit 0
