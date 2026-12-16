/**
 * Create a project from coo/project-template and add it to the registry.
 * Usage: node scripts/new-project.mjs "<base folder>" <name>
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { writeRegistry } from './base-lib.mjs'

const [base, name] = process.argv.slice(2)
if (!base || !name || !/^[\w][\w .-]*$/.test(name)) {
  console.error('Usage: node scripts/new-project.mjs "<base folder>" <name>')
  process.exit(1)
}
const template = join(resolve(base), 'coo', 'project-template')
const target = join(resolve(base), name)
if (!existsSync(template)) {
  console.error('No project template. Run setup-base.mjs first.')
  process.exit(1)
}
if (existsSync(target)) {
  console.error(`${target} already exists; nothing was changed.`)
  process.exit(1)
}
mkdirSync(target)
for (const file of readdirSync(template)) {
  const out = file === 'gitignore.txt' ? '.gitignore' : file
  writeFileSync(join(target, out), readFileSync(join(template, file), 'utf8').replaceAll('{{name}}', name))
}
writeRegistry(resolve(base))
console.log(`Created ${target}`)
