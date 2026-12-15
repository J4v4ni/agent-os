# dsh API inventory — what the custom UI wires into

> **Step C1 output** (Phase 0 spike, old step 0.7). Written 2026-12-09.
> **Basis:** shipped docs inside the installed package, the generated Typert descriptors of all
> 36 contributing packages, and live probes against a running `dsh --profile web`.
> **Legend for confidence:** `live` = observed by running it · `descriptor` = read from generated
> `typert.remote-client.js` · `doc` = stated in shipped docs · `inferred` = reasoned from docs,
> still needs one live confirmation · `client-only` = no host API, pure client state.

---

## 1. Transport and trust

The backend is one `node:http` server (default `127.0.0.1:3080`; `--host`, `--port`, `--tls-*`,
`--public-url`, `--trusted-host` are the supported knobs). Wildcard binds are rejected at load —
`dsh web --host 0.0.0.0` is unsupported by design.

| Route | Kind | Purpose | Auth |
| --- | --- | --- | --- |
| `GET /` | index | SPA entry. Accepts `?token=<printed process token>` **once**, mints a signed cookie, redirects to clean `./` | `authorizeIndex` (`live`: 401 without it) |
| `POST /api/<endpoint>` | bridge | All unary Remote RPC (JSON; byte attachments as multipart with a JSON `metadata` part). **The endpoint is the URL path** — `POST /api` alone is 404 (`live`), and the envelope's `method` must equal that path or the Host answers `gateway/bad-request` | signed browser/API cookie (`live`: 401) |
| `GET /connect?token=…&interactions=answer\|none` | exchange | **API-caller entry**: creates an owner Peer, returns 302 to the Mux destination + a signed API cookie | process token |
| `WS /api/remote.mux` | upgrade | Multiplexed logical streams (every `mode: 'stream'` Remote, plus `$events`) | cookie + Host/Origin check (`live`: 401) |
| exact feature routes | GET/POST | Feature-owned downloads (session-log export), raw file uploads | cookie; owner Peer required for owner-private data |
| everything else | fallback | SPA dist server: non-index assets public, traversal 403, absent files empty 404 | — (`live`: unknown path → 404) |

**Trust fence** (`src/api-request-trust.ts`): Host must be loopback, equal the listener's bind IP on
any port, or match a `--trusted-host` entry (exact `host:port`, or port-less = any port). An attached
`Origin` must name the same authority; `sec-fetch-site: cross-site` is refused. Failed Host/Origin →
**403**; trusted but unauthenticated → **401** (`live`: `/`, `/api`, `/api/remote.mux` all 401 with
the body `dsh web authentication required; reopen the URL printed by dsh web.`).

**Payload shape (`live`, 2026-12-09):** every generated Remote method takes its arguments as
**named parameters** in one object, so the body is
`{ type: 'client-request', rpcId, method: '<endpoint>', payload: { args: { <parameterName>: <value> } } }`.
Most session methods name theirs `request` (`session/create`, `session/prompt`, `session/follow`,
`session/cancel`, `session/selectModel`, …); `session/list` names it `_request`; methods with no
parameters take `{}`. A wrong or missing name fails as
`gateway/arguments-invalid: … args fields do not match the descriptor: missing "request"`. Streams
carry the same `{ args: { … } }` payload in the WebSocket `open` frame.

**Cookies:** host-only, `Path=/`, `HttpOnly`, `SameSite=Strict`, `Secure` only when the listener
serves TLS; absolute lifetime default 30 days; name and signed payload bind normalized host+port.
The signing secret is the owner-scoped `client-connection/browser-session` grant in
`$DSH_HOME/.credentials.yaml` — **never read by us; existence only.** There is no logout operation:
clearing the cookie ends the browser session, deleting the credential record + restart revokes all.

**Two ways for our custom UI to connect (this is the C1 decision input):**

- **Option A — reuse the official client packages** (`@deepseek-ai/dsh-api-remotes/client`,
  `dsh-api-gateway/client`, `dsh-client-connection`, `dsh-api-session-controller/client`, …).
  They give typed `ctx.remote.<namespace>.<method>()`, `SessionManager`, `ctx.workspaces`, and the
  reconnect/generation logic for free. The `./client` subpath selects a browser loader factory;
  a non-page Cordis tree uses the Node ESM bundle. This is the "wiring is immediate" path.
- **Option B — speak the wire directly**: `POST /api` + `/api/remote.mux` frames + the `/connect`
  exchange. Full control, but we reimplement correlation, generations, baselines and reconnect.

**Recommendation: Option A**, with Option B documented as the fallback if the official client
proves impossible to mount outside their boot graph (their page boot writes `window.__DSH_BOOT__`
and a lazy CommonJS module table — a standalone Vite app must either reproduce that or import the
packages as ordinary ESM; that question is the first thing C2 answers with a spike of its own).

## 2. RPC model

- **Unary:** 224 Remote methods total across 36 packages — **202 unary, 22 streams**
  (`descriptor`, extracted from every installed `lib/typert.remote-client.js`).
