/**
 * Agent OS Cordis plugin for @deepseek-ai/dsh.
 * Bridges Agent OS policies into the single dsh runtime without forking dsh:
 * - Runs scripts/pre-compact.ps1 on compaction/start (D-007)
 * - Enforces free-vs-paid budget caps from config/budget.json
 * - Logs redacted model call metrics to logs/model_calls.jsonl
 * - Enforces the Plan-mode (Manager) tool policy: read-only research only
 */

import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { classifyBlock, formatBlockLine, formatBlockNote } from '../../core/block-report.mjs'
import { checkBudget, computeCostUsd, recordModelCall } from '../../core/budget.mjs'
import { attachHarnessLog, createHarnessLog, describeError } from '../../core/harness-log.mjs'
import { hasRtk, wrapCommandWithRtk } from '../../core/rtk.mjs'

export const name = 'agent-os'
export const inject = []

/**
 * Tools a Plan-mode step may call. Plan mode runs the Manager, so this is a
 * closed allowlist: reads, searches, web research, skills, the plan review
 * tool, and user questions. Every other tool (file writes, shell, terminals,
 * jobs, subagents, schedules, goal writes) is denied.
 */
export const PLAN_MODE_TOOLS = Object.freeze([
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

/** Model-facing reason for a denied Plan-mode call. */
export const PLAN_MODE_DENIAL
  = 'Plan mode is on, so this session runs the Manager, which may only read and research. '
  + 'This tool is blocked by policy. Switch the session to Build mode (Staff) to make changes; '
  + 'file edits are done in Build mode, never while planning.'

/**
 * Read whether a session is in Plan mode. The plan-mode service lives inside
 * the agent preset's isolated context, so the shared `plan` projection is the
 * portable source: it folds the session log, so a resumed session is correct
 * from its first tool call.
 *
 * @param ctx - the tools context the policy runs on.
 * @param agent - the agent that issued the call.
 * @returns true when Plan mode is in force or a switch to it is pending.
 */
export function planModeActive(ctx, agent) {
  if (agent === undefined) return false
  const direct = ctx.get('planMode')
  if (direct !== undefined) {
    try {
      const state = direct.get(agent)
      // `active` is the committed mode; `pending` is a selection that the next
      // accepted step commits. Either one being true means plan mode is in force
      // for this step, so a queued `/plan off` cannot open a write early.
      return state?.active === true || state?.pending === true
    } catch {
      // Fall through to the projection.
    }
  }
  const projections = ctx.get('sessionProjections')
  if (projections === undefined) return false
  try {
    const state = projections.stateOf(agent.session, 'plan')
    if (typeof state !== 'object' || state === null) return false
    // The projection hands back the unit state (running/wanted/active); read the
    // same way as the service above so both paths agree.
    const pending = state.running?.wanted ?? state.wanted
    if (pending === true || state.pending === true) return true
    return state.active === true
  } catch {
    return false
  }
}

export function apply(ctx, config = {}) {
  const repoRoot = resolve(config.repoRoot ?? process.cwd())
  const logger = ctx.logger?.('agent-os') ?? console

  // 0. Harness log: everything this process reports is kept on disk, so a UI
  // notice that disappears is still readable in logs/harness.jsonl.
  const log = createHarnessLog({ repoRoot, file: config.logFile ?? 'logs/harness.jsonl' })
  log.info('plugin-load', { repoRoot, node: process.version })
  const detachLog = attachHarnessLog(log)
  ctx.effect?.(() => detachLog, 'agent-os: harness stderr log')

  // 1. Pre-compaction graph refresh (D-007)
  ctx.on?.('compaction/start', () => {
    const script = resolve(repoRoot, 'scripts', 'pre-compact.ps1')
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, repoRoot],
      { stdio: 'ignore', detached: true },
    )
    child.unref()
    logger.info?.('triggered pre-compact.ps1 on compaction/start')
    log.info('compaction-start', { script })
  })

  // 2. Plan mode runs the Manager: deny every tool that is not planning work.
  ctx.inject?.(['tools'], (toolCtx) => {
    const allowed = new Set(PLAN_MODE_TOOLS)

    // A block must be loud and clear at once: one warn line in the harness log
    // and one line on stderr, which the user sees in the server window. The
    // line names the tool, what stopped it, why, and how to unblock it.
    const announceBlock = (phase, exec, report, detail) => {
      log.warn('tool-blocked', {
        phase,
        tool: exec?.name,
        callId: exec?.callId,
        session: exec?.agent?.session,
        block: report.id,
        why: report.why,
        fix: report.fix,
        detail: typeof detail === 'string' ? detail.slice(0, 800) : undefined,
      })
      try {
        process.stderr.write(`[agent-os] ${exec?.name ?? 'tool'}: ${formatBlockLine(report)}\n`)
      } catch {
        // stderr may be gone during shutdown; the log line above stays.
      }
    }
    const source = toolCtx.get('planMode') !== undefined
      ? 'planMode service'
      : toolCtx.get('sessionProjections') !== undefined ? 'plan projection' : 'none'
    logger.info?.(`plan mode tool policy armed (mode source: ${source})`)
    log.info('plan-policy-armed', { source })

    // Tool trace: records every call, its outcome and how long it took. This
    // runs first so a policy denial is recorded with its reason.
    const offTrace = toolCtx.on('tools/pre-execute', async (exec, next) => {
      const started = Date.now()
      const fields = {
        tool: exec.name,
        callId: exec.callId ?? exec.id,
        session: exec.agent?.session,
      }
      // Record the start too, so a tool that hangs or crashes the host leaves a trace.
      log.info('tool-start', fields)
      // A slow call says so in the log while it runs, so the user never has to
      // guess whether the harness is stuck or still working.
      const slow = setTimeout(() => {
        log.warn('tool-slow', { ...fields, afterMs: 15_000, still: 'running' })
      }, 15_000)
      slow.unref?.()
      try {
        const outcome = await next()
        const denied = outcome?.kind === 'deny'
        log.write(denied ? 'warn' : 'info', denied ? 'tool-denied' : 'tool-done', {
          ...fields,
          durationMs: Date.now() - started,
          outcome: outcome?.kind ?? 'ok',
          reason: denied ? outcome.reason : undefined,
        })
        if (denied) {
          const report = classifyBlock({ tool: exec.name, message: outcome.reason, code: outcome.info?.code })
          if (report !== null) announceBlock('pre-execute', exec, report, outcome.reason)
        }
        return outcome
      } catch (error) {
        log.error('tool-failed', {
          ...fields,
          durationMs: Date.now() - started,
          error: describeError(error),
          stack: error instanceof Error ? error.stack : undefined,
        })
        const report = classifyBlock({ tool: exec.name, message: describeError(error) })
        if (report !== null) announceBlock('execute', exec, report, describeError(error))
        throw error
      } finally {
        clearTimeout(slow)
      }
    })
    ctx.effect?.(() => offTrace, 'agent-os: tool trace')

    // Report a failed call the moment it fails (sandbox refusal, approval
    // denial, missing command), and hand the fix to the model in the same
    // result, so the agent tells the user instead of retrying blind.
    const offBlock = toolCtx.on('tools/post-execute', async (exec, result, next) => {
      const decision = await next()
      if (result?.isError !== true) return decision
      const report = classifyBlock({
        tool: exec?.name,
        message: result.error?.message,
        code: result.error?.info?.code,
      })
      if (report === null) return decision
      announceBlock('post-execute', exec, report, result.error?.message)
      if (decision?.kind !== 'accept' || decision.value !== undefined) return decision
      const base = Array.isArray(decision.content)
        ? decision.content
        : Array.isArray(result.content) ? result.content : []
      return { ...decision, content: [...base, { type: 'text', text: formatBlockNote(report) }] }
    })
    ctx.effect?.(() => offBlock, 'agent-os: blocked tool report')
    ctx.effect?.(() => offTrace, 'agent-os: tool trace')
    log.info('block-report-armed', { rules: 9 })

    const off = toolCtx.on('tools/pre-execute', async (exec, next) => {
      if (exec.agent === undefined || allowed.has(exec.name)) return next()
      if (!planModeActive(toolCtx, exec.agent)) return next()
      return {
        kind: 'deny',
        reason: PLAN_MODE_DENIAL,
        info: { name: 'agent-os', code: 'PLAN_MODE_TOOL_BLOCKED' },
      }
    })
    ctx.effect?.(() => off, 'agent-os: plan mode tool policy')
  })

  // 3. Cap the output reservation of every model call. A model's catalog
  // maxTokens can be its whole output window (DeepSeek V4 asks 393,216), and
  // OpenRouter refuses a request whose prompt + max_tokens exceeds the account
  // balance (402). A normal coding answer fits in the configured cap.
  const maxOutputTokens = Number(config.maxOutputTokens ?? 0)
  if (Number.isSafeInteger(maxOutputTokens) && maxOutputTokens > 0) {
    ctx.on?.('agent/request', async (_request, next) => {
      const call = await next()
      if (typeof call?.maxTokens === 'number' && call.maxTokens <= maxOutputTokens) return call
      log.info('output-cap', {
        provider: call.provider,
        model: call.model,
        from: call.maxTokens ?? null,
        to: maxOutputTokens,
      })
      return { ...call, maxTokens: maxOutputTokens }
    })
    log.info('output-cap-armed', { maxOutputTokens })
  }

  // 4. Expose budget & rtk helpers on ctx for downstream hooks/commands
  return {
    checkBudget: (opts) => checkBudget({ repoRoot, ...opts }),
    computeCostUsd,
    recordModelCall: (entry) => recordModelCall(repoRoot, entry),
    wrapCommandWithRtk: (cmd) => wrapCommandWithRtk(cmd, hasRtk()),
  }
}

export default { name, inject, apply }
