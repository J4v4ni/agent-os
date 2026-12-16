# Agent OS — build progress

> Read this first. It is written so an agent with **no chat history** can continue.
> Update it before ending any session or finishing any step.

**Last updated:** 2026-12-15 (session 12)

## Session 13 — COO layer and folder map (2026-12-16)

Added `base/`, `scripts/setup-base.mjs`, `scripts/new-project.mjs` and a manager-report reminder.
The benchmark moved to `bench/`. Corrections to notes below: `ui/` is tracked in git, and
`scripts/start-ui.ps1` uses port 1111. Not yet run against a live backend.

---

## Where we are

| Field | Value |
| --- | --- |
| Current phase | **Phase 0 + Phase 1 core/orchestrator scaffolding** (Windows-native, D-010) |
| Phase status | Single runtime (`@deepseek-ai/dsh`) + `plugins/agent-os` + `config/dsh-patch.yml` (60% compaction) + UI build/oxlint/plugin tests passing; the workbench UI now has its own test suite (`npm test`, 36 checks) |
| Last finished step | **Session 12 (model routing + UI audit)** — The workbench session follows the Manager/Staff route named in Settings (no sticky model, a printed line on every change, a recovery bar when the Host refuses a route), `saveCustomProvider` was rewritten against the real `llm-pi-ai` schema, and all 12 findings of the Claude Code standard audit were fixed |
| Next step | **Owner key setup (B6)** + live browser verification of the new routing, approvals and provider form against a running backend; the git decision for the still-untracked `ui/` tree |
| Blocking on | **B6 (owner):** no API key in `%USERPROFILE%\agent-os-secrets\env` (blocks live paid/cloud model turns only) |

---

## Session 12 — Model routing follows Settings, and the 12-point UI audit (2026-12-15)

Owner: "the workbench must use the Manager/Staff models named in Settings — no sticky model, print the
change; fix every harness issue that surfaced, including `saveCustomProvider`; then solve all 12
findings of the Claude Code standard audit." Then: "Finish."

1. **The dropdowns list connected providers only.** `routingProviderGroups` merges `session/modelCatalog`,
   `llm/listConfigurableProviders` and the public model directory, and keeps a provider only when its
   credential is configured. A catalog route the directory cannot see (`deepseek-account`) is kept.
   Groups are sorted by display name. 9 checks in `ui/tests/routing.test.ts`.
2. **The session follows Settings.** `applyConfiguredModel` takes the Manager route in Plan mode and the
   Staff route in Build mode, calls `session/selectModel`, and only then updates the local model. A
   refused switch keeps the old model and prints `Model not changed: …`. Re-applying the same route
   changes nothing and prints nothing. Every move prints one line — `Model changed to Gemini 2.5 Pro
   (Google).` — as a `client`-origin notice, and the snapshot merge keeps those lines instead of
   dropping them. The route is shown in the top bar and on each assistant message.
3. **A refused route no longer eats the message.** `send()` refuses to prompt on a route the Host
   rejected; the typed text is kept in `state.routeFix` and the conversation shows a recovery bar —
   *Fix model in Settings*, *Resend message*, *Dismiss*.
4. **Custom providers are written in the schema the Host really accepts.** `saveCustomProvider` writes
   `{displayName, api, baseURL, apiKeyEnv, models:[{id}]}` under `providers.<id>`, refuses a shipped
   route id, zero models, `gemini` and non-http(s) URLs, stores the key under `<ID>_API_KEY`, never
   swallows the mutate error, and claims success only once the catalog routes the id. Verified 21/21
   against the workbench fixture and 8/8 against the installed `llm-pi-ai` config schema.
