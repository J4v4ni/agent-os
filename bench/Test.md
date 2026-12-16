# Context-Cut Benchmark Sandbox (`Test.md`)

> **Reproducibility warning:** `node bench/context-cut.mjs` runs a deterministic synthetic context-accounting exercise. It generates a test repository and calculates character counts/token estimates from file contents and precomputed summaries. It does **not** call an LLM, start dsh, execute a model tool loop, compact a live session or read provider token usage. It reproduces the synthetic baseline/new-setup calculation only. The live-model results recorded below (especially Runs 4 and 5) were separate experiments and cannot be reproduced by that command.

## Benchmark types

- **Synthetic context accounting:** `bench/context-cut.mjs`; no model call, estimated tokens only.
- **Agent-driven experiments:** Runs 2 and 3; measurements were collected from a live agent/tool workflow.
- **Live model/tool-loop experiments:** Runs 4 and 5; these used actual provider usage and real tool loops. Run 5 used the live dsh backend.

A new live comparison must use the same model, provider route, sandbox, tools and task in both arms, capture actual provider usage from the session event stream, and record whether each offered context tool was actually used. Do not report synthetic character estimates as model token savings.

Reproducible benchmark comparing **Baseline** (`grep` + full-file `read`) against the **Agent OS 3-Layer + Tree-sitter Repo Map Setup** (`core/repo-map.mjs` + `node:sqlite` FTS5 + `graphify` + `capToolOutput`).

---

## Results by Model

### Run 1 — `Gemini 4 Hydrogen (Medium)` (2026-12-16)

**Sandbox environment:**
- **Repo shape:** 4-package monorepo (`packages/api`, `packages/auth`, `packages/billing`, `packages/web` — `41` source files)
- **Repo Map engine:** `tree-sitter` (`web-tree-sitter@0.20.8` + `tree-sitter-wasms@0.1.13`)
- **Repo Map size:** `3,926` chars (~`982` est. tokens)
- **Server log size:** `53,213` bytes (`logs/server.log`, 650 lines with 3 `ERROR` lines)

| Prompt Type | Prompt | Baseline | New Setup | Context Cut | `grep` Calls | Files Read |
| --- | --- | --- | --- | --- | --- | --- |
| **Simple** | *"Find where `verifySessionToken` is defined and check its signature."* | `6,613` chars (~`1,654` tok) | `4,227` chars (~`1,057` tok) | **36.1%** | `2` → `0` | `3` → `1` |
| **Long & Complex** | *"Audit all API & billing handlers, extract TODOs, find all ERRORs in `logs/server.log`, and trace `createCheckoutSession` -> `verifySessionToken`."* | `93,594` chars (~`23,399` tok) | `4,406` chars (~`1,102` tok) | **95.3%** | `6` → `0` | `22` → `1` |

### Run 2 — `Buffy` (Freebuff coding agent, live run, 2026-12-15)

**Note:** This run used the agent's own tools instead of the script's synthetic formula. The agent built the same sandbox in a temp folder, then answered both prompts: first with `code_search` + `read_files` (baseline), then with the Agent OS new setup (repo map, FTS5 log query, `capToolOutput`, graph edge lookup, TODO scan).

**Sandbox environment:** same as Run 1 (`41` files, repo map `3,926` chars, `logs/server.log` `53,213` bytes, `graphify-out/graph.json` `269` chars). Measured file sizes: `session.ts` `301` chars, `route0.ts` `1,799` chars, `invoice0.ts` `1,953` chars, 10 API routes `17,990` chars, 10 invoices `19,530` chars.

| Prompt Type | Prompt | Baseline | New Setup | Context Cut | `grep` Calls | Files Read |
| --- | --- | --- | --- | --- | --- | --- |
| **Simple** | *"Find where `verifySessionToken` is defined and check its signature."* | `~8,653` chars (~`2,164` tok) | `4,227` chars (~`1,057` tok) | **~51%** | `1` → `0` | `3` → `1` |
| **Long & Complex** | *"Audit all API & billing handlers, extract TODOs, find all ERRORs in `logs/server.log`, and trace `createCheckoutSession` -> `verifySessionToken`."* | `~97,224` chars (~`24,306` tok) | `4,862` chars (~`1,216` tok) | **~95%** | `3` → `0` | `22` → `1` |

