# Error log: build

> Build-time error log for the Agent OS project itself (format: section 9 of the build prompt).
> Runtime logs live in `orchestrator/error.md` and `departments/<name>/error.md`.
> Only the memory service writes these files at runtime. While building, the build agent writes them.

## Index

<!-- One line per entry. Loaded at project start. -->
- ERR-BUILD-0001 | workaround | bash, wsl, windows | variables empty in `wsl.exe bash -lc` probes | Inline full paths in WSL probes; no shell variables across the Windows→WSL boundary | seen 3
- ERR-BUILD-0002 | workaround | wsl, disk, windows | WSL VHD grows on C: with only 16 GiB free | Reclaim space before installing models or toolchains; VHD size is not the free space | seen 1
- ERR-BUILD-0003 | workaround | powershell, windows, tooling | command timed out after 295 s on a recursive C: scan | Make deep scans opt-in (`-Deep`); never scan all of C: in a blocking call | seen 2

## Entries

### ERR-BUILD-0001 · Shell variables are empty in `wsl.exe ... bash -lc` probes
- Signature: `ls: cannot access '<var>/subdir': No such file or directory` when `<var>` was assigned earlier in the same quoted script
- Status: workaround
- Context: Windows 11 host, Git Bash as the outer shell, WSL 3.0.5.0, Ubuntu, probe scripts passed as one `-lc` argument to `wsl.exe`
- Symptom: `X=/mnt/c/Users/...; ls $X/node_modules` reports `/node_modules`, i.e. `$X` expanded to empty. The same script sometimes works, which makes it look flaky rather than broken.
- Root cause: not fully determined. Assignments do expand in some invocations (`P=/mnt/c/...` worked), so the boundary is likely the Windows→WSL argument/PATH conversion of the `-lc` string, not bash itself. Unresolved detail; the workaround removes the dependency.
- Failed attempts: re-running the same probe (intermittent), and using different variable names (`D=`, `N=`, `P=`) — the only name that worked happened to be the one whose path had no `Users/<name>` segment that day.
- Fix: stop using shell variables in cross-boundary probes. Write the probe as a file and run it, or inline every full path literally. Verified by re-running the npm-global probe with literal paths, which listed `dsh`, `dsh.cmd`, `agent-browser` correctly.
- Verification: `dsh --version` and `dsh --help` run with no variables and produce correct output.
- Prevention: WSL probes are either a script file inside the distro, or one command with no variables.
- Applies when: invoking `wsl.exe` from Git Bash/PowerShell with a multi-statement `-lc` string. Not when running scripts already inside Linux.
- History: seen 3 times, 2026-11-30, task S1.0

### ERR-BUILD-0002 · WSL virtual disk lives on a nearly full C: drive
- Signature: `C: 376.7 GiB total, 16.2 GiB free` with the WSL VHDX (ext4.vhdx) stored on C:
- Status: workaround
- Context: HP ZBook Studio G5, Windows 11 (26200), C: 376.7 GiB / D: 97.7 GiB, WSL Ubuntu reporting a 1007 GiB virtual root with 945 GiB "free"
- Symptom: Ubuntu reports 945 GiB free while the host has 16.2 GiB. The ext4.vhdx is sparse, so the space is not real. Installing Ollama models (~3 GB), a toolchain and git repositories will consume the host's remaining space and can fill C: — which degrades Windows itself, not just the project.
- Root cause: default WSL storage location on C:; no cleanup performed on the host.
- Failed attempts: none yet; this was found during the audit, before any install.
- Fix: not yet applied. Options: (a) reclaim space on C:, (b) `wsl --export` + `--import` the distro onto D:, (c) both. Constraint: the build prompt requires repositories on the Linux file system, so moving the repo to `/mnt/d` is not acceptable.
- Verification: to be `df -h /` on the host showing at least 60 GiB free after the change, and `free -g` inside Ubuntu still healthy.
- Prevention: check host free space before any step that installs models or toolchains; never trust `df` inside WSL for capacity planning.
- Applies when: any step that writes more than a few hundred MB inside WSL.
- History: seen 1 time, 2026-11-30, task S1.0

### ERR-BUILD-0003 · A recursive scan of C: exceeds the command time limit
- Signature: `Command timed out after 295 seconds` on `Get-ChildItem C:\ -Recurse`
- Status: workaround
- Context: Windows 11, PowerShell 5.1 via `powershell.exe -NoProfile -File`, command executed through the agent's terminal tool whose hard cap is 295 s
- Symptom: `build/scan-disk.ps1` produced its candidate table, then hung in the vhdx search under `AppData\Local` and the top-25 C: walk. Two runs in a row ended the same way, once after 295 s and once after 280 s under an outer `timeout`.
- Root cause: whole-volume recursive enumeration on a 300 GiB-plus NTFS volume with a Defender filter is minutes of work, not seconds. The command cap is shorter than the scan.
- Failed attempts: raising the requested timeout to 420 s — capped at 295 s anyway. Wrapping in `timeout 280` merely moved the cutoff earlier and hid the non-zero exit.
- Fix: measure named candidates instead of the whole volume, and gate the expensive walk behind `-Deep`. Verified: the targeted run finished inside 280 s and returned every size needed for the reclaim proposal.
- Verification: `build/scan-disk.ps1` (no flag) exits within the cap and prints the candidate table, the WSL vhdx sizes and the free-space line.
- Prevention: never enumerate `C:\` in a blocking call. Scan named paths, or run it as a BACKGROUND process with output to a log.
- Applies when: PowerShell across a large NTFS tree. Not when scanning a project folder.
- History: seen 2 times, 2026-11-30, task S1.0b
