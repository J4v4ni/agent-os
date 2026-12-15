# DESIGN.md — Agent OS custom UI

> **Source of truth for the custom UI's look (D-014).** Seeded 2026-12-09 from
> `ui/mockups/v3-terminal-blueprint.html` (kept as the visual reference; this file governs
> when they disagree). Stack: React + Vite + TS over the unchanged `dsh --profile web`
> backend (D-012). Functionality contract: the 42-row parity inventory in
> `docs/dsh-api-inventory.md` — appearance changes never reduce coverage.

## Direction

**Terminal blueprint.** A dark slate workbench with a faint drafting-grid undertone.
Monospace everywhere — prose, chrome labels, tabs, buttons. Chromatic color is
**status only**: green = ok / done / approve, amber = running / awaiting / permission,
red = denied / error / deletion. There is no decorative accent color; if a hue does
not carry status, it does not ship.

## Tokens (OKLCH)

| Token | Value | Use |
| --- | --- | --- |
| `--ground` | `oklch(0.205 0.014 245)` | app ground (under the grid) |
| `--panel` | `oklch(0.235 0.015 245)` | rail, top bar, cards, inspector |
| `--raise` | `oklch(0.268 0.016 245)` | raised surfaces, user bubble, active button bg |
| `--line` | `oklch(0.330 0.018 245)` | strong borders, inputs |
| `--line-soft` | `oklch(0.295 0.016 245)` | hairlines, card borders |
| `--text` | `oklch(0.915 0.010 245)` | primary text |
| `--dim` | `oklch(0.700 0.018 245)` | secondary text, trace titles when running |
| `--faint` | `oklch(0.665 0.018 245)` | labels, meta, line numbers. Raised from 0.545: at 10–11px that value measured 3.36:1 on `--panel` and failed WCAG AA. Now 5.46:1. |
| `--ok` | `oklch(0.760 0.135 155)` | done, approved, permission dot, focus ring |
| `--warn` | `oklch(0.790 0.145 75)` | running, pending approval, permission value |
| `--bad` | `oklch(0.670 0.170 25)` | deletions, errors, removed stat |
| `--grid` | `oklch(1 0 0 / .022)` | blueprint grid lines |
| `--ok-bg` | `oklch(0.30 0.055 155 / .22)` | ok fills (approve button, added diff lines) |
| `--bad-bg` | `oklch(0.32 0.075 25 / .26)` | bad fills (deleted rows, approval diff) |

- **Radii:** `--r-s: 4px` (chips, buttons, boxes), `--r-c: 6px` (cards, composer).
- **Type:** one stack for everything —
  `ui-monospace, "Cascadia Code", "JetBrains Mono", "SF Mono", Consolas, monospace`.
  UI text 13.5px / 1.55–1.66; meta 11–11.5px, uppercase + letter-spacing for labels
  (`.10–.12em`) and tabs (`.06em`).
- **Grid undertone:** `repeating-linear-gradient` pairs at 24px over `--ground`,
  conversation area only visually (app ground). Never behind text-heavy panels at
  higher contrast — if it competes with reading, it loses.

## Layout shell

```
grid: 54px 232px minmax(0,1fr) 372px  ×  48px 1fr auto

Narrow windows shrink the fixed columns instead of clipping: at ≤1240px the side column is 210px and
the inspector 336px; at ≤1040px they are 190px and 312px. The inspector tab strip scrolls sideways
when the seven labels do not fit.
areas: "rail side top top" "rail side conv insp" "rail side comp insp"
```

The 232px **sessions column** carries the live session list and the workspace
folder for the next session (added when the shell was wired, C3). The rail keeps
only the icon strip, so the three columns read left to right as
navigation → sessions → work.

| Region | Contents |
| --- | --- |
| **Rail** (54px) | brand tile `A` (bordered, `--raise`), icon buttons: Sessions, Workspaces, Skills, MCP, Plugins; spacer; Settings. Every button switches the work area; selected = green icon on `--raise` with `--line` border. |
| **Top bar** (48px) | session title (uppercase, bold) · workspace path (mono, faint, truncated) · spacer · `running` marker while a turn runs · model select (`provider/model` groups from `session/modelCatalog`) · session id chip, showing the id without its `session-` prefix |
| **Conversation** | `.conv`, 20px gutter padding (24/28), 22px vertical gaps. User bubble right-aligned on `--raise`. Agent prose left, max-width 780px. |
| **Composer** | box = `--ground` on `--panel` strip, `--line` border, focus-within border → `--ok`. The textarea grows with its text up to 160px, so a multi-line message stays visible. Hint `Shift+Enter makes a new line`, `Stop` while a turn runs, `Send ⏎` = green-outline button on `--ok-bg`. |
| **Inspector** (372px) | tabs Session / Files / Changes / Events / Jobs / Schedule / Stats (uppercase 10px; active = green text + green underline, strip scrolls when narrow); body scrolls; foot strip: `● ready`, `idle`/`working`, short session id |

