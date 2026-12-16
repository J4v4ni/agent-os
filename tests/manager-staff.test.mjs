import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createManager, MANAGER_TOOLS, PLAN_MODE_DENIAL } from '../core/manager.mjs'
import { createStaff } from '../core/staff.mjs'
import { createDshAdapter } from '../adapter/dsh.mjs'

function makeAdapter(overrides = {}) {
  const state = { planMode: undefined, sessionProjections: undefined }
  const handlers = { pre: [], post: [], request: [], compaction: [] }
  const sections = []
  const ctx = {
    get: (key) => {
      if (key === 'planMode') return state.planMode
      if (key === 'sessionProjections') return state.sessionProjections
      return undefined
    },
    on: (event, fn) => {
      if (event === 'tools/pre-execute') handlers.pre.push(fn)
      if (event === 'tools/post-execute') handlers.post.push(fn)
      if (event === 'agent/request') handlers.request.push(fn)
      if (event === 'compaction/start') handlers.compaction.push(fn)
      return () => {}
    },
    inject: (deps, fn) => {
      if (deps.includes('systemPrompt')) {
        const promptService = { section: (def) => { sections.push(def); return () => {} } }
        fn({ systemPrompt: promptService })
      }
      return () => {}
    },
    effect: () => () => {},
    logger: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
    ...overrides,
  }
  return { adapter: createDshAdapter(ctx), state, handlers, sections, ctx }
}

describe('Manager agent (Plan mode)', () => {
  it('exposes the Manager tool allowlist', () => {
    assert.ok(Array.isArray([...MANAGER_TOOLS]))
    assert.ok(MANAGER_TOOLS.includes('read'))
    assert.ok(MANAGER_TOOLS.includes('glob'))
    assert.ok(MANAGER_TOOLS.includes('grep'))
    assert.ok(!MANAGER_TOOLS.includes('write'))
    assert.ok(!MANAGER_TOOLS.includes('edit'))
    assert.ok(!MANAGER_TOOLS.includes('bash'))
  })

  it('createManager returns manager with plan mode', () => {
    const { adapter } = makeAdapter()
    const manager = createManager(adapter)
    assert.equal(manager.name, 'manager')
    assert.equal(manager.mode, 'plan')
  })

  it('isPlanMode returns true when active', () => {
    const { adapter, state } = makeAdapter()
    state.planMode = { get: () => ({ active: true }) }
    const manager = createManager(adapter)
    assert.equal(manager.isPlanMode({ session: 's1' }), true)
  })

  it('isPlanMode returns true when pending switch to plan', () => {
    const { adapter, state } = makeAdapter()
    state.planMode = { get: () => ({ active: false, pending: true }) }
    const manager = createManager(adapter)
    assert.equal(manager.isPlanMode({ session: 's1' }), true)
  })

  it('isPlanMode returns false when off', () => {
    const { adapter, state } = makeAdapter()
    state.planMode = { get: () => ({ active: false }) }
    const manager = createManager(adapter)
    assert.equal(manager.isPlanMode({ session: 's1' }), false)
  })

  it('isPlanMode falls back to session projection', () => {
    const { adapter, state } = makeAdapter()
    state.sessionProjections = {
      stateOf: () => ({ active: true, wanted: null, running: null }),
    }
    const manager = createManager(adapter)
    assert.equal(manager.isPlanMode({ session: 's1' }), true)
  })

  it('enforcePlanMode denies write tools in Plan mode', async () => {
    const { adapter, state } = makeAdapter()
    state.planMode = { get: () => ({ active: true }) }
    const manager = createManager(adapter)
    let nextCalled = false
    const decision = await manager.enforcePlanMode(
      { name: 'write', agent: { session: 's1' } },
      async () => { nextCalled = true; return { kind: 'ok' } }
    )
    assert.equal(decision.kind, 'deny')
    assert.equal(nextCalled, false)
    assert.equal(decision.reason, PLAN_MODE_DENIAL)
  })

  it('enforcePlanMode allows read tools in Plan mode', async () => {
    const { adapter } = makeAdapter()
    const manager = createManager(adapter)
    let nextCalled = false
    const decision = await manager.enforcePlanMode(
      { name: 'read', agent: { session: 's1' } },
      async () => { nextCalled = true; return { kind: 'ok' } }
    )
    assert.equal(decision.kind, 'ok')
    assert.equal(nextCalled, true)
  })

  it('enforcePlanMode allows write tools outside Plan mode', async () => {
    const { adapter, state } = makeAdapter()
    state.planMode = { get: () => ({ active: false }) }
    const manager = createManager(adapter)
    let nextCalled = false
    const decision = await manager.enforcePlanMode(
      { name: 'write', agent: { session: 's1' } },
      async () => { nextCalled = true; return { kind: 'ok' } }
    )
    assert.equal(decision.kind, 'ok')
    assert.equal(nextCalled, true)
  })

  it('buildPlan produces a complete plan object', () => {
    const { adapter } = makeAdapter()
    const manager = createManager(adapter)
    const plan = manager.buildPlan({
      goal: 'Add a login form',
      readFirst: ['src/auth.ts', 'src/forms.tsx'],
      changes: [{ file: 'src/auth.ts', what: 'add login handler', why: 'needed for form' }],
      acceptanceCheck: 'npm run test passes',
      risks: ['existing auth may break'],
      handoff: ['edit src/auth.ts', 'edit src/forms.tsx', 'run tests'],
      outOfScope: 'password reset flow',
    })
    assert.equal(plan.kind, 'manager-plan')
    assert.equal(plan.goal, 'Add a login form')
    assert.deepEqual(plan.readFirst, ['src/auth.ts', 'src/forms.tsx'])
    assert.equal(plan.changes.length, 1)
    assert.equal(plan.acceptanceCheck, 'npm run test passes')
    assert.equal(plan.risks.length, 1)
    assert.equal(plan.handoff.length, 3)
    assert.equal(plan.outOfScope, 'password reset flow')
    assert.ok(plan.createdAt)
  })

  it('checkBudget uses repoRoot from config', () => {
    const { adapter } = makeAdapter()
    const manager = createManager(adapter)
    const result = manager.checkBudget('r1', { provider: 'openrouter', model: 'x:free', isFree: true })
    assert.equal(result.allowed, true)
    assert.equal(result.mode, 'inherited-free')
  })

  it('computeCostUsd and recordModelCall are exposed', () => {
    const { adapter } = makeAdapter()
    const manager = createManager(adapter)
    assert.equal(typeof manager.computeCostUsd, 'function')
    assert.equal(typeof manager.recordModelCall, 'function')
    const cost = manager.computeCostUsd({ input: 1_000_000, output: 0 }, { isFree: false, inputPer1M: 0.27 })
    assert.equal(cost, 0.27)
  })

  it('reportBlock appends block note to denied result', () => {
    const { adapter } = makeAdapter()
    const manager = createManager(adapter)
    const result = {
      isError: true,
      error: { message: 'windows-acl workspace grant failed (Win32 5)', info: { code: 'SANDBOX_ERROR' } },
      content: [{ type: 'text', text: 'Error: sandbox access denied' }],
    }
    const decision = { kind: 'accept', value: undefined, content: [{ type: 'text', text: 'original' }] }
    const updated = manager.reportBlock(
      { name: 'bash', agent: { session: 's1' } },
      result,
      decision
    )
    assert.equal(updated.content.length, 2)
    assert.ok(updated.content[1].text.includes('BLOCKED'))
  })
})

