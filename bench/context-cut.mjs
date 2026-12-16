import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { buildRepoMapAsync, loadRepoMapConfig } from '../core/repo-map.mjs'
import { capToolOutput } from '../core/rtk.mjs'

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
