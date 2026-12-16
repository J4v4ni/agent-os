/**
 * Deploy the COO workspace layer from workspace-seed/ into the separate
 * projects workspace and refresh REGISTRY.md. Existing files are preserved.
 *
 * --refresh-managed overwrites only harness-owned instruction/template files;
 * it deliberately preserves REGISTRY.md owner text and shared-resource indexes.
 *
 * Usage:
 *   node scripts/setup-base.mjs "D:\\Coding\\project"
 *   node scripts/setup-base.mjs "D:\\Coding\\project" --refresh-managed
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeRegistry } from './base-lib.mjs'

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'workspace-seed')
const REFRESHABLE = new Set([
  'AGENTS.md',
  'coo/AGENTS.md',
  'coo/project-template/AGENTS.md',
  'coo/project-template/MANAGER-REPORT.md',
  'coo/project-template/README.md',
  'coo/staff/installer.md',
  'coo/staff/project-creator.md',
])
const [workspaceArg, ...flags] = process.argv.slice(2)
const refreshManaged = flags.includes('--refresh-managed')

function copyMissing(from, to, relativeDir = '') {
  mkdirSync(to, { recursive: true })
  for (const name of readdirSync(from)) {
    const sourcePath = join(from, name)
    const targetPath = join(to, name)
    const relativePath = relativeDir ? `${relativeDir}/${name}` : name
    if (statSync(sourcePath).isDirectory()) {
      copyMissing(sourcePath, targetPath, relativePath)
    } else if (existsSync(targetPath)) {
      if (refreshManaged && REFRESHABLE.has(relativePath)) {
        copyFileSync(sourcePath, targetPath)
        console.log(`updated ${targetPath}`)
      } else {
        console.log(`kept    ${targetPath}`)
      }
    } else {
      copyFileSync(sourcePath, targetPath)
      console.log(`created ${targetPath}`)
    }
  }
}

if (!workspaceArg || !existsSync(workspaceArg)) {
  console.error('Give the projects workspace, e.g. node scripts/setup-base.mjs "D:\\Coding\\project"')
  process.exit(1)
}
const workspace = resolve(workspaceArg)
copyMissing(source, workspace)
const projects = writeRegistry(workspace)
console.log(`REGISTRY.md lists ${projects.length} project(s).`)
if (refreshManaged) console.log('Managed COO/project-template instructions refreshed; shared indexes and project folders were preserved.')
