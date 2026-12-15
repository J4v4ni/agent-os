import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { redactString, redactValue } from '../core/redact.mjs'
import { checkBudget, computeCostUsd } from '../core/budget.mjs'
import { capToolOutput, wrapCommandWithRtk } from '../core/rtk.mjs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classifyBlock, formatBlockLine } from '../core/block-report.mjs'
import { apply as applyAgentOsPlugin, planModeActive } from '../plugins/agent-os/index.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..')

describe('Agent OS dsh plugin + single runtime config', () => {
  it('configures 60% compaction and registers agent-os plugin in config/dsh-patch.yml', () => {
    const yml = readFileSync(resolve(repoRoot, 'config', 'dsh-patch.yml'), 'utf8')
    assert.match(yml, /id:\s*compaction-basic/)
    assert.match(yml, /thresholdRatio:\s*0\.6/)
    assert.match(yml, /id:\s*agent-os/)
  })

  it('activates the Cordis plugin and wires compaction/start + budget + rtk', () => {
    const handlers = new Map()
    const fakeCtx = {
      on: (event, fn) => handlers.set(event, fn),
      logger: () => ({ info: () => {} }),
    }
    const api = applyAgentOsPlugin(fakeCtx, { repoRoot })
    assert.equal(handlers.has('compaction/start'), true)
    const rtkCmd = api.wrapCommandWithRtk('git status')
    assert.ok(rtkCmd === 'rtk git status' || rtkCmd === 'git status')
    const freeRes = api.checkBudget({
      runId: 'p1',
      modelInfo: { provider: 'openrouter', model: 'deepseek/deepseek-r1:free', isFree: true, contextLimit: 64000 },
    })
    assert.equal(freeRes.allowed, true)
    assert.equal(freeRes.mode, 'inherited-free')
  })

  it('redacts secrets and API keys from strings and objects', () => {
    const raw = 'Authorization: Bearer sk-1234567890abcdef1234567890 and token=ghp_1234567890abcdefghij123456'
    const cleaned = redactString(raw)
    assert.equal(cleaned.includes('sk-1234567890'), false)
    assert.equal(cleaned.includes('ghp_1234567890'), false)
    const obj = redactValue({ apiKey: 'AIzaSyDummyKey1234567890123456', nested: { ok: 'hello' } })
    assert.equal(obj.apiKey, '[REDACTED]')
    assert.equal(obj.nested.ok, 'hello')
  })

  it('inherits limits for free models and enforces USD cap for paid models', () => {
    const paidBlocked = checkBudget({
      repoRoot,
      runId: 'p2',
      modelInfo: { provider: 'deepseek', model: 'deepseek-chat', isFree: false },
      currentRunSpendUsd: 2.0,
    })
    assert.equal(paidBlocked.allowed, false)
    assert.equal(paidBlocked.mode, 'paid-cap-exceeded')
    assert.equal(computeCostUsd({ input: 1_000_000, output: 0 }, { isFree: false, inputPer1M: 0.27 }), 0.27)
  })

  it('reads plan mode from the committed state and from a queued switch', () => {
    const agent = { session: 's1' }
    const withState = (state) => ({ get: (name) => (name === 'planMode' ? { get: () => state } : undefined) })
    assert.equal(planModeActive(withState({ active: true }), agent), true)
    assert.equal(planModeActive(withState({ active: true, pending: false }), agent), true)
    assert.equal(planModeActive(withState({ active: false, pending: true }), agent), true)
    assert.equal(planModeActive(withState({ active: false }), agent), false)
    const projected = {
      get: (name) => (name === 'sessionProjections' ? { stateOf: () => ({ active: true, wanted: null, running: null }) } : undefined),
    }
    assert.equal(planModeActive(projected, agent), true)
  })

  it('denies write tools while plan mode is active and lets reads through', async () => {
    const listeners = []
    const agent = { session: 's1' }
    const log = () => ({ info: () => {}, warn: () => {}, error: () => {} })
    const toolCtx = {
      get: (name) => (name === 'planMode' ? { get: () => ({ active: true }) } : undefined),
      on: (event, fn) => {
        if (event === 'tools/pre-execute') listeners.push(fn)
        return () => {}
      },
      effect: () => {},
      logger: log,
    }
    const outer = {
      on: () => {},
      logger: log,
      inject: (_deps, cb) => cb(toolCtx),
      effect: () => {},
    }
    applyAgentOsPlugin(outer, { repoRoot, logFile: join(tmpdir(), 'agent-os-test-harness.jsonl') })
    const policy = listeners.at(-1)
    assert.ok(typeof policy === 'function')

    let ran = false
    const decision = await policy({ name: 'write', agent, callId: 'c1' }, async () => { ran = true; return { kind: 'ok' } })
    assert.equal(decision.kind, 'deny')
    assert.equal(ran, false)

    const readDecision = await policy({ name: 'read', agent, callId: 'c2' }, async () => { ran = true; return { kind: 'ok' } })
    assert.equal(readDecision.kind, 'ok')
    assert.equal(ran, true)
  })

  it('names what blocked a call, why, and how to unblock it', () => {
    const sandbox = classifyBlock({
      tool: 'bash',
      code: 'SANDBOX_ERROR',
      message: 'sandbox-local: windows-acl workspace grant failed: SetNamedSecurityInfoW failed (Win32 5)',
    })
    assert.equal(sandbox.id, 'sandbox-write')
    assert.match(sandbox.fix, /danger-full-access/)
    assert.match(formatBlockLine(sandbox), /^BLOCKED \(sandbox-write\): .*Why: .*Fix: /)

    const plan = classifyBlock({ tool: 'write', code: 'PLAN_MODE_TOOL_BLOCKED', message: '' })
    assert.equal(plan.id, 'plan-mode')
    assert.match(plan.fix, /\/plan off/)

    assert.equal(classifyBlock({ tool: 'bash', message: 'openrouter_credits: requires more credits' }).id, 'no-credits')
    assert.equal(classifyBlock({ tool: 'bash', message: 'ENOENT: no such file' }).id, 'command-missing')
    assert.equal(classifyBlock({ tool: 'read', message: 'file has 12 lines' }), null)
  })

  it('reports a failed call at once and adds the fix to the tool result', async () => {
    const handlers = new Map()
    const lines = []
    const toolCtx = {
      get: () => undefined,
      on: (event, fn) => {
        if (event === 'tools/post-execute') handlers.set('post', fn)
        return () => {}
      },
      effect: () => {},
      logger: () => ({ info: () => {} }),
    }
    const outer = {
      on: () => {},
      inject: (_deps, cb) => cb(toolCtx),
      effect: () => {},
      logger: () => ({ info: () => {} }),
    }
    const logPath = join(tmpdir(), `agent-os-block-${process.pid}.jsonl`)
    applyAgentOsPlugin(outer, { repoRoot, logFile: logPath })
    const post = handlers.get('post')
    assert.ok(typeof post === 'function')

    const result = {
      isError: true,
      error: { message: 'sandbox-local: windows-acl workspace grant failed (Win32 5)' },
      content: [{ type: 'text', text: 'Error: sandbox-local: windows-acl workspace grant failed' }],
    }
    const decision = await post({ name: 'bash', callId: 'c9' }, result, async () => ({ kind: 'accept' }))
    assert.equal(decision.kind, 'accept')
    assert.equal(decision.content.length, 2)
    assert.match(decision.content[1].text, /BLOCKED \(sandbox-write\)/)

    const text = readFileSync(logPath, 'utf8')
    lines.push(...text.trim().split('\n').map((line) => JSON.parse(line)))
    const blocked = lines.find((line) => line.event === 'tool-blocked')
    assert.ok(blocked !== undefined)
    assert.equal(blocked.block, 'sandbox-write')
    assert.match(blocked.fix, /danger-full-access/)

    const okDecision = await post(
      { name: 'read', callId: 'c10' },
      { isError: false, value: 1, content: [] },
      async () => ({ kind: 'accept', value: 1 }),
    )
    assert.equal(okDecision.kind, 'accept')
  })

  it('wraps read-only commands with rtk when available and caps large outputs', () => {
    assert.equal(wrapCommandWithRtk('git status', true), 'rtk git status')
    assert.equal(wrapCommandWithRtk('rm -rf foo', true), 'rm -rf foo')
    const capped = capToolOutput('a'.repeat(500), 100)
    assert.equal(capped.truncated, true)
    assert.match(capped.text, /OUTPUT TRUNCATED/)
  })
})
