/**
 * Lightweight LLM Wiki index loader + zero-token staleness checker.
 *
 * Injects ONLY `<cwd>/wiki/index.md` into the system prompt when present,
 * and verifies each page's `sources:` + `last-verified:` sha256 locally in Node
 * so stale pages are flagged `[stale]` without calling any model.
 */

import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** Shortest `last-verified` prefix accepted for comparison. */
const MIN_HASH_PREFIX = 8

/**
 * Compute a sha256 digest over one or more repo-relative source files.
 * Each file contributes its path and its bytes, so a rename or an edit both
 * change the digest. Returns null when a source is missing or unreadable.
 */
export function computeSourcesHash(repoRoot, sourcePaths) {
  if (!Array.isArray(sourcePaths) || sourcePaths.length === 0) return null
  const hash = createHash('sha256')
  for (const rel of sourcePaths) {
    const abs = resolve(repoRoot, rel)
    if (!existsSync(abs)) return null
    let content
    try {
      content = readFileSync(abs)
    } catch {
      return null
    }
    hash.update(rel.replaceAll('\\', '/'))
    hash.update('\0')
    hash.update(content)
    hash.update('\0')
  }
  return hash.digest('hex')
}

/** Extract `sources:` and `last-verified:` metadata from the top of a wiki page. */
export function parseWikiPageMeta(text) {
  const head = text.split(/\r?\n/).slice(0, 15)
  let sources = []
  let lastVerified = null
  for (const line of head) {
    const srcMatch = line.match(/^sources:\s*(.+)$/i)
    if (srcMatch) {
      sources = srcMatch[1]
        .replace(/^\[|\]$/g, '')
        .split(',')
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean)
      continue
    }
    const verMatch = line.match(/^last-verified:\s*([0-9a-f]{8,64})/i)
    if (verMatch) lastVerified = verMatch[1].toLowerCase()
  }
  return { sources, lastVerified }
}

/**
 * Load `<repoRoot>/wiki/index.md` if present and tag any page whose tracked
 * source files changed since `last-verified`. Costs 0 LLM tokens.
 */
export function checkWikiFreshness(repoRoot) {
  const root = resolve(repoRoot)
  const wikiDir = join(root, 'wiki')
  const indexPath = join(wikiDir, 'index.md')
  if (!existsSync(indexPath)) {
    return { active: false, prompt: '', stalePages: [], indexChars: 0 }
  }

  let indexBody
  try {
    indexBody = readFileSync(indexPath, 'utf8').trim()
  } catch {
    return { active: false, prompt: '', stalePages: [], indexChars: 0 }
  }

  const stalePages = []
  let pages = []
  try {
    pages = readdirSync(wikiDir)
  } catch {
    pages = []
  }
  for (const name of pages) {
    if (!name.endsWith('.md') || name === 'index.md') continue
    let body
    try {
      body = readFileSync(join(wikiDir, name), 'utf8')
    } catch {
      stalePages.push(name)
      continue
    }
    const { sources, lastVerified } = parseWikiPageMeta(body)
    if (sources.length === 0 || !lastVerified) continue
    const current = computeSourcesHash(root, sources)
    const prefix = lastVerified.slice(0, MIN_HASH_PREFIX)
    if (current === null || !current.startsWith(prefix) || !lastVerified.startsWith(current.slice(0, lastVerified.length))) {
      stalePages.push(name)
    }
  }

  for (const page of stalePages) {
    const escaped = page.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    indexBody = indexBody.replace(
      new RegExp(`(^.*\\b${escaped}\\b.*$)`, 'gm'),
      (line) => (line.includes('[stale]') ? line : `${line} [stale]`),
    )
  }

  const prompt = [
    '## Project Wiki Index (`wiki/`)',
    'Read a `wiki/<page>.md` ONLY when your task needs settled contracts, schemas, runbooks, or past bug fixes. Skip `[stale]` pages and fall back to Repo Map + FTS5. Update a page only when the task already researched its sources.',
    indexBody,
  ].join('\n')

  return { active: true, prompt, stalePages, indexChars: prompt.length }
}

/** Short-TTL cache so repeated turns avoid re-hashing unchanged files. */
export function createWikiIndexCache(ttlMs = 15_000) {
  const cache = new Map()
  return {
    get(repoRoot) {
      const key = resolve(repoRoot)
      const hit = cache.get(key)
      if (hit && Date.now() - hit.at < ttlMs) return hit.value
      const value = checkWikiFreshness(key)
      cache.set(key, { at: Date.now(), value })
      return value
    },
    invalidate(repoRoot) {
      if (repoRoot === undefined) cache.clear()
      else cache.delete(resolve(repoRoot))
    },
    clear() {
      cache.clear()
    },
  }
}
