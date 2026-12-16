/**
 * Remind a session that changed files to update MANAGER-REPORT.md.
 * Only `write` and `edit` calls are seen; changes made through the shell are not.
 */
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'

export const REPORT_FILE = 'MANAGER-REPORT.md'
export const REPORT_NOTE = `\n\n[agent-os] Before you finish, update ${REPORT_FILE} with what changed and any error and its fix.`

export function createReportCheck() {
  const reminded = new Set()
  return {
    /** Returns the note to add to this tool result, or null. */
    note({ tool, args, cwd, session }) {
      if (tool !== 'write' && tool !== 'edit') return null
      if (!cwd || !existsSync(join(cwd, REPORT_FILE))) return null
      let parsed = args
      if (typeof args === 'string') {
        try { parsed = JSON.parse(args) } catch { parsed = {} }
      }
      const path = String(parsed?.file_path ?? parsed?.path ?? '')
      const key = session ?? cwd
      if (basename(path.replaceAll('\\', '/')) === REPORT_FILE) {
        reminded.add(key)
        return null
      }
      if (reminded.has(key)) return null
      reminded.add(key)
      return REPORT_NOTE
    },
  }
}
