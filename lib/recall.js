import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'

// Constants ported directly from slavingia/mote/mote/recall.py
const BEFORE = 2
const AFTER = 6
const HEAD = 400

const EXCLUDED_DIRS = new Set(['.git', 'calendar', 'sessions', 'node_modules'])
const EXCLUDED_ROOT_FILES = new Set(['soul.md'])

/**
 * Extract search terms from query.
 * - Matches mote/recall.py for ASCII/Latin words (length > 2, with fallback to length >= 2 when needed).
 * - Adds CJK character / bigram support so Chinese queries work natively without spaces.
 */
export function extractTerms(query) {
  const text = String(query ?? '').toLowerCase()
  const terms = new Set()

  // 1. ASCII / alphanumeric tokens (mote/recall.py uses len > 2)
  const latinMatches = text.match(/[a-z0-9_]+/g) ?? []
  for (const token of latinMatches) {
    if (token.length > 2) terms.add(token)
  }

  // 2. CJK tokens: exact short words (1-2 chars) or full phrase + overlapping 2-grams for 3+ chars
  const cjkMatches = text.match(/[\u4e00-\u9fff\u3400-\u4dbf]+/g) ?? []
  for (const seq of cjkMatches) {
    if (seq.length <= 2) {
      terms.add(seq)
    } else {
      terms.add(seq)
      for (let i = 0; i < seq.length - 1; i += 1) {
        terms.add(seq.slice(i, i + 2))
      }
    }
  }

  // Fallback for very short queries like "go" or "ts"
  if (terms.size === 0) {
    for (const token of latinMatches) {
      if (token.length >= 2) terms.add(token)
    }
  }

  return [...terms].sort()
}

/**
 * Build merged line windows around hits, ported from mote/recall.py parts().
 */
export function buildWindows(lines, terms, before = BEFORE, after = AFTER) {
  const windows = []
  let start = null
  let end = null

  for (let n = 0; n < lines.length; n += 1) {
    const low = lines[n].toLowerCase()
    if (terms.some(t => low.includes(t))) {
      if (start !== null && n - before > end) {
        windows.push([start, end])
        start = null
      }
      start = start === null ? Math.max(0, n - before) : start
      end = Math.min(lines.length - 1, n + after)
    }
  }
  if (start !== null) {
    windows.push([start, end])
  }
  return windows
}

function walkMarkdownFiles(homeDir) {
  const root = resolve(homeDir)
  if (!existsSync(root)) return []
  const results = []

  function walk(dir, isRoot) {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRS.has(entry.name)) {
          walk(fullPath, false)
        }
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        if (isRoot && EXCLUDED_ROOT_FILES.has(entry.name.toLowerCase())) {
          continue
        }
        results.push(fullPath)
      }
    }
  }

  walk(root, true)
  return results.sort()
}

function countOccurrences(haystack, needle) {
  if (!needle) return 0
  let count = 0
  let pos = 0
  while (true) {
    const idx = haystack.indexOf(needle, pos)
    if (idx === -1) break
    count += 1
    pos = idx + needle.length
  }
  return count
}

function firstParagraphHead(text, maxChars = HEAD) {
  const normalized = text.replace(/\r\n/g, '\n')
  const firstBlock = normalized.split('\n\n')[0] ?? ''
  return firstBlock.trim().slice(0, maxChars)
}

function toPosixRel(homeDir, targetPath) {
  return relative(homeDir, targetPath).split(sep).join('/')
}

/**
 * Find an enclosing SKILL.md strictly inside homeDir, matching mote/recall.py.
 */
function findEnclosingSkillEntry(homeDir, filePath) {
  const root = resolve(homeDir)
  let current = dirname(resolve(filePath))
  while (current !== root && current.startsWith(root + sep)) {
    const candidate = join(current, 'SKILL.md')
    if (existsSync(candidate)) {
      return candidate
    }
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return null
}

/**
 * Recall by search, not by loading.
 * Ported directly from slavingia/mote/mote/recall.py.
 */
export function recall(homeDir, query, { limit = 5, width = 1200 } = {}) {
  const root = resolve(homeDir)
  const terms = extractTerms(query)
  if (terms.length === 0) return 'nothing found'

  const files = walkMarkdownFiles(root)
  const hits = []

  for (const fullPath of files) {
    let raw
    try {
      raw = readFileSync(fullPath, 'utf8')
    } catch {
      continue
    }
    const lowerRaw = raw.toLowerCase()
    if (!terms.some(t => lowerRaw.includes(t))) continue

    const relName = toPosixRel(root, fullPath)
    const lines = raw.replace(/\r\n/g, '\n').split('\n')
    const windows = buildWindows(lines, terms)

    for (const [start, end] of windows) {
      const chunkText = lines.slice(start, end + 1).join('\n')
      const low = chunkText.toLowerCase()
      const matchedTerms = terms.filter(t => low.includes(t))
      if (matchedTerms.length === 0) continue

      let totalCount = 0
      for (const term of matchedTerms) {
        totalCount += countOccurrences(low, term)
      }
      const density = totalCount / (1 + low.length / 1000)

      hits.push({
        distinctTerms: matchedTerms.length,
        density,
        relName,
        fullPath,
        start,
        end,
        lines,
      })
    }
  }

  if (hits.length === 0) return 'nothing found'

  // Top `limit` by (-distinctTerms, -density, relName, start), then re-sort into reading order (relName, start).
  hits.sort((a, b) => {
    if (b.distinctTerms !== a.distinctTerms) return b.distinctTerms - a.distinctTerms
    if (b.density !== a.density) return b.density - a.density
    if (a.relName !== b.relName) return a.relName < b.relName ? -1 : 1
    return a.start - b.start
  })

  const top = hits.slice(0, Math.max(1, limit)).sort((a, b) => {
    if (a.relName !== b.relName) return a.relName < b.relName ? -1 : 1
    return a.start - b.start
  })

  const out = []
  let lastName = null

  for (const hit of top) {
    if (hit.relName !== lastName) {
      const entryPath = findEnclosingSkillEntry(root, hit.fullPath)
      if (entryPath && resolve(entryPath) !== resolve(hit.fullPath)) {
        try {
          const entryHead = firstParagraphHead(readFileSync(entryPath, 'utf8'))
          const entryRel = toPosixRel(root, entryPath)
          out.push(`## ${entryRel} (the entry of this skill)\n${entryHead}`)
        } catch {
          // ignore unreadable entry
        }
      }
      const head = firstParagraphHead(hit.lines.join('\n'))
      out.push(`## ${hit.relName}${hit.start > 0 && head ? `\n${head}` : ''}`)
      lastName = hit.relName
    }

    const chunk = hit.lines.slice(hit.start, hit.end + 1).join('\n').trim()
    const clipped = chunk.length > width ? `${chunk.slice(0, width)} ...` : chunk
    out.push(`[${hit.relName}:${hit.start + 1}]\n${clipped}`)
  }

  return out.join('\n\n') || 'nothing found'
}
