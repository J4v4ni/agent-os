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

## D-004 · Pin the harness version in config, never in code
**2026-11-30 · decided**

**Decision:** `config/harness.json` holds the pinned `dsh` version and profile name. Code reads it.
Model names, prices and rate limits go in `config/models.json` and `config/prices.json` for the same
reason: they change without our code changing.
