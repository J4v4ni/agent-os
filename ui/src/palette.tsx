// Command palette. The list comes from `commands/list {agentId}` and a chosen
// line goes to `commands/execute {line, submittedAttachments}`. The Host parses
// and runs the command; the UI only shows what the Host reported.
//
// A command that declares an input hint needs text after its name, so picking
// it fills the box instead of running a bare line. Typing a full line, such as
// "/goal ship it", runs exactly that line.

import { useEffect, useState } from 'react'
import { workbench } from './workbench'
import type { WorkbenchState } from './workbench'

export function Palette({ state, onClose }: { state: WorkbenchState; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [busy, setBusy] = useState(false)
  const rows = (state.commands ?? []).filter((row) =>
    query.length === 0
      ? true
      : `${row.name} ${row.description ?? ''}`.toLowerCase().includes(query.toLowerCase()),
  )
  const pick = rows[Math.min(active, Math.max(rows.length - 1, 0))]
  const needsText = pick?.input?.hint !== undefined && pick.input.hint.length > 0

  useEffect(() => {
    void workbench.loadCommands()
  }, [])

  const execute = async (line: string): Promise<void> => {
    setBusy(true)
    await workbench.runCommand(line)
    setBusy(false)
    onClose()
  }

  /** Run the typed line, or the highlighted command when it needs no text. */
  const run = (): void => {
    const line = query.trim()
    if (line.startsWith('/') && line.slice(1).includes(' ')) {
      void execute(line)
      return
    }
    if (pick === undefined) return
    if (needsText) {
      setQuery(`/${pick.name} `)
      return
    }
    void execute(`/${pick.name}`)
  }

  return (
    <div className="palette-wrap" role="dialog" aria-label="Commands">
      <div className="palette">
        <input
          autoFocus
          className="palette-input"
          placeholder={needsText ? (pick?.input?.hint ?? 'Command input') : 'Search commands, or type a full line'}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onClose()
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setActive((index) => Math.min(index + 1, Math.max(rows.length - 1, 0)))
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault()
              setActive((index) => Math.max(index - 1, 0))
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              run()
            }
          }}
        />
        <div className="palette-list">
          {state.commands === undefined && <p className="side-note">Loading...</p>}
          {state.commands !== undefined && rows.length === 0 && (
            <p className="side-note">No match. Press Enter to run the line as typed.</p>
          )}
          {rows.map((row, index) => (
            <button
              key={row.definitionId ?? row.name}
              className={index === active ? 'palette-row on' : 'palette-row'}
              disabled={busy}
              onMouseEnter={() => setActive(index)}
              onClick={() => {
                if (row.input?.hint !== undefined && row.input.hint.length > 0) {
                  setQuery(`/${row.name} `)
                  return
                }
                void execute(`/${row.name}`)
              }}
            >
              <span className="row-name">/{row.name}</span>
              <span className="palette-desc">
                {row.input?.hint !== undefined && row.input.hint.length > 0
                  ? `needs text · ${row.input.hint}`
                  : (row.description ?? '')}
              </span>
            </button>
          ))}
        </div>
        <div className="palette-foot">
          <span>
            {rows.length} command(s) · ↑↓ to move · Enter to run · Esc to close
          </span>
          <button className="chip" onClick={onClose}>
            close
          </button>
        </div>
      </div>
    </div>
  )
}
