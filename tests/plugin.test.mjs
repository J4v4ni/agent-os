import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { redactString, redactValue } from '../core/redact.mjs'
import { checkBudget, computeCostUsd } from '../core/budget.mjs'
import { capToolOutput, wrapCommandWithRtk } from '../core/rtk.mjs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classifyBlock, formatBlockLine } from '../core/block-report.mjs'
import { buildRepoMap, buildRepoMapAsync, loadRepoMapConfig } from '../core/repo-map.mjs'
import { apply as applyAgentOsPlugin, CONTEXT_MODE_PROMPT, PLAN_MODE_PROMPT, planModeActive } from '../plugins/agent-os/index.mjs'
import { checkWikiFreshness, computeSourcesHash, createWikiIndexCache, parseWikiPageMeta } from '../core/wiki.mjs'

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

  it('strips write/edit/bash tools from tools.resolve and injects read-only prompt in plan mode', async () => {
    let active = true
    const agent = { session: 's-plan' }
    const allTools = new Map([
      ['read', { name: 'read' }],
      ['glob', { name: 'glob' }],
      ['write', { name: 'write' }],
      ['edit', { name: 'edit' }],
      ['bash', { name: 'bash' }],
    ])
    const toolsService = {
      resolve: async () => ({
        dispose: () => {},
        view: () => allTools,
      }),
    }
    const sections = []
    const promptService = {
      getSectionOrder: () => 50,
      section: (def) => {
        sections.push(def)
        return () => {}
      },
    }
    const makeCtx = () => ({
      get: (key) => {
        if (key === 'planMode') return { get: () => ({ active }) }
        if (key === 'tools') return toolsService
        if (key === 'systemPrompt') return promptService
        return undefined
      },
      tools: toolsService,
      systemPrompt: promptService,
      on: () => () => {},
      effect: () => {},
      logger: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
    })
    const outer = {
      on: () => {},
      logger: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
      inject: (_deps, cb) => cb(makeCtx()),
      effect: () => {},
    }
    applyAgentOsPlugin(outer, { repoRoot, logFile: join(tmpdir(), `agent-os-plan-filter-${process.pid}.jsonl`) })

    const planSet = await toolsService.resolve({ agent })
    const planVisible = [...planSet.view(agent).keys()]
    assert.deepEqual(planVisible, ['read', 'glob'])

    assert.equal(sections.length, 4)
    assert.equal(sections[0].text({ agent }), PLAN_MODE_PROMPT)
    assert.equal(sections[1].text({ agent }), CONTEXT_MODE_PROMPT)
    assert.equal(typeof sections[2].text({ agent }), 'string')
    assert.equal(sections[3].name, 'agent-os:wiki-index')
    assert.equal(sections[3].text({ agent }), '')

    active = false
    const buildSet = await toolsService.resolve({ agent })
    const buildVisible = [...buildSet.view(agent).keys()]
    assert.deepEqual(buildVisible, ['read', 'glob', 'write', 'edit', 'bash'])
    assert.equal(sections[0].text({ agent }), '')
  })

  it('records grep metrics and caps oversized tool outputs with a context-mode hint', async () => {
    const preListeners = []
    const postListeners = []
    const agent = { session: 's-grep' }
    const logPath = join(tmpdir(), `agent-os-grep-${process.pid}.jsonl`)
    const toolCtx = {
      get: () => undefined,
      on: (event, fn) => {
        if (event === 'tools/pre-execute') preListeners.push(fn)
        if (event === 'tools/post-execute') postListeners.push(fn)
        return () => {}
      },
      effect: () => {},
      logger: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
    }
    const outer = {
      on: () => {},
      logger: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
      inject: (_deps, cb) => cb(toolCtx),
      effect: () => {},
    }
    applyAgentOsPlugin(outer, { repoRoot, logFile: logPath })

    await preListeners[0]({ name: 'grep', agent, callId: 'g1' }, async () => ({ kind: 'ok' }))
    const large = await postListeners[0](
      { name: 'read', callId: 'r1' },
      { isError: false, content: [{ type: 'text', text: 'x'.repeat(15_000) }] },
      async () => ({ kind: 'accept' }),
    )
    assert.equal(large.kind, 'accept')
    assert.match(large.content[0].text, /OUTPUT TRUNCATED/)
    assert.match(large.content[0].text, /ctx_execute/)

    const entries = readFileSync(logPath, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
    const metric = entries.find((e) => e.event === 'grep-metric')
    assert.ok(metric !== undefined)
    assert.equal(metric.grepCount, 1)
  })

  it('activates repo map only for monorepos (even with few files) or large repos', async () => {
    const cfg = loadRepoMapConfig(repoRoot)
    assert.equal(cfg.triggers.minSourceFiles, 150)

    const smallDir = mkdtempSync(join(tmpdir(), 'agent-os-small-'))
    const monoDir = mkdtempSync(join(tmpdir(), 'agent-os-mono-'))
    try {
      writeFileSync(join(smallDir, 'package.json'), '{"name":"small"}')
      writeFileSync(join(smallDir, 'index.js'), 'export function hello() { return 1 }\n')
      const small = await buildRepoMapAsync(smallDir, cfg)
      assert.equal(small.active, false)
      assert.equal(small.map, '')

      mkdirSync(join(monoDir, 'packages', 'api'), { recursive: true })
      mkdirSync(join(monoDir, 'packages', 'web'), { recursive: true })
      writeFileSync(join(monoDir, 'packages', 'api', 'package.json'), '{"name":"api"}')
      writeFileSync(join(monoDir, 'packages', 'web', 'package.json'), '{"name":"web"}')
      writeFileSync(join(monoDir, 'packages', 'api', 'server.ts'), 'export function startServer(port: number) {}\n')
      const mono = await buildRepoMapAsync(monoDir, cfg)
      assert.equal(mono.active, true)
      assert.equal(mono.engine, 'tree-sitter')
      assert.equal(mono.scale.isMonorepo, true)
      assert.match(mono.map, /startServer/)
      const syncMono = buildRepoMap(monoDir, cfg)
      assert.equal(syncMono.active, true)
    } finally {
      rmSync(smallDir, { recursive: true, force: true })
      rmSync(monoDir, { recursive: true, force: true })
    }
  })

  it('wraps read-only commands with rtk when available and caps large outputs', () => {
    assert.equal(wrapCommandWithRtk('git status', true), 'rtk git status')
    assert.equal(wrapCommandWithRtk('rm -rf foo', true), 'rm -rf foo')
    const capped = capToolOutput('a'.repeat(500), 100)
    assert.equal(capped.truncated, true)
    assert.match(capped.text, /OUTPUT TRUNCATED/)
  })

  it('loads only wiki/index.md and stays inactive when it is absent', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-os-wiki-'))
    try {
      const empty = checkWikiFreshness(dir)
      assert.equal(empty.active, false)
      assert.equal(empty.prompt, '')
      assert.equal(empty.indexChars, 0)

      mkdirSync(join(dir, 'wiki'))
      writeFileSync(join(dir, 'wiki', 'index.md'), '# Wiki\n- auth-contracts.md: auth\n- deploy.md: deploy\n')
      writeFileSync(join(dir, 'wiki', 'auth-contracts.md'), 'Sources: [src/auth.js]\nLast-verified: 00000000\n\nAuth uses a session cookie.\n')
      const loaded = checkWikiFreshness(dir)
      assert.equal(loaded.active, true)
      assert.match(loaded.prompt, /agent-os|Project Wiki Index/)
      assert.match(loaded.prompt, /auth-contracts\.md/)
      assert.equal(loaded.prompt.includes('Auth uses a session cookie'), false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('flags a wiki page [stale] when a tracked source changes, with 0 LLM tokens', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-os-wiki-stale-'))
    try {
      mkdirSync(join(dir, 'src'))
      mkdirSync(join(dir, 'wiki'))
      writeFileSync(join(dir, 'src', 'schema.js'), 'export const version = 1\n')
      const hash = computeSourcesHash(dir, ['src/schema.js'])
      assert.match(hash, /^[0-9a-f]{64}$/)
      writeFileSync(
        join(dir, 'wiki', 'db-schema.md'),
        `sources: [src/schema.js]\nlast-verified: ${hash}\n\n## DB schema\nversion column.\n`,
      )
      writeFileSync(join(dir, 'wiki', 'index.md'), '# Wiki\n- db-schema.md: DB schema invariants\n')

      const fresh = checkWikiFreshness(dir)
      assert.equal(fresh.active, true)
      assert.deepEqual(fresh.stalePages, [])
      assert.equal(fresh.prompt.includes('invariants [stale]'), false)

      writeFileSync(join(dir, 'src', 'schema.js'), 'export const version = 2\n')
      const stale = checkWikiFreshness(dir)
      assert.deepEqual(stale.stalePages, ['db-schema.md'])
      assert.match(stale.prompt, /db-schema\.md: DB schema invariants \[stale\]/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('parses page metadata, accepts hash prefixes, and caches index reads', () => {
    const meta = parseWikiPageMeta('sources: ["a.js", b/c.mjs]\nlast-verified: ABCDEF0123456789\n\nbody\n')
    assert.deepEqual(meta.sources, ['a.js', 'b/c.mjs'])
    assert.equal(meta.lastVerified, 'abcdef0123456789')

    const dir = mkdtempSync(join(tmpdir(), 'agent-os-wiki-cache-'))
    try {
      mkdirSync(join(dir, 'wiki'))
      writeFileSync(join(dir, 'wiki', 'index.md'), '# Wiki\n')
      writeFileSync(join(dir, 'src.js'), 'export const x = 1\n')
      const hash = computeSourcesHash(dir, ['src.js'])
      writeFileSync(join(dir, 'wiki', 'page.md'), `sources: [src.js]\nlast-verified: ${hash.slice(0, 12)}\n`)
      const cache = createWikiIndexCache(60_000)
      const first = cache.get(dir)
      assert.equal(first.active, true)
      assert.equal(first.stalePages.length, 0)
      writeFileSync(join(dir, 'src.js'), 'export const x = 2\n')
      const cached = cache.get(dir)
      assert.equal(cached.stalePages.length, 0)
      cache.invalidate(dir)
      assert.deepEqual(cache.get(dir).stalePages, ['page.md'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('wires agent-os:wiki-index prompt section from the agent cwd', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-os-wiki-plugin-'))
    try {
      mkdirSync(join(dir, 'wiki'))
      writeFileSync(join(dir, 'wiki', 'index.md'), '# Wiki\n- known-errors.md: recurring bug fixes\n')
      const sections = []
      const promptService = {
        getSectionOrder: () => 50,
        section: (def) => {
          sections.push(def)
          return () => {}
        },
      }
      const ctx = {
        get: (key) => (key === 'systemPrompt' ? promptService : undefined),
        systemPrompt: promptService,
        on: () => () => {},
        effect: () => {},
        logger: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
      }
      const outer = {
        on: () => {},
        inject: (_deps, cb) => cb(ctx),
        effect: () => {},
        logger: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
      }
      applyAgentOsPlugin(outer, { repoRoot: dir, logFile: join(tmpdir(), `agent-os-wiki-${process.pid}.jsonl`) })
      const wiki = sections.find((s) => s.name === 'agent-os:wiki-index')
      assert.ok(wiki !== undefined)
      assert.match(wiki.text({ agent: { cwd: dir } }), /known-errors\.md/)
      assert.equal(wiki.text({ agent: { cwd: join(dir, 'missing') } }), '')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