- **Streams:** marked `mode: 'stream'` in the descriptor (note: `invocation.kind` stays `'direct'`;
  the two fields mean different things — do not read `invocation` for streamness).
- **Generation source:** the internal `$events` logical stream. Its opening frame is
  `{ type: 'ready', clientId, host: { home } }` and is sent **after** Host listeners attach and
  **before** any controller baseline — so baseline acquisition cannot race incremental observation.
  `ConnectionController` publishes the generation only after `ready` arrives.
- **Events:** `ctx.remote.$on()` delivers allowlisted ordinary events to the root Client Context
  and scoped waterfall events to the resolved Session Context; a waterfall listener returns a
  result, calls `next()`, or rejects.
- **Reconnect:** physical (Gateway mux restores the WS) vs logical (each `RemoteStream` reopens its
  own source) are separate. Retry tiers 500ms→10s with 50–100% jitter; `offline` suspends,
  `online` restarts at 500ms; only a `ready` frame publishes `connected`. There is **no**
  monolithic `resync()` — each model defines its own replacement semantics (below).
- **Cancellation:** final Host parameter is `signal: AbortSignal`; recorded in the descriptor,
  omitted from `args`; the generated Client method accepts an optional trailing `AbortSignal`.

## 3. Data models the UI must honour

| Model | Semantics (from `docs/subsystems/web-client.md`) |
| --- | --- |
| **Session history** | `session/follow` opens the durable window: first frame = header + tail page + cursor + complete projection baseline. Records carry `event` or `chunks` discriminator. Each physical generation **atomically replaces** the window from that snapshot; live events then append by sequence. `session/page` is for older history and gap repair. |
| **Session control** | transient stream, every generation starts with a complete baseline, then projection updates |
| **Workspace** | baseline + `upsert/remove/order/archived/pinned` increments; reconnect replaces from a new baseline |
| **Jobs** | `job/list` roster + `job/follow` output |
| **Reconnect rule** | durable journal validates sequence ranges and replaces from every generation's opening snapshot; control/workspace streams keep the last value while disconnected, then atomically replace; ordinary forwarded notifications are **not** replayed |

## 4. The 22 streams (the streaming contract)

```
api-job-controller        job/list, job/follow
api-remote-access         remoteAccess/follow
api-session-controller    session/follow, session/control,
                         session/observeEvent, session/observeProjections, session/observeState
api-terminal-controller   terminal/attach, terminal/retain, terminal/watch
api-workspace-controller  workspace/follow
api-workspace-files       workspaceFiles/changes
client-product-analytics  productAnalytics/watchPolicy
client-ui-trajectory      toolResults/watch
deepseek-account          account/watch, account/watchExpiry
experimental-api-speech-to-text  speech/follow
experimental-client-ui-forge     forgePanel/changeRequestStates, forgePanel/follow
mcp-manager               mcpManager/watch
user-questions            userQuestions/attachWait
```

Full unary+stream tables for all 36 packages: **Appendix A**.

## 5. Approvals (row 15 — the trickiest contract)

From `docs/subsystems/approval.md` (`doc`):

- `ctx.approval.request(req)` requires an **open turn**; appends `approval/asked`, obtains one
  outcome, appends the matching `approval/decided`. The pair is mandatory — an unlogged decision
  is never returned.
- `ApprovalRequest` = `{ agent, toolName, callId?, reason?, displayReason?, signal? }` — **no tool
  arguments**; a UI attaches the prompt to the already-streamed tool call via `callId`.
- Outcome is closed and **fail-closed**: `'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'`.
  Only `allowed-once` grants, and only that one action. Missing/throwing/rogue answerer → `unavailable`.
- Per-session policy `ask | never`; `never` is enforced *inside* the service, before dispatch, so a
  later-registered answerer cannot bypass it. Effective value = last `approval/policy` event in the
  session log (replay reconstructs the override).
- Audit events are log-only — they never enter the model transcript.

**How the browser answers it (`inferred`, needs one live confirmation):** there is **no**
`approval/*` Remote method in any of the 224 descriptors (only the experimental CUA
`cuaAccess/retryApproval`). Combined with `web-client.md`'s "scoped interaction" data path —
*Host Cordis waterfall → API Remotes `$events` → `ctx.remote.$on()` on the Session Context → owning
UI package → result or `next()`* — the shipped UI answers approvals as a **scoped waterfall
listener over `$events`**, returning the outcome through the same logical stream. Our custom UI
must register that answerer; a UI that never answers resolves every ask to `unavailable`
(fail-closed), i.e. the agent simply cannot act. **C1's live approval transcript will confirm this.**

## 6. Parity map — the 42 rows → backing API

