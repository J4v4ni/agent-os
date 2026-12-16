/**
 * Global COO staff registry. These roles maintain workspace-wide capabilities
 * and provision projects; project implementation staff are registered separately.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export function loadCOOTeamRoster(repoRoot) {
  return JSON.parse(readFileSync(resolve(repoRoot, 'agents', 'coo', 'staff-roster.json'), 'utf8'))
}
export function findCOOTeamMember(roster, memberId) {
  return roster.cooTeam.find((member) => member.id === memberId) ?? null
}
export function listCOOTeam(roster) {
  return roster.cooTeam
}

export function createCOORegistry(adapter, services = {}, repoRoot = process.cwd()) {
  const log = adapter.logger('coo-registry')
  const roster = loadCOOTeamRoster(repoRoot)
  const { setAgentTeamEnabled, promptSubagent, createGoal, completeGoal } = services
  const activeTeam = new Map()
  return {
    name: 'coo-registry',
    roster,
    listCOOTeam: () => listCOOTeam(roster),
    findCOOTeamMember: (id) => findCOOTeamMember(roster, id),
    async deployCOOTeamMember(sessionId, memberId) {
      const member = findCOOTeamMember(roster, memberId)
      if (!member) throw new Error(`unknown COO team member id: ${memberId}`)
      if (!setAgentTeamEnabled) {
        log.warn('coo-team-deploy-no-service', { sessionId, memberId })
        return { sessionId, memberId, deployed: false, reason: 'agentTeams service not available' }
      }
      if (!activeTeam.has(sessionId)) activeTeam.set(sessionId, new Set())
      const team = activeTeam.get(sessionId)
      if (team.has(memberId)) return { sessionId, memberId, deployed: false, reason: 'already deployed' }
      await setAgentTeamEnabled({ name: memberId, enabled: true })
      team.add(memberId)
      log.info('coo-team-member-deployed', { sessionId, memberId, role: member.role, scope: member.scope })
      return { sessionId, memberId, deployed: true, member }
    },
    async undeployCOOTeamMember(sessionId, memberId) {
      const team = activeTeam.get(sessionId)
      if (!team?.has(memberId)) return { sessionId, memberId, undeployed: false, reason: 'not deployed' }
      if (setAgentTeamEnabled) await setAgentTeamEnabled({ name: memberId, enabled: false })
      team.delete(memberId)
      log.info('coo-team-member-undeployed', { sessionId, memberId })
      return { sessionId, memberId, undeployed: true }
    },
    deployedCOOTeam(sessionId) {
      return [...(activeTeam.get(sessionId) ?? [])].map((id) => findCOOTeamMember(roster, id)).filter(Boolean)
    },
    async routeGlobalEdit(sessionId, memberId, prompt, options = {}) {
      const member = findCOOTeamMember(roster, memberId)
      if (!member) throw new Error(`unknown COO team member id: ${memberId}`)
      if (!activeTeam.get(sessionId)?.has(memberId)) {
        throw new Error(`COO team member ${memberId} not deployed to session ${sessionId}`)
      }
      if (!promptSubagent) throw new Error('subagents service not available')
      const result = await promptSubagent({ agentId: memberId, line: prompt, ...options })
      log.info('coo-global-edit-routed', { sessionId, memberId, scope: member.scope })
      return result
    },
    async createGoal(sessionId, memberId, goal) {
      const member = findCOOTeamMember(roster, memberId)
      if (!member) throw new Error(`unknown COO team member id: ${memberId}`)
      if (!createGoal) throw new Error('goals service not available')
      const result = await createGoal({
        sessionId, memberId, title: goal.title ?? '', body: goal.body ?? '', status: 'active',
      })
      log.info('coo-team-goal-created', { sessionId, memberId })
      return result
    },
    async completeGoal(goalId) {
      if (!completeGoal) throw new Error('goals service not available')
      const result = await completeGoal({ goalId })
      log.info('coo-team-goal-completed', { goalId })
      return result
    },
  }
}
export default { loadCOOTeamRoster, findCOOTeamMember, listCOOTeam, createCOORegistry }
