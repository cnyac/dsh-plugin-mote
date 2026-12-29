import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export const RECALL_POLICIES = Object.freeze([
  'session_and_compaction',
  'always',
  'auto',
])

export const RECALL_AUTO_LEVELS = Object.freeze([
  'low',
  'normal',
  'high',
])

export const LEARN_MODES = Object.freeze([
  'session',
  'global',
  'turn',
  'off',
])

export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  homeDir: '~/.mote-dsh',
  bodyInPrompt: 4000,
  freezePromptPerSession: true,
  recallPolicy: 'session_and_compaction',
  recallAutoLevel: 'normal',
  recallLimit: 5,
  recallWidth: 1200,
  learnMode: 'session',
  learnAfter: 80,
  learnCooldownTurns: 2,
  readLinesLimit: 300,
  outputCap: 8000,
  customLearnGuidance: '',
  autoGit: true,
  promptOrder: 120,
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

function clampInt(value, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  const i = Math.floor(n)
  if (i < min) return min
  if (i > max) return max
  return i
}

function pickEnum(value, allowed, fallback) {
  return typeof value === 'string' && allowed.includes(value) ? value : fallback
}

export function normalizeConfigPatch(input = {}, base = DEFAULT_CONFIG) {
  const src = input && typeof input === 'object' ? input : {}
  const homeRaw = typeof src.homeDir === 'string' && src.homeDir.trim().length > 0
    ? src.homeDir.trim()
    : (typeof base.homeDir === 'string' && base.homeDir.trim().length > 0 ? base.homeDir.trim() : DEFAULT_CONFIG.homeDir)

  const customGuidance = typeof src.customLearnGuidance === 'string'
    ? src.customLearnGuidance.trim().slice(0, 1000)
    : (typeof base.customLearnGuidance === 'string' ? base.customLearnGuidance : DEFAULT_CONFIG.customLearnGuidance)

  return {
    enabled: src.enabled !== undefined ? Boolean(src.enabled) : Boolean(base.enabled),
    homeDir: homeRaw,
    bodyInPrompt: clampInt(src.bodyInPrompt ?? base.bodyInPrompt, DEFAULT_CONFIG.bodyInPrompt, { min: 200, max: 32000 }),
    freezePromptPerSession: src.freezePromptPerSession !== undefined
      ? Boolean(src.freezePromptPerSession)
      : base.freezePromptPerSession !== false,
    recallPolicy: pickEnum(src.recallPolicy ?? base.recallPolicy, RECALL_POLICIES, DEFAULT_CONFIG.recallPolicy),
    recallAutoLevel: pickEnum(src.recallAutoLevel ?? base.recallAutoLevel, RECALL_AUTO_LEVELS, DEFAULT_CONFIG.recallAutoLevel),
    recallLimit: clampInt(src.recallLimit ?? base.recallLimit, DEFAULT_CONFIG.recallLimit, { min: 1, max: 20 }),
    recallWidth: clampInt(src.recallWidth ?? base.recallWidth, DEFAULT_CONFIG.recallWidth, { min: 200, max: 6000 }),
    learnMode: pickEnum(src.learnMode ?? base.learnMode, LEARN_MODES, DEFAULT_CONFIG.learnMode),
    learnAfter: clampInt(src.learnAfter ?? base.learnAfter, DEFAULT_CONFIG.learnAfter, { min: 0, max: 500 }),
    learnCooldownTurns: clampInt(src.learnCooldownTurns ?? base.learnCooldownTurns, DEFAULT_CONFIG.learnCooldownTurns, { min: 0, max: 50 }),
    readLinesLimit: clampInt(src.readLinesLimit ?? base.readLinesLimit, DEFAULT_CONFIG.readLinesLimit, { min: 50, max: 2000 }),
    outputCap: clampInt(src.outputCap ?? base.outputCap, DEFAULT_CONFIG.outputCap, { min: 500, max: 32000 }),
    customLearnGuidance: customGuidance,
    autoGit: src.autoGit !== undefined ? Boolean(src.autoGit) : base.autoGit !== false,
    promptOrder: Number.isFinite(Number(src.promptOrder ?? base.promptOrder))
      ? Number(src.promptOrder ?? base.promptOrder)
      : DEFAULT_CONFIG.promptOrder,
  }
}

