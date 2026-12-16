import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { loadCOOTeamRoster, findCOOTeamMember, listCOOTeam, createCOORegistry } from '../core/coo-registry.mjs'

const repoRoot = process.cwd()
const expectedIds = ['coo-build-lead','coo-config-manager','coo-mcp-manager','coo-project-creator','coo-skills-manager','coo-tools-manager']

describe('Global COO staff roster', () => {
  it('loads the six global staff roles', () => {
    const roster = loadCOOTeamRoster(repoRoot)
    assert.equal(roster.name, 'global-coo-staff-roster')
    assert.equal(roster.cooTeam.length, 6)
  })
  it('separates project provisioning and global capability ownership', () => {
    const roster = loadCOOTeamRoster(repoRoot)
    assert.deepEqual(listCOOTeam(roster).map((m) => m.id).sort(), expectedIds)
    assert.equal(findCOOTeamMember(roster, 'coo-project-creator').scope, 'workspace-project-creation')
    assert.equal(findCOOTeamMember(roster, 'coo-skills-manager').scope, 'global-skills')
    assert.equal(findCOOTeamMember(roster, 'coo-mcp-manager').scope, 'global-mcp')
    assert.equal(findCOOTeamMember(roster, 'coo-tools-manager').scope, 'global-tooling')
    assert.equal(findCOOTeamMember(roster, 'coo-config-manager').scope, 'global-config')
    assert.equal(findCOOTeamMember(roster, 'coo-build-lead').scope, 'global-build')
  })
  it('returns null for an unknown role', () => {
    assert.equal(findCOOTeamMember(loadCOOTeamRoster(repoRoot), 'coo-missing'), null)
  })
})

describe('COO staff registry', () => {
  const makeRegistry = (services = {}) => createCOORegistry({
    logger: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
  }, services, repoRoot)
  it('lists and finds global staff', () => {
    const registry = makeRegistry()
    assert.deepEqual(registry.listCOOTeam().map((m) => m.id).sort(), expectedIds)
    assert.equal(registry.findCOOTeamMember('coo-tools-manager').role, 'tooling-engineer')
  })
  it('deploys and undeploys a global staff member', async () => {
    const calls = []
    const registry = makeRegistry({ setAgentTeamEnabled: async ({ name, enabled }) => calls.push({ name, enabled }) })
    assert.equal((await registry.deployCOOTeamMember('s1', 'coo-build-lead')).deployed, true)
    assert.equal((await registry.undeployCOOTeamMember('s1', 'coo-build-lead')).undeployed, true)
    assert.deepEqual(calls, [{ name: 'coo-build-lead', enabled: true }, { name: 'coo-build-lead', enabled: false }])
  })
  it('rejects unknown and undeployed staff', async () => {
    const registry = makeRegistry({ setAgentTeamEnabled: async () => {}, promptSubagent: async () => ({}) })
    await assert.rejects(() => registry.deployCOOTeamMember('s1', 'coo-missing'), /unknown COO team member id/)
    await assert.rejects(() => registry.routeGlobalEdit('s1', 'coo-tools-manager', 'x'), /not deployed/)
  })
  it('routes global work and creates/completes goals', async () => {
    const prompts = [], goals = [], completed = []
    const registry = makeRegistry({
      setAgentTeamEnabled: async () => {},
      promptSubagent: async ({ agentId, line }) => { prompts.push({ agentId, line }); return { ok: true } },
      createGoal: async (goal) => { goals.push(goal); return { goalId: 'g1', ...goal } },
      completeGoal: async ({ goalId }) => { completed.push(goalId); return { status: 'complete' } },
    })
    await registry.deployCOOTeamMember('s1', 'coo-config-manager')
    assert.equal((await registry.routeGlobalEdit('s1', 'coo-config-manager', 'audit global config')).ok, true)
    assert.deepEqual(prompts, [{ agentId: 'coo-config-manager', line: 'audit global config' }])
    await registry.createGoal('s1', 'coo-config-manager', { title: 'Global config task' })
    assert.equal(goals[0].memberId, 'coo-config-manager')
    assert.equal((await registry.completeGoal('g1')).status, 'complete')
    assert.deepEqual(completed, ['g1'])
  })
})