5. **The audit — all 12 findings fixed in the workbench UI:**
   - *No silent failures.* Every `catch {}` in `workbench.ts` now records a diagnostic
     (`state.diagnostics`) naming the scope and the error.
   - *Concurrent settings writes.* All four raw `settings/mutate` calls go through `mutateSettings`,
     a serialized queue that re-reads the revision from `settings/describe` and retries once on
     `settings/conflict`.
   - *Approvals show what they approve.* The Host's approval event carries no arguments, so the UI
     joins the transcript on `callId` and prints them next to the question, with an *Always allow*
     button.
   - *Auto-allow is session-scoped and revocable.* `state.autoAllow` holds the tools, the transcript
     says when one was auto-approved, and a chip row under the conversation revokes it.
   - *Every message names its route.* The assistant item reads `message.source.provider/model`.
   - *Compaction is visible.* `compaction/summary` and `compaction/end` print what was compacted and
     why a compaction failed.
   - *Keys are masked.* Both API-key inputs are `type="password"` with a reveal toggle.
   - *There is a test suite.* `ui/tests/` (a tiny runner, a fake Host, four suites) runs through
     `npm test`: **36/36 checks pass**.
   - *Dead dependencies are gone.* Three unused device-specific `file:` `@deepseek-ai/dsh-*`
     dependencies were dropped and the lockfile regenerated offline (no `C:/Users/...` entries left).
   - *Scratch is ignored.* `.test-build/` is in `.gitignore`.
   - *The model is not sticky.* Point 2 above.
   - *A refused route recovers.* Point 3 above.
6. **Host-side limits that stayed open (the UI cannot fix them alone):** `api-session/error` emits a
   plain string, so an async failure cannot be classified by code; `ApprovalRequestEvent` carries no
   tool arguments (the UI joins them from the transcript instead); `session/prompt` has no model
   field and `selectModel` persists the deployment default; there is no generic prefs/KV endpoint, so
   client-side preferences cannot move to the Host.
7. **Verification run in `ui/` after the last edit:** `npx tsc -b --noEmit` → exit 0; `npm run lint`
   (`oxlint src tests`) → exit 0; `npm test` → 36/36; `npm run build` → `✓ built in 2.76s`.
   **Not verified:** the browser. No live backend, no `DSH_TOKEN`, and the backend listens on
   `127.0.0.1:3080` only — the new routing, approval card and provider form have not been seen live.
8. **Still undecided:** `ui/` is untracked in git. Nothing has been committed.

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

## Session 2 — what was done (2026-12-09)

1. Owner asked what the harness can do today and how to get a usable UI. Answer: `dsh --profile web`
   **is** a complete browser UI (verified via `--help` on both OSes and `--dump-default-config`) —
   chat, approvals, sessions, files, terminal, jobs, schedules, settings, skills, MCP, subagents.
2. Owner chose: **build a custom UI** that keeps all of that functionality, and a **full Windows-native
   migration** (D-010), **drop Ollama** (D-011), **React + Vite + TS** (D-012), **retire WSL after
   cutover** (D-013). A 42-row parity inventory of the shipped UI was written into the plan; it is
   the acceptance list for the custom UI.
3. Windows probe results (verified by running): node v24.13.0 (meets `>=24.9.0`), npm 11.6.2,
   `dsh` was 0.2.2-rc.1, `graphify.exe` + `uv` present, **rtk and Ollama absent**, and `~/.dsh` on
   Windows already holds a `web` profile, **4 sessions** and a `.credentials.yaml` (never read —
   existence only).
4. Skills on Windows are split: `~/.agents/skills` (10 OpenCode-side skills) and `~/.dsh/skills`
   (7 more); the dsh family (graphify, rtk, ui-ux-pro-max + siblings) was WSL-only → step B4 fixes this.
5. Design pass for the custom UI: shell layout (nav rail / conversation / inspector / composer),
   element inventory mapped to the 42 rows, surface tokens (OKLCH monochrome + one accent, dark
   default, mono for tool output). Owner chose **three mockups, then pick** (step C2a).

---

## Session 3 — what was done (2026-12-09)

1. **B2–B5, B7 executed:** `dsh` re-pinned 0.2.2-rc.5 on Windows (B2 ✓ `dsh --version` from
   PowerShell); `config/harness.json` rewritten Windows-native (B3); graphify skill + rtk-oss
   v1.3.0 + ui-ux-pro-max installed Windows-side, 18 skills junction-mirrored into `~/.dsh/skills`
   (B4); `scripts/link-skills.ps1` + `scripts/pre-compact.ps1` ported and verified (B5);
   `config/budget.json` written — platform cap NOT SET, owner action (B7). **B6 blocked:**
   `MISSING_CREDENTIAL` (see Where we are).