export function resolveConfig(raw = {}) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const baseWithEnv = {
    ...DEFAULT_CONFIG,
    homeDir: (process.env.MOTE_HOME && process.env.MOTE_HOME.trim()) || DEFAULT_CONFIG.homeDir,
  }
  const normalized = normalizeConfigPatch(input, baseWithEnv)
  return {
    ...normalized,
    homePath: expandHomePath(normalized.homeDir),
  }
}

export function buildRecallGuidance({ recallPolicy, recallAutoLevel }) {
  if (recallPolicy === 'always') {
    return (
      'Call `mote_recall` with keywords from the ask (and synonyms) before every task. ' +
      'Read from the line numbers returned, following links from `SKILL.md` only as far as the task needs.'
    )
  }

  if (recallPolicy === 'auto') {
    if (recallAutoLevel === 'low') {
      return (
        'Decide on your own whether to search, with a HIGH bar (trigger sparingly): ' +
        'do NOT call `mote_recall` for ordinary questions, quick edits, or self-contained tasks. ' +
        'Call `mote_recall` only when the user explicitly refers to past work/preferences, or when you hit a domain-specific procedure or recurring failure.'
      )
    }
    if (recallAutoLevel === 'high') {
      return (
        'Decide on your own whether to search, leaning proactive: ' +
        'whenever a task touches a new subject, non-trivial workflow, or user preference you are not 100% sure about, call `mote_recall` first. ' +
        'Skip it only for trivial chitchat or immediate follow-ups already answered in context.'
      )
    }
    return (
      'Decide on your own whether to search (balanced): ' +
      'call `mote_recall` when a task likely depends on past procedures, project conventions, or user preferences; ' +
      'skip it for simple one-off questions or direct follow-up turns.'
    )
  }

  // Default: 'session_and_compaction'
  return (
    'Trigger `mote_recall` ONLY at two checkpoints: ' +
    '(1) at the start of a fresh session (first substantive task) to check relevant memory/skills, and ' +
    '(2) right after a conversation compaction notice when earlier details were summarized. ' +
    'Do NOT call `mote_recall` on every subsequent turn in the same session unless the topic switches to a new subject or you explicitly need a stored detail.'
  )
}

/**
 * Reflection prompt ported from slavingia/mote (mote/agent.py LEARN),
 * extended with optional user-supplied customLearnGuidance.
 */
export function buildLearnPrompt({ homePath, readLinesLimit, outputCap, customLearnGuidance = '' }) {
  const base =
    `Before moving on, look back over the work above. ` +
    `If you worked out a procedure you would want next time, hit a dead end worth avoiding, or were corrected, ` +
    `save the lesson in your mote home (${homePath}) following the skill's directions. ` +
    `Update the matching part in skills/<name>/ and link new parts from SKILL.md. ` +
    `One read covers at most ${readLinesLimit} lines and ${outputCap} characters. ` +
    `If an addition would put a file over either limit, give the addition its own part. ` +
    `Never shorten existing text to fit. ` +
    `Put any durable fact about the user or their environment in BODY.md. ` +
    `Correct text where it stands instead of adding to the end. ` +
    `The bar is high: keep only what would change how you act in a different session, and most turns leave nothing. ` +
    `Reply with one line saying what you changed, or \`nothing to keep\`.`

  const extra = typeof customLearnGuidance === 'string' ? customLearnGuidance.trim() : ''
  return extra ? `${base}\n\nAdditional user guidance for reflection:\n${extra}` : base
}
