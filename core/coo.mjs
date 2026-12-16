/**
 * COO agent — top-most level of command in the coding process.
 * Oversees the entire harness, all build tools, all coding tools.
 * Approves or rejects Manager plans before Staff executes.
 * Deploys Managers to sessions. Oversees Staff project lifecycle.
 * The COO's own team makes top-level/global edits to the harness itself.
 */

import { checkBudget, computeCostUsd, recordModelCall } from '../core/budget.mjs'

/**
 * COO decision on a Manager plan.
 * @typedef {{ action: 'approve' | 'reject' | 'request_changes', reason?: string, conditions?: string[] }} COODecision
 */

export function createCOO(adapter, config = {}) {
  const repoRoot = config.repoRoot ?? process.cwd()
  const log = adapter.logger('coo')

  const deployedManagers = new Map() // sessionId -> { deployedAt, planCount }
  const approvedPlans = new Map() // planId -> { plan, decision, decidedAt }
  const globalEdits = new Map() // editId -> { change, appliedAt, appliedBy }
  let editCounter = 0

  return {
    name: 'coo',
    mode: 'oversight',

    /**
     * Approve or reject a Manager plan before Staff executes it.
     * Returns a COODecision. Approved plans are recorded and can be
     * handed to Staff for execution.
     */
    decidePlan(plan, managerSessionId) {
      const decision = {
        action: 'approve',
        reason: 'Plan accepted. Staff may execute in Build mode.',
        conditions: [],
        decidedAt: new Date().toISOString(),
        decidedBy: 'coo',
        managerSessionId,
      }

      // Basic validation: a plan must have a goal and at least one handoff step
      if (!plan || !plan.goal) {
        decision.action = 'reject'
        decision.reason = 'Plan missing goal. Manager must define a goal.'
        return decision
      }
      if (!plan.handoff || plan.handoff.length === 0) {
        decision.action = 'reject'
        decision.reason = 'Plan missing handoff steps. Manager must define work for Staff.'
        return decision
      }
      if (!plan.acceptanceCheck) {
        decision.action = 'request_changes'
        decision.reason = 'Plan missing acceptance check. Define how success is measured.'
        decision.conditions = ['Add an acceptance check before Staff can execute.']
        return decision
      }

      const planId = `plan-${Date.now()}`
      approvedPlans.set(planId, { plan, decision, decidedAt: decision.decidedAt })
      log.info('coo-plan-approved', { planId, managerSessionId, goal: plan.goal })
      return { ...decision, planId }
    },

    /**
     * Deploy a Manager to a session (Plan mode).
     */
    async deployManager(sessionId) {
      if (deployedManagers.has(sessionId)) {
        return { sessionId, deployed: false, reason: 'manager already deployed' }
      }
      deployedManagers.set(sessionId, { deployedAt: new Date().toISOString(), planCount: 0 })
      log.info('coo-manager-deployed', { sessionId })
      return { sessionId, deployed: true }
    },

    /**
     * Undeploy a Manager from a session.
     */
    async undeployManager(sessionId) {
      if (!deployedManagers.has(sessionId)) {
        return { sessionId, undeployed: false, reason: 'manager not deployed' }
      }
      deployedManagers.delete(sessionId)
      log.info('coo-manager-undeployed', { sessionId })
      return { sessionId, undeployed: true }
    },

    /** Check whether a Manager is deployed to a session. */
    isManagerDeployed(sessionId) {
      return deployedManagers.has(sessionId)
    },

    /**
     * Record a plan count increment for a deployed Manager session.
     */
    recordPlan(sessionId) {
      if (deployedManagers.has(sessionId)) {
        const m = deployedManagers.get(sessionId)
        m.planCount = (m.planCount ?? 0) + 1
      }
    },

    /**
     * COO team makes a top-level/global edit to the harness itself.
     * These are changes to build config, coding tools, harness code —
     * not user project code. Logged for audit.
     */
    async globalEdit(change, appliedBy) {
      const editId = `global-edit-${++editCounter}`
      const record = {
        editId,
        change,
        appliedBy,
        appliedAt: new Date().toISOString(),
        status: 'recorded',
      }
      globalEdits.set(editId, record)
      log.info('coo-global-edit', { editId, appliedBy, change: typeof change === 'string' ? change.slice(0, 200) : change })
      return record
    },

    /** List all recorded global edits (audit trail). */
    listGlobalEdits() {
      return [...globalEdits.values()]
    },

    /**
     * Budget gate for COO-level decisions (paid model calls the COO makes).
     * COO typically runs on a free model; paid calls are capped.
     */
    checkBudget(runId, modelInfo, currentRunSpendUsd = 0) {
      return checkBudget({ repoRoot, runId, modelInfo, currentRunSpendUsd })
    },

    /** Compute USD cost from token usage and model pricing. */
    computeCostUsd(usage, pricing) {
      return computeCostUsd(usage, pricing)
    },

    /** Record a redacted model call to logs/model_calls.jsonl. */
    recordModelCall(entry) {
      return recordModelCall(repoRoot, entry)
    },

    /**
     * COO oversight of the Staff project lifecycle.
     * Confirms Staff has created a project folder and populated templates
     * before handoff to project managers.
     */
    confirmProjectLifecycle(projectId, { folderCreated, templatesPopulated, handedOff }) {
      const record = {
        projectId,
        folderCreated: Boolean(folderCreated),
        templatesPopulated: Boolean(templatesPopulated),
        handedOff: Boolean(handedOff),
        confirmedAt: new Date().toISOString(),
        confirmedBy: 'coo',
      }
      log.info('coo-project-lifecycle-confirmed', record)
      return record
    },

    /**
     * Get COO oversight summary — who is deployed, how many plans, global edits.
     */
    oversightSummary() {
      return {
        managersDeployed: deployedManagers.size,
        managerSessions: [...deployedManagers.keys()],
        plansApproved: approvedPlans.size,
        globalEdits: globalEdits.size,
        repoRoot,
      }
    },
  }
}

export default { name: 'coo', createCOO }