Density contract: rows 36px (trace), 38px (tabs), chips 26px, buttons 28px.
Gutter 20px; conversation padding 24px vertical / 28px horizontal.

## Components

### Trace (tool execution)
Bordered `--panel` card, hairline-separated 36px rows. Done = green `✓` + full-bright
title + right-aligned `412 files · 3.4 s` meta. Running = amber `◕`, dimmed title,
amber meta (`running…`), blinking block cursor after the title (5×12px amber bar,
1s steps; disabled under `prefers-reduced-motion`). The trace is a *result*, not a
card stack — rows, never nested cards.

### Approval card (asks outside the trace)
`--panel` card, 3px **amber** left rule, `--line` border. Question (13px bold) →
reason line (11.5px dim, tool + preset in `code` chips) → mono diff block on
`--ground` (deletions in `--bad` on `--bad-bg`; kept candidates faint, prefixed
`keep`) → action strip on `--raise`: **Deny** (ghost, `--line` border) ·
**Approve** (green on `--ok-bg`) · `always allow this path` checkbox (accent = ok).
Fail-closed semantics (D-012 inventory row 15): unanswered = unavailable = not executed.

### Plan
`--panel` card, title `PLAN` (uppercase faint). Numbered steps in small squares;
done = green `✓` border/icon, current = amber border/icon + full-bright text,
pending = faint number.

### Deliverable chip
Inline `--panel` chip: green `▤` glyph · mono path · faint size. Click opens the
file in the inspector.

### Diff (inspector)
`--ground` box, hairline border. Rows: 30px gutter (`--panel` bg, faint number,
right hairline) + content. Added = `--ok-bg` row, bright-green text. File head:
path + `+8 −0` stat (green/red mono). Deleted rows mirror with `--bad-bg` (v3 ships
added-only in the mockup; keep the pair symmetric in the real build).

### Chips & selects
26px, `--line` border, transparent bg, 11px: `label <b>value</b> ▾`. Hover lifts
border to `--faint`. Permission chip: green status dot + amber value.

## Rules

1. **Status color only.** No hue without a status meaning. Hover/focus states use
   border lightening or `--ok`, never a new color.
2. **Mono everywhere.** Sans-serif appears nowhere — not in tabs, buttons, or labels.
3. **Grid is undertone.** 2.2% white lines max; panels sit on solid `--panel`.
4. **Rows, not cards-within-cards.** Trace lines and diff lines are divided by
   hairlines; cards contain one idea each.
5. **Motion is functional.** The running cursor and nothing else animates;
   `prefers-reduced-motion` kills it. No entrance choreography.
6. **Focus is visible.** Composer focus = `--ok` border; interactive elements get a
   clear `:focus-visible` treatment on the same token when C2 implements them.
7. **Truncation over wrap** for paths, trace titles, and chips (single-line ellipsis);
   prose wraps normally.

## Reference implementation

`ui/mockups/v3-terminal-blueprint.html` — single self-contained file, exact tokens
above, content: session "Reclaim disk space", approval diff (2.1 GiB / 3 locations,
package caches kept), 3-step plan, deliverable `docs/disk-reclaim.md`, inspector Diff
`+8 −0`. The C2 React scaffold ports these tokens to CSS variables unchanged, then
grows components from the inventory rows.

## Live wiring (C3)

The shell now renders Host data only. Extra surfaces, all on the tokens above:

