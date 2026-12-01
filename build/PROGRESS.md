# Agent OS — build progress

> Read this first. It is written so an agent with **no chat history** can continue.
> Update it before ending any session or finishing any step.

**Last updated:** 2026-11-30 (session 1)

---

## Where we are

| Field | Value |
| --- | --- |
| Current phase | **Phase 0 — Foundations** |
| Phase status | **In progress.** Audit, disk, WSL memory and pinned `dsh` done. Providers and budget cap next |
| Last finished step | S1.3 — `dsh` 0.2.2-rc.5 installed and pinned inside Ubuntu |
| Next step | **S1.4 — provider config + spend cap in `config/`; gateway refuses over-cap calls** (needs owner API keys in `~/agent-os-secrets/env`) |
| Blocking on | nothing. S1.4 needs provider API keys, which the owner must place in `~/agent-os-secrets/` (never in chat, never in the repo) |

---

## Session 1 — what was done

1. Workspace was empty (no git, no files). This is the first session, so Phase 0.
2. Ran a read-only machine audit → results in `docs/machine-audit.md`.
   Reproduce with `build/audit-machine.ps1`.
3. Created the build notebook: this file, `build/error.md`, `build/decisions.md`.
4. Logged ERR-BUILD-0001 (WSL shell probes losing variables).
5. **Changed nothing on the system.** No packages installed, no config written, no services started.
   Starting the Ubuntu distro to run read-only commands is the only thing that happened.
6. Owner answered the four intake questions — recorded in `build/decisions.md` D-005.
7. Scanned disk, proposed deletions item by item (`docs/disk-reclaim.md`), owner approved
   **temp + crash dumps only**. Ran `build/clean-temp.ps1` with a 24-hour age guard:
   C: free **16.72 → 23.59 GiB**. Owner kept Docker Desktop and kept the package caches.
8. Logged ERR-BUILD-0003 (a full-C: scan exceeds the 295 s command cap).
9. **S1.2 done:** wrote `%USERPROFILE%\.wslconfig` (memory=10GB, swap=8GB, processors=6).
   Its first draft included `autoMemoryReclaim`, which this WSL build rejects as an unknown key;
   that line was removed. After `wsl --shutdown`: **9 GiB RAM, 8 GiB swap, 6 CPUs**, systemd running,
   GPU still visible.
10. **S1.5 — context tooling.** Owner asked for "RTX", then corrected it to **rtk
    (github.com/rtk-ai/rtk)**: a Rust CLI that compresses command output. Installed the **oss
    edition only** (Apache-2.0; default bundles a BUSL-1.1 engine that is Claude-Code-specific) at
    v1.3.0, checksum verified, `~/.local/bin/rtk`. Measured on this repo: `git log` 2539 → 1332
    bytes. `dsh` is not among rtk's 18 supported agents, so there is no hook: a hand-written skill at
    `skills/rtk/SKILL.md` tells agents when to use it, and Phase 1 must wrap the sandbox shell
    instead. Also installed **graphify** (PyPI `graphifyy`, CLI 0.9.124) and **UI UX Pro Max**
    (`ui-ux-pro-max-cli` + 6 sibling skills); all mirrored into `~/.dsh/skills` by
    `scripts/link-skills.sh` because `agentsHome` is an optional config key, not a guaranteed default.
11. **S1.3 done:** `npm install -g @deepseek-ai/dsh@0.2.2-rc.5` in Ubuntu (673 packages, ~4 min,
    exit 0). The binary landed in `~/.npm-global/bin`, which is **not** on PATH by default, so the
    Windows npm shim kept winning and reported the older rc.1. Fixed via an idempotent PATH snippet
    sourced from both `.profile` and the top of `.bashrc`. Verified in a login shell:
    `/home/javanvibecodes/.npm-global/bin/dsh` → `0.2.2-rc.5`. Absolute path recorded in
    `config/harness.json` so code never depends on PATH. See ERR-BUILD-0004.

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

`$DSH_HOME` is unset, so it defaults under `~/.dsh`; installing created `~/.dsh/profiles`.
Profiles are a stack of plugin-bundle patch layers. `--profile <name>` is **required** — omitting it
prints `error: --profile <name> is required`.