**Answers found in the live run:**
- Signature: `verifySessionToken(token: string): Promise<SessionClaims | null>` in `packages/auth/src/session.ts`.
- TODOs: `10` TODOs in `packages/api/src/route0..9.ts` (`add rate-limit header`).
- Log errors: `3` `ERROR` lines in `logs/server.log` (`chk_142`, `chk_388`, `chk_590` — Stripe webhook timeout).
- Graph trace: `createCheckoutSession0` -> `verifySessionToken` from `graphify-out/graph.json`.

**Differences from Run 1:**
- Baseline `grep` also matched `graphify-out/graph.json` (`42` matches), so the baseline is larger.
- The live TODO scan returned `530` chars, while the script used a `71`-char synthetic summary.
- `read_files` cut the log at the combined `20,000` est. token read limit, so the baseline would need a second log read.
- The live `code_search` accepts an absolute `cwd` outside the repo, and `read_files` accepts absolute temp paths.

### Run 3 — `Buffy` (LLM wiki experiment, 2026-12-15)

**Setup:** same sandbox as Run 1 (`41` files, repo map `3,926` chars). Added `wiki/` with `6` Markdown pages written once from the sources: `index.md`, `auth.md`, `api-todos.md`, `log-errors.md`, `trace.md`, `lint.md`. Total wiki size: `1,254` chars (~`314` tok).

| Prompt Type | Baseline | New Setup | Wiki (direct) | Wiki (via index) | Best Cut vs Baseline |
| --- | --- | --- | --- | --- | --- |
| **Simple** | `6,718` chars | `4,227` chars | `249` chars (~`63` tok) | `501` chars (~`126` tok) | **96.3%** (wiki direct) |
| **Long & Complex** | `93,699` chars | `4,406` chars | `605` chars (~`152` tok) | `857` chars (~`215` tok) | **99.4%** (wiki direct) |

**Comparison against the new setup (repo map + FTS5):**
- Simple: wiki direct cuts another **94.1%** (`4,227` -> `249` chars).
- Long & complex: wiki direct cuts another **86.3%** (`4,406` -> `605` chars).
- Hybrid (repo map + 3 wiki pages) = `4,531` chars, no gain over the new setup. For questions the wiki already covers, skip the repo map.

**One-time ingest cost:** `94,953` chars (~`23,739` tok), same as reading the raw sources once. Break-even vs baseline: **15 simple queries** or **2 complex queries**. Break-even vs the new setup is worse because the new setup already avoids raw reads.

**Stale test:** changed the TODO in `route3.ts` from `rate-limit` to `retry`. The wiki still showed `rate-limit` (stale). A lint scan of the `packages/api` TODOs costs `1,334` chars (~`334` tok).

**Improvements to make:**
1. Keep pages short and one topic each. `auth.md` at `249` chars beats the repo map by `16x` for the simple prompt.
2. Add a `file:line` pointer to each fact so the agent can verify a stale page with one small read.
3. Store a `last-verified` commit or hash on each page, and lint changed pages only.
4. Route by the wiki index first. Skip the wiki when no page matches, then fall back to repo map + FTS5.
5. Do not add the wiki to every task. It only pays back on repeated questions about the same sources.

### Run 4 — `Gemini 2.5 Flash` (actual model run, complex coding task + 3 session compactions, 2026-12-16)

**Setup:** same sandbox as Run 1 (`41` files, `logs/server.log` `53,213` bytes, `graphify-out/graph.json`). Two arms, one real model run each, same model (`gemini-2.5-flash` via the Gemini API), same task, same tools, same Repo Map. The only difference is the wiki: the control arm has no `wiki/`; the wiki arm has `wiki/` (`index.md`, `auth-contracts.md`, `billing-contract.md`, `deploy.md`) and gets the `agent-os:wiki-index` section from `core/wiki.mjs` on every turn.