| Surface | Contents |
| --- | --- |
| **Sessions column** | 30px rows: status dot (green = agent available, amber = running), title from the list projection, relative age. Workspace-folder input + `+ New session` above it. |
| **Gate screen** | Same ground and grid, one 520px card: brand tile, one paragraph, mono token field, `Connect`. Used before a cookie exists and when the backend refuses a call. |
| **Approval card (live)** | Same card as the mockup, from the real `approval/request` waterfall: tool name, reason, call id, `Deny` / `Approve once`, and the settled state in green/red after answering. No diff block — the Host does not send tool arguments with the request. |
| **Trace rows** | Tool calls from `assistant/message` blocks; status from the matching `tool/result`. A `<details>` block shows the tool output text. |
| **Inspector** | Four tabs, each on a real endpoint: `Session` (facts), `Files` (`workspaceFiles/list` + `read`, breadcrumb chips, `up`, folder rows and a mono code pane), `Changes` (`workspaceFiles/changes`, one row per watched entry the Host reports; the Host reports the entry, not each edited file, and sends no line diff), `Jobs` (`job/list` + `job/kill`). `Events`, `Schedule` and `Stats` were removed with their loaders. Opening another session clears every tab, so no tab shows the last session's files or jobs. |
| **Sessions column** | Built like the shipped sidebar (ui-workspace): a header with search, view options and add-workspace icons; `+ New session`; then one section per Workspace (folder icon, title, count) with its sessions nested, pinned rows first and newest next, five rows before `Show more`. Header search replaces the view with one flat result list (title, folder or id; 20 rows). View options switch between `Group by project` and `Flat list`, stored in `localStorage`. Sessions with no stored title show `Untitled`, as the shipped UI does, and the folder sits in the row tooltip. |
| **Session actions** | Each row has a `⋯` menu on hover: `Rename` (inline field, save/cancel), `Fork`, `Pin`/`Unpin`, `Archive` or `Restore`. Each Workspace row has `Rename`, `New session` and `Delete` (with an inline confirm that says files and sessions stay). Archiving the open session closes it; the open session always keeps a row, so the column never claims there are no sessions while a transcript is on screen. |
| **Add workspace** | Either the column's `+` icon or the Workspaces panel's `+ Add workspace` opens a folder field. It calls `workspace/create` and then `session/create {workspaceId}`, which is what the shipped sidebar does when a folder is chosen. |
| **Command palette** | Overlay from `commands`: search box, one 30px row per command (`/name` + Host description). ↑/↓ move a visible selection, Enter runs it, Esc closes. A command that declares `input.hint` fills the box with `/name ` instead of running a bare line, and typing a full line such as `/goal ship it` runs exactly that line. Rows come from `commands/list`, the run from `commands/execute`. |
| **Notice bar** | One line pinned above the composer foot for Host errors (for example a provider refusal) or a stopped stream. Dismissable. |
| **Terminal dock** | A toggle in the top bar opens a bottom dock (`terminal/shells`, `terminal/create`, `terminal/attach`, `terminal/list`, `terminal/close`). One tab per retained shell; `+ New` starts another; `×` closes one. The Host sends a full screen first, then ordered output; this view strips the escape sequences and draws text. Typing goes back on the same stream as `write` frames, batched and sent one write at a time because the Host bounds unacknowledged input. The dock reports its size as `resize` frames. Keys: printable characters, Enter, Backspace, Tab, Escape, arrows, Home/End, Delete, PageUp/PageDown, Ctrl+letter, and paste. |
| **File view** | A toggle in the top bar opens a VS Code editor (Monaco) over the conversation and inspector: a file tree from `workspaceFiles/list`, tabs, and the file text from `workspaceFiles/read`. Read only, because the Host has no file write call. Monaco loads on first open (lazy chunk), so the chat starts without it. |
| **Page head** | Every non-chat page starts with an `h1` title, one subtitle line, the endpoint chip it reads, `Reload` and `Back to chat`, then `h2` sections. On these pages the session column and the top bar are not rendered (`.app.no-side` drops both grid tracks), so no chat surface competes with the page. The right inspector stays. |
| **Rail panels** | The five non-session rail buttons replace the conversation area with a panel: title, a plain-language subtitle, `reload` and `back to chat` chips, then rows on `--panel` with `--line-soft` separators (`.panel`, `.panel-card`, `.panel-list`, `.panel-item`). The endpoint each panel reads sits in the panel's `title` tooltip, not on screen. Skills and Plugins have a filter box and counts. Settings lists provider routes and namespaces; each namespace opens to its full JSON. Projects (title, path, open session chips, archived count, `Remove` with a confirm, `+ New session`), with `+ Add project` (folder field plus the Host's `directoryPicker/pick` chooser; registers the folder without starting a session). MCP servers has `+ Add MCP server` (name, transport, command/args or URL, `KEY=VALUE` env lines) writing `settings/mutate` at `servers.<name>`, and each row has `Restart` and `Remove` (inline confirm). Skills has `+ Import skill`: a folder or `.md` file copied into the global root or the open project's `.agents\skills` by the dev server's `/local/skills` helper (the Host has no skill write call, and the page says so), plus a `project`/`global`/`other` tag per row from its path. Settings has `+ Add provider` and a **Connected providers** list where `Remove key` calls `credentials/unset`, disabled for environment keys and live-only routes. Plugins has `+ Add plugin`: a spec box, `pluginManager/inspect` for a check card (name, version, kind, Host diagnostic) and `pluginManager/installBundle` for the install. Settings has `+ Add provider`: the `llm/listConfigurableProviders` directory, an API key field, and `credentials/set` on the derived `<ROUTE>_API_KEY` reference. Skills has `+ Add skill`, which says the Host has no install call and shows the skills folder with a copy chip. Other settings writes stay out: the save shape is not proven. |
| **Transcript** | Agent text is Markdown: fenced code becomes a mono block, headings a bold line, `-`/`1.` lines a list, `**x**` bold and `` `x` `` code; nothing is injected as HTML. One `AGENT` label per run of blocks, not per block. Trace rows show the interesting argument (`write D:\…\layout.tsx`, `pwsh cd …`), not the whole JSON. |
| **Archived sessions** | Hidden from the Workspace sections and from the Workspaces chips, using `archivedSessionIds` from `workspace/follow`. Search still finds them (menu shows `Restore`), and `show archived (n)` in the column foot adds an `Archived` section. The grouping stream's increments (`replace`, `upsert`, `remove`, `order`, `archived`, `pinned`) are applied as they arrive, so add, rename, delete and pin show up without a reload. |

Rule kept from the mockup: color is status only. A row that is neither running,
ok nor failed stays `--dim`.
