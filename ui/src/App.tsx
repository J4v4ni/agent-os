// Agent OS Workbench — the shell wired to the dsh gateway.
// Layout and surfaces follow ui/DESIGN.md (V3 terminal blueprint, D-014).
// Every row, message and approval here comes from the Host; there is no
// placeholder content. Tabs that are not wired yet say so.

import { Suspense, lazy, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { workbench } from './workbench'
import { modelLabel, toolArgsForCall } from './workbench'
import type { Approval, ImageAttachment, Item, SubagentPaneState, UserQuestion, View, WorkbenchState } from './workbench'
import type { SessionSummary, WorkspaceRow } from './api/types'
import { Panels } from './panels'
import { Inspector } from './inspector'
import { Palette } from './palette'
import { TerminalDock } from './terminal'

// Monaco is large, so it loads only when the file view first opens.
const FileExplorer = lazy(() => import('./editor').then((module) => ({ default: module.FileExplorer })))
const FileView = lazy(() => import('./editor').then((module) => ({ default: module.FileView })))

const svgProps = {
  viewBox: '0 0 24 24',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

const useWorkbench = (): WorkbenchState => useSyncExternalStore(workbench.subscribe, workbench.getState)

/** Session ids start with "session-"; that part names nothing, so drop it. */
function shortId(id: string): string {
  return id.replace(/^session-/, '').slice(0, 8)
}

/**
 * A row's title. The shipped sidebar shows "Untitled" for a session with no
 * stored title, rather than its folder name; the folder shows on the row tip.
 */
function sessionLabel(row: SessionSummary): string {
  const values = row.projections?.values
  const title =
    typeof values === 'object' && values !== null ? (values as Record<string, unknown>).title : undefined
  return typeof title === 'string' && title.trim().length > 0 ? title.trim() : 'Untitled'
}

/**
 * Rows for the sessions column. Archived sessions stay out, as in the shipped
 * UI, but the open session always gets a row: a session cannot be invisible
 * while its transcript fills the work area.
 */
function listRows(state: WorkbenchState): SessionSummary[] {
  const rows = state.sessions.filter((row) => !state.archived.includes(row.sessionId))
  if (state.activeId === undefined) return rows
  if (rows.some((row) => row.sessionId === state.activeId)) return rows
  const active = state.sessions.find((row) => row.sessionId === state.activeId)
  return active === undefined ? rows : [active, ...rows]
}

function shortTime(at: number): string {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return ''
  const minutes = Math.round((Date.now() - at) / 60000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`
  return date.toLocaleDateString()
}

// --------------------------------------------------------------------- states

const SPLASH_STEPS = [
  { code: '01', label: 'CORE SYSTEMS', state: 'ONLINE' },
  { code: '02', label: 'HARNESS LINK', state: 'SYNCING' },
  { code: '03', label: 'SESSION CHANNEL', state: 'ARMED' },
]

function Splash({ text = 'Connecting to the harness…' }: { text?: string }) {
  return (
    <div className="gate splash" role="status" aria-live="polite" aria-busy="true">
      <div className="splash-grid" aria-hidden="true" />
      <div className="splash-frame">
        <span className="splash-corner tl" aria-hidden="true" />
        <span className="splash-corner tr" aria-hidden="true" />
        <span className="splash-corner bl" aria-hidden="true" />
        <span className="splash-corner br" aria-hidden="true" />

        <div className="splash-logo" aria-hidden="true">
          <svg viewBox="0 0 140 140" fill="none">
            <g className="sp-ring outer">
              <circle cx="70" cy="70" r="62" strokeDasharray="4 9" />
              <circle cx="70" cy="70" r="54" strokeDasharray="120 40" />
            </g>
            <g className="sp-ring inner">
              <circle cx="70" cy="70" r="44" strokeDasharray="26 14" />
            </g>
            <g className="sp-ticks">
              <path d="M70 2v10M70 128v10M2 70h10M128 70h10" />
              <path d="M22 22l7 7M118 22l-7 7M22 118l7-7M118 118l-7-7" />
            </g>
            <g className="sp-brand">
              <rect x="47" y="50" width="46" height="42" rx="4" strokeWidth="2" />
              <circle cx="58" cy="60" r="2.6" fill="currentColor" stroke="none" />
              <circle cx="70" cy="60" r="2.6" fill="currentColor" stroke="none" />
              <circle cx="82" cy="60" r="2.6" fill="currentColor" stroke="none" />
              <path d="M58 72h24M58 80h16M58 88h8" strokeWidth="1.8" />
              <path d="M65 93l5-5 5 5" strokeWidth="1.6" />
            </g>
            <line className="sp-sweep" x1="70" y1="70" x2="70" y2="8" />
            <line className="sp-scan" x1="44" y1="0" x2="96" y2="0" />
          </svg>
        </div>

        <div className="splash-title">
          <span>AGENT</span> <b>OS</b>
          <span className="splash-ver">TACTICAL WORKBENCH</span>
        </div>
        <p className="splash-status">
          {text}
          <span className="splash-cursor" aria-hidden="true" />
        </p>
        <div className="splash-bar" aria-hidden="true">
          <i />
        </div>
        <ul className="splash-log" aria-hidden="true">
          {SPLASH_STEPS.map((step, index) => (
            <li key={step.code} style={{ animationDelay: `${0.45 + index * 0.3}s` }}>
              <span className="sp-code">{step.code}</span>
              <span className="sp-label">{step.label}</span>
              <span className="sp-state">{step.state}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/** Shown only when the automatic sign-in fails, never on a normal launch. */
function NotConnected({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="gate">
      <div className="gate-card">
        <svg className="brand big" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="2" y="3" width="20" height="18" rx="2"/>
          <circle cx="6" cy="7" r="1.5" fill="currentColor"/>
          <circle cx="12" cy="7" r="1.5" fill="currentColor"/>
          <circle cx="18" cy="7" r="1.5" fill="currentColor"/>
          <path d="M6 12h12M6 16h8M6 20h4"/>
          <path d="M10 21.5l2-2 2 2" strokeWidth="1.2"/>
        </svg>
        <h1 className="gate-title">Not connected</h1>
        <p className="gate-text">{message}</p>
        <p className="gate-text">
          Start the workbench with <code>scripts\start-ui.ps1</code>. It hands this page the backend's launch
          token, so nothing has to be typed.
        </p>
        <div className="gate-actions">
          <button className="approve" onClick={onRetry}>
            Try again
          </button>
        </div>
      </div>
    </div>
  )
}

// ----------------------------------------------------------------------- rail

const RAIL: { view: View; label: string; icon: string[] }[] = [
  { view: 'sessions', label: 'Chat', icon: ['M21 12a8 8 0 0 1-8 8H4l1.7-3.4A8 8 0 1 1 21 12z'] },
  {
    view: 'models',
    label: 'Models',
    icon: ['M12 2L2 7l10 5 10-5-10-5z', 'M2 17l10 5 10-5', 'M2 12l10 5 10-5'],
  },
  {
    view: 'workspace',
    label: 'Projects',
    icon: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
  },
  {
    view: 'skills',
    label: 'Skills',
    icon: ['M12 3l1.9 4.6L18.5 9l-3.4 3.3.8 4.7L12 14.8 8.1 17l.8-4.7L5.5 9l4.6-1.4z'],
  },
  { view: 'mcp', label: 'MCP servers', icon: ['M9 3v6M15 3v6M6 9h12v4a6 6 0 0 1-12 0zM12 19v3'] },
  { view: 'plugins', label: 'Plugins', icon: ['M4 4h7v7H4zM13 13h7v7h-7zM13 4h7v7h-7zM4 13h7v7H4z'] },
]

function Rail({ view, onSelect }: { view: View; onSelect: (view: View) => void }) {
  return (
    <nav className="rail" aria-label="Primary">
      <svg className="brand" viewBox="0 0 24 24" fill="none" stroke="var(--ok)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="2" y="3" width="20" height="18" rx="2"/>
        <circle cx="6" cy="7" r="1.5" fill="var(--ok)"/>
        <circle cx="12" cy="7" r="1.5" fill="var(--ok)"/>
        <circle cx="18" cy="7" r="1.5" fill="var(--ok)"/>
        <path d="M6 12h12M6 16h8M6 20h4"/>
        <path d="M10 21.5l2-2 2 2" strokeWidth="1.2"/>
      </svg>
      {RAIL.map((item) => (
        <button
          key={item.view}
          className={view === item.view ? 'on' : ''}
          title={item.label}
          aria-label={item.label}
          aria-pressed={view === item.view}
          onClick={() => onSelect(item.view)}
        >
          <svg {...svgProps}>
            {item.icon.map((path) => (
              <path key={path} d={path} />
            ))}
          </svg>
        </button>
      ))}
      <div className="sp" />
      <button
        className={view === 'settings' ? 'on' : ''}
        title="Settings"
        aria-label="Settings"
        aria-pressed={view === 'settings'}
        onClick={() => onSelect('settings')}
      >
        <svg {...svgProps}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3.9a7 7 0 0 0-2-1.2L14.2 3h-4l-.4 2.6a7 7 0 0 0-2 1.2l-2.3-.9-2 3.4 2 1.5A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-.9a7 7 0 0 0 2 1.2l.4 2.6h4l.4-2.6a7 7 0 0 0 2-1.2l2.3.9 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z" />
        </svg>
      </button>
    </nav>
  )
}

// -------------------------------------------------------------------- sidebar

const SIDE_VIEW_KEY = 'agent-os.sidebar.view'

function folderName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : path
}

function workspaceName(row: { path: string; title?: string }): string {
  return row.title !== undefined && row.title.trim().length > 0 ? row.title.trim() : folderName(row.path)
}

/**
 * The sessions column, built like the shipped sidebar (ui-workspace): a search
 * action, a view action, an add-workspace action, New Session, then Workspaces
 * with their sessions and a per-row action menu.
 */
function Sessions({ state, onCommands }: { state: WorkbenchState; onCommands: () => void }) {
  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [viewOpts, setViewOpts] = useState(false)
  const [mode, setMode] = useState<'grouped' | 'flat'>(
    window.localStorage.getItem(SIDE_VIEW_KEY) === 'flat' ? 'flat' : 'grouped',
  )
  const [selected, setSelected] = useState<string>()
  const [menu, setMenu] = useState<string>()
  const [renameKey, setRenameKey] = useState<string>()
  const [draft, setDraft] = useState('')
  const [adding, setAdding] = useState(false)
  const [newProjMenu, setNewProjMenu] = useState(false)
  const [newProjName, setNewProjName] = useState('')
  const [newProjRoot, setNewProjRoot] = useState(state.projectsRoot)
  const [showArchived, setShowArchived] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string>()
  const [watermark, setWatermark] = useState<Record<string, number>>({})

  const rows = listRows(state)
  const byId = new Map(state.sessions.map((row) => [row.sessionId, row]))
  const pinned = new Set(state.pinned)
  const archived = new Set(state.archived)
  const workspaces = state.workspaces ?? []
  const query = search.trim().toLowerCase()

  const order = (list: SessionSummary[]): SessionSummary[] =>
    [...list].sort((a, b) => {
      const pinA = pinned.has(a.sessionId) ? 0 : 1
      const pinB = pinned.has(b.sessionId) ? 0 : 1
      if (pinA !== pinB) return pinA - pinB
      return b.updatedAt - a.updatedAt
    })

  const workspaceOf = (sessionId: string | undefined): WorkspaceRow | undefined =>
    sessionId === undefined ? undefined : workspaces.find((row) => row.sessionIds.includes(sessionId))

  const openNewProjectModal = (): void => {
    setNewProjMenu(false)
    setNewProjName('')
    setNewProjRoot(state.projectsRoot)
    setAdding(true)
  }

  const matches = (row: SessionSummary): boolean => {
    if (query.length === 0) return true
    const ws = workspaceOf(row.sessionId)
    return `${sessionLabel(row)} ${row.cwd ?? ''} ${ws?.path ?? ''} ${row.sessionId}`.toLowerCase().includes(query)
  }

  const chooseMode = (next: 'grouped' | 'flat'): void => {
    setMode(next)
    window.localStorage.setItem(SIDE_VIEW_KEY, next)
    setViewOpts(false)
  }

  const startRename = (key: string, title: string): void => {
    setDraft(title)
    setRenameKey(key)
  }

  const saveRename = (): void => {
    const next = draft.trim()
    const key = renameKey
    setRenameKey(undefined)
    if (key === undefined || next.length === 0) return
    if (key.startsWith('w:')) void workbench.renameWorkspace(key.slice(2), next)
    else void workbench.rename(next, key.slice(2))
  }

  const menuFor = (key: string, body: ReactNode): ReactNode =>
    menu === key ? (
      <div
        className="rowmenu"
        onMouseLeave={() => {
          if (renameKey !== key) setMenu(undefined)
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setMenu(undefined)
        }}
      >
        {renameKey === key ? (
          <div className="rowmenu-form">
            <input
              className="side-input"
              autoFocus
              value={draft}
              placeholder="Title"
              spellCheck={false}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') saveRename()
                if (event.key === 'Escape') {
                  setRenameKey(undefined)
                  setMenu(undefined)
                }
              }}
            />
            <div className="rename-acts">
              <button className="chip" onClick={saveRename}>
                save
              </button>
              <button
                className="chip"
                onClick={() => {
                  setRenameKey(undefined)
                  setMenu(undefined)
                }}
              >
                cancel
              </button>
            </div>
          </div>
        ) : (
          body
        )}
      </div>
    ) : null

  const sessionRow = (row: SessionSummary, nested: boolean): ReactNode => {
    const id = row.sessionId
    const key = `s:${id}`
    const isArchived = archived.has(id)
    return (
      <div
        key={id}
        className={`session${id === state.activeId ? ' on' : ''}${isArchived ? ' off' : ''}${nested ? ' nested' : ''}`}
      >
        <button className="session-open" onClick={() => void workbench.openSession(id)} title={row.cwd ?? id}>
          <span className={`dot${row.running ? ' warn' : row.agentAvailable ? ' ok' : ''}`} />
          <span className="session-name">{sessionLabel(row)}</span>
          {pinned.has(id) && (
            <span className="pin" title="Pinned">
              *
            </span>
          )}
          <span className="session-time">{isArchived ? 'archived' : shortTime(row.updatedAt)}</span>
        </button>
        <button
          className="kebab"
          title="Session actions"
          aria-label="Session actions"
          onClick={() => setMenu(menu === key ? undefined : key)}
        >
          ⋯
        </button>
        {menuFor(
          key,
          <>
            <button onClick={() => startRename(key, sessionLabel(row))}>Rename</button>
            <button
              onClick={() => {
                setMenu(undefined)
                void workbench.fork(id)
              }}
            >
              Fork
            </button>
            <button
              onClick={() => {
                setMenu(undefined)
                void workbench.setPinned(!pinned.has(id), id)
              }}
            >
              {pinned.has(id) ? 'Unpin' : 'Pin'}
            </button>
            {isArchived ? (
              <button
                onClick={() => {
                  setMenu(undefined)
                  void workbench.setArchived(false, id)
                }}
              >
                Restore
              </button>
            ) : (
              <button
                className="danger"
                onClick={() => {
                  setMenu(undefined)
                  void workbench.setArchived(true, id)
                }}
              >
                Archive
              </button>
            )}
          </>,
        )}
      </div>
    )
  }

  const workspaceGroup = (ws: WorkspaceRow): ReactNode => {
    const key = `w:${ws.workspaceId}`
    const ids = ws.sessionIds.filter((id) => !archived.has(id) || id === state.activeId)
    const list = order(
      ids.map((id) => byId.get(id)).filter((row): row is SessionSummary => row !== undefined),
    )
    const activeIndex = list.findIndex((row) => row.sessionId === state.activeId)
    const cap = Math.max(watermark[key] ?? 5, activeIndex + 1)
    return (
      <div className="ws-group" key={ws.workspaceId}>
        <div className={`ws-row${selected === ws.workspaceId ? ' on' : ''}`}>
          <button
            className="ws-pick"
            title={ws.path}
            onClick={() => setSelected(selected === ws.workspaceId ? undefined : ws.workspaceId)}
          >
            <svg {...svgProps} className="ws-icon">
              <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            </svg>
            <span className="ws-name">{workspaceName(ws)}</span>
          </button>
          <span className="ws-count">{list.length}</span>
          <button
            className="kebab"
            title={`New session in ${workspaceName(ws)}`}
            aria-label={`New session in ${workspaceName(ws)}`}
            onClick={() => void workbench.newSessionInWorkspace(ws.workspaceId)}
          >
            +
          </button>
          <button
            className="kebab"
            title="Project actions"
            aria-label="Project actions"
            onClick={() => setMenu(menu === key ? undefined : key)}
          >
            ⋯
          </button>
          {menuFor(
            key,
            <>
              <button onClick={() => startRename(key, workspaceName(ws))}>Rename</button>
              <button
                className="danger"
                onClick={() => {
                  setMenu(undefined)
                  setConfirmDelete(ws.workspaceId)
                }}
              >
                Delete
              </button>
            </>,
          )}
        </div>
        {confirmDelete === ws.workspaceId && (
          <div className="ws-confirm">
            <span>Remove this project? Its folder and sessions stay.</span>
            <div className="rename-acts">
              <button
                className="chip danger"
                onClick={() => {
                  setConfirmDelete(undefined)
                  setMenu(undefined)
                  void workbench.deleteWorkspace(ws.workspaceId)
                }}
              >
                Delete
              </button>
              <button className="chip" onClick={() => setConfirmDelete(undefined)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        <div className="ws-sessions">
          {list.slice(0, cap).map((row) => sessionRow(row, true))}
          {list.length === 0 && selected === ws.workspaceId && (
            <p className="side-note small">No session here yet. Press + New session.</p>
          )}
        </div>
        {list.length > cap && (
          <button className="show-more" onClick={() => setWatermark({ ...watermark, [key]: cap + 5 })}>
            Show more ({list.length - cap})
          </button>
        )}
      </div>
    )
  }

  const grouped = new Set(workspaces.flatMap((ws) => [...ws.sessionIds]))
  const loose = order(rows.filter((row) => !grouped.has(row.sessionId)))
  const results = state.sessions.filter(matches).slice(0, 20)

  return (
    <aside className="side">
      <div className="side-head">
        <span className="side-title">Projects</span>
        <button
          className={searchOpen ? 'iconbtn on' : 'iconbtn'}
          title="Search sessions"
          aria-label="Search sessions"
          onClick={() => {
            setSearchOpen(!searchOpen)
            if (searchOpen) setSearch('')
          }}
        >
          <svg {...svgProps}>
            <circle cx="11" cy="11" r="7" />
            <path d="M16.5 16.5L21 21" />
          </svg>
        </button>
        <button
          className={viewOpts ? 'iconbtn on' : 'iconbtn'}
          title="View options"
          aria-label="View options"
          onClick={() => setViewOpts(!viewOpts)}
        >
          <svg {...svgProps}>
            <path d="M4 7h16M4 12h16M4 17h10" />
          </svg>
        </button>
      </div>

      {searchOpen && (
        <div className="side-new">
          <input
            className="side-input"
            autoFocus
            value={search}
            placeholder="Search title, folder or id"
            spellCheck={false}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      )}

      {viewOpts && (
        <div className="rowmenu inplace">
          <button className={mode === 'grouped' ? 'on' : ''} onClick={() => chooseMode('grouped')}>
            Group by project
          </button>
          <button className={mode === 'flat' ? 'on' : ''} onClick={() => chooseMode('flat')}>
            Flat list
          </button>
        </div>
      )}

      {adding && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="New project">
          <div className="modal-card">
            <h3>New project</h3>
            <label className="side-label" htmlFor="modal-proj-name">
              Project name
            </label>
            <input
              id="modal-proj-name"
              className="panel-search"
              autoFocus
              value={newProjName}
              spellCheck={false}
              placeholder="my-project"
              onChange={(event) => setNewProjName(event.target.value)}
            />
            <label className="side-label" htmlFor="modal-proj-root">
              Location
            </label>
            <div className="field-row">
              <input
                id="modal-proj-root"
                className="panel-input"
                value={newProjRoot}
                spellCheck={false}
                placeholder="D:\path\to\projects"
                onChange={(event) => setNewProjRoot(event.target.value)}
              />
              <button
                className="chip"
                onClick={() => {
                  void workbench.pickFolder().then((path) => {
                    if (path !== null) setNewProjRoot(path)
                  })
                }}
              >
                Browse…
              </button>
            </div>
            <div className="modal-actions">
              <button className="chip" onClick={() => setAdding(false)}>
                Cancel
              </button>
              <button
                className="approve"
                disabled={state.busy === 'workspace' || newProjName.trim().length === 0 || newProjRoot.trim().length === 0}
                onClick={() => {
                  const name = newProjName
                  const root = newProjRoot
                  setAdding(false)
                  void workbench.createProjectFromRoot(name, root)
                }}
              >
                {state.busy === 'workspace' ? 'Creating…' : 'Create project'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="side-new">
        <div className="new-project">
          <div className="split">
            <button
              className="approve"
              disabled={state.busy === 'workspace'}
              title="Create a new project"
              onClick={openNewProjectModal}
            >
              {state.busy === 'workspace' ? 'Creating…' : '+ New project'}
            </button>
            <button
              className="approve caret"
              disabled={state.busy === 'workspace'}
              title="More project options"
              aria-label="More project options"
              aria-haspopup="menu"
              aria-expanded={newProjMenu}
              onClick={() => setNewProjMenu(!newProjMenu)}
            >
              ▾
            </button>
          </div>
          {newProjMenu && (
            <div className="rowmenu" role="menu">
              <button
                role="menuitem"
                onClick={() => {
                  setNewProjMenu(false)
                  void workbench.openExistingProject()
                }}
              >
                Open existing…
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="side-list">
        {state.sessionsError !== undefined && <p className="side-note bad">{state.sessionsError}</p>}
        {query.length > 0 ? (
          results.length === 0 ? (
            <p className="side-note">No session matches this search.</p>
          ) : (
            <div className="ws-group">
              <div className="ws-row">
                <span className="ws-label">{results.length} result(s)</span>
              </div>
              <div className="ws-sessions">{results.map((row) => sessionRow(row, false))}</div>
            </div>
          )
        ) : rows.length === 0 && workspaces.length === 0 ? (
          <p className="side-note">
            No session yet. Press “+ New session”, or add a project folder with the + button.
          </p>
        ) : mode === 'flat' ? (
          <div className="ws-sessions flat">{order(rows).map((row) => sessionRow(row, false))}</div>
        ) : (
          <>
            {workspaces.map(workspaceGroup)}
            {loose.length > 0 && (
              <div className="ws-group">
                <div className="ws-row">
                  <span className="ws-label">Ungrouped</span>
                  <span className="ws-count">{loose.length}</span>
                </div>
                <div className="ws-sessions">{loose.map((row) => sessionRow(row, true))}</div>
              </div>
            )}
            {showArchived && state.archived.length > 0 && (
              <div className="ws-group">
                <div className="ws-row">
                  <span className="ws-label">Archived</span>
                  <span className="ws-count">{state.archived.length}</span>
                </div>
                <div className="ws-sessions">
                  {state.archived
                    .filter((id) => id !== state.activeId)
                    .map((id) => {
                      const row = byId.get(id)
                      return row === undefined ? null : sessionRow(row, true)
                    })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="side-foot">
        {state.archived.length > 0 && (
          <button className="side-note link" onClick={() => setShowArchived(!showArchived)}>
            {showArchived ? 'hide' : 'show'} archived ({state.archived.length})
          </button>
        )}
        <span className="grow" />
        <button className="chip" onClick={onCommands} title="Slash commands">
          commands
        </button>
      </div>
    </aside>
  )
}

// -------------------------------------------------------------------- top bar

function TopBar({ state }: { state: WorkbenchState }) {
  return (
    <header className="top">
      <span className="title">{state.title ?? (state.activeId === undefined ? 'No session' : 'Untitled session')}</span>
      {state.cwd !== undefined && <span className="path">{state.cwd}</span>}
      <span className="grow" />
      {state.running && <span className="state-dot warn">running</span>}
      <button
        className={state.editorOpen ? 'iconbtn on' : 'iconbtn'}
        title="Files"
        aria-label="Files"
        aria-pressed={state.editorOpen}
        onClick={() => workbench.toggleEditor()}
      >
        <svg {...svgProps}>
          <path d="M4 4h6l2 2h8v12H4z" />
        </svg>
      </button>
      <button
        className={state.terminalOpen ? 'iconbtn on' : 'iconbtn'}
        title="Terminal"
        aria-label="Terminal"
        aria-pressed={state.terminalOpen}
        onClick={() => void workbench.toggleTerminal()}
      >
        <svg {...svgProps}>
          <path d="M4 6l6 6-6 6M12 18h8" />
        </svg>
      </button>
      {state.activeId !== undefined && <span className="chip muted">id <b>{shortId(state.activeId)}</b></span>}
      {state.model !== undefined && (
        <span className="chip muted">model <b>{modelLabel(state.model.provider, state.model.model, state)}</b></span>
      )}
      <button
        className={state.inspectorOpen ? 'iconbtn on' : 'iconbtn'}
        title="Toggle session inspector"
        aria-label="Toggle session inspector"
        aria-pressed={state.inspectorOpen}
        onClick={() => workbench.toggleInspector()}
      >
        <svg {...svgProps}>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M15 4v16" />
        </svg>
      </button>
    </header>
  )
}

// --------------------------------------------------------------- conversation

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g

/** Inline spans of one line. Text stays text; no HTML is injected. */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0
    if (index > last) out.push(text.slice(last, index))
    const token = match[0]
    if (token.startsWith('**')) out.push(<strong key={index}>{token.slice(2, -2)}</strong>)
    else if (token.startsWith('`')) out.push(<code key={index}>{token.slice(1, -1)}</code>)
    else out.push(<em key={index}>{token.slice(1, -1)}</em>)
    last = index + token.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

const LIST_LINE = /^\s*([-*]|\d+[.)])\s+/
const HEAD_LINE = /^#{1,6}\s+/

/**
 * Agent text is Markdown. Show its usual shapes — code fence, list, heading,
 * bold and inline code — instead of printing the markers as raw characters.
 */
function Prose({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  const lines = text.split('\n')
  let index = 0
  let key = 0
  while (index < lines.length) {
    const line = lines[index]
    if (line.trimStart().startsWith('```')) {
      const body: string[] = []
      index += 1
      while (index < lines.length && !lines[index].trimStart().startsWith('```')) {
        body.push(lines[index])
        index += 1
      }
      index += 1
      blocks.push(
        <pre className="md-code" key={key++}>
          {body.join('\n')}
        </pre>,
      )
      continue
    }
    if (LIST_LINE.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line)
      const items: string[] = []
      while (index < lines.length && LIST_LINE.test(lines[index])) {
        items.push(lines[index].replace(LIST_LINE, ''))
        index += 1
      }
      const children = items.map((item, position) => <li key={position}>{inline(item)}</li>)
      blocks.push(
        ordered ? (
          <ol className="md-list" key={key++}>
            {children}
          </ol>
        ) : (
          <ul className="md-list" key={key++}>
            {children}
          </ul>
        ),
      )
      continue
    }
    if (HEAD_LINE.test(line)) {
      blocks.push(
        <p className="md-head" key={key++}>
          {inline(line.replace(HEAD_LINE, ''))}
        </p>,
      )
      index += 1
      continue
    }
    const paragraph: string[] = []
    while (
      index < lines.length &&
      lines[index].trim().length > 0 &&
      !LIST_LINE.test(lines[index]) &&
      !HEAD_LINE.test(lines[index]) &&
      !lines[index].trimStart().startsWith('```')
    ) {
      paragraph.push(lines[index])
      index += 1
    }
    blocks.push(
      <p className="prose" key={key++}>
        {inline(paragraph.join('\n'))}
      </p>,
    )
    while (index < lines.length && lines[index].trim().length === 0) index += 1
  }
  return <>{blocks}</>
}

function AssistantItem({
  item,
  state,
  rating,
}: {
  item: Extract<Item, { kind: 'assistant' }>
  state: WorkbenchState
  rating?: 'up' | 'down'
}) {
  return (
    <div className="msg agent">
      <div className="who">
        Agent
        {item.model !== undefined && (
          <span className="muted model-chip">{modelLabel(item.model.provider, item.model.model, state)}</span>
        )}
        <span className="feedback-btns">
          <button
            className={`fb-btn${rating === 'up' ? ' on' : ''}`}
            title="Helpful"
            aria-label="Helpful"
            onClick={() => void workbench.giveFeedback(item.key, 'up')}
          >
            +
          </button>
          <button
            className={`fb-btn${rating === 'down' ? ' on' : ''}`}
            title="Needs work"
            aria-label="Needs work"
            onClick={() => void workbench.giveFeedback(item.key, 'down')}
          >
            -
          </button>
        </span>
      </div>
      {item.text.length > 0 && <Prose text={item.text} />}
      {item.calls.length > 0 && (
        <div className="trace">
          {item.calls.map((call) => (
            <div key={call.callId} className={`line ${call.status === 'running' ? 'run' : 'done'}`}>
              <span className="ic">{call.status === 'running' ? '◕' : call.status === 'error' ? '✕' : '✓'}</span>
              <span className="t" title={call.args}>
                {call.name}
                {call.args.length > 0 && <span className="args"> {argSummary(call.args)}</span>}
              </span>
              <span className={`d${call.status === 'error' ? ' bad' : ''}`}>
                {call.status === 'running' ? 'running…' : call.status === 'error' ? 'failed' : 'done'}
              </span>
            </div>
          ))}
        </div>
      )}
      {item.calls.some((call) => call.result !== undefined) && (
        <details className="results">
          <summary>tool output</summary>
          {item.calls
            .filter((call) => call.result !== undefined)
            .map((call) => (
              <pre key={call.callId}>
                <span className={`tag${call.status === 'error' ? ' bad' : ''}`}>{call.name}</span>
                {call.result}
              </pre>
            ))}
        </details>
      )}
    </div>
  )
}

function QuestionCard({ question }: { question: UserQuestion }) {
  const [draft, setDraft] = useState('')
  const done = question.answered !== undefined
  return (
    <div className="approval">
      <div className="approval-head">
        <strong>Agent question</strong>
        <p>{question.prompt}</p>
      </div>
      {done ? (
        <div className="approval-acts">
          <span className="result ok">Answered: {question.answered}</span>
        </div>
      ) : (
        <div className="approval-acts">
          {question.options?.map((opt) => (
            <button key={opt} className="chip" onClick={() => void workbench.answerQuestion(question.id, opt)}>
              {opt}
            </button>
          ))}
          <input
            className="side-input"
            placeholder="Type an answer…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && draft.trim().length > 0) {
                void workbench.answerQuestion(question.id, draft.trim())
              }
            }}
          />
          <button
            className="approve"
            disabled={draft.trim().length === 0}
            onClick={() => void workbench.answerQuestion(question.id, draft.trim())}
          >
            Send answer
          </button>
        </div>
      )}
    </div>
  )
}

