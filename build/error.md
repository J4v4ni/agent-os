# Error log: build

> Build-time error log for the Agent OS project itself (format: section 9 of the build prompt).
> Runtime logs live in `docs/operations/runtime-errors.md` and `the affected project's own error log`.
> Only the memory service writes these files at runtime. While building, the build agent writes them.

## Index

<!-- One line per entry. Loaded at project start. -->
- ERR-BUILD-0001 | workaround | bash, wsl, windows | variables empty in `wsl.exe bash -lc` probes | Inline full paths in WSL probes; run any loop from a script file, never a quoted one-liner | seen 7
- ERR-BUILD-0004 | fixed | npm, wsl, windows, path | `dsh` installed in Linux still resolved to the Windows rc.1 shim | Absolute path in config; PATH snippet with a duplicate guard | seen 2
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
- Also seen as: `for d in <dir>/*/; do ... "$d" ...; done` printing empty iterations, and `for s in a b c; do ln -sfn <dir>/$s ...; done` creating **one** bogus symlink named after the target instead of eight correct ones — the loop variable was empty, so the command silently did the wrong thing rather than failing.
- Prevention: WSL probes are either a script file inside the distro, or one command with no variables. **Any `for` loop goes in a script file** (`scripts/link-skills.sh` exists for exactly this reason). When a batch command must be a one-liner, verify the artifact count afterwards, not just the exit code.
- Applies when: invoking `wsl.exe` from Git Bash/PowerShell with a multi-statement `-lc` string. Not when running scripts already inside Linux.
- History: seen 7 times, 2026-11-30, tasks S1.0, S1.3, S1.4

### ERR-BUILD-0004 · A Linux install is shadowed by the same-named Windows binary
- Signature: `command -v dsh` → `/mnt/c/Users/Administrator/AppData/Roaming/npm/dsh` and `dsh --version` → `0.2.2-rc.1` immediately after a successful Linux-side `npm install -g` of 0.2.2-rc.5
- Status: fixed
- Context: WSL2 Ubuntu, npm prefix `/home/javanvibecodes/.npm-global` (user-level, no sudo), Windows PATH interop appending `/mnt/c/.../AppData/Roaming/npm`
- Symptom: The install reported `added 673 packages` and exit 0, yet `dsh --version` still printed the old Windows version. Easy to misread as "the install silently failed".
- Root cause: the user-level npm global bin directory is not on PATH in a fresh WSL shell, so the Windows npm shim — which *is* on PATH through interop — wins. Two different `dsh` binaries with the same name, one of them reachable only by accident.
- Failed attempts: appending `export PATH=...` to `~/.profile` and `~/.bashrc` produced a *frozen PATH snapshot* because the `$HOME`/`$PATH` text was expanded while writing the file, and the verification shell had already read the old `.profile`. Re-running the check in the same shell reported the stale state twice.
- Fix: write the guard-free line as a file using printf octal escapes so no layer expands it — `printf 'if [ -d "\044HOME/.npm-global/bin" ]; ...'` — then source that snippet from the top of `~/.bashrc` and the end of `~/.profile`, and record the absolute binary path in `config/harness.json` so code never consults PATH at all.
- Verification: fresh login shell → `command -v dsh` = `/home/javanvibecodes/.npm-global/bin/dsh`, `dsh --version` = `0.2.2-rc.5`; `dsh --profile headless --dump-default-config` prints a composed plugin tree.
- Prevention: after installing a CLI inside WSL, print `command -v`, the version and the resolved absolute path in a **new** shell. If a Windows copy of the same tool exists, assume the Windows one wins and pin the absolute path in config.
- Applies when: any tool installed both on Windows and inside WSL (node, npm, dsh, python, git, gh).
- History: seen 2 times, 2026-11-30, task S1.3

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
