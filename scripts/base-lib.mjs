/** Shared by setup-base.mjs and new-project.mjs: find projects and write REGISTRY.md. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const MARKERS = ['.git', 'package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'MANAGER-REPORT.md']
const SKIP = new Set(['node_modules', 'coo', 'dist', 'build', 'target', 'vendor', 'venv'])
const START = '<!-- registry:start -->'
const END = '<!-- registry:end -->'

/** A folder with a marker is a project; we do not look inside it for more. */
export function findProjects(base, dir = base, depth = 0) {
  const found = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP.has(entry.name)) continue
    const path = join(dir, entry.name)
    if (MARKERS.some((marker) => existsSync(join(path, marker)))) {
      found.push({
        name: entry.name,
        path: relative(base, path).replaceAll('\\', '/'),
        report: existsSync(join(path, 'MANAGER-REPORT.md')),
      })
    } else if (depth < 2) {
      found.push(...findProjects(base, path, depth + 1))
    }
  }
  return found
}

export function writeRegistry(base) {
  const file = join(base, 'REGISTRY.md')
  const text = readFileSync(file, 'utf8')
  const from = text.indexOf(START)
  const to = text.indexOf(END)
  if (from < 0 || to < from) throw new Error(`${file} has no registry markers; add them and run again.`)
  const projects = findProjects(base).sort((a, b) => a.path.localeCompare(b.path))
  const rows = projects.map((p) => `| ${p.name} | ${p.path} | ${p.report ? 'yes' : 'missing'} |`)
  const table = [START, '| Project | Path (from the workspace folder) | Manager report |', '| --- | --- | --- |', ...rows, ''].join('\n')
  writeFileSync(file, text.slice(0, from) + table + text.slice(to))
  return projects
}
