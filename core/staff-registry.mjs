/**
 * Project Staff registry. These agents are scoped to the active project.
 * Workspace provisioning and shared-resource maintenance belong to COO staff.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export function loadStaffRoster(repoRoot) {
  return JSON.parse(readFileSync(resolve(repoRoot, 'agents', 'project', 'staff-roster.json'), 'utf8'))
}
export function findStaff(roster, staffId) {
  return roster.staff.find((staff) => staff.id === staffId) ?? null
}
export function listStaff(roster) {
  return roster.staff
}

export function createStaffRegistry(adapter, services = {}, repoRoot = process.cwd()) {
  const log = adapter.logger('staff-registry')
  const roster = loadStaffRoster(repoRoot)
  const { setAgentTeamEnabled, promptSubagent, createGoal, completeGoal } = services
  const activeStaff = new Map()
  return {
    name: 'staff-registry',
    roster,
    listStaff: () => listStaff(roster),
    findStaff: (id) => findStaff(roster, id),
    async deployStaff(sessionId, staffId) {
      const staff = findStaff(roster, staffId)
      if (!staff) throw new Error(`unknown staff id: ${staffId}`)
      if (!setAgentTeamEnabled) {
        log.warn('staff-deploy-no-service', { sessionId, staffId })
        return { sessionId, staffId, deployed: false, reason: 'agentTeams service not available' }
      }
      if (!activeStaff.has(sessionId)) activeStaff.set(sessionId, new Set())
      const team = activeStaff.get(sessionId)
      if (team.has(staffId)) return { sessionId, staffId, deployed: false, reason: 'already deployed' }
      await setAgentTeamEnabled({ name: staffId, enabled: true })
      team.add(staffId)
      log.info('project-staff-deployed', { sessionId, staffId, role: staff.role })
      return { sessionId, staffId, deployed: true, staff }
    },
    async undeployStaff(sessionId, staffId) {
      const team = activeStaff.get(sessionId)
      if (!team?.has(staffId)) return { sessionId, staffId, undeployed: false, reason: 'not deployed' }
      if (setAgentTeamEnabled) await setAgentTeamEnabled({ name: staffId, enabled: false })
      team.delete(staffId)
      log.info('project-staff-undeployed', { sessionId, staffId })
      return { sessionId, staffId, undeployed: true }
    },
    deployedStaff(sessionId) {
      return [...(activeStaff.get(sessionId) ?? [])].map((id) => findStaff(roster, id)).filter(Boolean)
    },
    async routeSubtask(sessionId, staffId, prompt, options = {}) {
      const staff = findStaff(roster, staffId)
      if (!staff) throw new Error(`unknown staff id: ${staffId}`)
      if (!activeStaff.get(sessionId)?.has(staffId)) {
        throw new Error(`staff ${staffId} not deployed to session ${sessionId}`)
      }
      if (!promptSubagent) throw new Error('subagents service not available')
      const result = await promptSubagent({ agentId: staffId, line: prompt, ...options })
      log.info('project-staff-subtask-routed', { sessionId, staffId })
      return result
    },
    async createGoal(sessionId, staffId, goal) {
      const staff = findStaff(roster, staffId)
      if (!staff) throw new Error(`unknown staff id: ${staffId}`)
      if (!createGoal) throw new Error('goals service not available')
      const result = await createGoal({
        sessionId, staffId, title: goal.title ?? '', body: goal.body ?? '', status: 'active',
      })
      log.info('project-staff-goal-created', { sessionId, staffId })
      return result
    },
    async completeGoal(goalId) {
      if (!completeGoal) throw new Error('goals service not available')
      const result = await completeGoal({ goalId })
      log.info('project-staff-goal-completed', { goalId })
      return result
    },
  }
}
export default { loadStaffRoster, findStaff, listStaff, createStaffRegistry }
