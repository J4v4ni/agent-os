# Agent OS - disk reclaim scan (READ ONLY). Proposes deletions; deletes nothing.
# Run: powershell.exe -NoProfile -ExecutionPolicy Bypass -File build/scan-disk.ps1
#      add -Deep to also walk all of C: for the largest files (slow: 5 min+).
param([switch]$Deep)
$ErrorActionPreference = 'SilentlyContinue'

function SizeOf($path) {
  if (-not (Test-Path -LiteralPath $path)) { return $null }
  $item = Get-Item -LiteralPath $path -Force
  if (-not $item.PSIsContainer) { return [math]::Round($item.Length / 1MB, 0) }
  $sum = (Get-ChildItem -LiteralPath $path -Recurse -Force -File |
          Measure-Object -Property Length -Sum).Sum
  if (-not $sum) { return 0 }
  return [math]::Round($sum / 1MB, 0)
}

$user = $env:USERPROFILE
$candidates = [ordered]@{
  'Windows temp'                    = 'C:\Windows\Temp'
  'Windows Update cache'            = 'C:\Windows\SoftwareDistribution\Download'
  'Windows.old (old install)'       = 'C:\Windows.old'
  'Windows component store (WinSxS)'= 'C:\Windows\WinSxS'
  'Windows Installer cache'         = 'C:\Windows\Installer'
  'Package Cache'                   = 'C:\ProgramData\Package Cache'
  'Recycle Bin'                     = 'C:\$Recycle.Bin'
  'User temp'                       = "$user\AppData\Local\Temp"
  'User Downloads'                  = "$user\Downloads"
  'npm cache'                       = "$user\AppData\Local\npm-cache"
  'pnpm store'                      = "$user\AppData\Local\pnpm"
  'pip cache'                       = "$user\AppData\Local\pip\Cache"
  'Docker Desktop data'             = "$user\AppData\Local\Docker"
  'VS Code caches'                  = "$user\AppData\Roaming\Code\Cache"
  'Edge cache'                      = "$user\AppData\Local\Microsoft\Edge\User Data\Default\Cache"
  'Chrome cache'                    = "$user\AppData\Local\Google\Chrome\User Data\Default\Cache"
  'Crash dumps / WER'               = "$user\AppData\Local\CrashDumps"
  'Cargo registry'                  = "$user\.cargo"
  'NuGet cache'                     = "$user\.nuget"
}

Write-Host "=== Candidate reclaim (MB) ==="
$rows = foreach ($k in $candidates.Keys) {
  $mb = SizeOf $candidates[$k]
  if ($null -eq $mb) { continue }
  [pscustomobject]@{ Item = $k; MB = $mb; GiB = [math]::Round($mb/1024,2); Path = $candidates[$k] }
}
$rows | Sort-Object MB -Descending | Format-Table -AutoSize

Write-Host "=== WSL virtual disks (MB) ==="
Get-ChildItem -Path "$user\AppData\Local" -Recurse -Filter 'ext4.vhdx' -Force |
  Select-Object @{n='GiB';e={[math]::Round($_.Length/1GB,2)}}, FullName |
  Format-Table -AutoSize

Write-Host "=== Also large: vhdx / vhd anywhere under AppData\Local (MB) ==="
Get-ChildItem -Path "$user\AppData\Local" -Recurse -Include '*.vhdx','*.vhd' -Force |
  Select-Object @{n='GiB';e={[math]::Round($_.Length/1GB,2)}}, FullName |
  Sort-Object GiB -Descending | Format-Table -AutoSize

Write-Host "=== System files at C:\ root (MB) ==="
foreach ($f in 'hiberfil.sys','pagefile.sys','swapfile.sys') {
  $p = "C:\$f"
  if (Test-Path -LiteralPath $p) {
    $len = (Get-Item -LiteralPath $p -Force).Length
    "{0}: {1} GiB" -f $f, [math]::Round($len/1GB,2)
  } else { "{0}: absent" -f $f }
}

if ($Deep) {
  Write-Host ""
  Write-Host "=== Top 40 largest files on C: (slow) ==="
  Get-ChildItem -Path 'C:\' -Recurse -File -Force |
    Sort-Object Length -Descending | Select-Object -First 40 |
    Select-Object @{n='MB';e={[math]::Round($_.Length/1MB,0)}}, FullName |
    Format-Table -AutoSize -Wrap
} else {
  Write-Host "(deep C: scan skipped; pass -Deep to enable)"
}

Write-Host "=== end ==="
