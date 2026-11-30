# Agent OS - machine audit (read-only). Phase 0 evidence.
# Run: powershell.exe -NoProfile -ExecutionPolicy Bypass -File build/audit-machine.ps1
$ErrorActionPreference = 'Continue'

function Section($name) { Write-Host ""; Write-Host "=== $name ===" }

Section "CPU"
Get-CimInstance Win32_Processor |
  Select-Object Name, NumberOfCores, NumberOfLogicalProcessors, MaxClockSpeed |
  Format-List

Section "RAM (bytes and GiB)"
$cs = Get-CimInstance Win32_ComputerSystem
[pscustomobject]@{
  TotalBytes = $cs.TotalPhysicalMemory
  TotalGiB   = [math]::Round($cs.TotalPhysicalMemory / 1GB, 1)
  Manufacturer = $cs.Manufacturer
  Model        = $cs.Model
} | Format-List

Section "Memory modules"
Get-CimInstance Win32_PhysicalMemory |
  Select-Object BankLabel, Capacity, Speed, Manufacturer |
  Format-Table -AutoSize

Section "Disks"
Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" |
  Select-Object DeviceID,
    @{n='SizeGiB';e={[math]::Round($_.Size/1GB,1)}},
    @{n='FreeGiB';e={[math]::Round($_.FreeSpace/1GB,1)}} |
  Format-Table -AutoSize

Section "GPU"
Get-CimInstance Win32_VideoController |
  Select-Object Name, DriverVersion,
    @{n='AdapterRAMGiB';e={[math]::Round($_.AdapterRAM/1GB,2)}},
    VideoProcessor |
  Format-List

Section "nvidia-smi"
$smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
if ($smi) { & nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader } else { Write-Host "nvidia-smi not found on PATH" }

Section "WSL status"
try { & wsl.exe --status } catch { Write-Host "wsl.exe --status failed: $_" }

Section "WSL distros"
try { & wsl.exe -l -v } catch { Write-Host "wsl.exe -l -v failed: $_" }

Section "WSL default version"
try { & wsl.exe --version } catch { Write-Host "wsl.exe --version failed: $_" }

Section "Toolchain on Windows"
foreach ($t in 'git','node','npm','bun','python') {
  $c = Get-Command $t -ErrorAction SilentlyContinue
  if ($c) { "{0}: {1}" -f $t, (& $t --version 2>&1 | Select-Object -First 1) } else { "{0}: not found" -f $t }
}

Section "Hyper-V / VirtualMachinePlatform features"
Get-CimInstance -ClassName Win32_OptionalFeature -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -match 'Microsoft-Windows-Subsystem-Linux|VirtualMachinePlatform|HypervisorPlatform' } |
  Select-Object Name, InstallState | Format-Table -AutoSize

Write-Host ""
Write-Host "=== end ==="
