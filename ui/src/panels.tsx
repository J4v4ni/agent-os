// Rail destinations other than Sessions. Every row comes from a Host endpoint,
// named in the chip at the top right of the page. Writes are limited to the
// calls the Host really has:
//   projects   workspace/create, workspace/rename, workspace/delete
//   providers  credentials/set, credentials/unset
//   MCP        settings/mutate on the `mcp-manager` namespace
//   plugins    pluginManager/inspect, installBundle, setBundleEnabled
//   skills     read-only on the Host; the import copy is done by this dev
//              server, because no skill write API exists. The page says so.

import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { workbench } from './workbench'
import type { View, WorkbenchState } from './workbench'
import type { SessionSummary, SkillRow } from './api/types'
import { ModelsView } from './models-view'
import { SettingsPanel } from './settings-panel'

function sessionLabel(row: SessionSummary): string {
  const values = row.projections?.values
  const title =
    typeof values === 'object' && values !== null ? (values as Record<string, unknown>).title : undefined
  if (typeof title === 'string' && title.trim().length > 0) return title.trim()
  if (row.cwd) {
    const parts = row.cwd.split(/[\\/]/).filter(Boolean)
    if (parts.length > 0) return parts[parts.length - 1]
  }
  return shortId(row.sessionId)
}

/** Session ids start with "session-"; that part names nothing, so drop it. */
function shortId(id: string): string {
  const bare = id.replace(/^session-/, '')
  return bare.length > 8 ? `${bare.slice(0, 8)}â€¦` : bare
}

/** Where a skill sits: the open project, a user root, or another custom root. */
function scopeOf(path: string | undefined, project: string | undefined): 'project' | 'global' | 'other' {
  if (path === undefined || path.length === 0) return 'other'
  const row = path.replace(/\\/g, '/').toLowerCase()
  if (project !== undefined && project.length > 0) {
    const base = project.replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '')
    if (row.startsWith(`${base}/.agents/skills/`) || row.startsWith(`${base}/.dsh/skills/`)) return 'project'
  }
  if (row.includes('/.agents/skills/') || row.includes('/.dsh/skills/')) return 'global'
  return 'other'
}

/** `KEY=VALUE` lines into a map, skipping blank lines and comments. */
function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue
    const cut = trimmed.indexOf('=')
    if (cut <= 0) continue
    out[trimmed.slice(0, cut).trim()] = trimmed.slice(cut + 1).trim()
  }
  return out
}

const NAME_OK = /^[A-Za-z0-9_-]{1,32}$/

export function Page({
  state,
  view,
  title,
  subtitle,
  endpoint,
  children,
}: {
  state: WorkbenchState
  view: View
  title: string
  subtitle: string
  endpoint: string
  children?: ReactNode
}) {
  return (
    <section className="panel">
      <header className="page-head">
        <div className="page-text">
          <h1 className="page-title">{title}</h1>
          <p className="page-sub">{subtitle}</p>
        </div>
        <div className="page-acts">
          <span className="panel-endpoint" title={endpoint}>
            {endpoint}
          </span>
          <button className="chip" onClick={() => void workbench.reloadPanel(view)} title={`Read ${endpoint} again`}>
            Reload
          </button>
          <button className="chip" onClick={() => void workbench.setView('sessions')}>
            Back to chat
          </button>
        </div>
      </header>
      <div className="panel-body">
        {state.panelLoading && <p className="side-note">Loading...</p>}
        {state.panelError !== undefined && <p className="side-note bad">{state.panelError}</p>}
        {/* The write forms stay reachable even when a read fails. */}
        {children}
      </div>
    </section>
  )
}

export function Empty({ text }: { text: string }) {
  return <p className="side-note">{text}</p>
}

function Search({
  value,
  onChange,
  placeholder,
  count,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  count: number
}) {
  return (
    <div className="panel-tools">
      <input
        className="panel-search"
        placeholder={placeholder}
        value={value}
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
      />
      <span className="panel-meta">{count} shown</span>
    </div>
  )
}

