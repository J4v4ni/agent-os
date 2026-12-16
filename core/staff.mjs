/**
 * Project Staff agent. Executes Project Manager handoff steps and reports
 * results. Project Staff never provisions workspace projects and never mutates
 * globally shared skills, MCP servers, tools or harness configuration.
 */
export function createStaff(adapter, config = {}) {
  const repoRoot = config.repoRoot ?? process.cwd()
  const log = adapter.logger('staff')
  const activeSessions = new Map()
  return {
    name: 'project-staff',
    mode: 'build',
    async deploy(sessionId) {
      if (activeSessions.has(sessionId)) return { sessionId, deployed: false, reason: 'already deployed' }
      activeSessions.set(sessionId, { startedAt: Date.now(), steps: [] })
      log.info('project-staff-deployed', { sessionId, repoRoot })
      return { sessionId, deployed: true }
    },
    async undeploy(sessionId) {
      activeSessions.delete(sessionId)
      log.info('project-staff-undeployed', { sessionId })
      return { sessionId, undeployed: true }
    },
    isDeployed(sessionId) { return activeSessions.has(sessionId) },
    executeStep(sessionId, step) {
      if (!activeSessions.has(sessionId)) return { stepId: step.id, ok: false, reason: 'project staff not deployed for session' }
      const session = activeSessions.get(sessionId)
      const stepId = step.id ?? `step-${Date.now()}`
      const record = {
        stepId, sessionId, title: step.title ?? '', action: step.action ?? '',
        status: 'running', startedAt: new Date().toISOString(), finishedAt: null, result: null, error: null,
      }
      session.steps.push(record)
      log.info('project-staff-step-start', { sessionId, stepId, title: record.title })
      return record
    },
    completeStep(sessionId, stepId, result) {
      const session = activeSessions.get(sessionId)
      if (!session) return { ok: false, reason: 'session not found' }
      const record = session.steps.find((step) => step.stepId === stepId)
      if (!record) return { ok: false, reason: 'step not found' }
      record.status = 'ok'
      record.finishedAt = new Date().toISOString()
      record.result = result
      log.info('project-staff-step-done', { sessionId, stepId })
      return { ok: true, step: record }
    },
    failStep(sessionId, stepId, error) {
      const session = activeSessions.get(sessionId)
      if (!session) return { ok: false, reason: 'session not found' }
      const record = session.steps.find((step) => step.stepId === stepId)
      if (!record) return { ok: false, reason: 'step not found' }
      record.status = 'error'
      record.finishedAt = new Date().toISOString()
      record.error = typeof error === 'string' ? error : error?.message ?? String(error)
      log.warn('project-staff-step-failed', { sessionId, stepId, error: record.error })
      return { ok: true, step: record }
    },
    reportResults(sessionId) {
      const session = activeSessions.get(sessionId)
      if (!session) return { sessionId, steps: [], reason: 'session not found' }
      return { sessionId, steps: session.steps, startedAt: session.startedAt, reportAt: new Date().toISOString() }
    },
  }
}
export default { name: 'project-staff', createStaff }
