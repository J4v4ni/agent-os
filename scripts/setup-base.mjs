/**
 * Add the COO layer to the base folder and list every project in REGISTRY.md.
 * Moves nothing and never overwrites an existing file (except the registry table).
 * Usage: node scripts/setup-base.mjs "D:\\My Coding Projects"
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeRegistry } from './base-lib.mjs'

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'base')

function copyMissing(from, to) {
  mkdirSync(to, { recursive: true })
  for (const name of readdirSync(from)) {
    const a = join(from, name)
    const b = join(to, name)
    if (statSync(a).isDirectory()) copyMissing(a, b)
    else if (existsSync(b)) console.log(`kept    ${b}`)
    else {
      copyFileSync(a, b)
      console.log(`created ${b}`)
    }
  }
}

const base = process.argv[2]
if (!base || !existsSync(base)) {
  console.error('Give the base folder, e.g. node scripts/setup-base.mjs "D:\\My Coding Projects"')
  process.exit(1)
}
copyMissing(source, resolve(base))
const projects = writeRegistry(resolve(base))
console.log(`REGISTRY.md lists ${projects.length} project(s).`)
