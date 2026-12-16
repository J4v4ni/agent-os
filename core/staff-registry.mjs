/**
 * Staff registry: loads the default staff roster and deploys staff agents
 * through dsh primitives (agentTeams/setEnabled, subagents/prompt, goals/*).
 * All dsh remote calls go through injected services, never direct dsh internals.
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** Load the staff roster from config. */
export function loadStaffRoster(repoRoot) {
  const path = resolve(repoRoot, 'departments', 'default', 'config', 'staff-roster.json')
  return JSON.parse(readFileSync(path, 'utf8'))
}

/** Look up a staff type by id. */
export function findStaff(roster, staffId) {
  return roster.staff.find((s) => s.id === staffId) ?? null
}

/** List all staff types. */
export function listStaff(roster) {
  return roster.staff
}

/**
 * Create a staff registry bound to dsh services.
 *
 * @param {Object} adapter - dsh adapter (createDshAdapter)
 * @param {Object} services - optional dsh service clients
 * @param {Function} services.setAgentTeamEnabled - agentTeams/setEnabled wrapper
 * @param {Function} services.promptSubagent - subagents/prompt wrapper
 * @param {Function} services.createGoal - goals/create wrapper
 * @param {Function} services.completeGoal - goals/complete wrapper
 * @param {string} repoRoot - repository root
 */
export function createStaffRegistry(adapter, services = {}, repoRoot = process.cwd()) {
  const log = adapter.logger('staff-registry')
  const roster = loadStaffRoster(repoRoot)
  const { setAgentTeamEnabled, promptSubagent, createGoal, completeGoal } = services

  const activeStaff = new Map() // sessionId -> Set of staffIds

  return {
    name: 'staff-registry',
    roster,

    /** List available staff types. */
    listStaff() {
      return listStaff(roster)
    },

    /** Look up a staff type by id. */
    findStaff(staffId) {
      return findStaff(roster, staffId)
    },

    /**
     * Deploy a staff type to a session. Enables the agent team for that staff
     * role via agentTeams/setEnabled. Returns the staff record.
     */
    async deployStaff(sessionId, staffId) {
      const staff = findStaff(roster, staffId)
      if (!staff) {
        throw new Error(`unknown staff id: ${staffId}`)
      }

      if (!setAgentTeamEnabled) {
        log.warn('staff-deploy-no-service', { sessionId, staffId })
        return { sessionId, staffId, deployed: false, reason: 'agentTeams service not available' }
      }

      const key = sessionId
      if (!activeStaff.has(key)) activeStaff.set(key, new Set())
      const sessionStaff = activeStaff.get(key)
      if (sessionStaff.has(staffId)) {
        return { sessionId, staffId, deployed: false, reason: 'already deployed' }
      }

      await setAgentTeamEnabled({ name: staffId, enabled: true })
      sessionStaff.add(staffId)
      log.info('staff-deployed', { sessionId, staffId, role: staff.role })
      return { sessionId, staffId, deployed: true, staff }
    },

    /** Undeploy a staff type from a session. */
    async undeployStaff(sessionId, staffId) {
      const sessionStaff = activeStaff.get(sessionId)
      if (!sessionStaff || !sessionStaff.has(staffId)) {
        return { sessionId, staffId, undeployed: false, reason: 'not deployed' }
      }

      if (setAgentTeamEnabled) {
        await setAgentTeamEnabled({ name: staffId, enabled: false })
      }
      sessionStaff.delete(staffId)
      log.info('staff-undeployed', { sessionId, staffId })
      return { sessionId, staffId, undeployed: true }
    },

    /** List staff currently deployed to a session. */
    deployedStaff(sessionId) {
      const set = activeStaff.get(sessionId)
      if (!set) return []
      return [...set].map((id) => findStaff(roster, id)).filter(Boolean)
    },

    /**
     * Route a subtask to a deployed staff member via subagents/prompt.
     * Returns the subagent's response.
     */
    async routeSubtask(sessionId, staffId, prompt, options = {}) {
      const staff = findStaff(roster, staffId)
      if (!staff) {
        throw new Error(`unknown staff id: ${staffId}`)
      }
      const sessionStaff = activeStaff.get(sessionId)
      if (!sessionStaff || !sessionStaff.has(staffId)) {
        throw new Error(`staff ${staffId} not deployed to session ${sessionId}`)
      }
      if (!promptSubagent) {
        throw new Error('subagents service not available')
      }
      const result = await promptSubagent({
        agentId: staffId,
        line: prompt,
        ...options,
      })
      log.info('staff-subtask-routed', { sessionId, staffId })
      return result
    },

    /**
     * Create a goal for a staff member's work via goals/create.
     */
    async createGoal(sessionId, staffId, goal) {
      const staff = findStaff(roster, staffId)
      if (!staff) {
        throw new Error(`unknown staff id: ${staffId}`)
      }
      if (!createGoal) {
        throw new Error('goals service not available')
      }
      const result = await createGoal({
        sessionId,
        staffId,
        title: goal.title ?? '',
        body: goal.body ?? '',
        status: 'active',
      })
      log.info('staff-goal-created', { sessionId, staffId })
      return result
    },

    /** Complete a goal via goals/complete. */
    async completeGoal(goalId) {
      if (!completeGoal) {
        throw new Error('goals service not available')
      }
      const result = await completeGoal({ goalId })
      log.info('staff-goal-completed', { goalId })
      return result
    },
  }
}

export default { loadStaffRoster, findStaff, listStaff, createStaffRegistry }
