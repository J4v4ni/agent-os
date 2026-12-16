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
    get: (key) => key === 'planMode' ? state.planMode : key === 'sessionProjections' ? state.sessionProjections : undefined,
    on: (event, fn) => {
      if (event === 'tools/pre-execute') handlers.pre.push(fn)
      if (event === 'tools/post-execute') handlers.post.push(fn)
      if (event === 'agent/request') handlers.request.push(fn)
      if (event === 'compaction/start') handlers.compaction.push(fn)
      return () => {}
    },
    inject: (deps, fn) => {
      if (deps.includes('systemPrompt')) fn({ systemPrompt: { section: (def) => { sections.push(def); return () => {} } } })
      return () => {}
    },
    effect: () => () => {},
    logger: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
    ...overrides,
  }
  return { adapter: createDshAdapter(ctx), state, handlers, sections, ctx }
}

describe('Project Manager (Plan mode)', () => {
  it('exposes read-only planning tools', () => {
    assert.ok(MANAGER_TOOLS.includes('read') && MANAGER_TOOLS.includes('glob') && MANAGER_TOOLS.includes('grep'))
    assert.ok(!MANAGER_TOOLS.includes('write') && !MANAGER_TOOLS.includes('edit') && !MANAGER_TOOLS.includes('bash'))
  })
  it('builds a project plan', () => {
    const { adapter } = makeAdapter()
    const manager = createManager(adapter)
    assert.equal(manager.name, 'manager')
    assert.equal(manager.mode, 'plan')
    const plan = manager.buildPlan({
      goal: 'Add login form', readFirst: ['src/auth.ts'], changes: [{ file: 'src/auth.ts', what: 'add handler', why: 'needed' }],
      acceptanceCheck: 'npm test passes', risks: ['existing auth may break'], handoff: ['edit src/auth.ts', 'run tests'], outOfScope: 'password reset',
    })
    assert.equal(plan.kind, 'manager-plan')
    assert.equal(plan.handoff.length, 2)
    assert.ok(plan.createdAt)
  })
  it('enforces Plan mode and keeps budget/report helpers', async () => {
    const { adapter, state } = makeAdapter()
    state.planMode = { get: () => ({ active: true }) }
    const manager = createManager(adapter)
    let called = false
    const denied = await manager.enforcePlanMode({ name: 'write', agent: { session: 's1' } }, async () => { called = true; return { kind: 'ok' } })
    assert.equal(denied.kind, 'deny')
    assert.equal(called, false)
    const allowed = await manager.enforcePlanMode({ name: 'read', agent: { session: 's1' } }, async () => ({ kind: 'ok' }))
    assert.equal(allowed.kind, 'ok')
    assert.equal(denied.reason, PLAN_MODE_DENIAL)
    assert.equal(manager.checkBudget('r1', { provider: 'openrouter', model: 'x:free', isFree: true }).allowed, true)
    assert.equal(manager.computeCostUsd({ input: 1_000_000, output: 0 }, { isFree: false, inputPer1M: 0.27 }), 0.27)
    assert.equal(typeof manager.recordModelCall, 'function')
    assert.equal(typeof manager.reportBlock, 'function')
  })
})

describe('Project Staff (Build mode)', () => {
  it('deploys, executes, reports and undeploys project staff', async () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    assert.equal(staff.name, 'project-staff')
    assert.equal(staff.mode, 'build')
    assert.equal((await staff.deploy('s1')).deployed, true)
    const started = staff.executeStep('s1', { id: 'step-1', title: 'Implement feature', action: 'edit src/x.ts' })
    assert.equal(started.status, 'running')
    assert.equal(staff.completeStep('s1', 'step-1', { filesChanged: 1 }).step.status, 'ok')
    staff.executeStep('s1', { id: 'step-2', title: 'Run tests', action: 'npm test' })
    assert.equal(staff.failStep('s1', 'step-2', new Error('test failed')).step.error, 'test failed')
    assert.equal(staff.reportResults('s1').steps.length, 2)
    assert.equal((await staff.undeploy('s1')).undeployed, true)
    assert.equal(staff.isDeployed('s1'), false)
  })
  it('does not expose global project-provisioning methods', () => {
    const { adapter } = makeAdapter()
    const staff = createStaff(adapter)
    assert.equal(staff.createProjectFolder, undefined)
    assert.equal(staff.populateTemplate, undefined)
    assert.equal(staff.handoffToProjectManager, undefined)
    assert.equal(staff.listTemplates, undefined)
  })
})