| # | Capability | Backing API | Confidence |
| --- | --- | --- | --- |
| 1 | Streaming chat | `session/prompt` → `session/follow` (`assistantStream: true`) | descriptor+doc |
| 2 | Attachments / drag-drop | `session/attachment`, `client-file-upload` (1 method), exact upload routes | descriptor |
| 3 | Message quotes | `session-reference` (1 method) + session events | descriptor |
| 4 | Message feedback | `message-feedback` (3 methods) | descriptor |
| 5 | Auto session titles | host `session-title` (+ `-llm`); rows arrive in `session/list` | doc |
| 6 | Secret mask | none — client rendering (`ui-secret-mask`) | client-only |
| 7 | Deliverables | `action-cards` (1 method) + session events | descriptor |
| 8 | Trajectory view | `client-ui-trajectory` `toolResults/watch` (stream) | descriptor |
| 9 | Session list/create/resume | `session/list`, `create`, `rename`, `fork`, `cancel`, `updateQueue`, `wait` | descriptor |
| 10 | Stats / turn outline | `session/projections`, `session/state` | descriptor |
| 11 | Export session log | feature-owned exact download route | doc |
| 12 | Session search | `session/search` | descriptor |
| 13 | Checkpoint / resume | `session/prompt` (explicit resume) + `session/follow` cursor | doc |
| 14 | Telemetry | host-only (`session-telemetry-otel`) | doc |
| 15 | Approvals | scoped waterfall over `$events` + `approval/asked|decided` audit | **inferred — live check pending** |
| 16 | Permission presets | `permissionPresets/catalog` | descriptor |
| 17 | Sandbox enforcement | host-only (`sandbox`, `fs-sandbox`, `pwsh-sandbox`) | doc |
| 18 | Model selection | `session/modelCatalog`, `session/selectModel`, `session/initializeDefaultModel` | descriptor |
| 19 | Agent presets | `agentPresets/list/read/select` | descriptor |
| 20 | Plan mode | host `dsh-plan-mode` + `exit_plan_mode`; rendered from session events | doc |
| 21 | Subagents | `subagent` (2 methods); follow address `kind: 'subagent'` | descriptor |
| 22 | Agent team | `agent-team` (1 method) | descriptor |
| 23 | Workflows | `commands/*` + experimental `forgePanel/*`; **needs a closer look in C2** | partial |
| 24 | Todos | host tool `tool-todo`, rendered from events | doc |
| 25 | Goals | `goals/create,edit,get,complete,clear,pause,resume` | descriptor |
| 26 | Ask-user questions | `userQuestions/attachWait` (stream) | descriptor |
| 27 | Files browser / preview | `workspaceFiles/list,read,readBytes,search,stat` | descriptor |
| 28 | Workspace diff | `workspaceFiles/changes` (stream) | descriptor |
| 29 | Directory picker | `directoryPicker/pick,list,createDirectory` | descriptor |
| 30 | File actions / context menu | client-side + `workspaceFiles/*` | client-only+descriptor |
| 31 | Terminal | `terminal/create,list,rename,close,shells,environment` + `attach,retain,watch` | descriptor |
| 32 | Jobs | `job/list` (stream), `job/follow` (stream), `job/kill` | descriptor |
| 33 | Schedules | `schedule` (9 methods) | descriptor |
| 34 | Settings pages | `settings/describe,mutate,replace,update,openSettingsDocument` + `credentials/describe,set,unset` | descriptor |
| 35 | Account / notifications | `deepseek-account` (12 methods) + `account/watch,watchExpiry` | descriptor |
| 36 | Theme / locale / shortcuts | none — client-only (`ui-theme`, `locale`, `shortcuts`) | client-only |
| 37 | Layout persistence | none — client-only (`ui-layout`) | client-only |
| 38 | Skills browser | `skills/list` | descriptor |
| 39 | MCP manager | `mcp-manager` (3 methods) + `mcpManager/watch` | descriptor |
| 40 | Plugin manager | `plugin-manager` (15), `plugin-market` (4), `pluginInventory/list`, `pluginRegistryProbe/fastest` | descriptor |
| 41 | Command palette | `commands/list`, `commands/execute` + `command-feedback` | descriptor |
| 42 | Cordis inspector | `cordis-host-runner` (12 methods) | descriptor |

**Coverage: 42/42 mapped.** Rows needing live confirmation: 15 (approval answer path), 23 (workflow
surface), plus row 1's exact frame shape.

**Wired in the custom UI so far** (see `build/PROGRESS.md` sessions 4-6): rows 1, 9 (list, create,
rename, fork, cancel, archive/pin), 10, 11 (through the `/export` command), 12 is refused by this
deployment (session-query index `openAt: "never"`), 15, 18, 19 (roster read), 27, 28, 31 (list only),
32, 33, 34 (read-only), 38, 39 (read + restart), 40 (list + enable/disable), 41. Still open: terminal
output and input, settings and credential writes, attachments, feedback, goals, theme/locale, and the
experimental forge/liveshare/cua surfaces.

## 7. Evidence log

