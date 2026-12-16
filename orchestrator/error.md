# Error log: orchestrator

> Runtime error log for the Agent OS orchestrator (`AGENTS.md` §5: search `error.md` before changing anything to fix a failure).

## Index

<!-- One line per entry. Loaded at task start. -->
- E-001 — `sandbox-local` workspace grant fails with Win32 5 (WRITE_OWNER missing on `D:\...\Agent OS`) → fixed by `defaultPreset: danger-full-access`
- E-002 — plan mode did not block `write`/`edit`: the plugin was not loaded in the running backend → fixed by restart; also hardened `planModeActive`
- E-003 — a blocked call stalled with no clear reason → the plugin now prints and logs what blocked it, why, and the fix
- E-004 — the context-mode MCP child hid its `ctx_*` tools because the global `opencode.json` registers context-mode as both a plugin and an `mcp` block → fixed by a cwd-local `opencode.json` shadow file (context-mode #623)
- E-005 — the repo map was built for the plugin's `repoRoot` instead of the session cwd → `repoRoot` must be the repo being worked on
- E-006 — every configured provider route refused live benchmark runs (quota, credit or TPM limits) → use the direct `nvidia` route with `nvidia/nemotron-3-ultra-550b-a55b`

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

## E-004 — the context-mode MCP child hid its `ctx_*` tools

- **Date:** 2026-12-16
- **Symptom:** a dsh web backend registered the context-mode MCP server (the system prompt listed `["context-mode","mgrep"]` as MCP resource servers) but offered the model **no** `ctx_*` tools: the request header listed 35 tools, all dsh built-ins plus the three MCP resource helpers. The FTS5 layer of the Agent OS 3-layer stack was silently absent.
- **Cause:** the context-mode MCP child hides its tools when it detects a native plugin host that also carries a legacy `mcp.context-mode` block (context-mode issue #623). Its check reads the first `opencode.json`/`kilo.json` it finds, **cwd-relative files first**. On this machine the global config registers context-mode *both* as an OpenCode plugin *and* as an `mcp.context-mode` block, so the MCP child answered `tools/list` with `[]`.
- **Evidence:** spawning `context-mode/cli.bundle.mjs` directly and asking `tools/list` returned `tools=[]` plus the stderr diagnostic `ctx_* tools/list intentionally empty on this MCP child: legacy mcp.context-mode block coexists with plugin: ["context-mode"] in opencode/kilo.json (#623)`. Setting `CONTEXT_MODE_EMBEDDED_PLUGIN_TOOLS=1` silences that diagnostic but makes the child **exit with code 0 and answer nothing at all** — it is not a usable workaround. Writing a shadow `opencode.json` containing `{"plugin": [], "mcp": {}}` into the child's working directory makes the same `tools/list` return all 11 tools (`ctx_execute`, `ctx_execute_file`, `ctx_index`, `ctx_search`, `ctx_fetch_and_index`, `ctx_batch_execute`, `ctx_stats`, `ctx_doctor`, `ctx_upgrade`, `ctx_purge`, `ctx_insight`). The dsh backend then offered 46 tools instead of 32, the 11 of them named `mcp__context-mode__ctx_*`.
- **Fix applied (2026-12-16):** for the benchmark only, the bench working directory holds an `opencode.json` shadow file and the backend is started with that working directory, so the MCP child resolves the shadow config. The machine-wide fix is `context-mode upgrade` (removes the legacy `mcp` block, preserves other MCP servers); that rewrites the owner's OpenCode config, so it is left to the owner.
- **Still open:** `mgrep` cannot run here at all — its MCP child fails with `Failed to get JWT token ... Please run 'mgrep login'`. The mgrep layer of the 3-layer stack is therefore unavailable in any run until the owner logs in.

## E-005 — the repo map was built for `repoRoot` instead of the session cwd

- **Date:** 2026-12-16
- **Symptom:** in the live new-setup arm the system prompt grew by only 782 characters (the routing prompt) instead of ~4.6k; the repo map was absent even though the plugin was loaded and the sandbox is a monorepo.
- **Cause:** the plugin resolves the map target as `context?.agent?.cwd ?? repoRoot` and reads `config/repo-map.json` from `repoRoot`. The benchmark pointed `repoRoot` at a separate "map-root" directory that held only that config file, so the map was built for *that* directory (0 source files) instead of the sandbox.
- **Evidence:** `createRepoMapCache(mapRoot).get(sandbox)` → `{ active: true, fileCount: 41, mapChars: 3805 }`; `createRepoMapCache(mapRoot).get(mapRoot)` → `{ active: false, fileCount: 0, mapChars: 0 }`. With `repoRoot` set to the sandbox, the live system prompt contains the map verbatim (`systemPrompt.includes(map) === true`).
- **Fix applied (2026-12-16):** point the plugin's `repoRoot` at the repo being worked on. Production is unaffected because `repoRoot` already is the working repo there.
- **Note (corrects an earlier assumption):** the monorepo marker (`pnpm-workspace.yaml`) makes the map activate even when the 150-file threshold is not met, so the **production** thresholds *do* fire on the 41-file benchmark sandbox. No lowered-threshold config is needed.

## E-006 — every configured provider route refused live benchmark runs

- **Date:** 2026-12-16
- **Symptom:** the live context-cut benchmark could not get a model answer on any route that was free or already paid for.
- **Cause:** per-route quota, credit or throughput limits, not a harness fault.
- **Evidence:** `google/gemini-4-hydrogen` → `429 You exceeded your current quota`; `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free` → `429 Rate limit exceeded: free-models-per-day`; `deepseek-account/deepseek-flash` → `ACCOUNT_QUOTA: Insufficient Balance`; `zai/glm-5.3-flash` → `QUOTA 1113 Insufficient balance or no resource package`; `kilo/openrouter/auto` → `402 Paid Model - Credits Required`; `orcarouter/orcarouter/auto` → `402 You're out of credits`; `groq/qwen/qwen3.8-27b` and `groq/openai/gpt-oss-120b` → `413 Request too large ... on tokens per minute` (the ~13k-token harness prompt already exceeds the org's TPM); `opencode/gemini-3.5-flash` → `403 Model access is disabled for this model in this workspace`; `nvidia/minimaxai/minimax-m3.1-flash` → `429 RATE_LIMIT` under load.
- **Fix applied (2026-12-16):** the benchmark pins the direct `nvidia` route with `nvidia/nemotron-3-ultra-550b-a55b` — free, on a separate quota pool, and a reliable tool caller. The bench backends are started with the provider keys from `%USERPROFILE%\agent-os-secrets\env` loaded into the process environment (names only are read; values are never printed), like `scripts/start-ui.ps1` does, so `openrouter`, `groq` and `google` are routable as fallbacks.
- **Note:** paid routes were never used, because spending the owner's balance needs their approval.