/** A path field with the Host's own folder chooser beside it. */
function PathField({
  id,
  label,
  value,
  onChange,
  placeholder,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  placeholder: string
}) {
  return (
    <>
      <label className="side-label" htmlFor={id}>
        {label}
      </label>
      <div className="field-row">
        <input
          id={id}
          className="panel-input"
          value={value}
          spellCheck={false}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          className="chip"
          title="Choose a folder on this machine"
          onClick={() => {
            void workbench.pickFolder().then((path) => {
              if (path !== null) onChange(path)
            })
          }}
        >
          Chooseâ€¦
        </button>
      </div>
    </>
  )
}

// ------------------------------------------------------------------- projects

export function WorkspacePanel({ state }: { state: WorkbenchState }) {
  const rows = state.workspaces ?? []
  const [adding, setAdding] = useState(false)
  const [projectName, setProjectName] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string>()
  const hasRoot = state.projectsRoot.trim().length > 0
  return (
    <Page
      state={state}
      view="workspace"
      title="Projects"
      subtitle="Each project is created inside your configured projects folder (set in Settings)."
      endpoint="workspace/follow"
    >
      <div className="panel-tools">
        <button className={adding ? 'approve on' : 'approve'} onClick={() => setAdding(!adding)}>
          + New project
        </button>
        <button
          className="chip"
          disabled={state.busy === 'workspace'}
          title="Add a folder that already exists on this machine"
          onClick={() => void workbench.openExistingProject()}
        >
          Open existing
        </button>
        <span className="panel-meta">{rows.length} registered</span>
      </div>
      {adding && (
        <div className="panel-card">
          {!hasRoot ? (
            <p className="side-note">
              No default projects folder set yet. Configure it in{' '}
              <button className="chip" onClick={() => void workbench.setView('settings')}>
                Settings
              </button>
            </p>
          ) : (
            <>
              <label className="side-label" htmlFor="project-name">
                Project name (created in <code>{state.projectsRoot}</code>)
              </label>
              <div className="field-row">
                <input
                  id="project-name"
                  className="panel-input"
                  value={projectName}
                  spellCheck={false}
                  placeholder="my-new-project"
                  onChange={(event) => setProjectName(event.target.value)}
                />
              </div>
              <div className="panel-links">
                <button
                  className="approve"
                  disabled={projectName.trim().length === 0 || state.busy === 'workspace'}
                  onClick={() => {
                    setAdding(false)
                    void workbench.createProjectFromRoot(projectName)
                    setProjectName('')
                  }}
                >
                  {state.busy === 'workspace' ? 'Creatingâ€¦' : 'Create project'}
                </button>
                <button className="chip" onClick={() => setAdding(false)}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      )}
      <h2 className="panel-section">Registered projects</h2>
      {rows.length === 0 ? (
        <Empty text="No project yet. Add a folder to start." />
      ) : (
        <div className="panel-list">
          {rows.map((row) => {
            const live = row.sessionIds.filter((id) => !state.archived.includes(id))
            const archivedCount = row.sessionIds.length - live.length
            return (
              <div className="panel-item" key={row.workspaceId}>
                <div className="panel-row strong">
                  <h3 className="panel-name h3">{row.title ?? row.path}</h3>
                  <span className="panel-meta">
                    {live.length} open{archivedCount > 0 ? ` / ${archivedCount} archived` : ''}
                  </span>
                  <button
                    className={confirmDelete === row.workspaceId ? 'chip danger on' : 'chip danger'}
                    title="Remove this project from the list"
                    onClick={() => setConfirmDelete(confirmDelete === row.workspaceId ? undefined : row.workspaceId)}
                  >
                    Remove
                  </button>
                </div>
                <div className="panel-row">
                  <span className="panel-path">{row.path}</span>
                </div>
                {confirmDelete === row.workspaceId && (
                  <div className="panel-card inset">
                    <span className="panel-desc">
                      Remove this project from the list? The folder and its sessions stay on disk.
                    </span>
                    <div className="panel-links">
                      <button
                        className="chip danger"
                        disabled={state.busy === 'workspace'}
                        onClick={() => {
                          setConfirmDelete(undefined)
                          void workbench.deleteWorkspace(row.workspaceId)
                        }}
                      >
                        Remove project
                      </button>
                      <button className="chip" onClick={() => setConfirmDelete(undefined)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
                <div className="panel-links">
                  {live.length === 0 && (
                    <span className="panel-meta">
                      {archivedCount > 0 ? 'no open session; find them in Sessions' : 'no session yet'}
                    </span>
                  )}
                  {live.map((id) => {
                    const summary = state.sessions.find((session) => session.sessionId === id)
                    return (
                      <button key={id} className="chip" title={id} onClick={() => void workbench.openSession(id)}>
                        {summary === undefined ? shortId(id) : sessionLabel(summary)}
                      </button>
                    )
                  })}
                  <button
                    className="chip"
                    title="Start a session in this project"
                    onClick={() => void workbench.newSessionInWorkspace(row.workspaceId)}
                  >
                    + New session
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Page>
  )
}

// --------------------------------------------------------------------- skills

export function SkillsPanel({ state }: { state: WorkbenchState }) {
  const rows = state.skills ?? []
  const [filter, setFilter] = useState('')
  const [importing, setImporting] = useState(false)
  const [source, setSource] = useState('')
  const [target, setTarget] = useState<'global' | 'project'>('global')
  const query = filter.trim().toLowerCase()
  const shown =
    query.length === 0
      ? rows
      : rows.filter((row) => `${row.name} ${row.description}`.toLowerCase().includes(query))
  const project = state.cwd
  const projectRoot = project === undefined ? undefined : `${project}\\.agents\\skills`

  // Ask the copy helper for its root once the page opens.
  useEffect(() => {
    void workbench.loadSkillRoots()
  }, [])

  return (
    <Page
      state={state}
      view="skills"
      title="Skills"
      subtitle="A skill is a folder with a SKILL.md file, or one .md file. Import it once and the agent can load it by name."
      endpoint="skills/list"
    >
      <div className="panel-tools">
        <button className={importing ? 'approve on' : 'approve'} onClick={() => setImporting(!importing)}>
          + Import skill
        </button>
        <span className="panel-meta">{rows.length} loaded</span>
      </div>
      {importing && (
        <div className="panel-card">
          <PathField
            id="skill-source"
            label="Skill folder or .md file"
            value={source}
            onChange={setSource}
            placeholder="D:\skills\my-skill  or  D:\skills\my-skill.md"
          />
          <span className="side-label">Where to put it</span>
          <div className="choice">
            <label className={target === 'global' ? 'choice-row on' : 'choice-row'}>
              <input
                type="radio"
                name="skill-target"
                checked={target === 'global'}
                onChange={() => setTarget('global')}
              />
              <span>
                <b>Global</b> â€” every project
                <em>{state.skillRoots?.global ?? 'root not reported'}</em>
              </span>
            </label>
            <label className={target === 'project' ? 'choice-row on' : 'choice-row'}>
              <input
                type="radio"
                name="skill-target"
                checked={target === 'project'}
                onChange={() => setTarget('project')}
              />
              <span>
                <b>This project</b> â€” only the open project
                <em>{projectRoot ?? 'open a session first'}</em>
              </span>
            </label>
          </div>
          <div className="panel-links">
            <button
              className="approve"
              disabled={source.trim().length === 0 || state.busy === 'skill'}
              onClick={() => void workbench.importSkill(source, target)}
            >
              {state.busy === 'skill' ? 'Copyingâ€¦' : 'Import skill'}
            </button>
            <button
              className="chip"
              onClick={() => {
                setImporting(false)
                setSource('')
              }}
            >
              Cancel
            </button>
          </div>
          <p className="side-note">
            The Harness has no skill write call, so the workbench dev server copies the folder onto this machine and
            the Harness finds it in that root. A folder must hold <code>SKILL.md</code>.
          </p>
        </div>
      )}
      <h2 className="panel-section">Loaded skills</h2>
      {rows.length === 0 ? (
        <Empty text="No skill for this session's composition." />
      ) : (
        <>
          <Search value={filter} onChange={setFilter} placeholder="Filter by name or text" count={shown.length} />
          <div className="panel-list">
            {shown.map((row: SkillRow) => {
              const scope = scopeOf(row.path, project)
              return (
                <div className="panel-item" key={row.name}>
                  <div className="panel-row strong">
                    <h3 className="panel-name h3">{row.name}</h3>
                    <span className={scope === 'project' ? 'tag project' : 'tag'}>{scope}</span>
                    <span className="panel-meta">{row.modelInvocable ? 'model + user' : 'user only'}</span>
                  </div>
                  {row.path !== undefined && (
                    <div className="panel-row">
                      <span className="panel-path">{row.path}</span>
                    </div>
                  )}
                  <p className="panel-desc">{row.description.trim()}</p>
                </div>
              )
            })}
            {shown.length === 0 && <p className="side-note">No skill matches this filter.</p>}
          </div>
        </>
      )}
    </Page>
  )
}

// ------------------------------------------------------------------------ MCP

export function McpPanel({ state }: { state: WorkbenchState }) {
  const rows = state.mcpServers ?? []
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [transport, setTransport] = useState<'stdio' | 'streamable-http'>('stdio')
  const [command, setCommand] = useState('')
  const [args, setArgs] = useState('')
  const [url, setUrl] = useState('')
  const [env, setEnv] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string>()
  const busy = state.busy === 'mcp'
  const valid =
    NAME_OK.test(name.trim()) &&
    (transport === 'stdio' ? command.trim().length > 0 : url.trim().length > 0)

  const add = (): void => {
    const entry: Record<string, unknown> = { transport, enabled: true }
    if (transport === 'stdio') {
      entry.command = command.trim()
      entry.args = args.trim().length === 0 ? [] : args.trim().split(/\s+/)
      const vars = parseEnv(env)
      if (Object.keys(vars).length > 0) entry.env = vars
    } else {
      entry.url = url.trim()
    }
    void workbench.saveMcpServer(name, entry).then((ok) => {
      if (ok === true) {
        setAdding(false)
        setName('')
        setCommand('')
        setArgs('')
        setUrl('')
        setEnv('')
      }
    })
  }

  return (
    <Page
      state={state}
      view="mcp"
      title="MCP servers"
      subtitle="Tool servers the Host starts for this profile. Each one is saved in the mcp-manager settings entry."
      endpoint="settings/describe Â· mcp-manager"
    >
      <div className="panel-tools">
        <button className={adding ? 'approve on' : 'approve'} onClick={() => setAdding(!adding)}>
          + Add MCP server
        </button>
        <span className="panel-meta">{rows.length} configured</span>
      </div>
      {adding && (
        <div className="panel-card">
          <label className="side-label" htmlFor="mcp-name">
            Name
          </label>
          <input
            id="mcp-name"
            className="panel-input"
            autoFocus
            value={name}
            spellCheck={false}
            placeholder="github"
            onChange={(event) => setName(event.target.value)}
          />
          {name.length > 0 && !NAME_OK.test(name.trim()) && (
            <p className="side-note bad">Use 1 to 32 letters, digits, _ or -.</p>
          )}
          <label className="side-label" htmlFor="mcp-transport">
            Transport
          </label>
          <select
            id="mcp-transport"
            className="panel-input"
            value={transport}
            onChange={(event) => setTransport(event.target.value === 'streamable-http' ? 'streamable-http' : 'stdio')}
          >
            <option value="stdio">stdio â€” a local command</option>
            <option value="streamable-http">streamable-http â€” a URL</option>
          </select>
          {transport === 'stdio' ? (
            <>
              <label className="side-label" htmlFor="mcp-command">
                Command
              </label>
              <input
                id="mcp-command"
                className="panel-input"
                value={command}
                spellCheck={false}
                placeholder="npx"
                onChange={(event) => setCommand(event.target.value)}
              />
              <label className="side-label" htmlFor="mcp-args">
                Arguments
              </label>
              <input
                id="mcp-args"
                className="panel-input"
                value={args}
                spellCheck={false}
                placeholder="-y @modelcontextprotocol/server-github"
                onChange={(event) => setArgs(event.target.value)}
              />
            </>
          ) : (
            <>
              <label className="side-label" htmlFor="mcp-url">
                URL
              </label>
              <input
                id="mcp-url"
                className="panel-input"
                value={url}
                spellCheck={false}
                placeholder="https://mcp.example.com/mcp"
                onChange={(event) => setUrl(event.target.value)}
              />
            </>
          )}
          <label className="side-label" htmlFor="mcp-env">
            Environment (one KEY=VALUE per line)
          </label>
          <textarea
            id="mcp-env"
            className="panel-area"
            value={env}
            spellCheck={false}
            rows={3}
            placeholder="GITHUB_TOKEN=${credential:GITHUB_TOKEN}"
            onChange={(event) => setEnv(event.target.value)}
          />
          <div className="panel-links">
            <button className="approve" disabled={!valid || busy} onClick={add}>
              {busy ? 'Savingâ€¦' : 'Add server'}
            </button>
            <button className="chip" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
          <p className="side-note">
            Saved with a settings write at <code>mcp-manager.servers.{name.trim() || '<name>'}</code>. A value like{' '}
            <code>{'${credential:REF}'}</code> reads the key from the credential store, so no secret is typed here.
          </p>
        </div>
      )}
      <h2 className="panel-section">Configured servers</h2>
      {rows.length === 0 ? (
        <Empty text="No MCP server is configured in this profile." />
      ) : (
        <div className="panel-list">
          {rows.map(({ name: serverName, server }) => (
            <div className="panel-item" key={serverName}>
              <div className="panel-row strong">
                <h3 className="panel-name h3">{serverName}</h3>
                <span className={server.enabled === false ? 'panel-meta bad' : 'panel-meta ok'}>
                  {server.enabled === false ? 'off' : 'on'}
                </span>
                <span className="panel-meta">{server.transport ?? 'stdio'}</span>
                <button
                  className="chip"
                  title="Restart this server"
                  disabled={busy}
                  onClick={() => void workbench.restartMcp(serverName)}
                >
                  Restart
                </button>
                <button
                  className={confirmDelete === serverName ? 'chip danger on' : 'chip danger'}
                  title="Delete this entry"
                  onClick={() => setConfirmDelete(confirmDelete === serverName ? undefined : serverName)}
                >
                  Remove
                </button>
              </div>
              <div className="panel-row">
                <span className="panel-path">
                  {server.url !== undefined && server.url.length > 0
                    ? server.url
                    : [server.command, ...(server.args ?? [])].filter(Boolean).join(' ')}
                </span>
              </div>
              {server.env !== undefined && Object.keys(server.env).length > 0 && (
                <div className="panel-row">
                  <span className="panel-path">
                    env {Object.keys(server.env).join(', ')}
                  </span>
                </div>
              )}
              {confirmDelete === serverName && (
                <div className="panel-card inset">
                  <span className="panel-desc">
                    Delete the saved entry for {serverName}? The Host stops that server after the write.
                  </span>
                  <div className="panel-links">
                    <button
                      className="chip danger"
                      disabled={busy}
                      onClick={() => {
                        setConfirmDelete(undefined)
                        void workbench.removeMcpServer(serverName)
                      }}
                    >
                      Delete entry
                    </button>
                    <button className="chip" onClick={() => setConfirmDelete(undefined)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Page>
  )
}

// -------------------------------------------------------------------- plugins

export function PluginsPanel({ state }: { state: WorkbenchState }) {
  const rows = state.bundles ?? []
  const [filter, setFilter] = useState('')
  const [adding, setAdding] = useState(false)
  const [spec, setSpec] = useState('')
  const query = filter.trim().toLowerCase()
  const shown =
    query.length === 0
      ? rows
      : rows.filter((row) => `${row.name} ${row.availability ?? ''}`.toLowerCase().includes(query))
  const on = rows.filter((row) => row.enabled !== false).length
  const preview = state.pluginPreview
  return (
    <Page
      state={state}
      view="plugins"
      title="Plugins"
      subtitle="Optional feature bundles of this profile. A bundle adds tools, pages or commands."
      endpoint="pluginManager/listBundles"
    >
      <div className="panel-tools">
        <button className={adding ? 'approve on' : 'approve'} onClick={() => setAdding(!adding)}>
          + Add plugin
        </button>
        <span className="panel-meta">
          {on} on / {rows.length - on} off
        </span>
      </div>
      {adding && (
        <div className="panel-card">
          <label className="side-label" htmlFor="plugin-spec">
            Package spec
          </label>
          <input
            id="plugin-spec"
            className="panel-input"
            autoFocus
            value={spec}
            spellCheck={false}
            placeholder="package name, git URL, folder or tarball"
            onChange={(event) => setSpec(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && spec.trim().length > 0) void workbench.inspectPlugin(spec)
              if (event.key === 'Escape') setAdding(false)
            }}
          />
          <div className="panel-links">
            <button
              className="approve"
              disabled={spec.trim().length === 0 || state.busy !== undefined}
              onClick={() => void workbench.inspectPlugin(spec)}
            >
              {state.busy === 'plugin-inspect' ? 'Checkingâ€¦' : 'Check'}
            </button>
            <button
              className="chip"
              onClick={() => {
                setAdding(false)
                setSpec('')
              }}
            >
              Cancel
            </button>
          </div>
          {preview !== undefined && (
            <div className="panel-card inset">
              <div className="panel-row strong">
                <span className="panel-name">{preview.value.name ?? preview.spec}</span>
                <span className={preview.value.status === 'accepted' ? 'panel-meta ok' : 'panel-meta bad'}>
                  {preview.value.status}
                </span>
              </div>
              <div className="panel-row">
                <span className="panel-path">
                  {[preview.value.kind, preview.value.version, preview.value.registry].filter(Boolean).join(' Â· ')}
                </span>
              </div>
              {preview.value.description !== undefined && <p className="panel-desc">{preview.value.description}</p>}
              {preview.value.status === 'accepted' ? (
                <div className="panel-links">
                  <button
                    className="approve"
                    disabled={state.busy !== undefined}
                    onClick={() => {
                      const target = preview.spec
                      setAdding(false)
                      setSpec('')
                      void workbench.installPlugin(target)
                    }}
                  >
                    {state.busy === 'plugin-install' ? 'Installingâ€¦' : 'Install'}
                  </button>
                  <span className="panel-meta">installs with pnpm into this profile</span>
                </div>
              ) : (
                <p className="side-note bad">
                  {preview.value.message ?? preview.value.reason ?? 'The Host refused this spec.'}
                </p>
              )}
            </div>
          )}
        </div>
      )}
      <h2 className="panel-section">Bundles</h2>
      {rows.length === 0 ? (
        <Empty text="No plugin bundle reported." />
      ) : (
        <>
          <Search value={filter} onChange={setFilter} placeholder="Filter plugins" count={shown.length} />
          <div className="panel-list">
            {shown.map((row) => (
              <div className="panel-item" key={row.name}>
                <div className="panel-row strong">
                  <h3 className="panel-name h3">{row.name}</h3>
                  <span className={row.enabled === false ? 'panel-meta' : 'panel-meta ok'}>
                    {row.enabled === false ? 'off' : 'on'}
                    {row.version === undefined ? '' : ` / v${row.version}`}
                  </span>
                  <button
                    className="chip"
                    title={row.enabled === false ? 'Enable this bundle' : 'Disable this bundle'}
                    onClick={() => void workbench.setBundleEnabled(row.name, row.enabled === false)}
                  >
                    {row.enabled === false ? 'Enable' : 'Disable'}
                  </button>
                </div>
                <div className="panel-row">
                  <span className="panel-meta">
                    {row.official === true ? 'official' : 'third party'}
                    {row.installed === true ? ' / installed' : ''}
                  </span>
                </div>
              </div>
            ))}
            {shown.length === 0 && <p className="side-note">No plugin matches this filter.</p>}
          </div>
        </>
      )}
    </Page>
  )
}

// ------------------------------------------------------------------- models

function ModelsPanel({ state }: { state: WorkbenchState }) {
  return (
    <Page
      state={state}
      view="models"
      title="Models"
      subtitle="All public models. Each card names the provider that will run it and its price. Free means no charge on a provider you connected. Click any unconnected provider to add a key."
      endpoint="/local/models + llm/listConfigurableProviders"
    >
      <ModelsView state={state} />
    </Page>
  )
}

export function Panels({ state }: { state: WorkbenchState }) {
  if (state.view === 'models') return <ModelsPanel state={state} />
  if (state.view === 'workspace') return <WorkspacePanel state={state} />
  if (state.view === 'skills') return <SkillsPanel state={state} />
  if (state.view === 'mcp') return <McpPanel state={state} />
  if (state.view === 'plugins') return <PluginsPanel state={state} />
  if (state.view === 'settings') return <SettingsPanel state={state} />
  return null
}