2. **C1 done:** `docs/dsh-api-inventory.md` — transport/trust, 22 streams, approval protocol,
   42/42 parity rows mapped. Evidence: 224 Remote methods / 36 packages extracted from the
   generated descriptors of the pinned bundle; live fence probes (401s).
3. **C2a done:** owner picked **V3 terminal blueprint** → D-014; `ui/DESIGN.md` seeded; V1/V2
   mockups deleted, V3 kept as reference.
4. **C2 scaffold done:** `ui/` is now a Vite 8 + React 19 + TS app (`agent-os-workbench`).
   `src/index.css` = V3 tokens/components from DESIGN.md; `src/App.tsx` = static shell mirroring
   the mockup (rail/topbar/conversation/composer/inspector). `npm run build` ✓ (`tsc -b` + vite),
   `npm run dev` serves on `localhost:5173` ✓ (200; proxied `/api` → 401 unauthenticated, correct).
5. **Trust fence (empirical, supersedes doc reading):** Origin must name the **Host** authority —
   `--trusted-host` admits Host values, it does not cross-authorize Origin. Working dev config:
   backend `dsh --profile web --no-open --trusted-host localhost:5173 127.0.0.1:5173` (variadic,
   trailing) + Vite proxy with `changeOrigin` **OFF** (Host stays `localhost:5173`). Proven end
   to end headlessly: `/connect?token=…&interactions=none` → 302 + cookie bound to
   `localhost:5173`; authed `POST /api` reaches dispatch (404 on empty envelope, not 401/403).
6. **Option A spike passed (build level):** the three official client entries
   (`dsh-client-connection/client`, `dsh-api-gateway/client`, `dsh-api-remotes/client`) typecheck
   and bundle under Vite when taken as `file:` deps from the pinned bundle's own `node_modules`
   (JS 227 kB → 1.2 MB with them). **Do not** install them from npm — published versions are stale
   `0.0.1-rc.1` placeholders vs bundle `0.2.2-rc.5`. Runtime mounting (`installConnection` in a
   standalone page) is **not** yet proven — C3's first task.
7. **Processes left running at session end:** `dsh --profile web` on `127.0.0.1:3080` (with the
   trusted-host flags above; fresh token in its shell log — never copy it into docs/chat) and
   `npm run dev` (Vite) on `localhost:5173`. Kill both by port: 3080 / 5173 listeners.
8. **Operation-ready pass (owner: "make this harness ready to run; I will add the keys later"):**
   pi-ai provider routes added to BOTH profile patch layers
   (`~/.dsh/profiles/{web,headless}/cordis.patch.yml`, entry `llm-pi-ai`): `openrouter` →
   `OPENROUTER_API_KEY`, `groq` → `GROQ_API_KEY`, `google` → `GEMINI_API_KEY` — env NAMES only,
   zero secret values in any config. Verified: both profiles
   `--dump-config` exit 0 with routes composed; backend restarted on 3080 with routes live
   (fence probe still 401-matched). `scripts/start-ui.ps1` written: blind-loads
   `%USERPROFILE%\agent-os-secrets\env` into the process environment (prints count + names only,
   never values), starts the backend in a new window with the trusted-host flags, then Vite dev;
   `-BackendOnly` / `-DryRun` switches; parse + dry-run verified exit 0 (currently reports
   "would load 0 variable(s)" — env file exists but is empty until the owner adds keys).
   **The only remaining owner step:** rotate keys, paste values into that env file, run
   `scripts\start-ui.ps1`. Custom-UI live wiring (C3) is still the next build step.

---

## Session 4 — what was done (2026-12-09)

1. **C3 core: the UI is no longer static.** `ui/src` gained `api/client.ts` (transport),
   `api/types.ts` (wire types) and `workbench.ts` (store + transcript reducer); `App.tsx` renders
   Host data only. Chosen path is **Option B, the wire itself** — see D-015.
2. **Wire facts proven by running** (throwaway probe against a second backend on 3090, then the
   real UI in a browser): `POST /api/<endpoint>` with `payload: { args: { <paramName>: … } }`;
   `/connect?token=…&interactions=answer` mints the cookie; `$events` opens with `{args:{}}` and
   its first item is `{type:'ready',clientId,host}`; `session/follow` opening is a `snapshot` whose
   records are `{type:'event',event}`. Recorded in `docs/dsh-api-inventory.md` §1.
