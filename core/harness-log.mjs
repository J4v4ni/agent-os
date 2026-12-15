/**
 * Harness log: one append-only JSONL file for what happens inside the running
 * dsh host, so an error is still readable after the UI notice is gone.
 *
 * Contract:
 * - Every line is a redacted JSON record with a timestamp, level and event.
 * - A log write never throws: a broken disk must not break the harness.
 * - stderr is mirrored here, because Node, dsh and plugins report failures there.
 *   stdout is not mirrored: the dsh launch URL on stdout carries the sign-in token.
 */

import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { redactValue } from './redact.mjs'

const MAX_BYTES = 5 * 1024 * 1024
const MAX_LINE = 4000

/** Turn any thrown value into one readable line. */
export function describeError(error) {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error)
  } catch {
    return String(error)
  }
}

/** Remove terminal color codes so the log stays plain text. */
function plain(text) {
  return String(text).replace(/\u001b\[[0-9;]*m/g, '')
}

/**
 * Create a JSONL log writer under the repo.
 * @param {{ repoRoot?: string, file?: string }} options
 * @returns {{ path: string, write: Function, info: Function, warn: Function, error: Function }}
 */
export function createHarnessLog({ repoRoot = process.cwd(), file = 'logs/harness.jsonl' } = {}) {
  const path = resolve(repoRoot, file)
  try {
    mkdirSync(dirname(path), { recursive: true })
  } catch {
    // The writer reports failures below; a missing folder is not fatal.
  }

  const write = (level, event, fields = {}) => {
    const record = redactValue({
      timestamp: new Date().toISOString(),
      pid: process.pid,
      ...fields,
      level,
      event,
    })
    try {
      try {
        if (statSync(path).size > MAX_BYTES) {
          rmSync(`${path}.1`, { force: true })
          renameSync(path, `${path}.1`)
        }
      } catch {
        // No file yet: nothing to rotate.
      }
      appendFileSync(path, `${JSON.stringify(record)}\n`, 'utf8')
    } catch {
      // Logging must never stop the harness.
    }
    return record
  }

  return {
    path,
    write,
    info: (event, fields) => write('info', event, fields),
    warn: (event, fields) => write('warn', event, fields),
    error: (event, fields) => write('error', event, fields),
  }
}

/**
 * Mirror the process's stderr into the harness log, one line at a time.
 * @param {{ write: Function }} log
 * @returns {() => void} detach function that restores stderr
 */
export function attachHarnessLog(log) {
  if (process.stderr.__agentOsTee === true) return () => {}
  const original = process.stderr.write.bind(process.stderr)
  let buffer = ''

  const flush = (line) => {
    const clean = plain(line).trim()
    if (clean.length === 0) return
    log.write('stderr', 'stderr', { line: clean.slice(0, MAX_LINE) })
  }

  const write = function stderrTee(chunk, encoding, callback) {
    try {
      buffer += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
      const parts = buffer.split(/\r?\n/)
      buffer = parts.pop() ?? ''
      for (const part of parts) flush(part)
      if (buffer.length > MAX_LINE) {
        flush(buffer)
        buffer = ''
      }
    } catch {
      // Never let the tee break the write below.
    }
    return original(chunk, encoding, callback)
  }
  write.__agentOsTee = true
  process.stderr.write = write

  return () => {
    process.stderr.write = original
  }
}
