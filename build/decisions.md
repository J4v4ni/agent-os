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

---

## D-010 · The system lives Windows-native — supersedes D-001
**2026-12-09 · decided by the owner**

**Decision:** the whole system runs natively on Windows at this repository path. No step depends on
`wsl.exe` any more. D-001 (staging area → `~/agent-os` in WSL) is **superseded**; the NTFS-slowness
concern it recorded applies only to *Linux* tools on `/mnt/d`, which no longer exist in the workflow.

**Why:** the owner asked directly why WSL was involved. Audit showed the constraint came from the old
build prompt, not from the harness: `dsh` is Windows-aware (its composed profile enables
`pwsh-sandbox`, `tool-pwsh`, `terminal-pwsh` on `win32`), and node v24.13.0 on Windows already meets
the `>=24.9.0` engine requirement. Going native removes ERR-BUILD-0001 and ERR-BUILD-0004 by
construction — both are Windows↔WSL boundary failures.

**Consequence:** harness re-pinned on Windows (B2), skills installed to the Windows user scope (B4),
the two `.sh` scripts ported to PowerShell (B5). WSL is retired after the UI cutover is verified
(D-013). The old WSL install stays untouched until then so nothing is destroyed before proof.

---

## D-011 · No local model — Ollama dropped
**2026-12-09 · decided by the owner**

**Decision:** all inference goes through the DeepSeek API. Phase 0 step 0.6 (local model benchmark on
the P1000) is **cancelled**; Ollama stays only where it already is inside WSL, unused, and is removed
with the distro (D-013).

**Why:** owner's call. It also removes a ~3 GB model from a C: drive with ~23 GiB free and removes a
VRAM-contestion question from every future session.

---

## D-012 · Custom UI = React + Vite + TS, a frontend swap over the shipped backend
**2026-12-09 · decided by the owner**

**Decision:** the custom UI is built with React + Vite + TypeScript and talks to the **unchanged**
`dsh --profile web` backend through the gateway it already exposes (`dsh-api-gateway` +
session/job/terminal/workspace/settings controllers). We replace the frontend, never the agent.

**Why:** the owner wants a full UI change while keeping every capability the shipped UI offers. The
shipped client is itself just a client of that API, so parity means covering the inventory, not
rebuilding the harness. React was chosen for component-model fit with the shipped client and for
skill support (ui-ux-pro-max targets it).

**Consequence:** step C1 (API spike → `docs/dsh-api-inventory.md`) is on the critical path — no
wiring happens before the surface is enumerated. Parity gate C4 walks the 42-row inventory.

---

## D-013 · WSL is retired after cutover, then its disk is reclaimed
**2026-12-09 · decided by the owner**

**Decision:** keep the Ubuntu distro installed until the Windows-native path + custom UI are verified
end-to-end (C4/C5). After that: `wsl --unregister` Ubuntu, and the ext4 VHDX on C: is offered back to
the owner as an approved reclaim item (it is one of the candidates in `docs/disk-reclaim.md`,
ERR-BUILD-0002).

**Why:** nothing should be destroyed before the replacement is proven, but the VHDX is real bytes on a
critically full C:.

---

## D-014 · Custom UI visual direction: V3 terminal blueprint
**2026-12-09 · decided by the owner**

**Decision:** the custom UI (D-012) uses the **V3 · Terminal blueprint** mockup. Dark slate ground
with a faint blueprint-grid undertone, monospace everywhere including chrome labels, chromatic
color reserved for status only (green / amber / red) — no decorative accent. Medium tabular
density: 13.5px UI text, 36px rows, 20px gutter.

**Why:** chosen by the owner from three mockups with identical content (v1-dark-instrument,
v2-light-workbench, v3-terminal-blueprint), so surface language was the only variable. The
blueprint/terminal register fits an agent-workbench tool whose primary content is traces, diffs,
terminals and audit events; status-only color keeps green meaning "approved/ok" and amber meaning
"running/awaiting" without decoration diluting either signal.