3. **Two contract details that cost a round trip each, now documented:** the endpoint lives in the
   URL path (a bare `POST /api` is 404), and args are **named parameters** (`request`, `_request`).
4. **Transcript correctness:** only `user/message` with `source.kind` `user`/`user-rpc` becomes a
   bubble. The Host also injects `runtime-context`, `time-context`, `skill-catalog` and
   `agent-instructions` as user messages; showing them buried the real prompt.
5. **Verified in the browser** (Chromium via agent-browser, backend 3090, Vite 5173): gate screen →
   token exchange → session list with real titles → open an old session (history rendered, injected
   context hidden) → create a session → send a prompt → the turn dispatched and the provider refusal
   (`Insufficient Balance`, with its `request_id`) appeared in the notice bar. Reload returns to the
   last open session.
6. **Not verified:** a successful assistant turn and live token streaming — the deepseek account has
   no balance, so no tokens were produced. Also unverified: approval allow/deny against a real ask
   (no turn reached a tool), and any provider route other than `deepseek-account`.
7. `scripts/start-ui.ps1` is unchanged and still the normal entry point; `DSH_URL` was added to
   `ui/vite.config.ts` for testing against a second port.
8. **Left running:** the user's backend on 3080 and Vite on 5173 (both re-targeted to 3080 after the
   test). The test backend on 3090 was stopped; nothing was left on 3090.
9. **No token to type (owner request, same day):** the gate form is gone. `scripts\start-ui.ps1` now
   starts the backend with its output in `%TEMP%\agent-os\backend.log`, reads the launch token from
   that log, exports it as `DSH_TOKEN`, and the Vite `/auth` proxy adds it to the one-time exchange.
   The page signs itself in and opens in the browser. The gate card survives only as the failure
   state (dev server started without a token). Verified on ports 3091/5199, then on the real
   3080/5173: a browser with no cookie lands on the session list. `/auth` answers 303 +
   `Set-Cookie`. One bug found and fixed on the way: the proxy rewrite must strip the `/auth`
   prefix, or the backend sees `/auth` and answers 404.

---

## Session 10 — Terminal dock and VS Code file view (2026-12-10)

Owner: "On the chat page, I need some things added. I need a toggle to open up a terminal/terminals. I
also need a toggle to open and close the file view that draws from the exact VS code UI."

One question was asked before building: the Harness bundle has no VS Code editor, so a real one means a
package. The owner chose **Monaco** (`monaco-editor@0.58.0`, added to `ui/package.json`).

1. **Terminal toggle** (top bar) opens a bottom dock. `terminal/shells` picks the shell, `terminal/create`
   starts it, `terminal/attach` streams a full screen then ordered output, `terminal/list` fills the tabs,
   `terminal/close` ends one. Typing goes back on the same stream: `openStream` now takes an uplink, which
   sends `item` frames. Keys are batched for 8ms and sent one write at a time, because the Host bounds
   unacknowledged input; a 400ms fallback keeps the keyboard alive if an ack is lost. The dock reports its
   size as `resize` frames. Escape sequences are stripped, so this is a text terminal without colour.
   Proven: a real `cmd.exe` started in the project folder, `echo ok` and `echo qq` printed their output,
   the tab read `cmd.exe`, and `terminal/close` left `terminal/list` empty.
2. **Files toggle** (top bar) opens a VS Code editor over the conversation and inspector: a tree from
   `workspaceFiles/list` (folders load as they open), tabs, and the file text from `workspaceFiles/read` in
   Monaco with `vs-dark`, line numbers and the language from the extension. Read only: the Host has no file
   write call. Monaco is a lazy chunk, so the chat still loads without it.
   Proven: the tree listed the project root, `AGENTS.md` opened in a tab with 27 rendered lines.
3. Both docks belong to the open session: opening another session closes them and clears the tabs.