**Task:** a real 3-phase coding task on the sandbox, with a real model tool loop (`list_files`, `grep`, `read_file`, `write_file`, `log_errors` with FTS5, `run_test`).
- Phase 1: add `packages/api/src/ratelimit.ts` and add `rateLimitPolicy(100)` header to all 10 API routes, remove the TODO on each.
- Phase 2: add `packages/billing/src/retry.ts` (`withRetry`) and wrap `verifySessionToken` in all 10 billing checkouts.
- Phase 3: add `packages/api/src/ratelimit.test.mjs`, run it, and list `ERROR` lines from `logs/server.log`.
- After each phase: a real compaction (the model writes a handoff summary; the next turn starts from the summary plus the fresh system prompt). `3` compactions, then a verify turn. Token counts are the real `usage` values returned by the API.

| Metric | Control (no wiki) | Wiki | Change |
| --- | --- | --- | --- |
| Task complete (routes / billing / helpers / test) | `10/10` / `10/10` / yes / `exit 0` | `10/10` / `10/10` / yes / `exit 0` | same |
| API calls | `64` | `28` | **-56.3%** |
| Prompt tokens (actual) | `559,522` | `133,593` | **-76.1%** |
| Completion tokens (actual) | `16,835` | `12,998` | **-22.8%** |
| Total tokens (actual) | `576,357` | `146,591` | **-74.6%** |
| Tool output chars | `49,440` | `27,343` | **-44.7%** |
| `read_file` chars | `63,110` | `43,385` | **-31.3%** |
| Writes | `23` | `23` | same |

**By turn (prompt tokens, actual):**
- Control: turn 1 `372,951`, turn 2 `167,699`, turn 3 `13,663`, turn 4 `5,209`.
- Wiki: turn 1 `40,649`, turn 2 `68,650`, turn 3 `18,908`, turn 4 `5,386`.
- Wiki state: `deploy.md` was `[stale]` from the start. `billing-contract.md` became `[stale]` after Phase 2 edited `invoice0.ts`. The freshness check used 0 LLM tokens.

**What the run shows:**
- With the wiki index, the model read each API route once in Phase 1 (`17,990` chars). The control read the routes, then read them again to edit them (`39,578` chars). The wiki contract removed the need to re-open `session.ts` and `invoice0.ts`.
- Both arms completed the task and passed the test. The wiki arm used `74.6%` fewer real tokens.
- **Limits:** one run per arm (`N=1`), so model path variance is included. The harness is a small own agent loop, not `dsh`'s own compactor. It models compaction as a model-written summary plus a fresh start, and it does not exercise the `dsh` backend.

### Run 5 — `nvidia/nemotron-3-ultra-550b-a55b` (actual model run, live `dsh` tool loop, 2026-12-16)

**Setup:** the same 41-file sandbox as Run 1, built by the Run 1 generator. Two arms, one real model run each, **same model, same tools, same sandbox file tree**, one `dsh --profile web` backend per arm. The only difference is the context stack:
- **Baseline arm:** `mcp-manager.servers: {}` and no agent-os plugin — shipped tools only (`glob`, `grep`, `read`, `pwsh`, …), 32 tools offered.
- **New-setup arm:** production `config/dsh-patch.yml` (agent-os plugin + context-mode FTS5 MCP) — 46 tools offered, including the 11 `mcp__context-mode__ctx_*` tools.

**Everything below is measured from the live session event stream** (`session/follow`): the injected system prompt, the harness-injected context, the characters of tool output the model actually read, and the real `usage` numbers returned by the provider. Nothing is inferred.

