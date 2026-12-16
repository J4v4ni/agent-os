/**
 * COO: workspace-wide oversight and global operations.
 *
 * The COO does not approve routine project plans or deploy Project Managers.
 * Project Managers own project execution and report through MANAGER-REPORT.md.
 * The COO reads the workspace registry/reports and delegates global changes
 * to the COO staff registry.
 */
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { checkBudget, computeCostUsd, recordModelCall } from '../core/budget.mjs'
import { redactValue } from './redact.mjs'

function isInside(root, target) {
  const rel = relative(root, target)
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel))
}
function readJsonLines(path) {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean).flatMap((line) => {
    try { return [JSON.parse(line)] } catch { return [] }
  })
}

export function createCOO(adapter, config = {}) {
  const repoRoot = resolve(config.repoRoot ?? process.cwd())
  const workspaceRoot = resolve(config.workspaceRoot ?? process.env.AGENT_OS_WORKSPACE ?? process.cwd())
  const log = adapter.logger('coo')
  const eventsPath = resolve(repoRoot, 'logs', 'coo-events.jsonl')
  function recordEvent(event) {
    mkdirSync(dirname(eventsPath), { recursive: true })
    const safeEvent = redactValue({ ...event, timestamp: new Date().toISOString() })
    appendFileSync(eventsPath, `${JSON.stringify(safeEvent)}\n`, 'utf8')
    return safeEvent
  }
  function readWorkspaceProjects() {
    const registryPath = resolve(workspaceRoot, 'REGISTRY.md')
    if (!existsSync(registryPath)) return []
    const text = readFileSync(registryPath, 'utf8')
    const start = text.indexOf('<!-- registry:start -->')
    const end = text.indexOf('<!-- registry:end -->')
    if (start < 0 || end < start) return []
    return text.slice(start, end).split(/\r?\n/).filter((line) => line.startsWith('|')).slice(3)
      .map((line) => {
        const cells = line.split('|').map((cell) => cell.trim()).filter(Boolean)
        return cells.length < 3 ? null : { name: cells[0], path: cells[1], reportListed: cells[2] === 'yes' }
      }).filter(Boolean)
  }
  function readManagerReports() {
    return readWorkspaceProjects().map((project) => {
      const projectPath = resolve(workspaceRoot, project.path)
      const reportPath = resolve(projectPath, 'MANAGER-REPORT.md')
      if (!isInside(workspaceRoot, projectPath) || !isInside(workspaceRoot, reportPath)) {
        return { ...project, status: 'invalid-path', content: null }
      }
      if (!existsSync(reportPath)) return { ...project, status: 'missing', content: null }
      return { ...project, status: 'available', content: readFileSync(reportPath, 'utf8') }
    })
  }
  return {
    name: 'coo',
    mode: 'workspace-oversight',
    repoRoot,
    workspaceRoot,
    readWorkspaceProjects,
    readManagerReports,
    globalEdit(change, appliedBy) {
      const record = { eventId: randomUUID(), type: 'global-edit', change, appliedBy, status: 'recorded' }
      const safeRecord = recordEvent(record)
      log.info('coo-global-edit', { eventId: safeRecord.eventId, appliedBy })
      return safeRecord
    },
    listGlobalEdits() {
      return readJsonLines(eventsPath).filter((event) => event.type === 'global-edit')
    },
    confirmProjectLifecycle(projectId, { folderCreated, templatesPopulated, handedOff }) {
      const record = {
        eventId: randomUUID(), type: 'project-lifecycle', projectId,
        folderCreated: Boolean(folderCreated), templatesPopulated: Boolean(templatesPopulated),
        handedOff: Boolean(handedOff), confirmedBy: 'coo',
      }
      const safeRecord = recordEvent(record)
      log.info('coo-project-lifecycle-confirmed', { projectId, handedOff: safeRecord.handedOff })
      return safeRecord
    },
    oversightSummary() {
      const projects = readWorkspaceProjects()
      const reports = readManagerReports()
      return {
        projects: projects.length,
        reportsAvailable: reports.filter((report) => report.status === 'available').length,
        reportsMissing: reports.filter((report) => report.status !== 'available').length,
        globalEdits: this.listGlobalEdits().length,
        repoRoot,
        workspaceRoot,
      }
    },
    checkBudget(runId, modelInfo, currentRunSpendUsd = 0) {
      return checkBudget({ repoRoot, runId, modelInfo, currentRunSpendUsd })
    },
    computeCostUsd(usage, pricing) { return computeCostUsd(usage, pricing) },
    recordModelCall(entry) { return recordModelCall(repoRoot, entry) },
  }
}
export default { name: 'coo', createCOO }
