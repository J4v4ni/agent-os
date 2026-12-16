/**
 * Remind every project session to update MANAGER-REPORT.md before finishing.
 * The first successful tool result in a directory containing the report gets
 * one reminder, even if the session made no project-file changes.
 */
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'

export const REPORT_FILE = 'MANAGER-REPORT.md'
export const REPORT_NOTE = `\n\n[agent-os] Before finishing this session, update ${REPORT_FILE} with compact Done / Changed / Errors → fix / Verify notes. Update it even if no project files changed; mark checks you did not run as "not run".`

export function createReportCheck() {
  const reminded = new Set()
  return {
    note({ tool, args, cwd, session }) {
      if (!cwd || !existsSync(join(cwd, REPORT_FILE))) return null
      const key = session ?? cwd
      if (reminded.has(key)) return null

      if (tool === 'write' || tool === 'edit') {
        let parsed = args
        if (typeof args === 'string') {
          try { parsed = JSON.parse(args) } catch { parsed = {} }
        }
        const path = String(parsed?.file_path ?? parsed?.path ?? '')
        if (basename(path.replaceAll('\\', '/')) === REPORT_FILE) {
          reminded.add(key)
          return null
        }
      }

      reminded.add(key)
      return REPORT_NOTE
    },
  }
}
