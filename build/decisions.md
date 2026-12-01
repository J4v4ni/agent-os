# Decisions

Small, dated records of choices with their reasons. Append only; supersede rather than rewrite.
Anything that changes a fixed constraint or costs money needs the owner's approval and is marked as such.

---

## D-001 · Workspace on Windows is a staging area, not the real repo
**2026-11-30 · decided**

The build prompt requires repositories on the Linux file system inside WSL2. This workspace
(`D:\My Coding Projects\DeepSeek Harness\Agent OS`) is on NTFS. Starting a Node service, SQLite
in WAL mode and git hooks from `/mnt/d` is slow and, for file watching and file locking, unreliable.

**Decision:** treat this folder as the planning and staging area. The running project will live at
`~/agent-os` inside Ubuntu. Documents written here are the source of truth until the move; the
move is a single reviewed step (S1.3, after disk space is sorted).

**Open:** whether to keep this folder as a git remote for the Linux checkout, or to clone from a
single origin. Deferred until the owner picks where notes live.

---

## D-002 · Do not install anything until disk space is resolved
**2026-11-30 · decided**

ERR-BUILD-0002: 16.2 GiB free on C:. A 4B model (~3 GB), a Node toolchain, and a few repositories
fit, but the margin is too small to also run WAL-mode SQLite, backups and worktrees. Filling C: is
a host-level failure, not a project-level one.

**Decision:** no installs beyond what already exists until the owner chooses a reclaim plan.

---

## D-003 · Verify `dsh` behaviour by running it, not by reading about it
**2026-11-30 · decided**

`dsh` is a developer preview (installed: 0.2.2-rc.1). Its launcher already documents profiles as
ordered plugin-bundle patch layers, plus `headless`, `--resume`, `--patch` and `plugin`.

**Decision:** the orchestrator depends on `dsh` only through `adapter/`. Phase 0's spike must prove
start → stream → pause for approval → resume by transcript. If `headless` cannot pause for approval,
fall back to headless runs with our own checkpoints, documented in `docs/`.

---

## D-005 · Owner answers, session 1
**2026-11-30 · decided by the owner**

| Question | Answer | Consequence |
| --- | --- | --- |
| DeepSeek data terms | **Yes, all code including client work** | `code` and `research` data classes may route to DeepSeek. `personal` and `secret` still may not. Client-code handling becomes a per-project switch if that ever changes. |
| Commercial use | **Not sure yet** | Build for personal use. Tailscale is fine for now, but every dependency whose licence changes for commercial use is flagged in `docs/licences.md` as we add it. Tailscale must move to a paid plan before any commercial use. |
| Notes location | **Markdown in the repo** | Notes are `.md` files under `projects/<name>/` and `departments/*/knowledge/`. Obsidian-compatible, indexed by the knowledge base. No Notion. |
| First test repos | **Decide later; start with a throwaway** | Phase 2 uses a disposable repo so real code is never at risk while gates are being tuned. |
| Disk space | **Scan, then propose deletions for approval** | `build/scan-disk.ps1` reports; nothing is deleted without an explicit yes per item. |

---

## D-006 · Skills go in the user scope, not into a profile bundle
**2026-11-30 · decided**

`dsh` discovers skills from six roots in rank order: `<project>/.dsh/skills` (100),
`<project>/.agents/skills` (200), `Config.customSkillDirs` (300), `<dshHome>/skills` (400),
`<agentsHome>/skills` (500), `bundledSkillDir` (600).

**Decision:** install skills at `~/.agents/skills`, the Agent Skills standard location that both
upstream installers target and `dsh` reads at rank 500. User scope means every profile — `headless`
and `web` alike — sees them without a profile edit, which is what "base layer" means for skills.
Do not patch `@deepseek-ai/dsh-base` itself: it is an npm bundle, and edits there vanish on upgrade.

Only `name` + `description` enter the session catalog; the body loads on invocation. So a skill
costs a line in every session, not its whole file.

---

## D-007 · The pre-compaction graph refresh belongs to the orchestrator
**2026-11-30 · decided**

Owner requirement: the code graph must be current when a session compacts, because compaction is
exactly when the code leaves context.

**Finding:** `dsh` compaction is a capability seam (service `ctx.compaction`, backend
`compaction-basic`, human consumer `dsh-command-compact`) emitting `compaction/start`,
`compaction/summary`, `compaction/end`. There is **no documented pre-compaction shell hook**, so this
cannot be wired as a harness hook today.

**Decision:** `scripts/pre-compact.sh` is the single implementation. The orchestrator calls it as
part of its own compaction step (Phase 1), so the refresh is code, not a sentence in a prompt. It
refreshes only repos that already have `graphify-out/graph.json` — building a first graph stays a
deliberate action, never a surprise during compaction.

---

## D-008 · rtk, and only the Apache-2.0 edition of it
**2026-11-30 · decided**

`rtk` (github.com/rtk-ai/rtk, Rust, v1.3.0) compresses command output before an agent reads it.
It ships as two editions whose binaries have the same name and cannot coexist:

| Edition | Licence | Adds |
| --- | --- | --- |
| `rtk` | Apache-2.0 **+ BUSL-1.1** | command filters **and** the pipeline engine |
| `rtk-oss` | Apache-2.0 only | command filters only |

**Decision: install `rtk-oss`.** The owner's commercial status is still undecided (D-005), and the
BUSL engine's value is the Claude-Code-specific pipeline feature — unusable from `dsh`, which is not
one of rtk's 18 supported agents. So the mixed-licence build would add a licence question for zero
capability. Reversible in one command if pipelines are ever wanted.

The installer's sha256 check was allowed to run; the script was downloaded and read first
(no sudo, no shell-rc edits, installs to `~/.local/bin`).

---

## D-009 · rtk is wired at prompt level for now, and that is a known gap
**2026-11-30 · decided**

`rtk init` supports 18 agents by hook, plugin or rules file. `dsh` is not one, so nothing is
compressed automatically. `skills/rtk/SKILL.md` (installed to the user skill layer) tells agents
when to reach for it, including when **not** to: small output, files about to be edited, and the
failing command being debugged.

**This is prompt-level, not enforcement** — the same weakness D-002 of the build rules warns
about. The real fix is for the orchestrator's sandbox shell to route through `rtk` in code, so no
agent has to remember. Tracked as step 0.3e.

Measured on this repo: `git log` 2539 bytes raw, 1332 through rtk (47% smaller). `rtk gain` reports
35.1% for the same run because it estimates tokens as bytes/4 and counts differently — quote the
byte measurement, not the dashboard, when precision matters.

---

## D-004 · Pin the harness version in config, never in code
**2026-11-30 · decided**

**Decision:** `config/harness.json` holds the pinned `dsh` version and profile name. Code reads it.
Model names, prices and rate limits go in `config/models.json` and `config/prices.json` for the same
reason: they change without our code changing.
