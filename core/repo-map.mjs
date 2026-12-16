/**
 * Config-gated Repo Map generator for large repositories and monorepos.
 * Small single-package repos pay zero context overhead; monorepos (even with
 * few files) and large codebases receive a compact symbol-signature map capped
 * to config/repo-map.json's token budget.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

const EXT_TO_WASM = {
  '.ts': 'tree-sitter-typescript.wasm',
  '.tsx': 'tree-sitter-tsx.wasm',
  '.js': 'tree-sitter-javascript.wasm',
  '.jsx': 'tree-sitter-javascript.wasm',
  '.mjs': 'tree-sitter-javascript.wasm',
  '.cjs': 'tree-sitter-javascript.wasm',
  '.py': 'tree-sitter-python.wasm',
  '.go': 'tree-sitter-go.wasm',
  '.rs': 'tree-sitter-rust.wasm',
  '.java': 'tree-sitter-java.wasm',
  '.cs': 'tree-sitter-c_sharp.wasm',
}

const AST_DECL_TYPES = new Set([
  'export_statement',
  'function_declaration',
  'class_declaration',
  'interface_declaration',
  'type_alias_declaration',
  'enum_declaration',
  'function_definition',
  'class_definition',
  'decorated_definition',
  'function_item',
  'struct_item',
  'enum_item',
  'impl_item',
  'trait_item',
  'method_declaration',
  'type_declaration',
])

let tsParserPromise = null
const tsLangCache = new Map()

async function getTreeSitterParser() {
  if (tsParserPromise !== null) return tsParserPromise
  tsParserPromise = (async () => {
    try {
      const Parser = require(resolve(here, '..', 'plugins', 'agent-os', 'node_modules', 'web-tree-sitter'))
      await Parser.init()
      return Parser
    } catch {
      return null
    }
  })()
  return tsParserPromise
}

async function getTreeSitterLanguage(Parser, ext) {
  const wasmName = EXT_TO_WASM[ext]
  if (!wasmName) return null
  if (tsLangCache.has(wasmName)) return tsLangCache.get(wasmName)
  const wasmPath = resolve(here, '..', 'plugins', 'agent-os', 'node_modules', 'tree-sitter-wasms', 'out', wasmName)
  if (!existsSync(wasmPath)) {
    tsLangCache.set(wasmName, null)
    return null
  }
  try {
    const lang = await Parser.Language.load(wasmPath)
    tsLangCache.set(wasmName, lang)
    return lang
  } catch {
    tsLangCache.set(wasmName, null)
    return null
  }
}

/** Extract top-level declaration signatures using Tree-sitter WASM CST when available. */
export async function extractTreeSitterSignatures(source, ext, maxPerFile = 12) {
  const Parser = await getTreeSitterParser()
  if (!Parser) return null
  const lang = await getTreeSitterLanguage(Parser, ext)
  if (!lang) return null
  const parser = new Parser()
  try {
    parser.setLanguage(lang)
    const tree = parser.parse(source)
    const out = []
    for (const node of tree.rootNode.namedChildren) {
      if (out.length >= maxPerFile) break
      if (!AST_DECL_TYPES.has(node.type)) continue
      const firstLine = node.text.split(/\r?\n/)[0]?.replace(/\{.*$/, '').replace(/\s+/g, ' ').trim()
      if (firstLine && !out.includes(firstLine)) out.push(firstLine.slice(0, 96))
    }
    tree.delete()
    return out
  } catch {
    return null
  } finally {
    parser.delete()
  }
}

const DEFAULT_CONFIG = {
  enabled: true,
  triggers: {
    minSourceFiles: 150,
    minSourceBytes: 1_500_000,
    minSubManifestsForMonorepo: 2,
  },
  monorepoMarkers: ['pnpm-workspace.yaml', 'lerna.json', 'nx.json', 'turbo.json', 'rush.json', 'go.work'],
  subManifestNames: ['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod'],
  ignoreDirs: ['.git', 'node_modules', 'dist', 'build', '.next', '.test-build', 'target', 'vendor', '.venv', '__pycache__', 'logs'],
  sourceExtensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java', '.cs', '.ps1'],
  limits: {
    maxFilesToScan: 5000,
    maxFilesToParse: 400,
    maxFileBytesToParse: 200_000,
    maxTokenBudget: 6000,
    cacheTtlMs: 300_000,
  },
}

/** Load repo-map settings from config/repo-map.json with safe defaults. */
export function loadRepoMapConfig(repoRoot) {
  const path = resolve(repoRoot, 'config', 'repo-map.json')
  if (!existsSync(path)) return DEFAULT_CONFIG
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      triggers: { ...DEFAULT_CONFIG.triggers, ...(parsed.triggers ?? {}) },
      limits: { ...DEFAULT_CONFIG.limits, ...(parsed.limits ?? {}) },
    }
  } catch {
    return DEFAULT_CONFIG
  }
}

