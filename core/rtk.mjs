/**
 * Code-level RTK wrapper and tool output truncation (replaces prompt-only D-009 gap).
 */

import { spawnSync } from 'node:child_process'

const DEFAULT_MAX_CHARS = 12_000

/** Check whether `rtk` binary is available on PATH. */
export function hasRtk() {
  const res = spawnSync('rtk', ['--version'], { encoding: 'utf8', timeout: 3000 })
  return res.status === 0
}

/**
 * Wrap a read-only shell command with `rtk` when available.
 * Never wraps writes, edits, or shells with redirections.
 */
export function wrapCommandWithRtk(command, rtkAvailable = hasRtk()) {
  if (!rtkAvailable) return command
  const trimmed = command.trim()
  if (/^(git\s+(status|log|diff)|ls|dir|rg|grep|npm\s+test|pytest|vitest)\b/i.test(trimmed) && !/[><|;&]/.test(trimmed)) {
    return `rtk ${trimmed}`
  }
  return command
}

/**
 * Cap large tool outputs before they enter model context, noting truncation
 * and how to fetch more (offset/limit).
 */
export function capToolOutput(output, maxChars = DEFAULT_MAX_CHARS) {
  const text = typeof output === 'string' ? output : JSON.stringify(output)
  if (text.length <= maxChars) {
    return { text, truncated: false, originalLength: text.length }
  }
  const head = text.slice(0, maxChars)
  const omitted = text.length - maxChars
  return {
    text: `${head}\n\n[OUTPUT TRUNCATED: ${omitted} chars omitted (total ${text.length}). Re-run with offset/limit or narrower filter to inspect more.]`,
    truncated: true,
    originalLength: text.length,
  }
}
