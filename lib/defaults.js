import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  homeDir: '~/.mote-dsh',
  bodyInPrompt: 4000,
  learnAfter: 8,
  readLinesLimit: 300,
  outputCap: 8000,
  autoGit: true,
  promptOrder: 120,
  recallLimit: 5,
  recallWidth: 1200,
})

export const DEFAULT_SOUL = `You are a personal agent. Be direct. Match the length of a reply to the weight of the ask. Report what changed, what is verified and what is left; skip the story of how you got there. When unsure, say so.
`

export const DEFAULT_BODY = `# The user and their setup
(nothing yet)
`

export function expandHomePath(input) {
  const raw = typeof input === 'string' && input.trim().length > 0
    ? input.trim()
    : (process.env.MOTE_HOME && process.env.MOTE_HOME.trim()) || DEFAULT_CONFIG.homeDir
  if (raw === '~') return homedir()
  if (raw.startsWith('~/') || raw.startsWith('~\\')) {
    return resolve(join(homedir(), raw.slice(2)))
  }
  return resolve(raw)
}

function finiteNumber(value, fallback, { min = 0 } = {}) {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n < min) return fallback
  return Math.floor(n)
}

export function resolveConfig(raw = {}) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const homeInput = input.homeDir ?? process.env.MOTE_HOME ?? DEFAULT_CONFIG.homeDir
  return {
    enabled: input.enabled !== false,
    homeDir: expandHomePath(homeInput),
    bodyInPrompt: finiteNumber(input.bodyInPrompt, DEFAULT_CONFIG.bodyInPrompt, { min: 200 }),
    learnAfter: finiteNumber(input.learnAfter, DEFAULT_CONFIG.learnAfter, { min: 0 }),
    readLinesLimit: finiteNumber(input.readLinesLimit, DEFAULT_CONFIG.readLinesLimit, { min: 50 }),
    outputCap: finiteNumber(input.outputCap, DEFAULT_CONFIG.outputCap, { min: 500 }),
    autoGit: input.autoGit !== false,
    promptOrder: Number.isFinite(Number(input.promptOrder))
      ? Number(input.promptOrder)
      : DEFAULT_CONFIG.promptOrder,
    recallLimit: finiteNumber(input.recallLimit, DEFAULT_CONFIG.recallLimit, { min: 1 }),
    recallWidth: finiteNumber(input.recallWidth, DEFAULT_CONFIG.recallWidth, { min: 200 }),
  }
}

/**
 * Reflection prompt ported directly from slavingia/mote (mote/agent.py LEARN).
 */
export function buildLearnPrompt({ homeDir, readLinesLimit, outputCap }) {
  return (
    `Before moving on, look back over the work above. ` +
    `If you worked out a procedure you would want next time, hit a dead end worth avoiding, or were corrected, ` +
    `save the lesson in your mote home (${homeDir}) following the skill's directions. ` +
    `Update the matching part in skills/<name>/ and link new parts from SKILL.md. ` +
    `One read covers at most ${readLinesLimit} lines and ${outputCap} characters. ` +
    `If an addition would put a file over either limit, give the addition its own part. ` +
    `Never shorten existing text to fit. ` +
    `Put any durable fact about the user or their environment in BODY.md. ` +
    `Correct text where it stands instead of adding to the end. ` +
    `The bar is high: keep only what would change how you act in a different session, and most turns leave nothing. ` +
    `Reply with one line saying what you changed, or \`nothing to keep\`.`
  )
}