| # | Command / probe | Result |
| --- | --- | --- |
| E1 | `dsh --profile web --no-open` (background, cwd = this repo) | booted; printed `http://127.0.0.1:3080/?token=…` (token value not recorded here by design) |
| E2 | `curl http://127.0.0.1:3080/` | **401**, body `dsh web authentication required; reopen the URL printed by dsh web.` |
| E3 | `curl …/api`, `…/api/remote.mux` | **401** both |
| E4 | `curl …/nonexistent` | **404** (fallback seat answers) |
| E5 | extract `methods:` from 39 × `lib/typert.remote-client.js` | **224 methods / 36 packages / 202 unary / 22 streams** |
| E6 | `dsh --profile headless "…"` | `MISSING_CREDENTIAL: llm-deepseek: no API key for provider route "deepseek-official"` → B6 blocked on owner key |
| E7 | shipped docs read | `docs/api-gateway.md`, `docs/subsystems/{web-client,web-server,approval}.md`, `dsh-client-connection/README.md` |

## 8. Blocked and fallback

- **Blocked:** the live streamed turn + approval transcript (C1's remaining acceptance item) needs
  working model credentials — step **B6**, owner action: either sign in / paste the key via the
  web UI's Models page (it writes the credentials service directly), or fill
  `%USERPROFILE%\agent-os-secrets\env` (created, owner-only ACL, never read by the agent).
- **Fallback (per D-003):** if Option A client mounting fails in C2, switch to Option B (raw
  `/api` + mux). If the gateway itself proves unusable, the documented D-003 fallback is headless
  runs with our own event parsing — but the gateway is well documented and live, so that last
  fallback is considered unlikely.

## Appendix A — full method inventory

*(generated below from the extracted descriptors; package · method · mode)*

### action-cards (1)

| method | mode |
| --- | --- |
| $(@{Pkg=action-cards; Method=actionCards/act; Service=actionCards; Mode=unary}.Method) | unary |

### agent-preset-registry (3)

| method | mode |
| --- | --- |
| $(@{Pkg=agent-preset-registry; Method=agentPresets/list; Service=agentPresets; Mode=unary}.Method) | unary |
| $(@{Pkg=agent-preset-registry; Method=agentPresets/read; Service=agentPresets; Mode=unary}.Method) | unary |
| $(@{Pkg=agent-preset-registry; Method=agentPresets/select; Service=agentPresets; Mode=unary}.Method) | unary |

### agent-team (1)

| method | mode |
| --- | --- |
| $(@{Pkg=agent-team; Method=agentTeams/setEnabled; Service=agentTeams; Mode=unary}.Method) | unary |

### api-job-controller (3)

| method | mode |
| --- | --- |
| $(@{Pkg=api-job-controller; Method=job/follow; Service=jobController; Mode=stream}.Method) | stream |
| $(@{Pkg=api-job-controller; Method=job/kill; Service=jobController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-job-controller; Method=job/list; Service=jobController; Mode=stream}.Method) | stream |

### api-remote-access (1)

| method | mode |
| --- | --- |
| $(@{Pkg=api-remote-access; Method=remoteAccess/follow; Service=remoteAccess; Mode=stream}.Method) | stream |

### api-session-controller (27)

| method | mode |
| --- | --- |
| $(@{Pkg=api-session-controller; Method=fileReferences/list; Service=sessionFileReferences; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/attachment; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/cancel; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/canOpenWorkspacePath; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/control; Service=sessionController; Mode=stream}.Method) | stream |
| $(@{Pkg=api-session-controller; Method=session/create; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/events; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/follow; Service=sessionController; Mode=stream}.Method) | stream |
| $(@{Pkg=api-session-controller; Method=session/fork; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/initializeDefaultModel; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/list; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/modelCatalog; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/observeEvent; Service=sessionController; Mode=stream}.Method) | stream |
| $(@{Pkg=api-session-controller; Method=session/observeProjections; Service=sessionController; Mode=stream}.Method) | stream |
| $(@{Pkg=api-session-controller; Method=session/observeState; Service=sessionController; Mode=stream}.Method) | stream |
| $(@{Pkg=api-session-controller; Method=session/openWorkspacePath; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/page; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/projections; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/prompt; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/rename; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/search; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/selectModel; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/state; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/updateQueue; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/wait; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=session/workspacePathApplications; Service=sessionController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-session-controller; Method=skills/list; Service=sessionSkillCatalog; Mode=unary}.Method) | unary |

### api-settings-controller (8)

| method | mode |
| --- | --- |
| $(@{Pkg=api-settings-controller; Method=credentials/describe; Service=credentialsController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-settings-controller; Method=credentials/set; Service=credentialsController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-settings-controller; Method=credentials/unset; Service=credentialsController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-settings-controller; Method=settings/describe; Service=settingsController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-settings-controller; Method=settings/mutate; Service=settingsController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-settings-controller; Method=settings/openSettingsDocument; Service=settingsController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-settings-controller; Method=settings/replace; Service=settingsController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-settings-controller; Method=settings/update; Service=settingsController; Mode=unary}.Method) | unary |

### api-terminal-controller (9)

| method | mode |
| --- | --- |
| $(@{Pkg=api-terminal-controller; Method=terminal/attach; Service=terminalController; Mode=stream}.Method) | stream |
| $(@{Pkg=api-terminal-controller; Method=terminal/close; Service=terminalController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-terminal-controller; Method=terminal/create; Service=terminalController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-terminal-controller; Method=terminal/environment; Service=terminalController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-terminal-controller; Method=terminal/list; Service=terminalController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-terminal-controller; Method=terminal/rename; Service=terminalController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-terminal-controller; Method=terminal/retain; Service=terminalController; Mode=stream}.Method) | stream |
| $(@{Pkg=api-terminal-controller; Method=terminal/shells; Service=terminalController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-terminal-controller; Method=terminal/watch; Service=terminalController; Mode=stream}.Method) | stream |

### api-workspace-controller (14)

| method | mode |
| --- | --- |
| $(@{Pkg=api-workspace-controller; Method=directoryPicker/createDirectory; Service=directoryPickerController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-controller; Method=directoryPicker/list; Service=directoryPickerController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-controller; Method=directoryPicker/pick; Service=directoryPickerController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-controller; Method=workspace/archiveSession; Service=workspaceController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-controller; Method=workspace/create; Service=workspaceController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-controller; Method=workspace/delete; Service=workspaceController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-controller; Method=workspace/follow; Service=workspaceController; Mode=stream}.Method) | stream |
| $(@{Pkg=api-workspace-controller; Method=workspace/initializeDefault; Service=workspaceController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-controller; Method=workspace/insertBefore; Service=workspaceController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-controller; Method=workspace/insertSessionBefore; Service=workspaceController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-controller; Method=workspace/pinSession; Service=workspaceController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-controller; Method=workspace/rename; Service=workspaceController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-controller; Method=workspace/unarchiveSession; Service=workspaceController; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-controller; Method=workspace/unpinSession; Service=workspaceController; Mode=unary}.Method) | unary |

### api-workspace-files (6)

| method | mode |
| --- | --- |
| $(@{Pkg=api-workspace-files; Method=workspaceFiles/changes; Service=workspaceFiles; Mode=stream}.Method) | stream |
| $(@{Pkg=api-workspace-files; Method=workspaceFiles/list; Service=workspaceFiles; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-files; Method=workspaceFiles/read; Service=workspaceFiles; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-files; Method=workspaceFiles/readBytes; Service=workspaceFiles; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-files; Method=workspaceFiles/search; Service=workspaceFiles; Mode=unary}.Method) | unary |
| $(@{Pkg=api-workspace-files; Method=workspaceFiles/stat; Service=workspaceFiles; Mode=unary}.Method) | unary |

### client-file-upload (1)

| method | mode |
| --- | --- |
| $(@{Pkg=client-file-upload; Method=fileUploads/upload; Service=fileUploads; Mode=unary}.Method) | unary |

### client-product-analytics (3)

| method | mode |
| --- | --- |
| $(@{Pkg=client-product-analytics; Method=productAnalytics/enabled; Service=productAnalytics; Mode=unary}.Method) | unary |
| $(@{Pkg=client-product-analytics; Method=productAnalytics/report; Service=productAnalytics; Mode=unary}.Method) | unary |
| $(@{Pkg=client-product-analytics; Method=productAnalytics/watchPolicy; Service=productAnalytics; Mode=stream}.Method) | stream |

### client-ui-plugin-manager (1)

| method | mode |
| --- | --- |
| $(@{Pkg=client-ui-plugin-manager; Method=pluginRegistryProbe/fastest; Service=pluginRegistryProbe; Mode=unary}.Method) | unary |

### client-ui-trajectory (1)

| method | mode |
| --- | --- |
| $(@{Pkg=client-ui-trajectory; Method=toolResults/watch; Service=sessionToolResults; Mode=stream}.Method) | stream |

### command-feedback (1)

| method | mode |
| --- | --- |
| $(@{Pkg=command-feedback; Method=sessionFeedback/record; Service=sessionFeedback; Mode=unary}.Method) | unary |

### commands (2)

| method | mode |
| --- | --- |
| $(@{Pkg=commands; Method=commands/execute; Service=commands; Mode=unary}.Method) | unary |
| $(@{Pkg=commands; Method=commands/list; Service=commands; Mode=unary}.Method) | unary |

### cordis-host-runner (12)

| method | mode |
| --- | --- |
| $(@{Pkg=cordis-host-runner; Method=dynamicCordisRunner/getClientCode; Service=dynamicCordisRunner; Mode=unary}.Method) | unary |
| $(@{Pkg=cordis-host-runner; Method=dynamicCordisRunner/inventory; Service=dynamicCordisRunner; Mode=unary}.Method) | unary |
| $(@{Pkg=cordis-host-runner; Method=dynamicCordisRunner/invoke; Service=dynamicCordisRunner; Mode=unary}.Method) | unary |
| $(@{Pkg=cordis-host-runner; Method=dynamicCordisRunner/reportClientGuardFailure; Service=dynamicCordisRunner; Mode=unary}.Method) | unary |
| $(@{Pkg=cordis-host-runner; Method=dynamicCordisRunner/reportRenderFailure; Service=dynamicCordisRunner; Mode=unary}.Method) | unary |
| $(@{Pkg=cordis-host-runner; Method=dynamicCordisRunner/resolveInspectQuery; Service=dynamicCordisRunner; Mode=unary}.Method) | unary |
| $(@{Pkg=cordis-host-runner; Method=dynamicCordisRunner/resolveRequestRun; Service=dynamicCordisRunner; Mode=unary}.Method) | unary |
| $(@{Pkg=cordis-host-runner; Method=dynamicCordisRunner/runHostHalf; Service=dynamicCordisRunner; Mode=unary}.Method) | unary |
| $(@{Pkg=cordis-host-runner; Method=dynamicCordisRunner/settleUserRun; Service=dynamicCordisRunner; Mode=unary}.Method) | unary |
| $(@{Pkg=cordis-host-runner; Method=dynamicCordisRunner/stopFromPanel; Service=dynamicCordisRunner; Mode=unary}.Method) | unary |
| $(@{Pkg=cordis-host-runner; Method=dynamicCordisRunner/syncInspectManifest; Service=dynamicCordisRunner; Mode=unary}.Method) | unary |
| $(@{Pkg=cordis-host-runner; Method=dynamicCordisRunner/undefineFromPanel; Service=dynamicCordisRunner; Mode=unary}.Method) | unary |

### cua (9)

| method | mode |
| --- | --- |
| $(@{Pkg=cua; Method=cuaAccess/applicationIcons; Service=cuaAccess; Mode=unary}.Method) | unary |
| $(@{Pkg=cua; Method=cuaAccess/applications; Service=cuaAccess; Mode=unary}.Method) | unary |
| $(@{Pkg=cua; Method=cuaAccess/enablePersistentPtc; Service=cuaAccess; Mode=unary}.Method) | unary |
| $(@{Pkg=cua; Method=cuaAccess/openSettings; Service=cuaAccess; Mode=unary}.Method) | unary |
| $(@{Pkg=cua; Method=cuaAccess/ptcConfiguration; Service=cuaAccess; Mode=unary}.Method) | unary |
| $(@{Pkg=cua; Method=cuaAccess/requestPermission; Service=cuaAccess; Mode=unary}.Method) | unary |
| $(@{Pkg=cua; Method=cuaAccess/retryApproval; Service=cuaAccess; Mode=unary}.Method) | unary |
| $(@{Pkg=cua; Method=cuaAccess/revoke; Service=cuaAccess; Mode=unary}.Method) | unary |
| $(@{Pkg=cua; Method=cuaAccess/systemStatus; Service=cuaAccess; Mode=unary}.Method) | unary |

### deepseek-account (12)

| method | mode |
| --- | --- |
| $(@{Pkg=deepseek-account; Method=account/cancelSignIn; Service=deepseekAccount; Mode=unary}.Method) | unary |
| $(@{Pkg=deepseek-account; Method=account/getBalance; Service=deepseekAccount; Mode=unary}.Method) | unary |
| $(@{Pkg=deepseek-account; Method=account/getNotificationContent; Service=deepseekAccount; Mode=unary}.Method) | unary |
| $(@{Pkg=deepseek-account; Method=account/getNotifications; Service=deepseekAccount; Mode=unary}.Method) | unary |
| $(@{Pkg=deepseek-account; Method=account/getProfile; Service=deepseekAccount; Mode=unary}.Method) | unary |
| $(@{Pkg=deepseek-account; Method=account/getState; Service=deepseekAccount; Mode=unary}.Method) | unary |
| $(@{Pkg=deepseek-account; Method=account/hasRunningAccountTasks; Service=deepseekAccount; Mode=unary}.Method) | unary |
| $(@{Pkg=deepseek-account; Method=account/reportNotificationEvent; Service=deepseekAccount; Mode=unary}.Method) | unary |
| $(@{Pkg=deepseek-account; Method=account/signOut; Service=deepseekAccount; Mode=unary}.Method) | unary |
| $(@{Pkg=deepseek-account; Method=account/startSignIn; Service=deepseekAccount; Mode=unary}.Method) | unary |
| $(@{Pkg=deepseek-account; Method=account/watch; Service=deepseekAccount; Mode=stream}.Method) | stream |
| $(@{Pkg=deepseek-account; Method=account/watchExpiry; Service=deepseekAccount; Mode=stream}.Method) | stream |

### deepseek-chat-import (1)

| method | mode |
| --- | --- |
| $(@{Pkg=deepseek-chat-import; Method=deepseekChatImport/limits; Service=deepseekChatImport; Mode=unary}.Method) | unary |

### experimental-api-speech-to-text (6)

| method | mode |
| --- | --- |
| $(@{Pkg=experimental-api-speech-to-text; Method=speech/cancelPreparation; Service=speechController; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-api-speech-to-text; Method=speech/catalog; Service=speechController; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-api-speech-to-text; Method=speech/configure; Service=speechController; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-api-speech-to-text; Method=speech/follow; Service=speechController; Mode=stream}.Method) | stream |
| $(@{Pkg=experimental-api-speech-to-text; Method=speech/prepare; Service=speechController; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-api-speech-to-text; Method=speech/transcribe; Service=speechController; Mode=unary}.Method) | unary |

### experimental-client-ui-cot-translation (2)

| method | mode |
| --- | --- |
| $(@{Pkg=experimental-client-ui-cot-translation; Method=cotTranslation/limits; Service=cotTranslation; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-cot-translation; Method=cotTranslation/translate; Service=cotTranslation; Mode=unary}.Method) | unary |

### experimental-client-ui-forge (32)

| method | mode |
| --- | --- |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/branches; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/cancelWorktree; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/changeRequestChecks; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/changeRequestCommits; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/changeRequestDiff; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/changeRequestReview; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/changeRequestReviewWrite; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/changeRequestStates; Service=forgePanel; Mode=stream}.Method) | stream |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/changeRequestText; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/changeRequestViewed; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/continueInProject; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/diffBases; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/dismiss; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/follow; Service=forgePanel; Mode=stream}.Method) | stream |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/localCommits; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/localDiff; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/localText; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/markReady; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/merge; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/refresh; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/requestReviews; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/requestWorktree; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/rerunChecks; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/restoreWorktree; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/retryWorktree; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/reviewerCandidates; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/setFileViewed; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/stopCreation; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/submitReview; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/track; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/updateBranch; Service=forgePanel; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-client-ui-forge; Method=forgePanel/worktreeCleanup; Service=forgePanel; Mode=unary}.Method) | unary |