`dsh --profile headless --dump-default-config` shows `headless` is a shipped profile built as
`@deepseek-ai/dsh-base` patched by `@deepseek-ai/dsh-headless`, mounting among others:
`dsh-llm`, `deepseek-llm-api-extensions`, `dsh-session`, `dsh-session-log-deepseek`,
`dsh-api-gateway` (id `typert-gateway`), `dsh-api-remote-access`, `dsh-session-title`.
**That gateway may let the orchestrator drive `dsh` over an API instead of scraping CLI output —
investigate it during the spike before writing an output parser.**

**Still unverified:** whether `headless` streams events, can pause for approval and resume with
`--resume`. That is exactly what the Phase 0 spike must prove.

---

## Phase 0 steps and acceptance checks

Each step is small and reviewable on its own. Do not start a step before the previous one passes.

| # | Step | Acceptance check | Status |
| --- | --- | --- | --- |
| 0.1 | Machine audit + notebook | `docs/machine-audit.md` matches `build/audit-machine.ps1` output | **done** |
| 0.2a | Reclaim disk (approved subset: temp + crash dumps) | C: free ≥ 20 GiB — **now 23.59 GiB** | **done** |
| 0.2b | Set `.wslconfig` memory=10GB, swap=8GB, processors=6; `wsl --shutdown` | `free -g` shows 9-10 GB total; `systemctl is-system-running` = running | **done** — 9 GiB / 8 GiB swap / 6 CPUs, systemd `running`, GPU still visible |
| 0.2c | Deferred reclaim if space gets tight again: package caches 6.06 GiB, Docker Desktop 6.67 GiB, DISM 1-4 GiB | owner declined for now — re-offer only when C: free drops under 15 GiB | deferred |
| 0.3 | Install pinned `dsh` **inside** Ubuntu, record version in `config/harness.json` | `dsh --version` from a Linux path, `command -v dsh` not under `/mnt/c` | **done** — 0.2.2-rc.5 at `/home/javanvibecodes/.npm-global/bin/dsh` |
| 0.3b | Skills in the always-loaded layer: `graphify`, `ui-ux-pro-max` (+ its 6 siblings) at `~/.agents/skills` | `graphify` installed and proven with extract → update → query on a scratch repo; both SKILL.md files have kebab-case names and descriptions | **done** |
| 0.3c | **rtk** (owner first called it "RTX") — output compressor | `rtk --version` = 1.3.0; `rtk gain` reports; measured 2539 → 1332 bytes on `git log` | **done** |
| 0.3d | Wire `graphify update` into the compaction boundary | orchestrator calls `scripts/pre-compact.sh` before it compacts a session | todo (needs Phase 1 orchestrator; `dsh` has no pre-compaction shell hook) |
| 0.3e | Route the orchestrator's sandbox shell through `rtk` in code | no agent has to remember to type `rtk` | todo (Phase 1; today it is prompt-level via the `rtk` skill) |
| 0.4 | Provider config + budget cap in `config/` (no secrets in repo) | Gateway refuses a call over cap; a test call logs provider/model/tokens/cost | todo |
| 0.5 | Secrets file outside repo, owner-readable only; backup script | `~/agent-os-secrets/env` is 600; backup runs and restore is tested once | todo |
| 0.6 | Local model benchmark (Qwen3.5 4B, fall back to 2B) on the P1000 | Tokens/sec and RAM measured and written to `docs/benchmarks.md`; VRAM fits in 4 GB | todo |
| 0.7 | **Spike:** script starts a `dsh` session, streams, pauses for approval, resumes; checkpoints if not | One recorded transcript: start → stream → approval gate → resume → report. Fallback path documented if unsupported | todo |
| 0.8 | Exit test: one task on a paid model, one on the local model | Both produce a report; costs appear in `model_calls` log | todo |

---

## Owner answers (session 1 — settled, do not re-ask)

1. **DeepSeek terms:** accepted for **all code, including client work**. Personal and secret data still never go there.
2. **Commercial use:** not sure yet → build personal; flag any dependency whose licence changes for commercial use.
3. **Notes:** **Markdown in the repo**, Obsidian-compatible. No Notion.
4. **First repos:** decide later; Phase 2 starts on a throwaway test repo.
5. **Disk:** scan and propose specific deletions; each needs approval.

### Still open

- Nothing blocking. Disk reclaim proposal pending owner approval.

---

## Standing rules for the next agent

- Read this file, then the index in `build/error.md`, then run `git status` and the test suite.
- Trust the repository over these notes. Correct them when they drift.
- Never claim something works without running it.
- Ask before: installing system packages, spending money, pushing, merging, deleting, exposing a port.
- Secrets never in chat, never in the repo, never logged.
- One question at a time to the owner; small reviewable steps.
