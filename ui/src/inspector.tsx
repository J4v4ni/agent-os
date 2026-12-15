// Inspector tabs. Each tab renders one Host endpoint; nothing is invented.
// Files = workspaceFiles/list + read, Changes = workspaceFiles/changes,
// Jobs = job/list + job/kill, Session = the open session's own facts.
// Events, Schedule and Stats were removed: they crowded this panel without a
// job to do here.

import { workbench } from './workbench'
import type { InspectorTab, WorkbenchState } from './workbench'

const TABS: { id: InspectorTab; label: string }[] = [
  { id: 'session', label: 'Session' },
  { id: 'files', label: 'Files' },
  { id: 'changes', label: 'Changes' },
  { id: 'jobs', label: 'Jobs' },
]

function size(bytes: number | undefined): string {
  if (bytes === undefined) return 'file'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function join(base: string, name: string): string {
  return base.length === 0 ? name : `${base}/${name}`
}

/** Session ids start with "session-"; that part names nothing, so drop it. */
function shortId(id: string): string {
  return id.replace(/^session-/, '').slice(0, 8)
}

function SessionTab({ state }: { state: WorkbenchState }) {
  return (
    <dl className="facts">
      <dt>session</dt>
      <dd>{state.activeId === undefined ? '-' : shortId(state.activeId)}</dd>
      <dt>folder</dt>
      <dd>{state.cwd ?? '-'}</dd>
      <dt>model</dt>
      <dd>{state.model === undefined ? '-' : `${state.model.provider} / ${state.model.model}`}</dd>
      <dt>state</dt>
      <dd>{state.running ? 'running' : state.activeId === undefined ? '-' : 'idle'}</dd>
      <dt>messages</dt>
      <dd>{state.items.length}</dd>
      <dt>approvals</dt>
      <dd>{state.approvals.filter((row) => row.answered === undefined).length} pending</dd>
    </dl>
  )
}

function FilesTab({ state }: { state: WorkbenchState }) {
  if (state.activeId === undefined) return <p className="side-note">Open a session to browse its files.</p>
  const listing = state.files
  const base = listing?.path ?? ''
  const crumbs = base.split('/').filter(Boolean)
  const parent = crumbs.slice(0, -1).join('/')
  return (
    <>
      <div className="filehead">
        <button className="chip" onClick={() => void workbench.readFolder('')} title="Project root">
          root
        </button>
        {crumbs.map((part, index) => (
          <button
            key={`${part}-${index}`}
            className="chip crumb"
            title={`Open ${crumbs.slice(0, index + 1).join('/')}`}
            onClick={() => void workbench.readFolder(crumbs.slice(0, index + 1).join('/'))}
          >
            {part}
          </button>
        ))}
        {crumbs.length > 0 && (
          <button className="chip" onClick={() => void workbench.readFolder(parent)} title="Up one folder">
            up
          </button>
        )}
        <span className="grow" />
        <button className="chip" onClick={() => void workbench.loadTab('files', true)}>
          reload
        </button>
      </div>
      {listing === undefined ? (
        <p className="side-note">Loading...</p>
      ) : (
        <div className="filelist">
          {listing.entries.map((entry) => (
            <button
              key={entry.name}
              className="filerow"
              title={entry.name}
              onClick={() => {
                const path = join(base, entry.name)
                if (entry.type === 'directory') void workbench.readFolder(path)
                if (entry.type === 'file') void workbench.openFile(path)
              }}
            >
              <span className={`fkind ${entry.type}`} />
              <span className="row-name">{entry.name}</span>
              <span className="row-meta">{entry.type === 'file' ? size(entry.size) : entry.type}</span>
            </button>
          ))}
          {listing.entries.length === 0 && <p className="side-note">Empty folder.</p>}
        </div>
      )}
      {listing?.truncated === true && <p className="side-note">This folder has more entries than the Host lists.</p>}
      {state.file !== undefined && (
        <div className="fileview">
          <div className="filehead">
            <span className="mono-path">{state.file.path}</span>
            <span className="row-meta">
              {state.file.lines} lines{state.file.eof ? '' : '+'}
            </span>
          </div>
          <pre className="code">{state.file.text}</pre>
        </div>
      )}
    </>
  )
}

function ChangesTab({ state }: { state: WorkbenchState }) {
  const rows = state.changes ?? []
  return (
    <>
      <div className="filehead">
        <span className="mono-path">watched entries the Host reported</span>
        <span className="grow" />
        <button className="chip" onClick={() => void workbench.loadTab('changes', true)}>
          clear
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="side-note">
          No change reported yet. The tab watches the project folder, so it fills while the agent writes files. The
          Host reports the watched entry, not each edited file, and it sends no line diff.
        </p>
      ) : (
        <div className="filelist">
          {rows.map((row) => (
            <button
              key={row.path}
              className={row.path === '.' ? 'filerow static' : 'filerow'}
              title={row.path}
              disabled={row.absent || row.path === '.'}
              onClick={() => void workbench.openFile(row.path)}
            >
              <span className={`fkind ${row.absent ? 'gone' : 'file'}`} />
              <span className="row-name">{row.path === '.' ? 'project folder' : row.path}</span>
              <span className={row.absent ? 'row-meta bad' : 'row-meta'}>{row.absent ? 'removed' : 'changed'}</span>
            </button>
          ))}
        </div>
      )}
    </>
  )
}

function JobsTab({ state }: { state: WorkbenchState }) {
  const rows = state.jobs ?? []
  return (
    <>
      {rows.length === 0 ? (
        <p className="side-note">No background job for this session.</p>
      ) : (
        <div className="filelist">
          {rows.map((job) => (
            <div className="filerow static" key={job.id}>
              <span className="row-name">{job.label}</span>
              <span className="row-meta">{job.status ?? job.kind}</span>
              <button className="chip danger" onClick={() => void workbench.killJob(job.id)}>
                kill
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

export function Inspector({ state }: { state: WorkbenchState }) {
  return (
    <aside className="insp">
      <div className="tabs">
        {TABS.map((row) => (
          <button
            key={row.id}
            className={state.tab === row.id ? 'on' : ''}
            aria-pressed={state.tab === row.id}
            onClick={() => void workbench.setTab(row.id)}
          >
            {row.label}
          </button>
        ))}
      </div>
      <div className="body">
        {state.tab === 'session' && <SessionTab state={state} />}
        {state.tab === 'files' && <FilesTab state={state} />}
        {state.tab === 'changes' && <ChangesTab state={state} />}
        {state.tab === 'jobs' && <JobsTab state={state} />}
      </div>
      <div className="foot">
        <span className="ok">● {state.connection}</span>
        <span>{state.running ? 'working' : 'idle'}</span>
        <span>{state.activeId === undefined ? 'no session' : shortId(state.activeId)}</span>
      </div>
    </aside>
  )
}
