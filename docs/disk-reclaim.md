# Disk reclaim proposal — 2026-11-30

Read-only scan by `build/scan-disk.ps1`. **Nothing has been deleted.** Each group needs an
explicit yes. Sizes are as measured, in GiB.

## Current state

| Volume | Total | Free |
| --- | --- | --- |
| C: | 376.7 GiB | **16.2 GiB** |
| D: | 97.7 GiB | 13.6 GiB |

Good news, already ruled out: no `Windows.old`, hibernation already disabled (`hiberfil.sys`
absent), pagefile not on C:, Recycle Bin empty. So no easy 6 GiB from hibernate.

## Measured candidates

| Item | Size | Group | Risk |
| --- | --- | --- | --- |
| Windows component store (WinSxS) | 17.4 GiB | DISM cleanup | Low. Mostly hardlinks; DISM reclaims 1-4 GiB honestly, not 17. Never delete by hand. |
| User temp `%LOCALAPPDATA%\Temp` | **8.43 GiB** | Temp | Very low. Stale installer and build leftovers. Files in use are skipped. |
| Docker Desktop data | **6.58 GiB** | Docker | Low. **Docker Desktop is excluded from v1 anyway.** Images and volumes go with it. |
| Windows Installer cache | 3.6 GiB | — | **Do not touch.** Deleting breaks uninstall and repair of installed programs. |
| npm cache | 1.82 GiB | Package caches | Very low. Re-downloads on demand. |
| pip cache | 1.77 GiB | Package caches | Very low. |
| Downloads | 1.58 GiB | Owner's files | **Owner decides.** May contain things you need; review before deleting. |
| Cargo registry | 1.57 GiB | Package caches | Low. Re-downloadable crates. |
| Package Cache `C:\ProgramData\Package Cache` | 1.08 GiB | — | Leave. Installer repair data. |
| pnpm store | 0.59 GiB | Package caches | Very low. |
| Windows Update cache | 0.31 GiB | Temp | Very low. |
| Crash dumps / WER | 0.28 GiB | Temp | Very low. |
| Chrome cache | 0.26 GiB | Temp | Very low. |
| Windows temp | 0.02 GiB | Temp | Very low. |

## Also relevant

| Path | Size | Note |
| --- | --- | --- |
| `AppData\Local\wsl\{8e39…}\ext4.vhdx` | **17.07 GiB** | this is the Ubuntu disk. It grows and never shrinks on its own. |
| `AppData\Local\Docker\wsl\main\ext4.vhdx` | 0.09 GiB | goes away with Docker Desktop. |

## Expected outcome

| Group | Reclaim |
| --- | --- |
| Temp + crash dumps + Windows temp + Chrome cache | 8.99 GiB |
| Package-manager caches (npm, pip, cargo, pnpm, Windows Update) | 6.06 GiB |
| Docker Desktop removal | 6.67 GiB |
| DISM component cleanup | 1-4 GiB (measured after) |
| **Total** | **≈ 22-26 GiB → C: free ≈ 38-42 GiB** |

Downloads (1.58 GiB) is the owner's call and is not counted above.

## Revised acceptance check

The original Phase 0 target of 60 GiB free on C: is **not reachable** on this machine without
removing applications or moving data to D:. Revised, honest target:

- **C: free ≥ 35 GiB** after approved cleanup, and
- the Ubuntu VHD kept under ~45 GiB, with a monthly check that C: free stays above 20 GiB.

45 GiB is enough for: Ollama with one 4B model (~3 GB), Node toolchain (~2 GB), the Agent OS repo
plus 2 project repos with `node_modules` (~5 GB), SQLite and backups (< 1 GB). Tight but workable.

## Outcome — 2026-11-30 (approved subset executed)

The owner approved **temp files and crash dumps only**. Everything else was declined and is kept.

| Group | Decision | Reclaimed |
| --- | --- | --- |
| Temp + crash dumps + Windows temp | **approved, done** | 6.87 GiB |
| Package-manager caches | declined | 0 |
| Docker Desktop | declined (owner still wants it) | 0 |
| DISM component cleanup | declined | 0 |
| Downloads | not reviewed | 0 |

`build/clean-temp.ps1` ran with `-MinAgeHours 24`, so entries touched in the last day were left
alone — this protects files of a running app from being pulled away mid-session.

**C: free: 16.72 GiB → 23.59 GiB.**

23.59 GiB is below the 35 GiB revised target. It is enough to start Phase 0 (a 4B model is ~3 GB,
the Node toolchain ~2 GB) but leaves little headroom. Re-offer the package caches (6.06 GiB) and
DISM (1-4 GiB) only if C: free drops below 15 GiB; do not push the owner again now.

## Order of operations (once approved)

1. Clear temp and caches → re-measure.
2. Remove Docker Desktop → `wsl --unregister docker-desktop` and uninstall the app.
3. `DISM /Online /Cleanup-Image /StartComponentCleanup` → re-measure.
4. Write `%USERPROFILE%\.wslconfig` with `memory=10GB`, `swap=8GB`, `processors=6`.
5. `wsl --shutdown`, restart Ubuntu, verify `free -g` and `nvidia-smi`.
