/**
 * Staff agent: the agent team deployed when running tasks in Build mode.
 * Executes Manager handoff steps and reports results back.
 * Staff also creates new project folders and populates them with preset
 * templates before handing off the project to project managers.
 */

export function createStaff(adapter, config = {}) {
  const repoRoot = config.repoRoot ?? process.cwd()
  const log = adapter.logger('staff')

  const activeSessions = new Map() // sessionId -> { startedAt, steps: [] }
  const projects = new Map() // projectId -> { id, path, template, status, createdAt, handedOff }
  let projectCounter = 0

  const PRESET_TEMPLATES = Object.freeze([
    { id: 'default-node', name: 'Default Node', files: ['package.json', 'src/index.ts', 'tsconfig.json', 'README.md'] },
    { id: 'default-python', name: 'Default Python', files: ['pyproject.toml', 'src/main.py', 'README.md'] },
    { id: 'empty', name: 'Empty', files: [] },
  ])

  return {
    name: 'staff',
    mode: 'build',

    /**
     * Deploy the Staff team for a session. Uses dsh agentTeams/setEnabled
     * through the adapter so staff code never touches dsh internals directly.
     */
    async deploy(sessionId) {
      if (activeSessions.has(sessionId)) {
        return { sessionId, deployed: false, reason: 'already deployed' }
      }
      activeSessions.set(sessionId, { startedAt: Date.now(), steps: [] })
      log.info('staff-deployed', { sessionId, repoRoot })
      return { sessionId, deployed: true }
    },

    /**
     * Undeploy the Staff team for a session.
     */
    async undeploy(sessionId) {
      activeSessions.delete(sessionId)
      log.info('staff-undeployed', { sessionId })
      return { sessionId, undeployed: true }
    },

    /**
     * Check whether Staff is deployed for a session.
     */
    isDeployed(sessionId) {
      return activeSessions.has(sessionId)
    },

    /**
     * Execute a single handoff step from the Manager's plan. Returns a
     * step result record. The actual tool execution is performed by the
     * calling Build-mode agent; this module records and tracks the step.
     */
    executeStep(sessionId, step) {
      if (!activeSessions.has(sessionId)) {
        return { stepId: step.id, ok: false, reason: 'staff not deployed for session' }
      }
      const session = activeSessions.get(sessionId)
      const stepId = step.id ?? `step-${Date.now()}`
      const record = {
        stepId,
        sessionId,
        title: step.title ?? '',
        action: step.action ?? '',
        status: 'running',
        startedAt: new Date().toISOString(),
        finishedAt: null,
        result: null,
        error: null,
      }
      session.steps.push(record)
      log.info('staff-step-start', { sessionId, stepId, title: record.title })
      return record
    },

    /**
     * Complete a handoff step with a result.
     */
    completeStep(sessionId, stepId, result) {
      const session = activeSessions.get(sessionId)
      if (!session) return { ok: false, reason: 'session not found' }
      const record = session.steps.find((s) => s.stepId === stepId)
      if (!record) return { ok: false, reason: 'step not found' }
      record.status = 'ok'
      record.finishedAt = new Date().toISOString()
      record.result = result
      log.info('staff-step-done', { sessionId, stepId })
      return { ok: true, step: record }
    },

    /**
     * Fail a handoff step with an error.
     */
    failStep(sessionId, stepId, error) {
      const session = activeSessions.get(sessionId)
      if (!session) return { ok: false, reason: 'session not found' }
      const record = session.steps.find((s) => s.stepId === stepId)
      if (!record) return { ok: false, reason: 'step not found' }
      record.status = 'error'
      record.finishedAt = new Date().toISOString()
      record.error = typeof error === 'string' ? error : error?.message ?? String(error)
      log.warn('staff-step-failed', { sessionId, stepId, error: record.error })
      return { ok: true, step: record }
    },

    /**
     * Report all step results for a session back to the Manager.
     */
    reportResults(sessionId) {
      const session = activeSessions.get(sessionId)
      if (!session) return { sessionId, steps: [], reason: 'session not found' }
      return {
        sessionId,
        steps: session.steps,
        startedAt: session.startedAt,
        reportAt: new Date().toISOString(),
      }
    },

    /**
     * List available preset project templates.
     */
    listTemplates() {
      return PRESET_TEMPLATES
    },

    /**
     * Create a new project folder and populate it with a preset template.
     * Staff owns project creation; once complete the project is handed off
     * to project managers. Returns the project record.
     */
    createProjectFolder(sessionId, projectPath, templateId = 'default-node') {
      if (!activeSessions.has(sessionId)) {
        return { ok: false, reason: 'staff not deployed for session' }
      }
      const template = PRESET_TEMPLATES.find((t) => t.id === templateId) ?? PRESET_TEMPLATES[0]
      const projectId = `project-${++projectCounter}`
      const project = {
        id: projectId,
        path: projectPath,
        templateId: template.id,
        templateName: template.name,
        templateFiles: template.files,
        status: 'created',
        createdAt: new Date().toISOString(),
        createdBy: 'staff',
        sessionId,
        handedOff: false,
      }
      projects.set(projectId, project)
      log.info('staff-project-created', { projectId, projectPath, templateId, sessionId })
      return { ok: true, project }
    },

    /**
     * Confirm templates have been populated in a project folder.
     * Marks the project as ready for handoff.
     */
    populateTemplate(sessionId, projectId) {
      if (!activeSessions.has(sessionId)) {
        return { ok: false, reason: 'staff not deployed for session' }
      }
      const project = projects.get(projectId)
      if (!project) {
        return { ok: false, reason: 'project not found' }
      }
      if (project.sessionId !== sessionId) {
        return { ok: false, reason: 'project not owned by this session' }
      }
      project.status = 'templates-populated'
      project.templatesPopulatedAt = new Date().toISOString()
      log.info('staff-template-populated', { projectId, templateId: project.templateId })
      return { ok: true, project }
    },

    /**
     * Hand off a completed project to project managers.
     * COO confirms the lifecycle before handoff is final.
     */
    handoffToProjectManager(sessionId, projectId) {
      if (!activeSessions.has(sessionId)) {
        return { ok: false, reason: 'staff not deployed for session' }
      }
      const project = projects.get(projectId)
      if (!project) {
        return { ok: false, reason: 'project not found' }
      }
      if (project.sessionId !== sessionId) {
        return { ok: false, reason: 'project not owned by this session' }
      }
      if (project.status !== 'templates-populated') {
        return { ok: false, reason: 'project templates not yet populated' }
      }
      project.status = 'handed-off'
      project.handedOff = true
      project.handedOffAt = new Date().toISOString()
      project.handedTo = 'project-managers'
      log.info('staff-project-handed-off', { projectId, handedTo: 'project-managers' })
      return { ok: true, project }
    },

    /** Get a project record by id. */
    getProject(projectId) {
      return projects.get(projectId) ?? null
    },

    /** List all projects created by Staff. */
    listProjects() {
      return [...projects.values()]
    },

    /** List projects for a specific session. */
    listProjectsForSession(sessionId) {
      return [...projects.values()].filter((p) => p.sessionId === sessionId)
    },
  }
}

export default { name: 'staff', createStaff }
