import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { loadCOOTeamRoster, findCOOTeamMember, listCOOTeam, createCOORegistry } from '../core/coo-registry.mjs'

const repoRoot = process.cwd()

describe('COO team roster', () => {
  it('loads the COO team roster', () => {
    const roster = loadCOOTeamRoster(repoRoot)
    assert.equal(roster.name, 'default-coo-team-roster')
    assert.ok(Array.isArray(roster.cooTeam))
    assert.equal(roster.cooTeam.length, 3)
  })

  it('lists all COO team members', () => {
    const roster = loadCOOTeamRoster(repoRoot)
    const ids = listCOOTeam(roster).map((m) => m.id)
    assert.deepEqual(ids.sort(), ['coo-build-lead', 'coo-config-lead', 'coo-tools-lead'])
  })

  it('finds COO team member by id', () => {
    const roster = loadCOOTeamRoster(repoRoot)
    const lead = findCOOTeamMember(roster, 'coo-build-lead')
    assert.ok(lead)
    assert.equal(lead.role, 'build-engineer')
    assert.equal(lead.scope, 'global-build')
    assert.ok(lead.tools.includes('write'))
    assert.ok(lead.tools.includes('edit'))

    const configLead = findCOOTeamMember(roster, 'coo-config-lead')
    assert.ok(configLead)
    assert.equal(configLead.role, 'config-engineer')
    assert.equal(configLead.scope, 'global-config')
  })

  it('returns null for unknown COO team member id', () => {
    const roster = loadCOOTeamRoster(repoRoot)
    assert.equal(findCOOTeamMember(roster, 'coo-nonexistent'), null)
  })
})

describe('COO team registry', () => {
  function makeRegistry(services = {}) {
    const adapter = {
      logger: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
    }
    const registry = createCOORegistry(adapter, services, repoRoot)
    return { registry }
  }

  it('lists COO team from the registry', () => {
    const { registry } = makeRegistry()
    const ids = registry.listCOOTeam().map((m) => m.id)
    assert.deepEqual(ids.sort(), ['coo-build-lead', 'coo-config-lead', 'coo-tools-lead'])
  })

  it('finds COO team member from the registry', () => {
    const { registry } = makeRegistry()
    const toolsLead = registry.findCOOTeamMember('coo-tools-lead')
    assert.ok(toolsLead)
    assert.equal(toolsLead.role, 'tooling-engineer')
  })

  it('deploys COO team member via agentTeams/setEnabled', async () => {
    const enabled = []
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async ({ name, enabled: en }) => {
        enabled.push({ name, enabled: en })
      },
    })
    const result = await registry.deployCOOTeamMember('s1', 'coo-build-lead')
    assert.equal(result.deployed, true)
    assert.equal(result.member.id, 'coo-build-lead')
    assert.deepEqual(enabled, [{ name: 'coo-build-lead', enabled: true }])
    assert.equal(registry.deployedCOOTeam('s1')[0].id, 'coo-build-lead')
  })

  it('rejects deploying unknown COO team member', async () => {
    const { registry } = makeRegistry()
    await assert.rejects(() => registry.deployCOOTeamMember('s1', 'coo-nonexistent'), /unknown COO team member id/)
  })

  it('reports already deployed without re-enabling', async () => {
    const enabled = []
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async ({ name, enabled: en }) => {
        enabled.push({ name, enabled: en })
      },
    })
    await registry.deployCOOTeamMember('s1', 'coo-build-lead')
    const result = await registry.deployCOOTeamMember('s1', 'coo-build-lead')
    assert.equal(result.deployed, false)
    assert.equal(result.reason, 'already deployed')
    assert.deepEqual(enabled, [{ name: 'coo-build-lead', enabled: true }])
  })

  it('undeploys COO team member via agentTeams/setEnabled', async () => {
    const enabled = []
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async ({ name, enabled: en }) => {
        enabled.push({ name, enabled: en })
      },
    })
    await registry.deployCOOTeamMember('s1', 'coo-build-lead')
    const result = await registry.undeployCOOTeamMember('s1', 'coo-build-lead')
    assert.equal(result.undeployed, true)
    assert.deepEqual(enabled, [
      { name: 'coo-build-lead', enabled: true },
      { name: 'coo-build-lead', enabled: false },
    ])
    assert.equal(registry.deployedCOOTeam('s1').length, 0)
  })

  it('routes global edit to deployed COO team member via subagents/prompt', async () => {
    const prompts = []
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async () => {},
      promptSubagent: async ({ agentId, line }) => {
        prompts.push({ agentId, line })
        return { ok: true, response: 'global edit done' }
      },
    })
    await registry.deployCOOTeamMember('s1', 'coo-config-lead')
    const result = await registry.routeGlobalEdit('s1', 'coo-config-lead', 'update budget cap to $10')
    assert.equal(result.ok, true)
    assert.deepEqual(prompts, [{ agentId: 'coo-config-lead', line: 'update budget cap to $10' }])
  })

  it('rejects global edit to undeployed COO team member', async () => {
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async () => {},
      promptSubagent: async () => ({}),
    })
    await assert.rejects(
      () => registry.routeGlobalEdit('s1', 'coo-build-lead', 'do something'),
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
    await registry.deployCOOTeamMember('s1', 'coo-tools-lead')
    const result = await registry.createGoal('s1', 'coo-tools-lead', {
      title: 'Upgrade build pipeline',
      body: 'Replace the old build tool with a faster one',
    })
    assert.equal(result.goalId, 'g1')
    assert.equal(goals[0].title, 'Upgrade build pipeline')
    assert.equal(goals[0].memberId, 'coo-tools-lead')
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

  it('throws when subagents service missing for routeGlobalEdit', async () => {
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async () => {},
    })
    await registry.deployCOOTeamMember('s1', 'coo-build-lead')
    await assert.rejects(() => registry.routeGlobalEdit('s1', 'coo-build-lead', 'x'), /subagents service not available/)
  })

  it('throws when goals service missing for createGoal', async () => {
    const { registry } = makeRegistry({
      setAgentTeamEnabled: async () => {},
    })
    await registry.deployCOOTeamMember('s1', 'coo-build-lead')
    await assert.rejects(() => registry.createGoal('s1', 'coo-build-lead', { title: 't' }), /goals service not available/)
  })
})
