/**
 * Budget gate and model_calls cost logger.
 * Rule: Free models inherit limits from the running model (no USD cap).
 * Paid models enforce dailyUsd, monthlyUsd, and perRunUsd from config/budget.json.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { redactValue } from './redact.mjs'

export function loadBudgetConfig(repoRoot) {
  const path = resolve(repoRoot, 'config', 'budget.json')
  return JSON.parse(readFileSync(path, 'utf8'))
}

export function readModelCalls(repoRoot, config = loadBudgetConfig(repoRoot)) {
  const logPath = resolve(repoRoot, config.logging?.modelCalls ?? 'logs/model_calls.jsonl')
  if (!existsSync(logPath)) return []
  const lines = readFileSync(logPath, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0)
  const rows = []
  for (const line of lines) {
    try {
      rows.push(JSON.parse(line))
    } catch {
      // Skip malformed trailing line
    }
  }
  return rows
}

/** Compute cost in USD from token usage and model pricing (per 1M tokens). */
export function computeCostUsd(usage, pricing) {
  if (!pricing || pricing.isFree) return 0
  const inRate = Number(pricing.inputPer1M ?? 0)
  const outRate = Number(pricing.outputPer1M ?? 0)
  const cacheReadRate = Number(pricing.cacheReadPer1M ?? inRate * 0.1)
  const tokensIn = Number(usage?.input ?? 0)
  const tokensOut = Number(usage?.output ?? 0)
  const cacheRead = Number(usage?.cacheRead ?? 0)
  const cost =
    (tokensIn / 1_000_000) * inRate +
    (tokensOut / 1_000_000) * outRate +
    (cacheRead / 1_000_000) * cacheReadRate
  return Number(cost.toFixed(6))
}

/**
 * Evaluate whether a model call may proceed under config/budget.json.
 * Free models inherit the running model's own limits and bypass USD caps.
 */
export function checkBudget({ repoRoot, runId, modelInfo, currentRunSpendUsd = 0, config: overrideConfig }) {
  const config = overrideConfig ?? loadBudgetConfig(repoRoot)
  const isFree = Boolean(modelInfo?.isFree)

  if (isFree && config.freeModels?.inheritModelLimits !== false) {
    return {
      allowed: true,
      mode: 'inherited-free',
      inheritedLimits: {
        contextLimit: modelInfo?.contextLimit ?? null,
        maxOutputTokens: modelInfo?.maxOutputTokens ?? null,
        rateLimitRpm: modelInfo?.rateLimitRpm ?? null,
      },
      reason: 'Free model: inheriting limits from running model (no USD cap enforced).',
    }
  }

  const limits = config.limits ?? {}
  if (config.paidModels?.requireCap !== false) {
    if (limits.dailyUsd == null && limits.monthlyUsd == null && limits.perRunUsd == null) {
      return {
        allowed: false,
        mode: 'paid-cap-missing',
        reason: 'Paid model blocked: no USD cap configured in config/budget.json.',
      }
    }
  }

  const rows = readModelCalls(repoRoot, config)
  const now = new Date()
  const dayPrefix = now.toISOString().slice(0, 10)
  const monthPrefix = now.toISOString().slice(0, 7)

  let dailyUsd = 0
  let monthlyUsd = 0
  let runUsd = currentRunSpendUsd

  for (const row of rows) {
    const ts = String(row.timestamp ?? '')
    const cost = Number(row.costUsd ?? 0)
    if (ts.startsWith(dayPrefix)) dailyUsd += cost
    if (ts.startsWith(monthPrefix)) monthlyUsd += cost
    if (runId && row.runId === runId && currentRunSpendUsd === 0) runUsd += cost
  }

  if (limits.perRunUsd != null && runUsd >= limits.perRunUsd) {
    return {
      allowed: false,
      mode: 'paid-cap-exceeded',
      spend: { dailyUsd, monthlyUsd, runUsd },
      reason: `Per-run budget exceeded ($${runUsd.toFixed(4)} >= $${limits.perRunUsd}).`,
    }
  }
  if (limits.dailyUsd != null && dailyUsd >= limits.dailyUsd) {
    return {
      allowed: false,
      mode: 'paid-cap-exceeded',
      spend: { dailyUsd, monthlyUsd, runUsd },
      reason: `Daily budget exceeded ($${dailyUsd.toFixed(4)} >= $${limits.dailyUsd}).`,
    }
  }
  if (limits.monthlyUsd != null && monthlyUsd >= limits.monthlyUsd) {
    return {
      allowed: false,
      mode: 'paid-cap-exceeded',
      spend: { dailyUsd, monthlyUsd, runUsd },
      reason: `Monthly budget exceeded ($${monthlyUsd.toFixed(4)} >= $${limits.monthlyUsd}).`,
    }
  }

  return {
    allowed: true,
    mode: 'paid-within-cap',
    spend: { dailyUsd, monthlyUsd, runUsd },
    limits,
  }
}

/** Append one redacted model call record to logs/model_calls.jsonl. */
export function recordModelCall(repoRoot, entry, overrideConfig) {
  const config = overrideConfig ?? loadBudgetConfig(repoRoot)
  const logPath = resolve(repoRoot, config.logging?.modelCalls ?? 'logs/model_calls.jsonl')
  mkdirSync(dirname(logPath), { recursive: true })
  const record = redactValue({
    timestamp: new Date().toISOString(),
    ...entry,
  })
  appendFileSync(logPath, `${JSON.stringify(record)}\n`, 'utf8')
  return record
}