Checks: `npm run build` exit 0, `npx oxlint src` 0 warnings / 0 errors. The test session
`session-66a3e008` (this repo's folder) was archived and its terminal closed after the test.

---

## Session 9 — Providers, MCP and skill import; pages get titles (2026-12-09)

Owner: "I need the logic to actually see the provider that has already been added, the logic to remove a
connected provider. I need the same for MCPs too. For the skills, a skill is simply a folder or file that
I can import either globally or per project. Create the UI for all that. Change workspace to be called
project. When I open any other page that isn't the chat, close the session side panel. Also, remove any
chat that doesn't do anything significant in any page. Add the page titles and proper headings in the
pages. On the right side panel, remove Events, Schedule and Stats."

1. **Workspaces are now called Projects** in every label (rail, page, add button, menus, grouping mode,
   hints). The wire names stay `workspace/*`; only the words the owner reads changed.
2. **Pages own their title.** Each non-chat page starts with an `h1` title, a one-line subtitle, the
   endpoint it reads, `Reload` and `Back to chat`, then `h2` sections. On those pages the session column
   and the top bar are gone (the grid drops both tracks), so no chat chrome competes with the page.
3. **Right panel trimmed**: tabs are `Session`, `Files`, `Changes`, `Jobs`. `Events`, `Schedule` and
   `Stats` and their loaders are deleted, not hidden.
4. **Providers: see and remove.** Settings lists every connected route: a stored key (`key stored`, `key in
   the credentials file`), a key from the environment, or a live route with no key in the store. `Remove
   key` calls `credentials/unset {ref}` behind an inline confirm and is disabled where there is nothing
   this build may delete (environment keys, live-only routes). Proven end to end with a junk key on the
   offline `anthropic` route: `credentials/set` made the row appear with an enabled Remove, `credentials/
   unset` cleared it, and `credentials/describe` answered `configured:false` afterwards. The owner's real
   `CLOUDFLARE_WORKERS_AI_API_KEY` was read, never touched.
5. **MCP: see, add and remove.** The manager keeps its entries in the `mcp-manager` settings namespace, so
   the write is `settings/mutate {ns:'mcp-manager', ops:[{op:'set'|'unset', path:['servers', name]}]}`.
   The page lists each server with transport, state, command or URL and env names, with `Restart` and
   `Remove` (inline confirm). Proven: `probe-mcp` (`node -v`) was added through the form, appeared in the
   list, then removed; `settings/describe` showed `servers: ["stitch"]` afterwards, so the owner's entry
   survived.
6. **Skills: import a folder or `.md` file, global or per project.** The Harness reads skills from disk and
   has no skill write call, so `ui/vite.config.ts` now serves a small dev-only helper (`GET`/`POST
   /local/skills`) that copies the chosen folder or `.md` file into `<home>/.agents/skills` or
   `<project>/.agents/skills`; the page states that the workbench does the copy, not the Host. Folder must
   hold `SKILL.md`, a file must end in `.md`, an existing name needs an explicit replace. The source field
   has the Host's own folder chooser (`directoryPicker/pick`). Each listed skill carries a `project`,
   `global` or `other` tag from its path. Proven twice: `probe-skill-zz` and `probe-skill-yy` were copied
   and appeared in `skills/list` with a `global` tag; both were deleted after the test.
7. **Skills page no longer borrows an archived session.** When nothing is open it says so instead of
   calling `skills/list` with an archived session whose folder may be gone.

Checks: `npm run build` exit 0, `npx oxlint src` 0 warnings / 0 errors. Pages checked in Chromium at
1440x900 (Projects, Skills, MCP servers, Plugins, Settings): title, sections, no session column, no top
bar, four inspector tabs. Test data removed; the test session `78340853` (this repo's folder) is archived
like the rest of the list.

---

## Session 8 — Add buttons and the shipped-style session panel (2026-12-09)

Owner: "For the plugin, provider, skills and workspace pages, create an 'Add X' button. On the session
panel, modify it so it works exactly like the actual deepseek harness sidepanel."

1. **Session column rewritten to the shipped model** (ui-workspace README is the source: grouped or
   flat session rows, an add action, search, per-row menus). Header icons: search, view options,
   add workspace. `+ New session` targets the chosen Workspace, else the open session's, else the most
   recent, as the shell does. Sections per Workspace with nested rows, pinned first then newest, five
   rows then `Show more`. Row menu: Rename (inline), Fork, Pin, Archive/Restore. Workspace menu:
   Rename, New session, Delete with a confirm that says files and sessions stay. Rows with no stored
   title read `Untitled`, not their folder name (shipped behaviour). Search gives one flat list, 20
   rows, archived ones included with Restore. View mode persists in `localStorage`.
2. **Grouping stream increments are applied.** Before, only `baseline` was read, so a new or deleted
   workspace needed a reload. Now `replace`, `upsert`, `remove`, `order`, `archived` and `pinned` are
   handled, and `refreshWorkspaces()` opens a fresh generation.
3. **Add workspace** (column `+` and Workspaces panel): `workspace/create {request:{path}}`, then
   `session/create {request:{workspaceId}}`. Proven end to end: registering
   `%TEMP%\agent-os-probe-ws` created the workspace, opened an untitled session there, and the group
   appeared with 1 session. Delete removed the group and moved the session to `Ungrouped`; the probe
   workspace was then deleted and its session archived.
4. **Add plugin** (Plugins panel): spec box, `pluginManager/inspect {spec}`, check card, then
   `pluginManager/installBundle {spec}`. The refused path is proven: inspecting
   `@deepseek-ai/dsh-client-ui-theme` returned `refused` with the Host's reason
   "declares no dsh.bundle". No install was run.
5. **Add provider** (Settings panel): `llm/listConfigurableProviders` fills a 45-entry select, the key
   field stays disabled until a provider is chosen, and Save calls `credentials/set {ref, value}` with
   the derived `<ROUTE>_API_KEY` reference the shipped Models page uses. The select marks a route whose
   key comes from the environment. **Not exercised:** storing a key writes the owner's credential
   store, so the save path was left untested; the form and the read path are live.
6. **Add skill** (Skills panel): the Host has no install call (`skills/list` is the only skill
   endpoint). The button opens a card that says so, shows the real skills folder
   (`C:\Users\Administrator\.agents\skills`, from a `SKILL.md` path), and offers copy and reload.
7. **Add forms stay usable when a read fails.** The panel body used to hide everything on error, which
   hid the Add button; the error note now sits above the content.
8. **Bugs found and fixed while testing:** `workspace/create` needs `{request:{path}}` (a bare `path`
   was refused by the gateway); a row menu inside an archived row painted under the next workspace
   because `opacity` made a stacking context, so archived rows are dimmed by colour instead; the
   active archived session was rendered twice (workspace section and Archived section); archiving the
   open session from a row menu now closes it.
9. **Checks:** `npm run build` exit 0, `npx oxlint src` 0 warnings / 0 errors. Seen in Chromium:
   grouped panel, search (`stitch` → 1 row), flat list, row menu, rename field prefilled, workspace
   add/delete, plugin check refusal, provider form, skills card.
10. **Left out, on purpose:** workspace drag reordering and the Workspace Tree nesting mode (the
    shipped browser has both; our data supports nesting but it needs a tree UI), and a real skill
    install (no Host endpoint).

---

## Session 7 — UI review and fixes (2026-12-09)

Owner read a full UI review and said "fix the recommended problems and everything else that's not
working". Every fix below was seen in Chromium, not only built.

1. **Inspector tabs fit.** Labels 10px with 7px padding; the strip also scrolls. At 1440px the seven
   tabs need 371px and get 371px (last tab right edge 1434 < 1440); `Stats` is reachable, which it was
   not before (it sat 76px past the window edge, with no scroll).
2. **Composer grows.** The textarea follows its text up to 160px. Three lines now measure 63px tall and
   return to 22px when cleared; before, two lines were clipped to 22px.
3. **Sidebar truth.** The open session always has a row, marked `archived` when it is archived, so the
   column no longer says "No sessions yet" while a transcript is open. Archived rows are two lines
   (name above, `open`/`restore` below) instead of a squeezed `openrestore` chip.
4. **Diff tab replaced by `Changes`.** Old code printed `{"kind":"ready"}`. Now it parses
   `workspaceFiles/changes` frames (`{kind:'change', change:{absolutePath, version|absent}}`), shows the
   path relative to the workspace folder and `changed`/`removed`. Proven live: creating a file in the
   watched folder produced a `workspace folder — changed` row. Limit written into the tab: the Host
   reports the watched entry, not each edited file, and there is no line-diff endpoint.
5. **Stale-tab bug fixed.** Opening another session left the last session's Files/Changes/Jobs/Stats in
   place, and `tabLoaded` then refused to reload them. `openSession` now clears those slices, aborts the
   change and job streams, and reads the selected tab for the new session.
6. **Readable meta text.** `--faint` 0.545 → 0.665 (3.36:1 → 5.46:1 measured on `--panel`), so the
   10–11px labels pass WCAG AA.
7. **Skills and Plugins search.** Filter box plus "n shown" and `n on / n off`; Settings namespaces open
   to their full JSON (`pwsh-sandbox` verified); endpoint names moved to the panel tooltip and product
   words used on screen.
8. **Palette keyboard and arguments.** ↑/↓ move a visible selection, Enter runs it. A command with
   `input.hint` (from `commands/list`) fills `/name ` instead of running bare; a typed line such as
   `/goal ship it` runs as typed.
9. **Transcript reads like text.** Agent Markdown renders (22 headings, 14 lists, 2 code blocks, 64 bold
   spans in one session), one `AGENT` label per run instead of 37, and trace rows show `write
   D:\…\layout.tsx` / `pwsh cd …` instead of raw JSON arguments. Ids drop the meaningless `session-`
   prefix. `rename` is an inline field, not `window.prompt`.
10. **Files tab navigation.** Breadcrumb chips plus `up` (`root / anti-ai-writing-workspace / up`).
11. **Narrow windows.** Media queries at 1240px and 1040px shrink the side and inspector columns and the
    top bar no longer crowds; the composer hint truncates instead of cutting mid-word.
12. **Checks:** `npm run build` exit 0, `npx oxlint src` 0 warnings / 0 errors (two setState-in-effect
    warnings removed by deriving rename mode from the session id and resetting palette selection in the
    change handler).
13. **Not fixed, and why:** settings/credential writes (patch shape unproven), terminal output
    (`terminal/attach` needs an agent identity), approval card with live data (no approval arrived),
    and `ui/src/App.css` + `ui/src/assets/*` (dead Vite files; deleting needs the owner's yes).

---

## Session 6 — what was done (2026-12-09)

Owner: "wire everything on every page". Wired with real endpoints, each verified in the browser:

1. **Session actions** (sidebar, for the open session): `session/rename {request}`, `session/fork {request}`
   (then opens the copy), `workspace/pinSession` / `unpinSession` (pin marker in the list),
   `workspace/archiveSession` / `unarchiveSession`. A `show archived (n)` link lists archived sessions
   with `open` and `restore`, so archive is now reversible from the UI.
2. **Inspector, 7 tabs**, all live: Files (`workspaceFiles/list {workspaceFileScopeId, path}` and
   `workspaceFiles/read {…, path, range:{offset:1,limit:400}}`), Diff (`workspaceFiles/changes` stream),
   Events, Jobs (`job/list` stream + `job/kill {sessionId, jobId}`), Schedule
   (`schedule/list {request:{}}` + `schedule/run {request:{id}}`), Stats (`session/state` +
   `session/projections`, with the turn outline), Session facts.
3. **Command palette** (`commands` chip): `commands/list {agentId}` fills it, `commands/execute
   {agentId, line, submittedAttachments}` runs the line. That is how `/export` (session-log ZIP),
   `/compact`, `/permission`, `/plan`, `/goal` reach the Host without new UI for each.
4. **Older history**: `session/page {request:{address:{kind:'session',sessionId}, beforeSeq, maxMessages:40}}`
   prepends the previous page and keeps `hasMore` for the next one.
5. **Panel writes**: MCP `restart` (`mcpManager/restart {name}`) and plugin bundle `enable`/`disable`
   (`pluginManager/setBundleEnabled {name, enabled}`), both re-reading the panel afterwards.
6. **Arg shapes proven by running** (they cost round trips): `workspaceFiles/*` take
   `workspaceFileScopeId` (a Session id) plus `path` (`'.'` = workspace root, a leading `/` is refused as
   outside the workspace); `commands/list` and `commands/execute` both require `agentId`, and this
   deployment accepts the Session id there; `job/list` must go through the stream carrier;
   `terminal/list {sessionId}` works but `terminal/attach` needs an agent identity.
7. **Verified in Chromium** (Vite 5173 → backend 3080): archived list with restore, restore → open,
   Files tab listing the real workspace root and opening `create-shortcut.ps1` (its text rendered),
   Diff showing `{"kind":"ready"}`, Jobs and Schedule showing their empty states, Stats showing
   cursor 19 / active yes, palette listing `/compact /export /feedback /goal /permission /plan`,
   `/goal` run with no error notice. `npm run build` exit 0, `oxlint` 0 warnings.
8. **Not wired, and why**: `session/search` (this deployment disables the session-query index:
   "openAt never"); terminal output (`terminal/attach` needs an agent identity plus input frames, so the
   tab is absent rather than faked); `settings/update|mutate` and credential writes (patch semantics and
   secret handling need one more probe; the Settings panel stays read-only and says so); attachments,
   message feedback, goals UI, theme/locale (client-only), and the experimental forge/liveshare/cua
   surfaces (not part of this workbench).

---

## Session 5 — what was done (2026-12-09)

1. **Old test sessions cleared (owner request).** `workspace/archiveSession {request:{sessionId,stopActivity}}`
   was run for all 8 top-level sessions; every call returned `{archivedSessionIds:[…]}` with no
   failures. `session/list` still returns archived rows, so the list hides them itself, as the shipped
   UI does: `workspace/follow` opens with `{items,archivedSessionIds,pinnedSessionIds}` and the UI
   filters on that set. The session files under `%USERPROFILE%\.dsh\sessions` (3.3 MB) are **kept**;
   only the archive flag changed, and `workspace/unarchiveSession` reverses it.
2. **Restore guard:** a stored `agent-os.session` that has since been archived is dropped instead of
   reopened, so a reload does not land on a hidden session.
3. **Rail buttons wired (owner request).** Each of the five non-session buttons now replaces the
   conversation area with a panel that reads a real endpoint, and the panel header names that
   endpoint: Workspaces → `workspace/follow`; Skills → `skills/list {request:{sessionId}}`;
   MCP servers → `settings/describe` namespace `mcp-manager` (`servers{name:{transport,command,args,url,enabled}}`);
   Plugins → `pluginManager/listBundles`; Settings → `settings/describe` + `llm/listProviders`.
   No placeholder text and no mock data. Values are cached per panel; `reload` re-reads.
4. **Arg shapes that cost round trips, now known:** `skills/list` takes `request:{sessionId}`;
   `workspace/follow` and `mcpManager/watch` take **no** args (a `request` field is rejected);
   `pluginManager/listBundles`, `pluginManager/listPlugins`, `settings/describe` and
   `llm/listProviders` take `{}`; `credentials/describe` takes `refs` and returns `{}` for an empty list.
   `mcpManager/watch` sent no opening frame within 4 s, so MCP state is read from settings instead.
5. **Verified in the browser** (Chromium via agent-browser, Vite 5173 → backend 3080): list empty after
   the archive, all six rail buttons switch views, each panel showed its real rows (4 workspaces with
   archived counts, skill list, `stitch` MCP server, `@deepseek-ai/*` bundles, 5 provider routes +
   22 namespaces). `npm run build` exit 0, `oxlint` 0 warnings.
6. **Not wired yet, on purpose:** every mutating panel action (toggle a bundle, restart an MCP server,
   write a namespace). The panels say `read-only here` where that applies.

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
| 0.6 | Local model benchmark (Qwen3.5 4B, fall back to 2B) on the P1000 | Tokens/sec and RAM measured and written to `docs/benchmarks.md`; VRAM fits in 4 GB | **cancelled** — D-011 (owner dropped the local model) |
| 0.7 | **Spike:** API surface enumeration → `docs/dsh-api-inventory.md` (routes, WS events, one streamed turn + one approval captured); then start → stream → pause for approval → resume | Inventory covers the 42-row UI parity list; transcript recorded. Fallback path documented if the gateway is unusable | **in progress** (now step C1; the gateway is the custom UI's wiring, so this spike is on the critical path) |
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