function ApprovalCard({ approval, args }: { approval: Approval; args?: string }) {
  const done = approval.answered !== undefined
  return (
    <div className="approval">
      <div className="head">
        <div className="q">
          Allow <code>{approval.toolName}</code>?
        </div>
        <div className="reason">
          {approval.displayReason ?? approval.reason ?? 'The Host is waiting for a decision. Nothing runs until you answer.'}
          {approval.callId !== undefined && <> · <code>{approval.callId}</code></>}
        </div>
      </div>
      {args !== undefined && args.length > 0 && (
        <pre className="approval-args">
          <span className="tag">{approval.toolName}</span>
          {args}
        </pre>
      )}
      {approval.error !== undefined && <p className="approval-error">{approval.error}</p>}
      <div className="acts">
        {done ? (
          <span className={`result ${approval.answered === 'allowed-once' ? 'ok' : 'bad'}`}>
            {approval.answered === 'allowed-once' ? 'Approved once' : 'Denied'}
          </span>
        ) : (
          <>
            <button
              className="chip deny"
              onClick={() => void workbench.answerApproval(approval.eventId, 'rejected')}
              title="Deny this call only"
            >
              Deny
            </button>
            <button className="chip approve" onClick={() => void workbench.answerApproval(approval.eventId, 'allowed-once')}>
              Approve once
            </button>
            <button
              className="chip"
              onClick={() => {
                void workbench.allowToolForSession(approval.toolName)
                void workbench.answerApproval(approval.eventId, 'allowed-once')
              }}
              title="Allow this tool for the rest of the session; the call is also approved now"
            >
              Always allow
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function Conversation({ state }: { state: WorkbenchState }) {
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [state.items, state.live, state.approvals.length])

  if (state.activeId === undefined) {
    return (
      <main className="conv">
        <div className="empty">
          <p className="empty-title">No session open</p>
          <p className="empty-text">Pick a session on the left, or start a new one.</p>
          <ul className="empty-list">
            <li>1 · add a project folder with the + button</li>
            <li>2 · press New session</li>
            <li>3 · type a task below</li>
          </ul>
        </div>
      </main>
    )
  }

  return (
    <main className="conv">
      {state.items.length === 0 && state.live === null && (
        <div className="empty">
          <p className="empty-title">This session is empty</p>
          <p className="empty-text">Send a task below. The agent works in the project folder shown above.</p>
        </div>
      )}

      {state.hasOlder && (
        <button className="older" disabled={state.loadingOlder} onClick={() => void workbench.loadOlder()}>
          {state.loadingOlder ? 'Loading older messages...' : 'Load older messages'}
        </button>
      )}

      {state.items.map((item) => {
        if (item.kind === 'user') {
          return (
            <div className="msg user" key={item.key}>
              <div className="who">You</div>
              <div className="bubble">{item.text}</div>
            </div>
          )
        }
        if (item.kind === 'notice') {
          return (
            <p className={`msg notice ${item.level}`} key={item.key}>
              {item.text}
            </p>
          )
        }
        return <AssistantItem key={item.key} item={item} state={state} rating={state.feedback[item.key]} />
      })}

      {state.live !== null && (
        <div className="msg agent live">
          <div className="who">Agent</div>
          <p className="prose">
            {state.live}
            <span className="cursor" />
          </p>
        </div>
      )}

      {state.autoAllow.length > 0 && (
        <div className="auto-allow">
          <span className="side-note">Approved for the rest of this session:</span>
          {state.autoAllow.map((tool) => (
            <button
              key={tool}
              className="chip deny"
              title={`Ask again before ${tool} runs`}
              onClick={() => workbench.disallowTool(tool)}
            >
              {tool} · ask again
            </button>
          ))}
        </div>
      )}

      {state.approvals.map((approval) => (
        <ApprovalCard
          key={approval.eventId}
          approval={approval}
          args={toolArgsForCall(state.items, approval.callId)}
        />
      ))}

      {state.routeFix !== undefined && (
        <div className="route-fix">
          <p className="route-fix-msg">{state.routeFix.message}</p>
          <div className="route-fix-text">{state.routeFix.text}</div>
          <div className="route-fix-acts">
            <button className="chip" onClick={() => void workbench.setView('settings')}>
              Fix model in Settings
            </button>
            <button className="approve" onClick={() => void workbench.applyRouteFix()}>
              Resend message
            </button>
            <button className="chip deny" onClick={() => workbench.dismissRouteFix()}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {state.questions.map((question) => (
        <QuestionCard key={question.id} question={question} />
      ))}

      <div ref={end} />
    </main>
  )
}

// ------------------------------------------------------------------- composer

const HISTORY_KEY = 'agent-os.promptHistory'
const HISTORY_MAX = 100

function loadPromptHistory(): string[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(HISTORY_KEY) ?? '[]') as unknown
    return Array.isArray(parsed) ? parsed.filter((row): row is string => typeof row === 'string') : []
  } catch {
    return []
  }
}

function savePromptHistory(rows: string[]): void {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(rows.slice(-HISTORY_MAX)))
  } catch {
    // Storage is full or blocked; recall still works for this page's session.
  }
}

function readImageFile(file: File): Promise<ImageAttachment | undefined> {
  if (!file.type.startsWith('image/')) return Promise.resolve(undefined)
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const comma = result.indexOf(',')
      if (comma === -1) {
        resolve(undefined)
        return
      }
      resolve({ data: result.slice(comma + 1), mimeType: file.type, name: file.name || 'image' })
    }
    reader.onerror = () => resolve(undefined)
    reader.readAsDataURL(file)
  })
}