### experimental-liveshare (13)

| method | mode |
| --- | --- |
| $(@{Pkg=experimental-liveshare; Method=liveshareShares/addSessions; Service=liveshareShares; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-liveshare; Method=liveshareShares/audit; Service=liveshareShares; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-liveshare; Method=liveshareShares/capabilities; Service=liveshareShares; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-liveshare; Method=liveshareShares/create; Service=liveshareShares; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-liveshare; Method=liveshareShares/identity; Service=liveshareShares; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-liveshare; Method=liveshareShares/list; Service=liveshareShares; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-liveshare; Method=liveshareShares/relay; Service=liveshareShares; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-liveshare; Method=liveshareShares/setCapabilities; Service=liveshareShares; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-liveshare; Method=liveshareShares/setRelay; Service=liveshareShares; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-liveshare; Method=liveshareShares/stop; Service=liveshareShares; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-liveshare; Method=liveshareShares/testPublish; Service=liveshareShares; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-liveshare; Method=liveshareShares/testRelay; Service=liveshareShares; Mode=unary}.Method) | unary |
| $(@{Pkg=experimental-liveshare; Method=liveshareShares/updatePermissions; Service=liveshareShares; Mode=unary}.Method) | unary |

### goal (7)

| method | mode |
| --- | --- |
| $(@{Pkg=goal; Method=goals/clear; Service=goals; Mode=unary}.Method) | unary |
| $(@{Pkg=goal; Method=goals/complete; Service=goals; Mode=unary}.Method) | unary |
| $(@{Pkg=goal; Method=goals/create; Service=goals; Mode=unary}.Method) | unary |
| $(@{Pkg=goal; Method=goals/edit; Service=goals; Mode=unary}.Method) | unary |
| $(@{Pkg=goal; Method=goals/get; Service=goals; Mode=unary}.Method) | unary |
| $(@{Pkg=goal; Method=goals/pause; Service=goals; Mode=unary}.Method) | unary |
| $(@{Pkg=goal; Method=goals/resume; Service=goals; Mode=unary}.Method) | unary |