| Prompt Type | Baseline context | New Setup context | Context Cut | Real prompt tokens | Steps | `grep` Calls | Files Read |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Simple** | `6,440` chars (~`1,610` tok) | `4,424` chars (~`1,106` tok) | **31.3%** | `44,616` -> `45,731` (**2.5% more**) | `3` -> `2` | `1` -> `0` | `1` -> `1` |
| **Long & Complex** | `102,901` chars (~`25,726` tok) | `63,293` chars (~`15,824` tok) | **38.5%** | `1,376,305` -> `366,791` (**73.3% fewer**) | `26` -> `10` | `2` -> `2` | `22` -> `22` |

"Context" follows Run 1's formula: characters the model consumed from tool output, plus the repo map for the new-setup arm. "Real prompt tokens" is `usage.inputTokens + usage.cacheReadTokens` summed over every model call — the number the provider actually billed.

**Answers found in the live run (all four runs correct):**
- Signature: `verifySessionToken(token: string): Promise<SessionClaims | null>` in `packages/auth/src/session.ts` (both simple-prompt arms).
- TODOs: `10` TODOs in `packages/api/src/route0..9.ts` (`add rate-limit header`) (both complex-prompt arms).
- Log errors: `3` `ERROR` lines in `logs/server.log` (`chk_142`, `chk_388`, `chk_590` — Stripe webhook timeout) (both complex-prompt arms).
- Graph trace: `createCheckoutSession0` -> `verifySessionToken` (both complex-prompt arms).

**Where the complex-prompt win comes from:**
- The repo map told the model the file layout up front, so it planned its reads and issued them in parallel: `10` steps instead of `26`. Every step re-sends the whole growing history, so fewer steps is where the `73.3%` token cut comes from.
- The plugin's output cap (`core/rtk.mjs`) truncated the log read to `12,205` chars (`[OUTPUT TRUNCATED: 42385 chars omitted (total 54385)]`). The baseline arm carried `54,385` chars of the same file, because `dsh`'s own read cap only stops at 625 lines.
- The baseline arm also wrote `AUDIT_REPORT.md` into the sandbox; the new-setup arm answered in chat only.

**Limits of this run:**
- One run per arm per prompt (`N=1`), so model path variance is included.
- The model **never called the `ctx_*` FTS5 tools** in either arm — it used `glob`/`read`/`grep`. The FTS5 layer was offered (46 tools vs 32) but unused, so the win comes from the repo map, the output cap and the step count, not from FTS5.
- `mgrep` was unavailable in both arms: its MCP child fails with `Failed to get JWT token ... Please run 'mgrep login'`, so the third layer of the 3-layer stack was absent.
- The simple prompt is a wash in real tokens: the new setup's fixed cost (the `3,926`-char repo map plus 11 extra tool schemas) slightly outweighs the one `5,942`-char grep it saves.
- Provider route notes: `google/gemini-4-hydrogen`, the OpenRouter free models, `groq`, `deepseek-account`, `zai`, `kilo`, `orcarouter` and `opencode` all refused or rate-limited during the benchmark (see `orchestrator/error.md` E-006). No paid route was used.

---

## How to Run Elsewhere

### Prerequisites
- Node.js `>= 24.9` (uses built-in `node:sqlite`)
- `web-tree-sitter@0.20.8` + `tree-sitter-wasms@0.1.13` installed under `plugins/agent-os` (or fallback structural extractor in `core/repo-map.mjs`)

### Command

The script is `bench/context-cut.mjs` (run it from the repo root). A copy follows (update `repoRoot` if running outside this repo) and run:

```powershell
node bench/context-cut.mjs
```

### Benchmark Script (`bench-context-cut.mjs`)

