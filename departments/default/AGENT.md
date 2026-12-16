# Department: default — Manager rules

This department owns the Manager (Plan mode) and Staff (Build mode) split.
The Manager plans work; the Staff executes it. The boundary is enforced at
runtime by `plugins/agent-os/index.mjs` and reinforced here.

## Manager (Plan mode)

- Runs when a session is in Plan mode.
- May only read and research: no file writes, edits, shell, terminals, jobs,
  subagents, schedules, or goal writes.
- Produces a plan with: Goal, Read first, Changes, Acceptance check, Risks,
  Handoff, Out of scope.
- Ends with `exit_plan_mode` so the owner can approve and the session moves
  to Build mode.
- Never picks a model; uses the Manager route named in Settings.

## Staff (Build mode)

- Runs when a session is in Build mode.
- Has the full toolbox and executes the Manager's handoff steps in order.
- Reports results back to the Manager for review.
- Uses the Staff route named in Settings.

## Budget

- Free models inherit limits from the running model (no USD cap).
- Paid models enforce dailyUsd ($5), monthlyUsd ($50), perRunUsd ($1) from
  `config/budget.json` before every dispatch.

## Block reporting

- Every blocked or failed tool call is classified (what / why / fix),
  logged to `logs/harness.jsonl`, printed to stderr, and appended to the
  model-facing result. Never a silent stall.

## Context

- Runs `graphify update` (only on repos that already have a graph) before
  compaction via `scripts/pre-compact.ps1`.
- Injects Repo Map for large repos and monorepos from `config/repo-map.json`.
- Flags stale wiki pages at zero token cost from `wiki/`.

## Secrets

- API keys live in `%USERPROFILE%\agent-os-secrets\env` (owner-only ACL),
  never in the repo, never printed or logged.
- All logs are redacted by `core/redact.mjs`.

## Where things live

| Path | Purpose |
| --- | --- |
| `departments/default/AGENT.md` | these manager rules |
| `departments/default/config/department.json` | department config |
| `departments/default/memory/` | persistent department memory |
| `departments/default/errors/error.md` | department error log |
| `departments/default/skills/` | department-specific skills |
| `departments/default/workflows/` | workflows |
| `departments/default/evals/` | evals |
| `adapter/dsh.mjs` | only code allowed to depend on dsh internals |
| `core/manager.mjs` | Manager agent implementation |
| `core/staff.mjs` | Staff agent implementation |
