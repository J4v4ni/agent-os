// The bottom terminal dock. xterm.js draws the screen, so colour, cursor
// movement and full-screen programs work. Every byte comes from
// `terminal/attach`: a full screen first, then ordered output. Typing goes back
// on the same stream, and xterm turns each key into the sequence a shell expects.

import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { workbench } from './workbench'
import type { WorkbenchState } from './workbench'

/** Colours from the app's own palette, so the dock matches the shell. */
const THEME = {
  background: '#14181d',
  foreground: '#e6e9ee',
  cursor: '#7fd6a4',
  cursorAccent: '#14181d',
  selectionBackground: '#2c3540',
  black: '#1b2027',
  red: '#e06c75',
  green: '#7fd6a4',
  yellow: '#e5c07b',
  blue: '#61afef',
  magenta: '#c678dd',
  cyan: '#56b6c2',
  white: '#d7dae0',
  brightBlack: '#5c6370',
  brightRed: '#ff7b86',
  brightGreen: '#9be8b8',
  brightYellow: '#ffd48a',
  brightBlue: '#7cc4ff',
  brightMagenta: '#dc9bf0',
  brightCyan: '#6fd3df',
  brightWhite: '#ffffff',
}

export function TerminalDock({ state }: { state: WorkbenchState }) {
  const host = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal>(undefined)

  // One xterm instance for the life of the dock.
  useEffect(() => {
    const node = host.current
    if (node === null) return
    const instance = new Terminal({
      fontFamily: 'ui-monospace, "Cascadia Code", "JetBrains Mono", Consolas, monospace',
      fontSize: 12,
      lineHeight: 1.2,
      cursorBlink: true,
      scrollback: 5000,
      theme: THEME,
      allowProposedApi: true,
    })
    const fit = new FitAddon()
    instance.loadAddon(fit)
    instance.open(node)
    fit.fit()
    term.current = instance

    // Typing, paste and control keys all arrive here as the bytes a shell wants.
    const data = instance.onData((chunk) => workbench.sendTerminal(chunk))
    const size = instance.onResize(({ cols, rows }) => workbench.resizeTerminal(cols, rows))
    workbench.setTerminalSink((frame) => {
      if (frame.type === 'snapshot') {
        instance.reset()
        instance.write(frame.screen)
      }
      if (frame.type === 'output') instance.write(frame.data)
    })

    // Refit when the dock changes size; xterm then reports the new grid.
    const observer = new ResizeObserver(() => {
      fit.fit()
    })
    observer.observe(node)
    instance.focus()

    return () => {
      observer.disconnect()
      workbench.setTerminalSink(undefined)
      data.dispose()
      size.dispose()
      instance.dispose()
      term.current = undefined
    }
  }, [])

  // Focus the screen when the dock opens or another terminal is attached.
  useEffect(() => {
    term.current?.focus()
  }, [state.terminalId])

  const rows = state.terminals ?? []
  return (
    <section className="dock" aria-label="Terminal">
      <div className="dock-head">
        <span className="dock-title">Terminal</span>
        <div className="dock-tabs">
          {rows.map((row) => (
            <span key={row.id} className={row.id === state.terminalId ? 'dock-tab on' : 'dock-tab'}>
              <button
                className="dock-pick"
                title={`${row.shell.name} · ${row.cwd}`}
                onClick={() => void workbench.attachTerminal(row.id)}
              >
                {row.title.length > 0 ? row.title : row.shell.name}
                {row.state === 'running' ? '' : ` (${row.state})`}
              </button>
              <button
                className="dock-x"
                title="Close this terminal"
                aria-label="Close this terminal"
                onClick={() => void workbench.closeTerminal(row.id)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <span className="grow" />
        {state.terminalWritable ? null : <span className="panel-meta">read only</span>}
        <button className="chip" disabled={state.terminalBusy} onClick={() => void workbench.newTerminal()}>
          {state.terminalBusy ? 'Starting…' : '+ New'}
        </button>
        <button className="chip" onClick={() => void workbench.toggleTerminal()}>
          Close
        </button>
      </div>
      <div className="dock-body">
        <div className="term-host" ref={host} />
      </div>
    </section>
  )
}