### host-plugin-inventory (1)

| method | mode |
| --- | --- |
| $(@{Pkg=host-plugin-inventory; Method=pluginInventory/list; Service=pluginInventory; Mode=unary}.Method) | unary |

### llm (3)

| method | mode |
| --- | --- |
| $(@{Pkg=llm; Method=llm/discoverModels; Service=llm; Mode=unary}.Method) | unary |
| $(@{Pkg=llm; Method=llm/listConfigurableProviders; Service=llm; Mode=unary}.Method) | unary |
| $(@{Pkg=llm; Method=llm/listProviders; Service=llm; Mode=unary}.Method) | unary |

### mcp-manager (3)

| method | mode |
| --- | --- |
| $(@{Pkg=mcp-manager; Method=mcpManager/probe; Service=mcpManager; Mode=unary}.Method) | unary |
| $(@{Pkg=mcp-manager; Method=mcpManager/restart; Service=mcpManager; Mode=unary}.Method) | unary |
| $(@{Pkg=mcp-manager; Method=mcpManager/watch; Service=mcpManager; Mode=stream}.Method) | stream |

### message-feedback (3)

| method | mode |
| --- | --- |
| $(@{Pkg=message-feedback; Method=messageFeedback/delete; Service=messageFeedback; Mode=unary}.Method) | unary |
| $(@{Pkg=message-feedback; Method=messageFeedback/list; Service=messageFeedback; Mode=unary}.Method) | unary |
| $(@{Pkg=message-feedback; Method=messageFeedback/put; Service=messageFeedback; Mode=unary}.Method) | unary |

