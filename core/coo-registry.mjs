/**
 * COO team registry: loads the COO team roster and deploys COO team members
 * for top-level/global edits to the harness. Separate from Staff who work
 * on user projects.
 *
 * All dsh remote calls go through injected services, never direct dsh internals.
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export function loadCOOTeamRoster(repoRoot) {
  const path = resolve(repoRoot, 'departments', 'default', 'config', 'coo-team-roster.json')
  return JSON.parse(readFileSync(path, 'utf8'))
}

export function findCOOTeamMember(roster, memberId) {
  return roster.cooTeam.find((m) => m.id === memberId) ?? null
}

export function listCOOTeam(roster) {
  return roster.cooTeam
}

/**
 * Create a COO team registry bound to dsh services.
 *
 * @param {Object} adapter - dsh adapter (createDshAdapter)
 * @param {Object} services - optional dsh service clients
 * @param {Function} services.setAgentTeamEnabled - agentTeams/setEnabled wrapper
 * @param {Function} services.promptSubagent - subagents/prompt wrapper
 * @param {Function} services.createGoal - goals/create wrapper
 * @param {Function} services.completeGoal - goals/complete wrapper
 * @param {string} repoRoot - repository root
 */
export function createCOORegistry(adapter, services = {}, repoRoot = process.cwd()) {
  const log = adapter.logger('coo-registry')
  const roster = loadCOOTeamRoster(repoRoot)
  const { setAgentTeamEnabled, promptSubagent, createGoal, completeGoal } = services

  const activeTeam = new Map() // sessionId -> Set of memberIds

  return {
    name: 'coo-registry',
    roster,

    /** List available COO team members. */
    listCOOTeam() {
      return listCOOTeam(roster)
    },

    /** Look up a COO team member by id. */
    findCOOTeamMember(memberId) {
      return findCOOTeamMember(roster, memberId)
    },

    /**
     * Deploy a COO team member to a session for top-level/global edits.
     * Enables the agent team for that member via agentTeams/setEnabled.
     */
    async deployCOOTeamMember(sessionId, memberId) {
      const member = findCOOTeamMember(roster, memberId)
      if (!member) {
        throw new Error(`unknown COO team member id: ${memberId}`)
      }

      if (!setAgentTeamEnabled) {
        log.warn('coo-team-deploy-no-service', { sessionId, memberId })
        return { sessionId, memberId, deployed: false, reason: 'agentTeams service not available' }
      }

      const key = sessionId
      if (!activeTeam.has(key)) activeTeam.set(key, new Set())
      const sessionTeam = activeTeam.get(key)
      if (sessionTeam.has(memberId)) {
        return { sessionId, memberId, deployed: false, reason: 'already deployed' }
      }

      await setAgentTeamEnabled({ name: memberId, enabled: true })
      sessionTeam.add(memberId)
      log.info('coo-team-member-deployed', { sessionId, memberId, role: member.role, scope: member.scope })
      return { sessionId, memberId, deployed: true, member }
    },

    /** Undeploy a COO team member from a session. */
    async undeployCOOTeamMember(sessionId, memberId) {
      const sessionTeam = activeTeam.get(sessionId)
      if (!sessionTeam || !sessionTeam.has(memberId)) {
        return { sessionId, memberId, undeployed: false, reason: 'not deployed' }
      }

      if (setAgentTeamEnabled) {
        await setAgentTeamEnabled({ name: memberId, enabled: false })
      }
      sessionTeam.delete(memberId)
      log.info('coo-team-member-undeployed', { sessionId, memberId })
      return { sessionId, memberId, undeployed: true }
    },

    /** List COO team members currently deployed to a session. */
    deployedCOOTeam(sessionId) {
      const set = activeTeam.get(sessionId)
      if (!set) return []
      return [...set].map((id) => findCOOTeamMember(roster, id)).filter(Boolean)
    },

    /**
     * Route a global-edit subtask to a deployed COO team member via subagents/prompt.
     * Returns the subagent's response.
     */
    async routeGlobalEdit(sessionId, memberId, prompt, options = {}) {
      const member = findCOOTeamMember(roster, memberId)
      if (!member) {
        throw new Error(`unknown COO team member id: ${memberId}`)
      }
      const sessionTeam = activeTeam.get(sessionId)
      if (!sessionTeam || !sessionTeam.has(memberId)) {
        throw new Error(`COO team member ${memberId} not deployed to session ${sessionId}`)
      }
      if (!promptSubagent) {
        throw new Error('subagents service not available')
      }
      const result = await promptSubagent({
        agentId: memberId,
        line: prompt,
        ...options,
      })
      log.info('coo-global-edit-routed', { sessionId, memberId, scope: member.scope })
      return result
    },

    /**
     * Create a goal for a COO team member's global edit work via goals/create.
     */
    async createGoal(sessionId, memberId, goal) {
      const member = findCOOTeamMember(roster, memberId)
      if (!member) {
        throw new Error(`unknown COO team member id: ${memberId}`)
      }
      if (!createGoal) {
        throw new Error('goals service not available')
      }
      const result = await createGoal({
        sessionId,
        memberId,
        title: goal.title ?? '',
        body: goal.body ?? '',
        status: 'active',
      })
      log.info('coo-team-goal-created', { sessionId, memberId })
      return result
    },

    /** Complete a goal via goals/complete. */
    async completeGoal(goalId) {
      if (!completeGoal) {
        throw new Error('goals service not available')
      }
      const result = await completeGoal({ goalId })
      log.info('coo-team-goal-completed', { goalId })
      return result
    },
  }
}

export default { loadCOOTeamRoster, findCOOTeamMember, listCOOTeam, createCOORegistry }
