import { checkBudget, computeCostUsd, recordModelCall } from '../core/budget.mjs'
import { classifyBlock, formatBlockNote } from '../core/block-report.mjs'

/**
 * Tools a Manager step may call in Plan mode. Closed allowlist: reads,
 * searches, web research, skills, plan review, user questions. Every other
 * tool is denied.
 */
export const MANAGER_TOOLS = Object.freeze([
  'read',
  'read_image',
  'glob',
  'grep',
  'web_search',
  'web_fetch',
  'skill',
  'ask_user_question',
  'exit_plan_mode',
  'get_goal',
  'working_directory',
  'list_agents',
  'session_search',
  'session_trace',
  'session_event_read',
  'session_event_search',
  'session_event_trace',
  'cordis_inspect_list',
  'cordis_inspect_query',
])

export const PLAN_MODE_DENIAL
  = 'Plan mode is on (read-only), so this session runs the Manager, which may only read and research. '
  + 'This tool is blocked by policy and no files were modified. Switch the session to Build mode (Staff) '
  + 'to make changes; do not claim or imply that any file was edited.'

export function createManager(adapter, config = {}) {
  const repoRoot = config.repoRoot ?? process.cwd()
  const log = adapter.logger('manager')

  return {
    name: 'manager',
    mode: 'plan',

    /**
     * Read whether a session is in Plan mode. Falls back to the session
     * projection when the planMode service is not directly available.
     */
    isPlanMode(agent) {
      if (agent === undefined) return false
      const direct = adapter.get('planMode')
      if (direct !== undefined) {
        try {
          const state = direct.get(agent)
          return state?.active === true || state?.pending === true
        } catch {
          // fall through to projection
        }
      }
      const projections = adapter.get('sessionProjections')
      if (projections === undefined) return false
      try {
        const state = projections.stateOf(agent.session, 'plan')
        if (state === null || typeof state !== 'object') return false
        const pending = state.running?.wanted ?? state.wanted
        if (pending === true || state.pending === true) return true
        return state.active === true
      } catch {
        return false
      }
    },

    /**
     * Enforce Plan mode at tool execution: deny any tool not in the
     * Manager allowlist when Plan mode is active.
     */
    enforcePlanMode(exec, next) {
      const allowed = new Set(MANAGER_TOOLS)
      if (exec.agent === undefined || allowed.has(exec.name)) return next()
      if (!this.isPlanMode(exec.agent)) return next()
      return {
        kind: 'deny',
        reason: PLAN_MODE_DENIAL,
        info: { name: 'agent-os', code: 'PLAN_MODE_TOOL_BLOCKED' },
      }
    },

    /**
     * Append a block report to a denied tool result so the agent tells the
     * user what stopped the call and how to unblock it.
     */
    reportBlock(exec, result, decision) {
      const report = classifyBlock({
        tool: exec?.name,
        message: result?.error?.message,
        code: result?.error?.info?.code,
      })
      if (report === null) return decision
      const base = Array.isArray(decision?.content)
        ? decision.content
        : Array.isArray(result?.content) ? result.content : []
      return {
        ...decision,
        content: [...base, { type: 'text', text: formatBlockNote(report) }],
      }
    },

    /**
     * Budget gate before a paid model call. Free models inherit limits.
     * Returns { allowed, mode, reason, spend? }.
     */
    checkBudget(runId, modelInfo, currentRunSpendUsd = 0) {
      return checkBudget({
        repoRoot,
        runId,
        modelInfo,
        currentRunSpendUsd,
      })
    },

    /**
     * Compute USD cost from token usage and model pricing.
     */
    computeCostUsd(usage, pricing) {
      return computeCostUsd(usage, pricing)
    },

    /**
     * Record a redacted model call to logs/model_calls.jsonl.
     */
    recordModelCall(entry) {
      return recordModelCall(repoRoot, entry)
    },

    /**
     * Build a Manager plan object. One page, in the owner's words.
     */
    buildPlan({
      goal,
      readFirst,
      changes,
      acceptanceCheck,
      risks,
      handoff,
      outOfScope,
    }) {
      return {
        kind: 'manager-plan',
        createdAt: new Date().toISOString(),
        goal,
        readFirst: readFirst ?? [],
        changes: changes ?? [],
        acceptanceCheck: acceptanceCheck ?? '',
        risks: risks ?? [],
        handoff: handoff ?? [],
        outOfScope: outOfScope ?? '',
      }
    },
  }
}

export default { name: 'manager', createManager, MANAGER_TOOLS, PLAN_MODE_DENIAL }