/** Check root-level monorepo markers (workspace files, package.json workspaces, Cargo [workspace]). */
function detectRootMonorepoSignals(targetDir, config) {
  const signals = []
  for (const marker of config.monorepoMarkers) {
    if (existsSync(join(targetDir, marker))) signals.push(marker)
  }
  const pkgPath = join(targetDir, 'package.json')
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
      if (pkg?.workspaces !== undefined) signals.push('package.json#workspaces')
    } catch {
      // Ignore invalid package.json
    }
  }
  const cargoPath = join(targetDir, 'Cargo.toml')
  if (existsSync(cargoPath)) {
    try {
      const cargo = readFileSync(cargoPath, 'utf8')
      if (/\[workspace\]/.test(cargo)) signals.push('Cargo.toml#[workspace]')
    } catch {
      // Ignore unreadable Cargo.toml
    }
  }
  return signals
}

/**
 * Measure repository scale and monorepo structure without exceeding scan limits.
 * @returns {{ isLarge: boolean, reason: string, isMonorepo: boolean, monorepoSignals: string[], subManifests: string[], fileCount: number, totalBytes: number, files: Array<{ rel: string, abs: string, bytes: number }> }}
 */
export function detectRepoScale(targetDir, config = loadRepoMapConfig(targetDir)) {
  const root = resolve(targetDir)
  if (!config.enabled || !existsSync(root)) {
    return { isLarge: false, reason: 'disabled', isMonorepo: false, monorepoSignals: [], subManifests: [], fileCount: 0, totalBytes: 0, files: [] }
  }

  const ignoreSet = new Set(config.ignoreDirs)
  const extSet = new Set(config.sourceExtensions)
  const manifestSet = new Set(config.subManifestNames)
  const monorepoSignals = detectRootMonorepoSignals(root, config)
  const subManifests = []
  const files = []
  let totalBytes = 0
  let scanned = 0

  const stack = [root]
  while (stack.length > 0 && scanned < config.limits.maxFilesToScan) {
    const dir = stack.pop()
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (scanned >= config.limits.maxFilesToScan) break
      if (entry.isDirectory()) {
        if (!ignoreSet.has(entry.name)) stack.push(join(dir, entry.name))
        continue
      }
      if (!entry.isFile()) continue
      scanned += 1
      const abs = join(dir, entry.name)
      const rel = relative(root, abs).replaceAll('\\', '/')

      if (dir !== root && manifestSet.has(entry.name)) {
        subManifests.push(rel)
      }
      if (!extSet.has(extname(entry.name).toLowerCase())) continue

      let size = 0
      try {
        size = statSync(abs).size
      } catch {
        continue
      }
      totalBytes += size
      files.push({ rel, abs, bytes: size })
    }
  }

  const isMonorepo = monorepoSignals.length > 0 || subManifests.length >= config.triggers.minSubManifestsForMonorepo
  let reason = 'below-threshold'
  let isLarge = false
  if (isMonorepo) {
    isLarge = true
    reason = monorepoSignals.length > 0
      ? `monorepo (${monorepoSignals.join(', ')})`
      : `monorepo (${subManifests.length} sub-manifests)`
  } else if (files.length >= config.triggers.minSourceFiles) {
    isLarge = true
    reason = `file-count (${files.length} >= ${config.triggers.minSourceFiles})`
  } else if (totalBytes >= config.triggers.minSourceBytes) {
    isLarge = true
    reason = `source-bytes (${totalBytes} >= ${config.triggers.minSourceBytes})`
  }

  return {
    isLarge,
    reason,
    isMonorepo,
    monorepoSignals,
    subManifests,
    fileCount: files.length,
    totalBytes,
    files,
  }
}

const SYMBOL_PATTERNS = [
  /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]{0,80})\)/,
  /^\s*(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*(?:\s+extends\s+[A-Za-z_$][\w$.]*)?)/,
  /^\s*export\s+(?:interface|type|enum|const)\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:async\s+)?def\s+([A-Za-z_][\w]*)\s*\(([^)]{0,80})\)/,
  /^\s*class\s+([A-Za-z_][\w]*(?:\([^)]{0,60}\))?)\s*:/,
  /^\s*func\s+(?:\([^)]+\)\s*)?([A-Za-z_][\w]*)\s*\(([^)]{0,80})\)/,
  /^\s*(?:pub(?:\([^)]+\))?\s+)?(?:async\s+)?(?:fn|struct|enum|trait|impl)\s+([A-Za-z_][\w]*)/,
  /^\s*function\s+([A-Za-z_][\w-]*)/i,
]

/** Extract compact structural signatures from a source file without loading full bodies. */
export function extractSignatures(source, maxPerFile = 12) {
  const out = []
  const lines = source.split(/\r?\n/)
  for (const line of lines) {
    if (out.length >= maxPerFile) break
    for (const re of SYMBOL_PATTERNS) {
      const m = re.exec(line)
      if (!m) continue
      const sig = m[0].trim().replace(/\s+/g, ' ')
      if (!out.includes(sig)) out.push(sig)
      break
    }
  }
  return out
}