**Consequence:** `ui/DESIGN.md` is seeded from V3 (the token/component source of truth for C2/C3);

---

## D-015 · The UI speaks the wire directly — Option B, not the client packages
**2026-12-09 · decided (build step C3)**

**Decision:** the custom UI talks to the gateway over `POST /api/<endpoint>` and the
`/api/remote.mux` WebSocket, through `ui/src/api/client.ts` (~110 lines), instead of runtime-mounting
the official client packages (`installConnection`, `$mount`, the Serpent/Cordis tree).

**Why:** the inventory guessed Option A would be "wiring is immediate", but the packages are built
for the shipped page boot graph (a lazy module table, `window.__DSH_BOOT__`), and reproducing that
inside a standalone Vite app is more moving parts than the wire itself. The wire needs no plugin
tree, no Context, no RPC generation: one fetch, one socket, a correlation id. Two facts made it
small enough to be the cheaper path: the endpoint is the URL path, and args are named parameters.

**Consequence:** we own reconnect and correlation. Current behaviour: a stopped stream surfaces in
the notice bar and the session is reopened by clicking it; there is no automatic retry yet. If
parity work needs the client's generation/journal machinery (C4), revisit this decision rather than
re-deriving it.

**Supersedes:** the Option A recommendation recorded in `docs/dsh-api-inventory.md` §1 for the C3
step only.
`ui/mockups/v3-terminal-blueprint.html` is kept as its visual reference. The V1 and V2 mockups are
deleted. Parity against the 42-row inventory (`docs/dsh-api-inventory.md`) is unaffected — this
decision fixes appearance only.

---

## D-016 · The session follows Settings — the model is never sticky
**2026-12-15 · decided**

**Decision:** the workbench keeps no model of its own. Before every send, and whenever Settings names a
different route, the client reads the Manager route (Plan mode) or the Staff route (Build mode), calls
`session/selectModel`, and adopts the result only after the Host accepts it. Every accepted change
prints one line in the transcript (`Model changed to Gemini 2.5 Pro (Google).`), and a rejected change
prints `Model not changed: …` and leaves the old route in place. The dropdowns list connected
providers only.

**Why:** the owner asked for one source of truth for routing. A sticky model in the page drifts from
Settings, and the drift is invisible: the user believes they changed the model and the agent did not.
Printing the change makes the switch auditable, and refusing to prompt on a rejected route keeps a
failed switch from silently running on the wrong provider.

**Consequence:** the local `model` is a mirror of the Host's accepted route, never a preference. The
route is also shown in the top bar and on every assistant message. A rejected route holds the typed
text in `state.routeFix` and the conversation offers *Fix model in Settings* / *Resend message*.

---

## D-017 · One serialized queue for every settings write
**2026-12-15 · decided**

**Decision:** all settings writes go through `mutateSettings(ns, ops)`: one queue, one writer at a
time, the revision read fresh from `settings/describe` immediately before each write, and one retry
when the Host answers `settings/conflict`.

**Why:** the Host compares `expectedRevision` with the document it holds. Four independent
`settings/mutate` calls could interleave, and a client-held revision goes stale as soon as anything
else writes the namespace — the write then fails with a conflict the user cannot act on.

**Consequence:** the client no longer stores a revision (`mcpRevision` is gone). A conflict costs one
extra read and one retry; a rejected write is reported, never swallowed.

---

## D-018 · Auto-approval lives in the session and can be taken back
**2026-12-15 · decided**

**Decision:** "always allow" applies to the open session only. Approved tools are listed in the
transcript when they are used, and the conversation shows a chip per tool that revokes the rule.

**Why:** a blanket, persisted permission is the one failure mode a harness user cannot undo. A
session-scoped rule is still useful (the same tool called twenty times in one task) and still
recoverable (one click puts the question back).

**Consequence:** the rules live in `state.autoAllow` and are cleared when a session is opened or
closed. Nothing is written to the Host, so nothing survives the session — by design.
