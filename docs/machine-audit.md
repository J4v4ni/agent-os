# Machine audit — 2026-11-30

Produced by `build/audit-machine.ps1` plus read-only probes inside WSL. Re-run the script to
reproduce the Windows half. Nothing here was changed by the audit.

## Host

| Item | Verified value | Note |
| --- | --- | --- |
| Model | HP ZBook Studio G5 | matches the build prompt |
| OS | Windows 11, build 10.0.26200.9974 | |
| CPU | Intel Core i7-8850H, 6 cores / 12 threads @ 2.59 GHz | |
| RAM | 15.7 GiB total (16,875,761,664 bytes), 1 × 16 GB Hynix @ 2133 MHz | single stick, no dual-channel |
| GPU 0 | NVIDIA Quadro P1000, **4096 MiB**, driver 581.42 | confirmed by `nvidia-smi` |
| GPU 1 | Intel UHD Graphics 630 | display |
| Disk C: | 376.7 GiB total, **16.2 GiB free** | holds Windows and the WSL VHD |
| Disk D: | 97.7 GiB total, **13.6 GiB free** | |

### Risk: disk
16.2 GiB free on C: is the tightest constraint on the whole build — tighter than VRAM or RAM.
Inside WSL, `df -h /` reports 945 GiB free on `/dev/sdd`, but that is a sparse virtual disk. The
bytes still land on C:. Reserve judgement on capacity from the host numbers only. See ERR-BUILD-0002.

## WSL

| Item | Verified value |
| --- | --- |
| WSL version | 3.0.5.0, kernel 6.18.58.1-microsoft-standard-WSL2 |
| Default version | 2 |
| Distros | `Ubuntu` (default, stopped at audit time), `docker-desktop` |
| Features | VirtualMachinePlatform = enabled, Microsoft-Windows-Subsystem-Linux = enabled, HypervisorPlatform = disabled |
| `/etc/wsl.conf` | `[boot] systemd=true`, `[user] default=javanvibecodes` |
| systemd | reports `starting` on cold boot, i.e. does come up |
| Memory seen by WSL | **7 GiB total, 2 GiB swap** |
| `.wslconfig` | **absent** — WSL defaults to ~50% of host RAM |
| GPU in WSL | `GPU 0: Quadro P1000` visible, CUDA passthrough works |
| Root filesystem | `/dev/sdd`, 12 GiB used |

### Finding: WSL memory is 7 GiB, target is about 10 GB
Creating `%USERPROFILE%\.wslconfig` with `memory=10GB` and `swap=8GB` is needed. Note the host has
15.7 GiB, so 10 GB to WSL leaves ~5.7 GiB for Windows — acceptable for a headless daily driver but
it is the reason for the "idle services under 1.5 GB" rule.

## Toolchain inside Ubuntu

| Tool | Version | Note |
| --- | --- | --- |
| node | 24.14.0 | |
| npm | present | |
| python3 | 3.12.3 | |
| git | 2.43.0 | |
| ollama | 0.40.15 | installed, `~/.ollama` populated with a key and models dir |
| bun | **not installed** | |
| dsh | **0.2.2-rc.1** | **Windows npm global only**, reached via `/mnt/c/.../npm/dsh` PATH interop |

### Finding: `dsh` is a Windows binary reached through interop
`type -a dsh` resolves to `/mnt/c/Users/Administrator/AppData/Roaming/npm/dsh`. It runs, but it is the
Windows install: wrong filesystem semantics, wrong path handling, and it will not be the pinned
version the orchestrator depends on. A Linux-native pinned install is required (S1.3).

## After the Phase 0 changes (verified 2026-11-30)

| Item | Before | After |
| --- | --- | --- |
| C: free | 16.2 GiB | **23.59 GiB** (temp + crash dumps cleared, 24 h age guard) |
| WSL RAM | 7 GiB | **9 GiB** (`memory=10GB`, `swap=8GB`, `processors=6` in `%USERPROFILE%\.wslconfig`) |
| WSL CPUs | 12 | 6 |
| systemd | `starting` | `running` |
| `dsh` | Windows 0.2.2-rc.1 via `/mnt/c` | **Linux 0.2.2-rc.5** at `~/.npm-global/bin/dsh` |
| Ubuntu root used | 12 GiB | ~14 GiB |

`autoMemoryReclaim` in `.wslconfig` is rejected as an unknown key by WSL 3.0.5 — do not add it.

**`processors=6` is deliberate**: 12 logical cores exist, but leaving 6 to Windows keeps the
machine responsive while a coding agent runs.

## What the audit did not check

- Network egress, Tailscale presence, whether Tailscale is installed at all.
- Provider API keys (must not be read or printed).
- Ollama model inventory and whether the GPU is actually used for inference (measured in S1.6).
- Windows Backup / restore points (needed before the disk change).
