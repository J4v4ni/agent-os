import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { loadStaffRoster, findStaff, listStaff, createStaffRegistry } from '../core/staff-registry.mjs'

const repoRoot = process.cwd()

describe('Staff roster', () => {
  it('loads the default staff roster', () => {
    const roster = loadStaffRoster(repoRoot)
    assert.equal(roster.name, 'default-staff-roster')
    assert.ok(Array.isArray(roster.staff))
    assert.equal(roster.staff.length, 3)
  })

  it('lists all staff types', () => {
    const roster = loadStaffRoster(repoRoot)
    const ids = listStaff(roster).map((s) => s.id)
    assert.deepEqual(ids.sort(), ['staff-coder', 'staff-reviewer', 'staff-tester'])
  })

  it('finds staff by id', () => {
    const roster = loadStaffRoster(repoRoot)
    const coder = findStaff(roster, 'staff-coder')
    assert.ok(coder)
    assert.equal(coder.role, 'implementer')
    assert.ok(coder.tools.includes('write'))
    assert.ok(coder.tools.includes('edit'))
    assert.ok(coder.tools.includes('bash'))
  })

  it('returns null for unknown staff id', () => {
    const roster = loadStaffRoster(repoRoot)
    assert.equal(findStaff(roster, 'staff-nonexistent'), null)
  })
})

describe('Staff registry', () => {
  function makeRegistry(services = {}) {
    const calls = []
    const adapter = {
      logger: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
    }
    const registry = createStaffRegistry(adapter, services, repoRoot)
    return { registry, calls }
  }

  it('lists staff from the registry', () => {
    const { registry } = makeRegistry()
    const ids = registry.listStaff().map((s) => s.id)
    assert.deepEqual(ids.sort(), ['staff-coder', 'staff-reviewer', 'staff-tester'])
  })

  it('finds staff from the registry', () => {
    const { registry } = makeRegistry()
    const tester = registry.findStaff('staff-tester')
    assert.ok(tester)
    assert.equal(tester.role, 'tester')
  })

  it('deploys staff via agentTeams/setEnabled', async () => {
    const enabled = []
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async ({ name, enabled: en }) => {
        enabled.push({ name, enabled: en })
      },
    })
    const result = await registry.deployStaff('s1', 'staff-coder')
    assert.equal(result.deployed, true)
    assert.equal(result.staff.id, 'staff-coder')
    assert.deepEqual(enabled, [{ name: 'staff-coder', enabled: true }])
    assert.equal(registry.deployedStaff('s1')[0].id, 'staff-coder')
  })

  it('rejects deploying unknown staff', async () => {
    const { registry } = makeRegistry()
    await assert.rejects(() => registry.deployStaff('s1', 'staff-nonexistent'), /unknown staff id/)
  })

  it('reports already deployed without re-enabling', async () => {
    const enabled = []
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async ({ name, enabled: en }) => {
        enabled.push({ name, enabled: en })
      },
    })
    await registry.deployStaff('s1', 'staff-coder')
    const result = await registry.deployStaff('s1', 'staff-coder')
    assert.equal(result.deployed, false)
    assert.equal(result.reason, 'already deployed')
    assert.deepEqual(enabled, [{ name: 'staff-coder', enabled: true }])
  })

  it('undeploys staff via agentTeams/setEnabled', async () => {
    const enabled = []
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async ({ name, enabled: en }) => {
        enabled.push({ name, enabled: en })
      },
    })
    await registry.deployStaff('s1', 'staff-coder')
    const result = await registry.undeployStaff('s1', 'staff-coder')
    assert.equal(result.undeployed, true)
    assert.deepEqual(enabled, [
      { name: 'staff-coder', enabled: true },
      { name: 'staff-coder', enabled: false },
    ])
    assert.deepEqual(registry.deployedStaff('s1'), [])
  })

  it('routes subtask to deployed staff via subagents/prompt', async () => {
    const prompts = []
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async () => {},
      promptSubagent: async ({ agentId, line }) => {
        prompts.push({ agentId, line })
        return { ok: true, response: 'done' }
      },
    })
    await registry.deployStaff('s1', 'staff-coder')
    const result = await registry.routeSubtask('s1', 'staff-coder', 'find auth logic')
    assert.equal(result.ok, true)
    assert.deepEqual(prompts, [{ agentId: 'staff-coder', line: 'find auth logic' }])
  })

  it('rejects subtask to undeployed staff', async () => {
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async () => {},
      promptSubagent: async () => ({}),
    })
    await assert.rejects(
      () => registry.routeSubtask('s1', 'staff-coder', 'do something'),
      /not deployed/
    )
  })

  it('creates a goal via goals/create', async () => {
    const goals = []
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async () => {},
      createGoal: async (g) => {
        goals.push(g)
        return { goalId: 'g1', ...g }
      },
    })
    await registry.deployStaff('s1', 'staff-coder')
    const result = await registry.createGoal('s1', 'staff-coder', {
      title: 'Add login form',
      body: 'Implement the login form component',
    })
    assert.equal(result.goalId, 'g1')
    assert.equal(goals[0].title, 'Add login form')
    assert.equal(goals[0].staffId, 'staff-coder')
  })

  it('completes a goal via goals/complete', async () => {
    const completed = []
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async () => {},
      completeGoal: async ({ goalId }) => {
        completed.push(goalId)
        return { goalId, status: 'complete' }
      },
    })
    const result = await registry.completeGoal('g1')
    assert.equal(result.status, 'complete')
    assert.deepEqual(completed, ['g1'])
  })

  it('throws when subagents service missing for routeSubtask', async () => {
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async () => {},
    })
    await registry.deployStaff('s1', 'staff-coder')
    await assert.rejects(() => registry.routeSubtask('s1', 'staff-coder', 'x'), /subagents service not available/)
  })

  it('throws when goals service missing for createGoal', async () => {
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async () => {},
    })
    await registry.deployStaff('s1', 'staff-coder')
    await assert.rejects(() => registry.createGoal('s1', 'staff-coder', { title: 't' }), /goals service not available/)
  })
})
