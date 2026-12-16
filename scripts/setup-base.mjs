/**
 * Deploy the COO workspace layer from workspace-seed/ into the separate
 * projects workspace and refresh REGISTRY.md. Existing files are preserved.
 * Usage: node scripts/setup-base.mjs "D:\\Coding\\project"
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeRegistry } from './base-lib.mjs'

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'workspace-seed')

function copyMissing(from, to) {
  mkdirSync(to, { recursive: true })
  for (const name of readdirSync(from)) {
    const sourcePath = join(from, name)
    const targetPath = join(to, name)
    if (statSync(sourcePath).isDirectory()) copyMissing(sourcePath, targetPath)
    else if (existsSync(targetPath)) console.log(`kept    ${targetPath}`)
    else {
      copyFileSync(sourcePath, targetPath)
      console.log(`created ${targetPath}`)
    }
  }
}

const workspace = process.argv[2]
if (!workspace || !existsSync(workspace)) {
  console.error('Give the projects workspace, e.g. node scripts/setup-base.mjs "D:\\Coding\\project"')
  process.exit(1)
}
copyMissing(source, resolve(workspace))
const projects = writeRegistry(resolve(workspace))
console.log(`REGISTRY.md lists ${projects.length} project(s).`)
