#!/usr/bin/env node
/**
 * Live model benchmark.
 *
 * Calls a real OpenAI-compatible chat-completions endpoint (Ollama's /v1 API
 * works too). This is deliberately an API-level model benchmark, not a fake
 * model or synthetic token estimator. It does not claim to exercise dsh's
 * tool loop; use it to measure model quality/latency/usage across providers.
 *
 * Required: BENCH_BASE_URL, BENCH_MODEL (or --model).
 * Optional: BENCH_API_KEY, BENCH_REPEATS, BENCH_TIMEOUT_MS,
 *           BENCH_INPUT_USD_PER_1M, BENCH_OUTPUT_USD_PER_1M.
 *
 * Example:
 *   $env:BENCH_BASE_URL="http://localhost:11434/v1"
 *   $env:BENCH_MODEL="qwen3.5:0.8b"
 *   node bench/live-model.mjs
 */

import { mkdirSync, appendFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const tasksPath = resolve(root, 'bench', 'live-model.tasks.json')
const resultsDir = resolve(root, 'bench', 'results')
const args = process.argv.slice(2)

function arg(name, fallback = undefined) {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : fallback
}
function listArg(name) {
  return args.flatMap((v, i) => v === name && args[i + 1] ? [args[i + 1]] : [])
}
function required(value, name) {
  if (!value) {
    console.error(`Missing ${name}. See bench/LIVE-MODEL.md.`)
    process.exit(2)
  }
  return value
}

const baseUrl = required(process.env.BENCH_BASE_URL, 'BENCH_BASE_URL').replace(/\/+$/, '')
const apiKey = process.env.BENCH_API_KEY ?? ''
const models = [...new Set([...listArg('--model'), ...(process.env.BENCH_MODEL ?? '').split(',')].map(s => s.trim()).filter(Boolean))]
if (!models.length) required('', 'at least one --model or BENCH_MODEL')
const repeats = Math.max(1, Number(arg('--repeats', process.env.BENCH_REPEATS ?? 1)))
const timeoutMs = Math.max(1000, Number(process.env.BENCH_TIMEOUT_MS ?? 180000))
const inputRate = process.env.BENCH_INPUT_USD_PER_1M == null ? null : Number(process.env.BENCH_INPUT_USD_PER_1M)
const outputRate = process.env.BENCH_OUTPUT_USD_PER_1M == null ? null : Number(process.env.BENCH_OUTPUT_USD_PER_1M)
const runId = new Date().toISOString().replace(/[:.]/g, '-')
const tasks = (await import(pathToFileURL(tasksPath).href, { with: { type: 'json' } })).default

mkdirSync(resultsDir, { recursive: true })
const jsonlPath = resolve(resultsDir, `live-model-${runId}.jsonl`)
const reportPath = resolve(resultsDir, `live-model-${runId}.md`)
const rows = []

async function callModel(model, task) {
  const started = Date.now()
  const controller = AbortSignal.timeout(timeoutMs)
  const headers = { 'content-type': 'application/json' }
  if (apiKey) headers.authorization = `Bearer ${apiKey}`
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    signal: controller,
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        { role: 'system', content: 'You are completing a benchmark task. Follow the requested output format exactly. Do not invent facts beyond the supplied task context.' },
        { role: 'user', content: task.prompt },
      ],
    }),
  })
  const durationMs = Date.now() - started
  const bodyText = await response.text()
  let body
  try { body = JSON.parse(bodyText) } catch { body = null }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${(body?.error?.message ?? bodyText).slice(0, 1200)}`)
  }
  const output = body?.choices?.[0]?.message?.content
  if (typeof output !== 'string') throw new Error('Provider response did not contain choices[0].message.content')
  const usage = body.usage ?? {}
  const inputTokens = usage.prompt_tokens ?? usage.input_tokens ?? null
  const outputTokens = usage.completion_tokens ?? usage.output_tokens ?? null
  const totalTokens = usage.total_tokens ?? (inputTokens != null && outputTokens != null ? inputTokens + outputTokens : null)
  const checks = task.checks.map(check => ({
    name: check.name,
    passed: check.includes
      ? output.toLowerCase().includes(check.includes.toLowerCase())
      : check.regex ? new RegExp(check.regex, 'i').test(output) : false,
  }))
  const passed = checks.every(check => check.passed)
  const costUsd = inputTokens == null || outputTokens == null || inputRate == null || outputRate == null
    ? null
    : Number(((inputTokens / 1e6) * inputRate + (outputTokens / 1e6) * outputRate).toFixed(8))
  return {
    timestamp: new Date().toISOString(), runId, model, taskId: task.id,
    taskCategory: task.category, durationMs, inputTokens, outputTokens, totalTokens,
    costUsd, passed, checks, output, providerRequestId: body.id ?? null,
    usageAvailable: inputTokens != null && outputTokens != null,
  }
}

console.log(`Live benchmark: ${models.join(', ')} | ${tasks.length} tasks | ${repeats} repeat(s)`)
console.log(`Endpoint: ${baseUrl}`)
for (const model of models) {
  for (const task of tasks) {
    for (let repeat = 1; repeat <= repeats; repeat++) {
      process.stdout.write(`[${model}] ${task.id} (${repeat}/${repeats}) ... `)
      let row
      try {
        row = await callModel(model, task)
        console.log(`${row.passed ? 'PASS' : 'FAIL'} | ${row.durationMs}ms | tokens ${row.totalTokens ?? 'not reported'}`)
      } catch (error) {
        row = {
          timestamp: new Date().toISOString(), runId, model, taskId: task.id,
          taskCategory: task.category, durationMs: null, inputTokens: null,
          outputTokens: null, totalTokens: null, costUsd: null, passed: false,
          checks: [], output: '', error: String(error), usageAvailable: false,
        }
        console.log(`ERROR | ${String(error).slice(0, 300)}`)
      }
      rows.push(row)
      appendFileSync(jsonlPath, JSON.stringify(row) + '\n', 'utf8')
    }
  }
}

const groups = new Map()
for (const row of rows) {
  const key = row.model
  if (!groups.has(key)) groups.set(key, [])
  groups.get(key).push(row)
}
const lines = [
  '# Live Model Benchmark',
  '',
  `- Run: ${runId}`,
  `- Endpoint: ${baseUrl}`,
  `- Tasks: ${tasks.length}; repeats: ${repeats}`,
  '- Method: real HTTP requests to the configured chat-completions endpoint.',
  '- Token counts: provider-reported usage only; null means the provider did not report usage.',
  '- Pass/fail: deterministic substring/regex checks, not an LLM judge.',
  '',
  '| Model | Pass rate | Avg latency | Avg input tokens | Avg output tokens | Errors |',
  '|---|---:|---:|---:|---:|---:|',
]
for (const [model, items] of groups) {
  const valid = items.filter(r => !r.error)
  const avg = key => {
    const nums = valid.map(r => r[key]).filter(Number.isFinite)
    return nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length).toLocaleString() : 'n/a'
  }
  const pass = valid.length ? `${Math.round(valid.filter(r => r.passed).length / valid.length * 100)}% (${valid.filter(r => r.passed).length}/${valid.length})` : '0%'
  lines.push(`| ${model} | ${pass} | ${avg('durationMs')} ms | ${avg('inputTokens')} | ${avg('outputTokens')} | ${items.filter(r => r.error).length} |`)
}
lines.push('', '## Individual task results', '', '| Model | Task | Result | Latency | Input / output tokens |', '|---|---|---:|---:|---:|')
for (const r of rows) {
  lines.push(`| ${r.model} | ${r.taskId} | ${r.error ? 'ERROR' : r.passed ? 'PASS' : 'FAIL'} | ${r.durationMs == null ? 'n/a' : r.durationMs + ' ms'} | ${r.inputTokens ?? 'n/a'} / ${r.outputTokens ?? 'n/a'} |`)
}
lines.push('', `Raw JSONL (full model outputs included): ${jsonlPath}`, '')
writeFileSync(reportPath, lines.join('\n'), 'utf8')
console.log(`\nReport: ${reportPath}`)
console.log(`Raw results: ${jsonlPath}`)
if (rows.some(r => r.error) || rows.some(r => !r.passed)) process.exitCode = 1
