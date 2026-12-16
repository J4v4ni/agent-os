import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCOO } from '../core/coo.mjs'

const makeAdapter = () => ({ logger: () => ({ info: () => {}, warn: () => {}, error: () => {} }) })

describe('COO (workspace-wide oversight)', () => {
  it('is the top-level workspace overseer, not a project Manager', () => {
    const root = mkdtempSync(join(tmpdir(), 'coo-'))
    try {
      const coo = createCOO(makeAdapter(), { repoRoot: root, workspaceRoot: root })
      assert.equal(coo.name, 'coo')
      assert.equal(coo.mode, 'workspace-oversight')
      assert.equal(typeof coo.readManagerReports, 'function')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
  it('reads projects and Manager reports from the workspace registry', () => {
    const root = mkdtempSync(join(tmpdir(), 'coo-workspace-'))
    try {
      mkdirSync(join(root, 'Atlas'), { recursive: true })
      writeFileSync(join(root, 'REGISTRY.md'), [
        '<!-- registry:start -->', '| Project | Path | Manager report |', '| --- | --- | --- |',
        '| Atlas | Atlas | yes |', '<!-- registry:end -->',
      ].join('\n'))
      writeFileSync(join(root, 'Atlas', 'MANAGER-REPORT.md'), '# Atlas report\n- State: active')
      const coo = createCOO(makeAdapter(), { repoRoot: root, workspaceRoot: root })
      assert.deepEqual(coo.readWorkspaceProjects(), [{ name: 'Atlas', path: 'Atlas', reportListed: true }])
      assert.equal(coo.readManagerReports()[0].status, 'available')
      assert.match(coo.readManagerReports()[0].content, /State: active/)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
  it('refuses registry paths outside the workspace', () => {
    const root = mkdtempSync(join(tmpdir(), 'coo-safe-'))
    try {
      writeFileSync(join(root, 'REGISTRY.md'), [
        '<!-- registry:start -->', '| Project | Path | Report |', '| --- | --- | --- |',
        '| Escape | ../outside | yes |', '<!-- registry:end -->',
      ].join('\n'))
      const coo = createCOO(makeAdapter(), { repoRoot: root, workspaceRoot: root })
      assert.equal(coo.readManagerReports()[0].status, 'invalid-path')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
  it('persists global edits across COO instances', () => {
    const root = mkdtempSync(join(tmpdir(), 'coo-events-'))
    try {
      const first = createCOO(makeAdapter(), { repoRoot: root, workspaceRoot: root })
      const record = first.globalEdit({ file: 'config/budget.json', apiKey: 'sk-12345678901234567890' }, 'coo-config-manager')
      const second = createCOO(makeAdapter(), { repoRoot: root, workspaceRoot: root })
      assert.equal(second.listGlobalEdits().length, 1)
      assert.equal(second.listGlobalEdits()[0].eventId, record.eventId)
      assert.equal(record.change.apiKey, '[REDACTED]')
      assert.doesNotMatch(readFileSync(join(root, 'logs', 'coo-events.jsonl'), 'utf8'), /sk-12345678901234567890/)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
  it('persists project lifecycle confirmations', () => {
    const root = mkdtempSync(join(tmpdir(), 'coo-life-'))
    try {
      const coo = createCOO(makeAdapter(), { repoRoot: root, workspaceRoot: root })
      const record = coo.confirmProjectLifecycle('proj-1', { folderCreated: true, templatesPopulated: true, handedOff: true })
      assert.equal(record.handedOff, true)
      assert.match(readFileSync(join(root, 'logs', 'coo-events.jsonl'), 'utf8'), /project-lifecycle/)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
  it('keeps budget and model accounting helpers', () => {
    const root = mkdtempSync(join(tmpdir(), 'coo-budget-'))
    try {
      const coo = createCOO(makeAdapter(), { repoRoot: root, workspaceRoot: root })
      assert.equal(coo.checkBudget('r1', { provider: 'openrouter', model: 'x:free', isFree: true }).allowed, true)
      assert.equal(typeof coo.computeCostUsd, 'function')
      assert.equal(typeof coo.recordModelCall, 'function')
      assert.equal(coo.computeCostUsd({ input: 1_000_000, output: 0 }, { isFree: false, inputPer1M: 0.27 }), 0.27)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
})