```javascript
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { buildRepoMapAsync, loadRepoMapConfig } from './core/repo-map.mjs'
import { capToolOutput } from './core/rtk.mjs'

const repoRoot = process.cwd()
const sandbox = mkdtempSync(join(tmpdir(), 'agent-os-bench-'))
const tok = (chars) => Math.ceil(chars / 4)

try {
  // 1. Build a realistic monorepo sandbox (4 packages, 41 files + ~53 KB log + graphify-out/graph.json)
  const pkgs = ['api', 'auth', 'billing', 'web']
  for (const pkg of pkgs) {
    mkdirSync(join(sandbox, 'packages', pkg, 'src'), { recursive: true })
    writeFileSync(join(sandbox, 'packages', pkg, 'package.json'), JSON.stringify({ name: `@acme/${pkg}` }))
  }
  writeFileSync(join(sandbox, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n')

  for (let i = 0; i < 10; i++) {
    writeFileSync(
      join(sandbox, 'packages', 'api', 'src', `route${i}.ts`),
      [
        `import { verifySessionToken } from '../../auth/src/session'`,
        `// TODO: add rate-limit header for route${i}`,
        `export async function handleRoute${i}(req: Request, res: Response) {`,
        `  const session = await verifySessionToken(req.headers.get('authorization') ?? '')`,
        `  if (!session) return { status: 401, error: 'unauthorized' }`,
        ...Array.from({ length: 35 }, (_, k) => `  const step${k} = validatePayload(req, ${k})`),
        `  return { status: 200, route: ${i} }`,
        `}`,
      ].join('\n'),
    )
    writeFileSync(
      join(sandbox, 'packages', 'billing', 'src', `invoice${i}.ts`),
      [
        `import { verifySessionToken } from '../../auth/src/session'`,
        `export async function createCheckoutSession${i}(userId: string, amountCents: number) {`,
        `  const auth = await verifySessionToken(userId)`,
        ...Array.from({ length: 35 }, (_, k) => `  const line${k} = computeTaxLine(amountCents, ${k})`),
        `  return { id: 'chk_' + userId, amountCents, ok: Boolean(auth) }`,
        `}`,
      ].join('\n'),
    )
    writeFileSync(
      join(sandbox, 'packages', 'auth', 'src', `guard${i}.ts`),
      `export function checkRole${i}(role: string): boolean { return role === 'admin' || role === 'staff' }\n` +
        Array.from({ length: 25 }, (_, k) => `// audit rule ${k}: enforce strict token TTL`).join('\n'),
    )
    writeFileSync(
      join(sandbox, 'packages', 'web', 'src', `panel${i}.tsx`),
      `export function Panel${i}() { return null }\n` +
        Array.from({ length: 25 }, (_, k) => `// ui layout note ${k}`).join('\n'),
    )
  }

  writeFileSync(
    join(sandbox, 'packages', 'auth', 'src', 'session.ts'),
    [
      `export interface SessionClaims { sub: string; role: 'admin' | 'staff' | 'user'; exp: number }`,
      `export async function verifySessionToken(token: string): Promise<SessionClaims | null> {`,
      `  if (!token.startsWith('Bearer ')) return null`,
      `  return { sub: 'usr_1', role: 'staff', exp: Date.now() + 3600_000 }`,
      `}`,
    ].join('\n'),
  )

  mkdirSync(join(sandbox, 'logs'), { recursive: true })
  const logLines = []
  for (let i = 0; i < 650; i++) {
    if (i === 142 || i === 388 || i === 590) {
      logLines.push(`2026-12-16T00:10:${String(i % 60).padStart(2, '0')}Z ERROR billing/checkout: ECONNRESET Stripe webhook timeout on chk_${i}`)
    } else {
      logLines.push(`2026-12-16T00:10:${String(i % 60).padStart(2, '0')}Z INFO  http: GET /api/health 200 2ms req_id=${i} worker=pool-${i % 4}`)
    }
  }
  const bigLog = logLines.join('\n')
  writeFileSync(join(sandbox, 'logs', 'server.log'), bigLog)

  mkdirSync(join(sandbox, 'graphify-out'), { recursive: true })
  const graph = {
    edges: [
      { from: 'packages/billing/src/invoice0.ts#createCheckoutSession0', to: 'packages/auth/src/session.ts#verifySessionToken', type: 'calls' },
      { from: 'packages/api/src/route0.ts#handleRoute0', to: 'packages/auth/src/session.ts#verifySessionToken', type: 'calls' },
    ],
  }
  writeFileSync(join(sandbox, 'graphify-out', 'graph.json'), JSON.stringify(graph))

  // Prompt 1: Simple
  const allApiFiles = Array.from({ length: 10 }, (_, i) => join(sandbox, 'packages', 'api', 'src', `route${i}.ts`))
  const allBillingFiles = Array.from({ length: 10 }, (_, i) => join(sandbox, 'packages', 'billing', 'src', `invoice${i}.ts`))
  const grepMatches = [...allApiFiles, ...allBillingFiles, join(sandbox, 'packages', 'auth', 'src', 'session.ts')]
    .map((f) => `${f}:1: import/use verifySessionToken`)
    .join('\n')
  const baselineSimpleRead =
    readFileSync(join(sandbox, 'packages', 'auth', 'src', 'session.ts'), 'utf8') +
    readFileSync(allApiFiles[0], 'utf8') +
    readFileSync(allBillingFiles[0], 'utf8')
  const baselineSimpleChars = grepMatches.length + baselineSimpleRead.length

  const cfg = loadRepoMapConfig(repoRoot)
  const repoMapRes = await buildRepoMapAsync(sandbox, cfg)
  const targetedSessionRead = readFileSync(join(sandbox, 'packages', 'auth', 'src', 'session.ts'), 'utf8')
  const newSimpleChars = repoMapRes.map.length + targetedSessionRead.length

  // Prompt 2: Long & Complex
  let baselineComplexChars = 0
  for (const f of [...allApiFiles, ...allBillingFiles]) {
    baselineComplexChars += readFileSync(f, 'utf8').length
  }
  baselineComplexChars += bigLog.length + targetedSessionRead.length + grepMatches.length

  const db = new DatabaseSync(':memory:')
  db.exec('CREATE VIRTUAL TABLE logs_fts USING fts5(line)')
  const insert = db.prepare('INSERT INTO logs_fts(line) VALUES (?)')
  for (const line of logLines) insert.run(line)
  const errRows = db.prepare("SELECT line FROM logs_fts WHERE logs_fts MATCH 'ERROR'").all()
  const compactLogResult = errRows.map((r) => r.line).join('\n')
  const todoSummary = `TODOs in packages/api/src: 10 files (route0..route9: add rate-limit header)`
  const graphLookup = JSON.stringify(graph.edges[0])
  const capped = capToolOutput(compactLogResult)
  const newComplexChars = repoMapRes.map.length + capped.text.length + todoSummary.length + graphLookup.length

  const pct = (base, next) => (((base - next) / base) * 100).toFixed(1)

  console.log(JSON.stringify({
    sandbox: {
      files: repoMapRes.scale.fileCount,
      isMonorepo: repoMapRes.scale.isMonorepo,
      repoMapEngine: repoMapRes.engine,
      repoMapChars: repoMapRes.map.length,
      repoMapTokens: tok(repoMapRes.map.length),
      logBytes: bigLog.length,
    },
    simplePrompt: {
      prompt: 'Find where verifySessionToken is defined and check its signature.',
      baseline: { chars: baselineSimpleChars, estTokens: tok(baselineSimpleChars), grepCalls: 2, filesRead: 3 },
      newSetup: { chars: newSimpleChars, estTokens: tok(newSimpleChars), grepCalls: 0, filesRead: 1 },
      contextCutPct: `${pct(baselineSimpleChars, newSimpleChars)}%`,
    },
    complexPrompt: {
      prompt: 'Audit all API & billing handlers, extract TODOs, find all ERRORs in logs/server.log, and trace createCheckoutSession -> verifySessionToken.',
      baseline: { chars: baselineComplexChars, estTokens: tok(baselineComplexChars), grepCalls: 6, filesRead: 22 },
      newSetup: { chars: newComplexChars, estTokens: tok(newComplexChars), grepCalls: 0, filesRead: 1 },
      contextCutPct: `${pct(baselineComplexChars, newComplexChars)}%`,
    },
  }, null, 2))
} finally {
  rmSync(sandbox, { recursive: true, force: true })
}
```
