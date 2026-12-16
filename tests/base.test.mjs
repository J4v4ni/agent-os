import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createReportCheck, REPORT_NOTE } from '../core/report-check.mjs'

const run = (script, ...args) => execFileSync(process.execPath, [join('scripts', script), ...args], { encoding: 'utf8' })

test('setup lists projects in place and keeps existing files; new-project registers', () => {
  const base = mkdtempSync(join(tmpdir(), 'base-'))
  try {
    mkdirSync(join(base, 'group', 'app'), { recursive: true })
    writeFileSync(join(base, 'group', 'app', 'package.json'), '{}')
    writeFileSync(join(base, 'AGENTS.md'), 'mine')
    run('setup-base.mjs', base)
    run('new-project.mjs', base, 'shop')
    const registry = readFileSync(join(base, 'REGISTRY.md'), 'utf8')
    assert.match(registry, /\| app \| group\/app \| missing \|/)
    assert.match(registry, /\| shop \| shop \| yes \|/)
    assert.equal(readFileSync(join(base, 'AGENTS.md'), 'utf8'), 'mine')
    assert.match(readFileSync(join(base, 'shop', 'AGENTS.md'), 'utf8'), /— shop/)
    assert.throws(() => run('new-project.mjs', base, 'shop'))

    const check = createReportCheck()
    const call = { tool: 'read', args: '{}', cwd: join(base, 'shop'), session: 's' }
    assert.equal(check.note(call), REPORT_NOTE)
    assert.equal(check.note({ ...call, tool: 'edit' }), null)
    const nextSession = { ...call, session: 't', tool: 'grep' }
    assert.equal(check.note(nextSession), REPORT_NOTE)
    assert.equal(check.note({ ...nextSession, tool: 'write', args: '{"file_path":"MANAGER-REPORT.md"}' }), null)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})


test('setup can refresh managed instructions without overwriting shared indexes', () => {
  const base = mkdtempSync(join(tmpdir(), 'base-refresh-'))
  try {
    run('setup-base.mjs', base)
    writeFileSync(join(base, 'AGENTS.md'), 'owner customisation')
    writeFileSync(join(base, 'coo', 'skills', 'INDEX.md'), 'installed skill inventory')
    run('setup-base.mjs', base)
    assert.equal(readFileSync(join(base, 'AGENTS.md'), 'utf8'), 'owner customisation')
    run('setup-base.mjs', base, '--refresh-managed')
    assert.match(readFileSync(join(base, 'AGENTS.md'), 'utf8'), /top-most manager/)
    assert.equal(readFileSync(join(base, 'coo', 'skills', 'INDEX.md'), 'utf8'), 'installed skill inventory')
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