/**
 * Build a token-budgeted Repo Map for large repos / monorepos.
 * Returns `{ active: false }` immediately for small single-package repos.
 */
export function buildRepoMap(targetDir, config = loadRepoMapConfig(targetDir)) {
  const scale = detectRepoScale(targetDir, config)
  if (!scale.isLarge) {
    return { active: false, scale, map: '' }
  }

  const maxChars = Math.max(1000, config.limits.maxTokenBudget * 4)
  const sorted = [...scale.files].sort((a, b) => a.rel.localeCompare(b.rel))
  const lines = [
    `## Repo Map (${scale.reason}; ${scale.fileCount} source files)`,
    'Use these file paths and signatures to jump directly to symbols instead of running broad grep loops:',
  ]
  if (scale.subManifests.length > 0) {
    lines.push(`Packages: ${scale.subManifests.slice(0, 20).join(', ')}`)
  }

  let usedChars = lines.join('\n').length
  let parsedCount = 0
  for (const file of sorted) {
    if (parsedCount >= config.limits.maxFilesToParse) break
    if (file.bytes > config.limits.maxFileBytesToParse) continue
    let content
    try {
      content = readFileSync(file.abs, 'utf8')
    } catch {
      continue
    }
    parsedCount += 1
    const sigs = extractSignatures(content)
    const entry = sigs.length > 0
      ? `- ${file.rel}: ${sigs.join(' | ')}`
      : `- ${file.rel}`
    if (usedChars + entry.length + 1 > maxChars) {
      lines.push(`… (${sorted.length - parsedCount} more files omitted within ${config.limits.maxTokenBudget}-token cap)`)
      break
    }
    lines.push(entry)
    usedChars += entry.length + 1
  }

  return { active: true, scale, map: lines.join('\n') }
}

/**
 * Build a token-budgeted Repo Map asynchronously using Tree-sitter WASM CSTs
 * (falling back to structural signature extraction when no grammar exists).
 */
export async function buildRepoMapAsync(targetDir, config = loadRepoMapConfig(targetDir)) {
  const scale = detectRepoScale(targetDir, config)
  if (!scale.isLarge) {
    return { active: false, scale, map: '', engine: 'none' }
  }

  const maxChars = Math.max(1000, config.limits.maxTokenBudget * 4)
  const sorted = [...scale.files].sort((a, b) => a.rel.localeCompare(b.rel))
  const lines = [
    `## Repo Map (${scale.reason}; ${scale.fileCount} source files)`,
    'Use these file paths and signatures to jump directly to symbols instead of running broad grep loops:',
  ]
  if (scale.subManifests.length > 0) {
    lines.push(`Packages: ${scale.subManifests.slice(0, 20).join(', ')}`)
  }

  let usedChars = lines.join('\n').length
  let parsedCount = 0
  let usedTreeSitter = false
  for (const file of sorted) {
    if (parsedCount >= config.limits.maxFilesToParse) break
    if (file.bytes > config.limits.maxFileBytesToParse) continue
    let content
    try {
      content = readFileSync(file.abs, 'utf8')
    } catch {
      continue
    }
    parsedCount += 1
    const tsSigs = await extractTreeSitterSignatures(content, extname(file.rel).toLowerCase())
    if (tsSigs !== null) usedTreeSitter = true
    const sigs = tsSigs ?? extractSignatures(content)
    const entry = sigs.length > 0
      ? `- ${file.rel}: ${sigs.join(' | ')}`
      : `- ${file.rel}`
    if (usedChars + entry.length + 1 > maxChars) {
      lines.push(`… (${sorted.length - parsedCount} more files omitted within ${config.limits.maxTokenBudget}-token cap)`)
      break
    }
    lines.push(entry)
    usedChars += entry.length + 1
  }

  return { active: true, scale, map: lines.join('\n'), engine: usedTreeSitter ? 'tree-sitter' : 'fallback' }
}

/** Create a TTL-cached Repo Map reader for long-running harness processes. */
export function createRepoMapCache(repoRoot) {
  const cache = new Map()
  const warming = new Set()
  const warm = async (targetDir = repoRoot) => {
    const key = resolve(targetDir)
    if (warming.has(key)) return cache.get(key)?.value
    warming.add(key)
    try {
      const config = loadRepoMapConfig(repoRoot)
      const value = await buildRepoMapAsync(key, config)
      cache.set(key, { at: Date.now(), value })
      return value
    } finally {
      warming.delete(key)
    }
  }
  return {
    warm,
    get(targetDir = repoRoot) {
      const config = loadRepoMapConfig(repoRoot)
      const key = resolve(targetDir)
      const now = Date.now()
      const hit = cache.get(key)
      if (hit !== undefined && now - hit.at < config.limits.cacheTtlMs) {
        return hit.value
      }
      const value = buildRepoMap(key, config)
      cache.set(key, { at: now, value })
      if (value.active) void warm(key)
      return value
    },
    invalidate(targetDir) {
      if (targetDir === undefined) cache.clear()
      else cache.delete(resolve(targetDir))
    },
  }
}