### office-kit (2)

| method | mode |
| --- | --- |
| $(@{Pkg=office-kit; Method=officeKit/generation; Service=officeKit; Mode=unary}.Method) | unary |
| $(@{Pkg=office-kit; Method=officeKit/render; Service=officeKit; Mode=unary}.Method) | unary |

### permission-presets (1)

| method | mode |
| --- | --- |
| $(@{Pkg=permission-presets; Method=permissionPresets/catalog; Service=permissionPresets; Mode=unary}.Method) | unary |

### plugin-manager (15)

| method | mode |
| --- | --- |
| $(@{Pkg=plugin-manager; Method=pluginManager/cancelInstall; Service=pluginManager; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-manager; Method=pluginManager/inspect; Service=pluginManager; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-manager; Method=pluginManager/installBundle; Service=pluginManager; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-manager; Method=pluginManager/listBundles; Service=pluginManager; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-manager; Method=pluginManager/listPlugins; Service=pluginManager; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-manager; Method=pluginManager/listVersionExemptions; Service=pluginManager; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-manager; Method=pluginManager/listVersions; Service=pluginManager; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-manager; Method=pluginManager/readBundleDetail; Service=pluginManager; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-manager; Method=pluginManager/registries; Service=pluginManager; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-manager; Method=pluginManager/removeBundle; Service=pluginManager; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-manager; Method=pluginManager/setBundleEnabled; Service=pluginManager; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-manager; Method=pluginManager/setPluginEnabled; Service=pluginManager; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-manager; Method=pluginManager/setVersionExemption; Service=pluginManager; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-manager; Method=pluginManager/updateBundle; Service=pluginManager; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-manager; Method=pluginManager/waitForInstall; Service=pluginManager; Mode=unary}.Method) | unary |

