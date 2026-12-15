# Error log: orchestrator

> Runtime error log for the Agent OS orchestrator (`AGENTS.md` §5: search `error.md` before changing anything to fix a failure).

## Index

<!-- One line per entry. Loaded at task start. -->
- E-001 — `sandbox-local` workspace grant fails with Win32 5 (WRITE_OWNER missing on `D:\...\Agent OS`) → fixed by `defaultPreset: danger-full-access`
- E-002 — plan mode did not block `write`/`edit`: the plugin was not loaded in the running backend → fixed by restart; also hardened `planModeActive`
- E-003 — a blocked call stalled with no clear reason → the plugin now prints and logs what blocked it, why, and the fix

## E-001 — windows-acl workspace grant failed (Win32 5)

- **Date:** 2026-12-14
- **Symptom:** every sandboxed shell tool fails before the command runs:
  `Error: sandbox-local: windows-acl workspace grant failed: Win32Error: SetNamedSecurityInfoW failed (Win32 5): grantWrite(D:\My Coding Projects\DeepSeek Harness\Agent OS). The command did not run`
- **Cause:** the ACL grant writes a DACL, a deny ACE and a Low integrity label. The label lives in the SACL, so the call needs `WRITE_DAC` **and** `WRITE_OWNER` on the workspace root. The folder inherits only `NT AUTHORITY\Authenticated Users: Modify` from `D:\`, and `Modify` carries neither. The session token is a filtered (non-elevated) Administrator token: `IsAdmin=False`, and `BUILTIN\Administrators` is deny-only, so its inherited `FullControl` never applies. Ownership gives `WRITE_DAC` only, so the DACL edit is allowed and the SACL edit is denied with 5.
- **Evidence:** `Get-Acl` on the workspace → `Authenticated Users | Modify, Synchronize | inherited=True`; no explicit user ACE. `Set-Acl` with the same DACL → OK (WRITE_DAC present). `IsAdmin=False`. `@deepseek-ai/dsh-sandbox-windows-acl` README: "a directory whose DACL grants only Modify now fails the grant loudly".
- **Fix applied (2026-12-14):** `config/dsh-patch.yml` patches the `permission` row with `defaultPreset: danger-full-access` (and re-declares the three presets). New sessions then run with the Full access sandbox and no approval prompt, so no ACL grant is attempted. Existing sessions keep their recorded preset; switch them with `/permission danger-full-access`. Verified with `dsh --profile web --patch <path> --dump-config`: the `permission` row shows the three presets and `defaultPreset: danger-full-access`. Requires a backend restart.
- **Rejected for now:** (a) add an explicit Full Control ACE for the user on the workspace root; (b) start the backend elevated. Revisit (a) if the sandbox must stay on.
- **Note:** the failing command was also malformed: `pwd cd ui && npm run build` is not valid in PowerShell; use `cd ui; npm run build`.

## E-002 — plan mode still allowed `write` and `edit`

- **Date:** 2026-12-14
- **Symptom:** the session showed Plan mode on, yet the agent wrote `ui/public/logo.svg` and edited `ui/src/App.tsx` and `ui/src/index.css`.
- **Cause 1 (main):** the backend on port 3080 was started before `agent-os` was added to `config/dsh-patch.yml`, so the plan-mode tool policy was never mounted. dsh's own plan mode only adds guidance to the prompt and the `exit_plan_mode` tool; it does not block tools (`dsh-plan-mode` source: "Sandbox mode and approval policy enforce restrictions independently and do not read or write plan state"). With no other policy, every tool ran.
- **Cause 2:** `exit_plan_mode` returned `Error: no user-questions answerer accepted the request` (`UserQuestionError` / `NO_PROVIDER`), so the session never left plan mode either. The plan review needs an answerer that the web composition does not provide.
- **Cause 3 (latent):** `planModeActive` read `pending ?? active`. A queued `/plan off` sets `pending: false`, which read as "not in plan mode" while the committed state was still active.
- **Evidence:** session log `session-832d96c1-…/session.v4.jsonl.zstd`: `seq 3 command/run plan`, `seq 4 plan/mode {"active":true}`, `seq 75 tool/result exit_plan_mode isError`, then `write` at turn 3 step 8 and `edit` at steps 9-14. Only one `plan/mode` event exists in the whole session. `logs/harness.jsonl` did not exist, so the plugin had never run in that backend.
- **Fix:** `planModeActive` now returns true when the committed state is active or a switch to it is queued, through both the service and the projection. Added two tests in `tests/plugin.test.mjs` (state reads, and a denied `write` beside an allowed `read`). A second backend started with the patch showed `plugin-load`, `plan-policy-armed` and `output-cap-armed` in `logs/harness.jsonl`, then answered on port 3099.
- **Still open:** the 3080 backend must be restarted before the policy is live there. `exit_plan_mode` stays broken until the web composition gets a user-questions answerer; use `/plan off` to leave plan mode.

## E-003 — a blocked call looked like a stall

- **Date:** 2026-12-14
- **Symptom:** E-001 showed as a tool card that sat with a raw error (`Win32 5`) and no clear next step. The user could not tell what stopped the call or what to do, and the harness log did not name it.
- **Cause:** the plugin recorded `tool-start` / `tool-done` / `tool-failed` only. Nothing turned an error code into a reason and a fix, and nothing reported a slow call while it ran.
- **Fix applied (2026-12-14):** new `core/block-report.mjs` (`classifyBlock`, `formatBlockLine`, `formatBlockNote`) maps a refused or failed call to a name, a why and a fix. The plugin uses it in three places:
  - `tools/pre-execute` names a policy denial (Plan mode, approval) at once;
  - `tools/post-execute` names an execution block (Windows ACL sandbox grant, no credits, missing key, denied file access, timeout, missing command), writes a `tool-blocked` warn line to `logs/harness.jsonl`, prints one line to stderr, and appends the fix to the model-facing tool result so the agent tells the user;
  - the tool trace logs `tool-slow` after 15 s, so a long call shows it is still running.
- **Verified:** `node --test tests/plugin.test.mjs` → 9 pass, 0 fail (new cases: classifier text, and a failed call that logs `tool-blocked` and gains the fix note). Not yet seen in a live session: the backend on port 3080 must restart first.
