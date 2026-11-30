# Agent OS — build progress

> Read this first. It is written so an agent with **no chat history** can continue.
> Update it before ending any session or finishing any step.

**Last updated:** 2026-11-30 (session 1)

---

## Where we are

| Field | Value |
| --- | --- |
| Current phase | **Phase 0 — Foundations** |
| Phase status | **Not started.** Machine audited; plan proposed; waiting on owner answers |
| Last finished step | S1.0 — machine audit, build notebook created |
| Next step | **S1.1 — reclaim disk space, then set WSL2 memory to 10 GB** (needs owner decisions first) |
| Blocking on | 4 owner answers (see Open questions) + disk space decision |

---

## Session 1 — what was done

1. Workspace was empty (no git, no files). This is the first session, so Phase 0.
2. Ran a read-only machine audit → results in `docs/machine-audit.md`.
   Reproduce with `build/audit-machine.ps1`.
3. Created the build notebook: this file, `build/error.md`, `build/decisions.md`.
4. Logged ERR-BUILD-0001 (WSL shell probes losing variables).
5. **Changed nothing on the system.** No packages installed, no config written, no services started.
   Starting the Ubuntu distro to run read-only commands is the only thing that happened.

---

## Audit summary (verified, see docs/machine-audit.md)

- HP ZBook Studio G5, i7-8850H (6C/12T), **15.7 GiB RAM**, Quadro P1000 **4096 MiB confirmed by nvidia-smi**.
- WSL 3.0.5.0, kernel 6.18.58.1, Ubuntu (systemd already `true` in `/etc/wsl.conf`), GPU visible in WSL.
- **WSL only sees 7 GiB RAM** — no `.wslconfig` exists. Target is about 10 GB.
- **Disk is critically short: C: 16.2 GiB free, D: 13.6 GiB free.** The WSL VHD lives on C:.
- `dsh` is **0.2.2-rc.1 but only as a Windows npm global** (`/mnt/c/.../npm/dsh`, reached through PATH interop). No Linux-native, pinned install yet.
- Ubuntu has node 24.14.0, python 3.12.3, git 2.43.0, Ollama 0.40.15. No `bun`.
- Docker Desktop is installed (`docker-desktop` distro present). v1 excludes Docker Desktop.

## `dsh` facts verified by running it (do not guess these again)

```
dsh [--profile] <name> [options] [app-args...]
dsh plugin --profile <name> <pnpm-args...>
  -V, --version
  --profile <name>               profile under $DSH_HOME/profiles
  --from-default-profile <name>  recreate profile from shipped template
  --patch <path>                 extra patch-list overlay (repeatable)
  --dump-config | --dump-config-schema | --dump-default-config
Examples: dsh web | dsh rescue --from-default-profile web |
          dsh headless "run the tests" | dsh tui --patch ./extra.yml |
          dsh tui --resume <session> | dsh plugin --profile tui add <package>
```

`$DSH_HOME` is unset. Profiles are a stack of plugin-bundle patch layers. **Still unverified:**
whether `headless` streams events, can pause for approval and resume with `--resume`.
That is exactly what the Phase 0 spike must prove.

---

## Phase 0 steps and acceptance checks

Each step is small and reviewable on its own. Do not start a step before the previous one passes.

| # | Step | Acceptance check | Status |
| --- | --- | --- | --- |
| 0.1 | Machine audit + notebook | `docs/machine-audit.md` matches `build/audit-machine.ps1` output | **done** |
| 0.2 | Reclaim disk; set `.wslconfig` memory=10GB, swap=8GB, move VHD if needed | `df -h /` ≥ 60 GB free; `free -g` shows 9-10 GB; `systemctl is-system-running` = running after `wsl --shutdown` | todo |
| 0.3 | Install pinned `dsh` **inside** Ubuntu, record version in `config/harness.json` | `dsh --version` from a Linux path, `command -v dsh` not under `/mnt/c` | todo |
| 0.4 | Provider config + budget cap in `config/` (no secrets in repo) | Gateway refuses a call over cap; a test call logs provider/model/tokens/cost | todo |
| 0.5 | Secrets file outside repo, owner-readable only; backup script | `~/agent-os-secrets/env` is 600; backup runs and restore is tested once | todo |
| 0.6 | Local model benchmark (Qwen3.5 4B, fall back to 2B) on the P1000 | Tokens/sec and RAM measured and written to `docs/benchmarks.md`; VRAM fits in 4 GB | todo |
| 0.7 | **Spike:** script starts a `dsh` session, streams, pauses for approval, resumes; checkpoints if not | One recorded transcript: start → stream → approval gate → resume → report. Fallback path documented if unsupported | todo |
| 0.8 | Exit test: one task on a paid model, one on the local model | Both produce a report; costs appear in `model_calls` log | todo |

---

## Open questions (owner must answer — do not assume)

1. Are **DeepSeek's data terms** acceptable for this code, including any client code?
2. Will any use be **commercial**? (Decides whether Tailscale personal use is valid and how providers are billed.)
3. Where should **notes** live: Markdown in repo, Obsidian, or Notion?
4. Which **two repositories** are the first test projects for the software department?

Also unresolved: what to do about **disk space** (16.2 GiB free on C:, 13.6 on D:).

---

## Standing rules for the next agent

- Read this file, then the index in `build/error.md`, then run `git status` and the test suite.
- Trust the repository over these notes. Correct them when they drift.
- Never claim something works without running it.
- Ask before: installing system packages, spending money, pushing, merging, deleting, exposing a port.
- Secrets never in chat, never in the repo, never logged.
- One question at a time to the owner; small reviewable steps.