describe('Staff agent (Build mode)', () => {
  it('createStaff returns staff with build mode', () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    assert.equal(staff.name, 'staff')
    assert.equal(staff.mode, 'build')
  })

  it('deploy marks a session active', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    const result = await staff.deploy('s1')
    assert.equal(result.deployed, true)
    assert.equal(staff.isDeployed('s1'), true)
  })

  it('deploy is idempotent-ish: second deploy reports already deployed', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    await staff.deploy('s1')
    const result = await staff.deploy('s1')
    assert.equal(result.deployed, false)
    assert.equal(result.reason, 'already deployed')
  })

  it('undeploy removes a session', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    await staff.deploy('s1')
    const result = await staff.undeploy('s1')
    assert.equal(result.undeployed, true)
    assert.equal(staff.isDeployed('s1'), false)
  })

  it('executeStep records a running step', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    await staff.deploy('s1')
    const record = staff.executeStep('s1', { id: 'step-1', title: 'Edit file', action: 'edit src/x.ts' })
    assert.equal(record.stepId, 'step-1')
    assert.equal(record.status, 'running')
    assert.ok(record.startedAt)
  })

  it('executeStep rejects when staff not deployed', () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    const result = staff.executeStep('s1', { id: 'step-1', title: 'x', action: 'y' })
    assert.equal(result.ok, false)
    assert.equal(result.reason, 'staff not deployed for session')
  })

  it('completeStep marks a step done', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    await staff.deploy('s1')
    staff.executeStep('s1', { id: 'step-1', title: 'Edit file', action: 'edit src/x.ts' })
    const result = staff.completeStep('s1', 'step-1', { filesChanged: 1 })
    assert.equal(result.ok, true)
    assert.equal(result.step.status, 'ok')
    assert.equal(result.step.result.filesChanged, 1)
    assert.ok(result.step.finishedAt)
  })

  it('failStep marks a step error', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    await staff.deploy('s1')
    staff.executeStep('s1', { id: 'step-1', title: 'Edit file', action: 'edit src/x.ts' })
    const result = staff.failStep('s1', 'step-1', new Error('boom'))
    assert.equal(result.ok, true)
    assert.equal(result.step.status, 'error')
    assert.equal(result.step.error, 'boom')
  })

  it('reportResults returns all steps for a session', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    await staff.deploy('s1')
    staff.executeStep('s1', { id: 'step-1', title: 'One', action: 'a' })
    staff.completeStep('s1', 'step-1', { ok: true })
    staff.executeStep('s1', { id: 'step-2', title: 'Two', action: 'b' })
    const report = staff.reportResults('s1')
    assert.equal(report.sessionId, 's1')
    assert.equal(report.steps.length, 2)
    assert.equal(report.steps[0].status, 'ok')
    assert.equal(report.steps[1].status, 'running')
  })

  it('reportResults returns empty for unknown session', () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    const report = staff.reportResults('missing')
    assert.equal(report.sessionId, 'missing')
    assert.deepEqual(report.steps, [])
  })

  it('listTemplates returns preset templates', () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    const templates = staff.listTemplates()
    assert.ok(Array.isArray(templates))
    assert.ok(templates.length >= 1)
    assert.ok(templates.some((t) => t.id === 'default-node'))
    assert.ok(templates.some((t) => t.id === 'empty'))
  })

  it('createProjectFolder creates a project record', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    await staff.deploy('s1')
    const result = staff.createProjectFolder('s1', '/repos/my-app', 'default-node')
    assert.equal(result.ok, true)
    assert.equal(result.project.path, '/repos/my-app')
    assert.equal(result.project.templateId, 'default-node')
    assert.equal(result.project.status, 'created')
    assert.equal(result.project.handedOff, false)
    assert.ok(result.project.id)
    assert.ok(result.project.createdAt)

    const project = staff.getProject(result.project.id)
    assert.ok(project)
    assert.equal(project.path, '/repos/my-app')
  })

  it('createProjectFolder rejects when staff not deployed', () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    const result = staff.createProjectFolder('s1', '/repos/my-app')
    assert.equal(result.ok, false)
    assert.equal(result.reason, 'staff not deployed for session')
  })

  it('populateTemplate marks a project as templates-populated', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    await staff.deploy('s1')
    const created = staff.createProjectFolder('s1', '/repos/my-app', 'empty')
    const result = staff.populateTemplate('s1', created.project.id)
    assert.equal(result.ok, true)
    assert.equal(result.project.status, 'templates-populated')
    assert.ok(result.project.templatesPopulatedAt)
  })

  it('populateTemplate rejects when project not found', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    await staff.deploy('s1')
    const result = staff.populateTemplate('s1', 'nonexistent')
    assert.equal(result.ok, false)
    assert.equal(result.reason, 'project not found')
  })

  it('populateTemplate rejects when project owned by another session', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    await staff.deploy('s1')
    await staff.deploy('s2')
    const created = staff.createProjectFolder('s1', '/repos/my-app', 'empty')
    const result = staff.populateTemplate('s2', created.project.id)
    assert.equal(result.ok, false)
    assert.equal(result.reason, 'project not owned by this session')
  })

  it('handoffToProjectManager hands off a populated project', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    await staff.deploy('s1')
    const created = staff.createProjectFolder('s1', '/repos/my-app', 'empty')
    staff.populateTemplate('s1', created.project.id)
    const result = staff.handoffToProjectManager('s1', created.project.id)
    assert.equal(result.ok, true)
    assert.equal(result.project.status, 'handed-off')
    assert.equal(result.project.handedTo, 'project-managers')
    assert.ok(result.project.handedOffAt)
    assert.equal(result.project.handedOff, true)
  })

  it('handoffToProjectManager rejects when templates not populated', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    await staff.deploy('s1')
    const created = staff.createProjectFolder('s1', '/repos/my-app', 'empty')
    const result = staff.handoffToProjectManager('s1', created.project.id)
    assert.equal(result.ok, false)
    assert.equal(result.reason, 'project templates not yet populated')
  })

  it('listProjects returns all projects', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    await staff.deploy('s1')
    await staff.deploy('s2')
    staff.createProjectFolder('s1', '/repos/app-1', 'empty')
    staff.createProjectFolder('s2', '/repos/app-2', 'default-node')
    const all = staff.listProjects()
    assert.equal(all.length, 2)
  })

  it('listProjectsForSession returns only that session projects', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    await staff.deploy('s1')
    await staff.deploy('s2')
    staff.createProjectFolder('s1', '/repos/app-1', 'empty')
    staff.createProjectFolder('s2', '/repos/app-2', 'default-node')
    const s1Projects = staff.listProjectsForSession('s1')
    assert.equal(s1Projects.length, 1)
    assert.equal(s1Projects[0].path, '/repos/app-1')
    const s2Projects = staff.listProjectsForSession('s2')
    assert.equal(s2Projects.length, 1)
    assert.equal(s2Projects[0].path, '/repos/app-2')
  })
})
