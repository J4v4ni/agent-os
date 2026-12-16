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
import { createHarnessLog, attachHarnessLog, describeError } from '../../core/harness-log.mjs'
import { createReportCheck } from '../../core/report-check.mjs'
import { createRepoMapCache } from '../../core/repo-map.mjs'
import { capToolOutput, hasRtk, wrapCommandWithRtk } from '../../core/rtk.mjs'
import { createWikiIndexCache } from '../../core/wiki.mjs'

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
  = 'Plan mode is on (read-only), so this session runs the Manager, which may only read and research. '
  + 'This tool is blocked by policy and no files were modified. Switch the session to Build mode (Staff) '
  + 'to make changes; do not claim or imply that any file was edited.'

/** Hard system-prompt guard injected whenever Plan mode is active. */
export const PLAN_MODE_PROMPT = [
  '## Plan Mode Active (Read-Only Enforced)',
  'Plan mode is ON. All file-writing, file-editing, shell, terminal, and execution tools have been removed and are blocked by the runtime.',
  '- You CANNOT create, edit, delete, or modify any files, and you CANNOT run commands.',
  '- NEVER claim, imply, or pretend that you edited, wrote, or updated any file or ran any command.',
  '- Only read/research the codebase, ask clarifying questions, and output your plan.',
].join('\n')

