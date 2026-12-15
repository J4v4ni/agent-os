# Agent OS Workbench

The custom UI for the Agent OS harness. It is a client of the unchanged
`dsh --profile web` backend (D-012), speaking the gateway wire directly: unary
calls over `POST /api/<endpoint>`, streams over the `/api/remote.mux` WebSocket.

Design contract: `DESIGN.md`. Capability map: `../docs/dsh-api-inventory.md`.

## Run it

From the repository root:

```powershell
scripts\start-ui.ps1
```

That loads the provider keys from `%USERPROFILE%\agent-os-secrets\env`, starts the
backend with `--trusted-host localhost:5173 127.0.0.1:5173`, starts this dev server
on <http://localhost:5173>, and opens it in your browser **already signed in**.

How the sign-in works: `dsh web` prints a launch URL with a one-time token. The
script reads that token from the backend's own log (`%TEMP%\agent-os\backend.log`)
and passes it to the dev server as `DSH_TOKEN`; the `/auth` proxy adds it to the
exchange, and the backend answers with the login cookie. Nothing is typed, and the
token never enters the repository.

If the page says **Not connected**, the dev server was started without a token.
Stop it, then run `scripts\start-ui.ps1` again.

The cookie lasts 30 days and is bound to `localhost:5173`. A backend restart keeps
it, because the signing secret lives in `~/.dsh/.credentials.yaml`.

Smaller steps, if you want them separately:

```bash
dsh --profile web --no-open --trusted-host localhost:5173 127.0.0.1:5173
npm run dev            # in this folder
```

`DSH_URL` overrides the proxied backend (default `http://127.0.0.1:3080`) and
`DSH_TOKEN` supplies the launch token; both are for testing against a second
backend on another port.

## What works today

- Session column built like the shipped sidebar: search, grouped by workspace or
  flat, `+ New session`, per-row menu (rename, fork, pin, archive, restore).
- Workspace add, rename and delete. Adding a folder also opens a session in it.
- Plugin add: inspect a spec, then install it through the Host.
- Providers: `+ Add provider` writes a key with `credentials/set`; **Connected providers**
  lists every route with a key or a live route, and `Remove key` calls
  `credentials/unset`.
- MCP servers: list from the `mcp-manager` settings namespace, `+ Add MCP server` and
  `Remove` through `settings/mutate`, plus `Restart`.
- Skills: `+ Import skill` copies a folder (with `SKILL.md`) or one `.md` file into
  `<home>\.agents\skills` or `<project>\.agents\skills`. The copy is done by the Vite
  dev server's `/local/skills` helper, because the Host has no skill write call.
- Archived sessions stay reachable under `show archived (n)` and in search.
- Live transcript: prompts, Markdown prose, tool calls with their results, and
  older history on request.
- Approvals through the Host waterfall: Deny, or Approve once.
- Model selection from the Host catalog; cancel; queued prompts.
- Rail pages on real endpoints, each with its own title and sections: Projects,
  Skills, MCP servers, Plugins, Settings. The session column and top bar close on
  every page that is not the chat.
- Inspector tabs: Session, Files, Changes, Jobs.
- Terminal toggle: a bottom dock with real shells (`terminal/*`), tabs, typing and
  resize. Text only: escape sequences are stripped, so colours do not show.
- Files toggle: a VS Code editor (Monaco) with a file tree and tabs, read only
  because the Host has no file write call.
- Command palette from `commands/list`, including argument commands.
- Host errors and a stopped stream are shown in a notice bar.

Not wired yet: settings writes other than provider keys and the `mcp-manager`
server list, a skill delete (the Host has no skill write call at all), file edits
(the Host has no file write call), attachments, message feedback, goals UI,
project drag reordering, and `session/search` (disabled in this deployment).

Dependencies: `monaco-editor` (the file view). Everything else is React and the
Host's own wire.

## Checks

```bash
npm run build     # tsc -b && vite build
npm run lint      # oxlint
```
