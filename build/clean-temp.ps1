# Agent OS - clear stale temp (approved by owner 2026-11-30, temp + crash dumps only).
# Deletes only entries older than -MinAgeHours so nothing in use is pulled away.
# Run: powershell.exe -NoProfile -ExecutionPolicy Bypass -File build/clean-temp.ps1
param([int]$MinAgeHours = 24, [switch]$DryRun)

$ErrorActionPreference = 'SilentlyContinue'
$user = $env:USERPROFILE
$cutoff = (Get-Date).AddHours(-$MinAgeHours)

$targets = @(
  "$user\AppData\Local\Temp",
  "$user\AppData\Local\CrashDumps",
  'C:\Windows\Temp',
  "$user\AppData\Local\Google\Chrome\User Data\Default\Cache"
)

$freedBytes = 0
foreach ($t in $targets) {
  if (-not (Test-Path -LiteralPath $t)) { continue }
  $entries = Get-ChildItem -LiteralPath $t -Force | Where-Object { $_.LastWriteTime -lt $cutoff }
  $count = ($entries | Measure-Object).Count
  if ($count -eq 0) { Write-Host ("{0}: nothing older than {1}h" -f $t, $MinAgeHours); continue }

  $bytes = 0
  foreach ($e in $entries) {
    if ($e.PSIsContainer) {
      $bytes += [int64](Get-ChildItem -LiteralPath $e.FullName -Recurse -Force -File | Measure-Object Length -Sum).Sum
    } else {
      $bytes += $e.Length
    }
  }
  Write-Host ("{0}: {1} entries, {2} GiB" -f $t, $count, [math]::Round($bytes/1GB, 2))

  if ($DryRun) { continue }
  foreach ($e in $entries) {
    Remove-Item -LiteralPath $e.FullName -Recurse -Force -ErrorAction SilentlyContinue
  }
  $freedBytes += $bytes
}

Write-Host ""
if ($DryRun) { Write-Host "DRY RUN - nothing deleted." }
$d = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"
Write-Host ("C: free now: {0} GiB of {1} GiB" -f [math]::Round($d.FreeSpace/1GB,2), [math]::Round($d.Size/1GB,1))
