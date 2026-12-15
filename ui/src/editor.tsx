// The file view: a VS Code editor (Monaco) with a file tree and tabs.
// Text comes from `workspaceFiles/read`; a save goes to the workbench dev
// server, because the Host has no file write call. The helper refuses any path
// outside the project folder. The tree comes from `workspaceFiles/list`.

import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import * as monaco from 'monaco-editor'
// The package's exports map sends `monaco-editor/<path>` to `esm/vs/<path>.js`.
import editorWorker from 'monaco-editor/editor/editor.worker?worker'
import { rpc } from './api/client'
import type { WorkspaceEntry, WorkspaceListing } from './api/types'
import { workbench } from './workbench'
import type { WorkbenchState } from './workbench'

declare global {
  interface Window {
    MonacoEnvironment?: { getWorker: () => Worker }
  }
}

// One worker is enough: this view draws text and never runs a language service.
window.MonacoEnvironment = { getWorker: () => new editorWorker() }

export function FileExplorer({ state }: { state: WorkbenchState }) {
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [folders, setFolders] = useState<Record<string, WorkspaceEntry[]>>({})
  const [error, setError] = useState<string>()

  const loadFolder = async (path: string): Promise<void> => {
    const sessionId = state.activeId
    if (sessionId === undefined) return
    try {
      const listing = await rpc<WorkspaceListing>('workspaceFiles/list', {
        workspaceFileScopeId: sessionId,
        path: path.length === 0 ? '.' : path,
      })
      setFolders((rows) => ({ ...rows, [path]: listing.entries }))
      setError(undefined)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  const entriesOf = (path: string): WorkspaceEntry[] =>
    folders[path] ?? (path.length === 0 ? (state.editorRoot ?? []) : [])

  const tree = (path: string): ReactNode =>
    entriesOf(path).map((entry) => {
      const full = path.length === 0 ? entry.name : `${path}/${entry.name}`
      if (entry.type === 'directory') {
        const shown = open[full] === true
        return (
          <div key={full}>
            <button
              className="tree-row"
              title={full}
              onClick={() => {
                setOpen({ ...open, [full]: !shown })
                if (!shown && folders[full] === undefined) void loadFolder(full)
              }}
            >
              <span className="tree-caret">{shown ? '▾' : '▸'}</span>
              <span className="tree-name">{entry.name}</span>
            </button>
            {shown && <div className="tree-kids">{tree(full)}</div>}
          </div>
        )
      }
      return (
        <button
          key={full}
          className={full === state.editorActive ? 'tree-row on' : 'tree-row'}
          title={full}
          onClick={() => void workbench.openInEditor(full)}
        >
          <span className="tree-caret" />
          <span className="tree-name">{entry.name}</span>
        </button>
      )
    })

  return (
    <aside className="side file-explorer" aria-label="File explorer">
      <div className="side-head">
        <span className="dock-title">Explorer</span>
        <span className="grow" />
        <button className="chip" onClick={() => workbench.toggleEditor()} title="Back to sessions">
          Sessions
        </button>
      </div>
      <div className="fv-tree">
        {error !== undefined && <p className="side-note bad">{error}</p>}
        {state.editorRoot === undefined && error === undefined && <p className="side-note">Loading…</p>}
        {tree('')}
      </div>
    </aside>
  )
}

export function FileView({ state }: { state: WorkbenchState }) {
  const [dirty, setDirty] = useState<Record<string, boolean>>({})
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<monaco.editor.IStandaloneCodeEditor>(undefined)
  const models = useRef(new Map<string, monaco.editor.ITextModel>())
  const active = state.editorTabs.find((tab) => tab.path === state.editorActive)
  const unsaved = active === undefined ? false : dirty[active.path] === true

  // One editor for the life of the view.
  useEffect(() => {
    const node = host.current
    if (node === null) return
    const instance = monaco.editor.create(node, {
      value: '',
      language: 'plaintext',
      theme: 'vs-dark',
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 12,
      lineHeight: 18,
      scrollBeyondLastLine: false,
      renderLineHighlight: 'all',
      fontFamily: 'ui-monospace, "Cascadia Code", Consolas, monospace',
      padding: { top: 8 },
    })
    editor.current = instance
    const created = models.current
    return () => {
      instance.dispose()
      for (const model of created.values()) model.dispose()
      created.clear()
      editor.current = undefined
    }
  }, [])

  // Show the active tab's model, or make one from the text the Host returned.
  useEffect(() => {
    const instance = editor.current
    if (instance === undefined) return
    if (active === undefined) {
      instance.setModel(null)
      return
    }
    let model = models.current.get(active.path)
    if (model === undefined) {
      model = monaco.editor.createModel(active.text, active.language)
      models.current.set(active.path, model)
    }
    if (instance.getModel() !== model) instance.setModel(model)

    const current = model
    const saved = active.text
    const listener = current.onDidChangeContent(() => {
      setDirty((rows) => ({ ...rows, [active.path]: current.getValue() !== saved }))
    })
    // Ctrl+S saves, as in VS Code.
    const action = instance.addAction({
      id: 'agent-os.save-file',
      label: 'Save file',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
      run: () => {
        void workbench.saveEditorFile(active.path, current.getValue()).then((ok) => {
          if (ok) setDirty((rows) => ({ ...rows, [active.path]: false }))
        })
      },
    })
    return () => {
      listener.dispose()
      action.dispose()
    }
  }, [active])

  // A closed tab gives up its model, so reopening it reads the file again.
  useEffect(() => {
    const live = new Set(state.editorTabs.map((tab) => tab.path))
    for (const [path, model] of models.current) {
      if (live.has(path)) continue
      const instance = editor.current
      if (instance !== undefined && instance.getModel() === model) instance.setModel(null)
      model.dispose()
      models.current.delete(path)
    }
  }, [state.editorTabs])

  const save = (): void => {
    const instance = editor.current
    const path = state.editorActive
    if (instance === undefined || path === undefined) return
    void workbench.saveEditorFile(path, instance.getValue()).then((ok) => {
      if (ok) setDirty((rows) => ({ ...rows, [path]: false }))
    })
  }

  return (
    <section className="fileview" aria-label="Files">
      <div className="fv-head">
        <span className="dock-title">Files</span>
        <span className="panel-path">{state.cwd ?? ''}</span>
        <span className="grow" />
        {unsaved ? <span className="panel-meta warn">unsaved</span> : null}
        <button
          className="approve"
          disabled={!unsaved || state.busy === 'save'}
          onClick={save}
          title="Save this file (Ctrl+S)"
        >
          {state.busy === 'save' ? 'Saving…' : 'Save'}
        </button>
        <button className="chip" onClick={() => workbench.toggleEditor()}>
          Close
        </button>
      </div>
      <div className="fv-tabs">
        {state.editorTabs.map((tab) => (
          <span key={tab.path} className={tab.path === state.editorActive ? 'fv-tab on' : 'fv-tab'}>
            <button className="fv-pick" title={tab.path} onClick={() => void workbench.openInEditor(tab.path)}>
              {dirty[tab.path] === true ? '● ' : ''}
              {tab.path.split('/').pop()}
            </button>
            <button
              className="dock-x"
              title="Close this tab"
              aria-label="Close this tab"
              onClick={() => workbench.closeEditorTab(tab.path)}
            >
              ×
            </button>
          </span>
        ))}
        {state.editorTabs.length === 0 && <span className="panel-meta">pick a file in the explorer</span>}
      </div>
      <div className="fv-body">
        <div className="fv-editor">
          <div className="fv-host" ref={host} />
          {active === undefined && <p className="fv-empty">No file open. Pick one in the explorer.</p>}
        </div>
      </div>
    </section>
  )
}