### plugin-market (4)

| method | mode |
| --- | --- |
| $(@{Pkg=plugin-market; Method=pluginMarket/listIndexes; Service=pluginMarket; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-market; Method=pluginMarket/readEntryDetail; Service=pluginMarket; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-market; Method=pluginMarket/search; Service=pluginMarket; Mode=unary}.Method) | unary |
| $(@{Pkg=plugin-market; Method=pluginMarket/setIndexes; Service=pluginMarket; Mode=unary}.Method) | unary |

### plugin-recommendations (1)

| method | mode |
| --- | --- |
| $(@{Pkg=plugin-recommendations; Method=pluginRecommendations/describe; Service=pluginRecommendations; Mode=unary}.Method) | unary |

### schedule (9)

| method | mode |
| --- | --- |
| $(@{Pkg=schedule; Method=schedule/catalog; Service=schedule; Mode=unary}.Method) | unary |
| $(@{Pkg=schedule; Method=schedule/create; Service=schedule; Mode=unary}.Method) | unary |
| $(@{Pkg=schedule; Method=schedule/deleteInactive; Service=schedule; Mode=unary}.Method) | unary |
| $(@{Pkg=schedule; Method=schedule/deliveryLimits; Service=schedule; Mode=unary}.Method) | unary |
| $(@{Pkg=schedule; Method=schedule/edit; Service=schedule; Mode=unary}.Method) | unary |
| $(@{Pkg=schedule; Method=schedule/history; Service=schedule; Mode=unary}.Method) | unary |
| $(@{Pkg=schedule; Method=schedule/list; Service=schedule; Mode=unary}.Method) | unary |
| $(@{Pkg=schedule; Method=schedule/run; Service=schedule; Mode=unary}.Method) | unary |
| $(@{Pkg=schedule; Method=schedule/view; Service=schedule; Mode=unary}.Method) | unary |

### session-reference (1)

| method | mode |
| --- | --- |
| $(@{Pkg=session-reference; Method=sessionReferenceResolver/candidates; Service=sessionReferenceResolver; Mode=unary}.Method) | unary |

### subagent (2)

| method | mode |
| --- | --- |
| $(@{Pkg=subagent; Method=subagents/interruptByUser; Service=subagents; Mode=unary}.Method) | unary |
| $(@{Pkg=subagent; Method=subagents/prompt; Service=subagents; Mode=unary}.Method) | unary |

### user-questions (2)

| method | mode |
| --- | --- |
| $(@{Pkg=user-questions; Method=userQuestions/answer; Service=userQuestions; Mode=unary}.Method) | unary |
| $(@{Pkg=user-questions; Method=userQuestions/attachWait; Service=userQuestions; Mode=stream}.Method) | stream |

### web (1)

| method | mode |
| --- | --- |
| $(@{Pkg=web; Method=web/listProviders; Service=web; Mode=unary}.Method) | unary |