function Composer({ state }: { state: WorkbenchState }) {
  const [text, setText] = useState('')
  const [images, setImages] = useState<ImageAttachment[]>([])
  // -1 means the draft is being edited; n means row n of the sent history.
  const [history, setHistory] = useState<string[]>(loadPromptHistory)
  const [index, setIndex] = useState(-1)
  const stash = useRef('')
  const moveCaret = useRef(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const ready = state.activeId !== undefined

  // Grow with the text, up to eight lines, so a multi-line message stays visible.
  useEffect(() => {
    const element = area.current
    if (element === null) return
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`
  }, [text])

  // Put the caret at the end after a recalled message replaces the draft.
  useEffect(() => {
    const element = area.current
    if (element === null || !moveCaret.current) return
    moveCaret.current = false
    element.setSelectionRange(element.value.length, element.value.length)
  }, [text])

  const recall = (next: number): void => {
    setIndex(next)
    setText(next === -1 ? stash.current : (history[next] ?? ''))
    moveCaret.current = true
  }

  const attachFiles = async (files: FileList | File[] | null | undefined): Promise<void> => {
    if (!files || files.length === 0) return
    const loaded = (await Promise.all([...files].map(readImageFile))).filter(
      (item): item is ImageAttachment => item !== undefined,
    )
    if (loaded.length > 0) setImages((prev) => [...prev, ...loaded])
  }

  const submit = (): void => {
    const body = text.trim()
    if (!ready || (body.length === 0 && images.length === 0)) return
    void workbench.send(text, images)
    setText('')
    setImages([])
    setIndex(-1)
    stash.current = ''
    if (body.length > 0) {
      const rows = [...history, body]
      setHistory(rows)
      savePromptHistory(rows)
    }
  }

  return (
    <div className="comp">
      <div className="box">
        {images.length > 0 && (
          <div className="chips" style={{ padding: '6px 10px 0', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {images.map((img, i) => (
              <span key={`${img.name ?? 'img'}-${i}`} className="chip">
                {img.name ?? 'image'}
                <button
                  type="button"
                  className="iconbtn"
                  title="Remove attachment"
                  aria-label="Remove attachment"
                  onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={area}
          rows={1}
          value={text}
          placeholder={ready ? 'Message the agent…' : 'Start a session first'}
          disabled={!ready}
          onPaste={(event) => {
            const items = event.clipboardData?.files
            if (items && items.length > 0) void attachFiles(items)
          }}
          onChange={(event) => {
            setIndex(-1)
            setText(event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              submit()
              return
            }
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
            // A one-line draft always recalls; a multi-line one only at its very start.
            const singleLine = !text.includes('\n')
            // Up walks back through sent messages.
            if (event.key === 'ArrowUp') {
              if (history.length === 0) return
              if (!singleLine && (event.currentTarget.selectionStart !== 0 || event.currentTarget.selectionEnd !== 0)) return
              event.preventDefault()
              if (index === -1) stash.current = text
              recall(index === -1 ? history.length - 1 : Math.max(0, index - 1))
              return
            }
            // Down at the end walks forward again, and past the newest back to the draft.
            if (event.key === 'ArrowDown' && index !== -1) {
              if (
                !singleLine &&
                (event.currentTarget.selectionStart !== text.length ||
                  event.currentTarget.selectionEnd !== text.length)
              )
                return
              event.preventDefault()
              recall(index + 1 >= history.length ? -1 : index + 1)
            }
          }}
        />
        <div className="under">
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              void attachFiles(event.target.files)
              event.target.value = ''
            }}
          />
          <button
            type="button"
            className="chip"
            disabled={!ready}
            title="Attach image"
            onClick={() => fileInput.current?.click()}
          >
            + Image
          </button>
          <select
            className="chip select"
            aria-label="Agent mode"
            value={state.agentMode}
            onChange={(event) => void workbench.setAgentMode(event.target.value as 'build' | 'plan')}
          >
            <option value="build">Build mode</option>
            <option value="plan">Plan mode</option>
          </select>
          <span className="hint">
            {state.running
              ? 'working · messages wait in a queue'
              : ready
                ? 'Shift+Enter makes a new line · ↑ recalls sent messages'
                : 'pick a session to type'}
          </span>
          <span className="grow" />
          {state.running && (
            <button className="deny" onClick={() => void workbench.cancel()}>
              Stop
            </button>
          )}
          <button className="send" disabled={!ready || (text.trim().length === 0 && images.length === 0)} onClick={submit}>
            Send ⏎
          </button>
        </div>
      </div>
    </div>
  )
}

// ----------------------------------------------------------------------- shell

const SUMMARY_KEYS = [
  'path',
  'file_path',
  'filePath',
  'command',
  'name',
  'pattern',
  'query',
  'url',
  'description',
  'content',
]

function clip(text: string, max = 70): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}

/** Show the interesting field of a tool call, not its whole JSON arguments. */
function argSummary(args: string): string {
  const text = args.trim()
  if (text.length === 0) return ''
  try {
    const value = JSON.parse(text) as unknown
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      const record = value as Record<string, unknown>
      const key = SUMMARY_KEYS.find((name) => typeof record[name] === 'string' && String(record[name]).length > 0)
      if (key !== undefined) {
        const raw = String(record[key])
        const text = key === 'description' && typeof record.name === 'string' ? `${String(record.name)} · ${raw}` : raw
        return clip(text)
      }
    }
  } catch {
    // Not JSON: show it as plain text.
  }
  return clip(text)
}

function SubagentPane({ sub }: { sub: SubagentPaneState }) {
  const [draft, setDraft] = useState('')
  const submit = (): void => {
    if (draft.trim().length === 0) return
    void workbench.sendToSubagent(draft)
    setDraft('')
  }
  return (
    <aside className="subagent-pane" aria-label="Subagent terminal">
      <header className="subagent-head">
        <span className={`dot${sub.running ? ' warn' : ' ok'}`} />
        <strong className="dock-title">{sub.title}</strong>
        <span className="grow" />
        {sub.running && (
          <button className="deny" onClick={() => void workbench.cancelSubagent()}>
            Stop
          </button>
        )}
        <button className="chip" onClick={() => workbench.closeSubagent()} title="Hide subagent pane">
          ×
        </button>
      </header>
      <div className="subagent-body">
        {sub.items.length === 0 && sub.live === null && (
          <p className="side-note">Subagent starting…</p>
        )}
        {sub.items.map((item) => (
          <div key={item.key} className={`sub-item ${item.kind}`}>
            <span className="sub-who">{item.kind === 'user' ? 'you' : item.kind === 'notice' ? 'note' : 'sub'}</span>
            {item.kind === 'assistant' ? (
              <>
                {item.text.length > 0 && <Prose text={item.text} />}
                {item.calls.map((c) => (
                  <div key={c.callId} className="sub-call">
                    <span>{c.status === 'running' ? '◕' : c.status === 'error' ? '✕' : '✓'}</span>
                    <code>{c.name}</code>
                    <span className="panel-meta">{argSummary(c.args)}</span>
                  </div>
                ))}
              </>
            ) : (
              <p className="prose">{item.text}</p>
            )}
          </div>
        ))}
        {sub.live !== null && (
          <div className="sub-item assistant">
            <span className="sub-who">sub</span>
            <p className="prose">
              {sub.live}
              <span className="cursor" />
            </p>
          </div>
        )}
      </div>
      <div className="subagent-comp">
        <input
          className="panel-input"
          value={draft}
          placeholder="Message subagent…"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit()
          }}
        />
        <button className="send" disabled={draft.trim().length === 0} onClick={submit}>
          Send
        </button>
      </div>
    </aside>
  )
}

function Shell({ state }: { state: WorkbenchState }) {
  const chatting = state.view === 'sessions'
  const showInsp = chatting && state.inspectorOpen
  const showFiles = chatting && state.editorOpen
  const showSub = chatting && state.activeSubagent !== undefined
  const [palette, setPalette] = useState(false)
  const classes = ['app']
  if (!chatting) classes.push('no-side')
  if (!showInsp) classes.push('no-insp')
  if (showFiles) classes.push('with-files')
  if (showSub) classes.push('with-sub')
  if (chatting && state.terminalOpen) classes.push('with-dock')
  return (
    <div className={classes.join(' ')}>
      <Rail view={state.view} onSelect={(view) => void workbench.setView(view)} />
      {/* When Files is open: FileExplorer on the left, FileView in the middle, Agent window on the right. */}
      {chatting && !showFiles && <Sessions state={state} onCommands={() => setPalette(true)} />}
      {showFiles && (
        <Suspense fallback={<aside className="side file-explorer"><p className="side-note">Loading…</p></aside>}>
          <FileExplorer key={`exp-${state.activeId ?? 'none'}`} state={state} />
        </Suspense>
      )}
      {palette && <Palette state={state} onClose={() => setPalette(false)} />}
      {chatting && <TopBar state={state} />}
      {showFiles && (
        <Suspense
          fallback={
            <section className="fileview">
              <p className="side-note">Loading the editor…</p>
            </section>
          }
        >
          <FileView key={state.activeId ?? 'none'} state={state} />
        </Suspense>
      )}
      {chatting ? <Conversation state={state} /> : <Panels key={state.view} state={state} />}
      {chatting && state.terminalOpen && <TerminalDock state={state} />}
      {chatting && <Composer state={state} />}
      {showSub && state.activeSubagent !== undefined && <SubagentPane sub={state.activeSubagent} />}
      {showInsp && <Inspector state={state} />}
      {state.notice !== undefined && (
        <div className="noticebar" role="status">
          <span>{state.notice}</span>
          <button className="iconbtn" title="Dismiss" onClick={() => workbench.dismissNotice()}>
            <svg {...svgProps}>
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      )}
    </div>
  )
}

export default function App() {
  const state = useWorkbench()

  useEffect(() => {
    void workbench.boot()
  }, [])

  if (state.connection === 'checking') return <Splash />
  if (state.connection === 'unauthorized') {
    return (
      <NotConnected
        message="This page has no login cookie, and the dev server was started without a launch token to exchange for one."
        onRetry={() => void workbench.boot()}
      />
    )
  }
  if (state.connection === 'error') {
    return <NotConnected
      message={state.connectionError ?? 'The backend did not answer.'}
      onRetry={() => void workbench.boot()}
    />
  }
  return <Shell state={state} />
}