/** Automatic routing guidance so models use graphify, mgrep, and context-mode without prompting. */
export const CONTEXT_MODE_PROMPT = [
  '## 3-Layer Context & Indexing Stack (Graphify + mgrep + context-mode)',
  'Keep the context window lean by using the 3-layer stack automatically instead of blind grep/read loops:',
  '- **Structure (`graphify`):** Check `graphify-out/graph.json` (when present) before broad `grep` exploration.',
  '- **Semantic lookup (`mgrep`):** Use `mgrep` MCP search for natural-language code lookups instead of guessing with many `grep` calls.',
  '- **Sandbox & FTS5 (`context-mode`):** Use `ctx_execute` / `ctx_batch_execute` for multi-file analysis and `ctx_index` / `ctx_search` / `ctx_fetch_and_index` for docs, logs, and web pages.',
].join('\n')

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
  const repoMap = createRepoMapCache(repoRoot)
  const wikiIndex = createWikiIndexCache()
  log.info('plugin-load', { repoRoot, node: process.version })
  const detachLog = attachHarnessLog(log)
  ctx.effect?.(() => detachLog, 'agent-os: harness stderr log')

  // 1. Pre-compaction graph refresh (D-007) with confirmation on every run
  ctx.on?.('compaction/start', () => {
    repoMap.invalidate()
    const script = resolve(repoRoot, 'scripts', 'pre-compact.ps1')
    const started = Date.now()
    log.info('graphify-start', { script, repoRoot })
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, repoRoot],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    )
    let out = ''
    let err = ''
    child.stdout?.on('data', (chunk) => { out += String(chunk) })
    child.stderr?.on('data', (chunk) => { err += String(chunk) })
    child.on('close', (code) => {
      const durationMs = Date.now() - started
      const summary = (out || err).trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' | ').slice(0, 300)
      const status = code === 0 ? 'ok' : 'failed'
      log.write(code === 0 ? 'info' : 'warn', 'graphify-confirmed', {
        exitCode: code,
        durationMs,
        status,
        summary,
      })
      try {
        process.stderr.write(`[agent-os] graphify CONFIRMED (${status}, exit ${code}, ${durationMs}ms): ${summary || 'done'}\n`)
      } catch {
        // stderr may be gone during shutdown; the log line above stays.
      }
    })
    child.on('error', (error) => {
      log.error('graphify-failed', { error: describeError(error) })
    })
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

    // Per-session grep/glob search telemetry so token-heavy exploration is measurable.
    const searchCounts = new Map()
    const recordSearchMetric = (exec) => {
      const name = String(exec?.name ?? '')
      const isGrep = name === 'grep' || (name === 'bash' && /\b(rg|grep|findstr|Select-String)\b/i.test(String(exec?.arguments ?? '')))
      const isGlob = name === 'glob'
      if (!isGrep && !isGlob) return
      const key = String(exec?.agent?.session ?? 'global')
      const entry = searchCounts.get(key) ?? { grepCount: 0, globCount: 0 }
      if (isGrep) entry.grepCount += 1
      if (isGlob) entry.globCount += 1
      searchCounts.set(key, entry)
      log.info('grep-metric', {
        session: exec?.agent?.session,
        tool: name,
        grepCount: entry.grepCount,
        globCount: entry.globCount,
        totalSearchCalls: entry.grepCount + entry.globCount,
      })
    }

    // Tool trace: records every call, its outcome and how long it took. This
    // runs first so a policy denial is recorded with its reason.
    const offTrace = toolCtx.on('tools/pre-execute', async (exec, next) => {
      const started = Date.now()
      const fields = {
        tool: exec.name,
        callId: exec.callId ?? exec.id,
        session: exec.agent?.session,
      }
      recordSearchMetric(exec)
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
      if (result?.isError !== true) {
        if (
          decision?.kind === 'accept'
          && decision.value === undefined
          && !String(exec?.name ?? '').startsWith('ctx_')
        ) {
          const base = Array.isArray(decision.content)
            ? decision.content
            : Array.isArray(result?.content) ? result.content : null
          if (base !== null) {
            const text = base.filter((b) => b?.type === 'text').map((b) => String(b.text ?? '')).join('\n')
            const capped = capToolOutput(text)
            if (capped.truncated) {
              log.info('tool-output-capped', { tool: exec?.name, originalLength: capped.originalLength })
              return {
                ...decision,
                content: [{
                  type: 'text',
                  text: `${capped.text}\n[Hint: use ctx_execute or ctx_index + ctx_search to keep large outputs out of context.]`,
                }],
              }
            }
          }
        }
        return decision
      }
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

    // Sessions that change files are told to update the manager report.
    const reportCheck = createReportCheck()
    const offReport = toolCtx.on('tools/post-execute', async (exec, result, next) => {
      const decision = await next()
      if (result?.isError === true || decision?.kind !== 'accept' || decision.value !== undefined) return decision
      const note = reportCheck.note({
        tool: exec?.name,
        args: exec?.arguments,
        cwd: exec?.agent?.cwd,
        session: exec?.agent?.session,
      })
      if (note === null) return decision
      log.info('manager-report-reminder', { session: exec?.agent?.session })
      const content = Array.isArray(decision.content)
        ? decision.content
        : Array.isArray(result?.content) ? result.content : []
      return { ...decision, content: [...content, { type: 'text', text: note }] }
    })
    ctx.effect?.(() => offReport, 'agent-os: manager report reminder')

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

    // Strip non-allowlisted tools from step resolution so models never even
    // receive write/edit/bash tool schemas while Plan mode is active.
    const toolsService = toolCtx.tools ?? toolCtx.get?.('tools')
    if (typeof toolsService?.resolve === 'function') {
      const originalResolve = toolsService.resolve.bind(toolsService)
      toolsService.resolve = async (context) => {
        const toolSet = await originalResolve(context)
        if (!planModeActive(toolCtx, context?.agent)) return toolSet
        return Object.freeze({
          dispose: () => toolSet.dispose(),
          view: (scope) => {
            const inner = toolSet.view(scope)
            if (!planModeActive(toolCtx, context?.agent)) return inner
            const filtered = new Map()
            for (const [toolName, definition] of inner) {
              if (allowed.has(toolName)) filtered.set(toolName, definition)
            }
            return filtered
          },
        })
      }
      ctx.effect?.(() => () => {
        toolsService.resolve = originalResolve
      }, 'agent-os: plan mode tool visibility')
      log.info('plan-tool-filter-armed', { allowed: PLAN_MODE_TOOLS.length })
    }
  })

  // 2b. Inject an explicit read-only guard into the system prompt in Plan mode
  // so no model hallucinates that it edited files.
  ctx.inject?.(['systemPrompt'], (promptCtx) => {
    const promptService = promptCtx.systemPrompt ?? promptCtx.get?.('systemPrompt')
    if (typeof promptService?.section !== 'function') return
    const order = typeof promptService.getSectionOrder === 'function'
      ? promptService.getSectionOrder('PLAN_POLICY')
      : 900
    const disposePlan = promptService.section({
      name: 'agent-os:plan-read-only',
      order,
      text: (context) => (planModeActive(promptCtx, context?.agent) ? PLAN_MODE_PROMPT : ''),
    })
    const disposeCtxMode = promptService.section({
      name: 'agent-os:context-mode-routing',
      order: order + 1,
      text: () => CONTEXT_MODE_PROMPT,
    })
    const seenLargeRepos = new Set()
    const disposeRepoMap = promptService.section({
      name: 'agent-os:repo-map',
      order: order + 2,
      text: (context) => {
        const target = context?.agent?.cwd ?? repoRoot
        const result = repoMap.get(target)
        if (!result.active) return ''
        if (!seenLargeRepos.has(target)) {
          seenLargeRepos.add(target)
          log.info('repo-map-active', {
            target,
            reason: result.scale.reason,
            fileCount: result.scale.fileCount,
            isMonorepo: result.scale.isMonorepo,
          })
        }
        return result.map
      },
    })
    const disposeWikiIndex = promptService.section({
      name: 'agent-os:wiki-index',
      order: order + 3,
      text: (context) => {
        const target = context?.agent?.cwd ?? repoRoot
        const result = wikiIndex.get(target)
        return result.active ? result.prompt : ''
      },
    })
    ctx.effect?.(() => () => {
      disposePlan?.()
      disposeCtxMode?.()
      disposeRepoMap?.()
      disposeWikiIndex?.()
    }, 'agent-os: plan, context-mode, repo-map & wiki-index prompts')
  })

  // 3. Cap the output reservation of every model call. A model's catalog
  // maxTokens can be its whole output window (DeepSeek V4 asks 393,216), and
  // OpenRouter refuses a request whose prompt + max_tokens exceeds the account
  // balance (402). Use a tighter cap for OpenRouter while giving other
  // providers 32k headroom for reasoning/thinking tokens.
  const maxOutputTokens = Number(config.maxOutputTokens ?? 0)
  const openrouterCap = Number(config.openrouterMaxOutputTokens ?? 0)
  if ((Number.isSafeInteger(maxOutputTokens) && maxOutputTokens > 0) || (Number.isSafeInteger(openrouterCap) && openrouterCap > 0)) {
    ctx.on?.('agent/request', async (_request, next) => {
      const call = await next()
      const cap = call?.provider === 'openrouter' && Number.isSafeInteger(openrouterCap) && openrouterCap > 0
        ? openrouterCap
        : maxOutputTokens
      if (!Number.isSafeInteger(cap) || cap <= 0) return call
      if (typeof call?.maxTokens === 'number' && call.maxTokens <= cap) return call
      log.info('output-cap', {
        provider: call.provider,
        model: call.model,
        from: call.maxTokens ?? null,
        to: cap,
      })
      return { ...call, maxTokens: cap }
    })
    log.info('output-cap-armed', { maxOutputTokens, openrouterCap })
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
