import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildRecallGuidance, DEFAULT_BODY, DEFAULT_CONFIG, DEFAULT_SOUL } from './defaults.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
export const PACKAGE_ROOT = resolve(__dirname, '..')
export const PROMPT_TEMPLATE_PATH = join(PACKAGE_ROOT, 'templates', 'PROMPT.md')
export const HARNESS_DOC_PATH = join(PACKAGE_ROOT, 'templates', 'HARNESS.md')
export const COUNTER_FILENAME = '.mote-counter.json'

// Ported from slavingia/mote/mote/home.py INERT:
// Prevents tampered .git/config settings from executing arbitrary hooks/commands.
const INERT_GIT_ARGS = [
  '-c', 'core.fsmonitor=false',
  '-c', 'core.hooksPath=/dev/null',
  '-c', 'commit.gpgSign=false',
]

const DEFAULT_GITIGNORE = `sessions/
__pycache__/
node_modules/
.DS_Store
.env
*.env
.mote-counter.json
.mote-counter.json.tmp
`

export function runGit(homeDir, args) {
  try {
    const stdout = execFileSync(
      'git',
      [
        '-C', homeDir,
        '-c', 'user.name=mote',
        '-c', 'user.email=mote@localhost',
        ...INERT_GIT_ARGS,
        ...args,
      ],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    )
    return { ok: true, stdout: stdout ?? '', stderr: '' }
  } catch (error) {
    return {
      ok: false,
      stdout: typeof error?.stdout === 'string' ? error.stdout : '',
      stderr: typeof error?.stderr === 'string' ? error.stderr : String(error?.message ?? error),
    }
  }
}

export function isGitTracked(homeDir) {
  return existsSync(join(homeDir, '.git'))
}

function ensureGitignoreRules(homeDir) {
  const gitignorePath = join(homeDir, '.gitignore')
  if (!existsSync(gitignorePath)) {
    writeFileSync(gitignorePath, DEFAULT_GITIGNORE, 'utf8')
    return
  }
  try {
    const content = readFileSync(gitignorePath, 'utf8')
    if (!content.includes(COUNTER_FILENAME)) {
      const suffix = content.endsWith('\n') ? '' : '\n'
      writeFileSync(
        gitignorePath,
        `${content}${suffix}${COUNTER_FILENAME}\n${COUNTER_FILENAME}.tmp\n`,
        'utf8',
      )
    }
  } catch {
    // best-effort
  }
}

export function trackGit(homeDir) {
  if (isGitTracked(homeDir)) return false
  ensureGitignoreRules(homeDir)
  const initRes = runGit(homeDir, ['init', '-q'])
  if (!initRes.ok) return false
  commitHome(homeDir, 'init')
  return true
}

export function ensureHome(homeDir, { autoGit = true } = {}) {
  mkdirSync(homeDir, { recursive: true })
  mkdirSync(join(homeDir, 'skills'), { recursive: true })

  const soulPath = join(homeDir, 'SOUL.md')
  if (!existsSync(soulPath)) {
    writeFileSync(soulPath, DEFAULT_SOUL, 'utf8')
  }

  const bodyPath = join(homeDir, 'BODY.md')
  if (!existsSync(bodyPath)) {
    writeFileSync(bodyPath, DEFAULT_BODY, 'utf8')
  }

  if (autoGit) {
    if (!isGitTracked(homeDir)) {
      trackGit(homeDir)
    } else {
      ensureGitignoreRules(homeDir)
    }
  }

  return {
    homeDir,
    tracked: isGitTracked(homeDir),
  }
}

export function readGlobalToolCounter(homeDir) {
  const file = join(homeDir, COUNTER_FILENAME)
  if (!existsSync(file)) return 0
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    const count = Number(parsed?.toolCalls)
    return Number.isFinite(count) && count >= 0 ? Math.floor(count) : 0
  } catch {
    return 0
  }
}

export function writeGlobalToolCounter(homeDir, toolCalls) {
  try {
    mkdirSync(homeDir, { recursive: true })
    const file = join(homeDir, COUNTER_FILENAME)
    const tmp = `${file}.tmp`
    const safe = Math.max(0, Math.floor(Number(toolCalls) || 0))
    writeFileSync(tmp, `${JSON.stringify({ toolCalls: safe, updatedAt: new Date().toISOString() }, null, 2)}\n`, 'utf8')
    renameSync(tmp, file)
  } catch {
    // best-effort persistence
  }
}

function sanitizeCommitMessage(message) {
  const cleaned = String(message ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return 'mote turn'
  return cleaned.length > 72 ? `${cleaned.slice(0, 69)}...` : cleaned
}

/**
 * Commit all changes inside homeDir if (and only if) homeDir itself is a git repo.
 * Always unstages *.env and runtime counter files regardless of .gitignore.
 */
export function commitHome(homeDir, message = 'mote turn') {
  if (!isGitTracked(homeDir)) return []
  const addRes = runGit(homeDir, ['add', '-A'])
  if (!addRes.ok) return []

  runGit(homeDir, [
    'rm', '--cached', '-r', '-q', '--ignore-unmatch', '--',
    '*.env', '.env', COUNTER_FILENAME, `${COUNTER_FILENAME}.tmp`,
  ])

  const diffRes = runGit(homeDir, ['diff', '--cached', '--name-only'])
  if (!diffRes.ok) return []
  const changed = diffRes.stdout
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)

  if (changed.length === 0) return []

  const commitRes = runGit(homeDir, ['commit', '-qm', sanitizeCommitMessage(message)])
  return commitRes.ok ? changed : []
}

export function readHomeFile(homeDir, relPath) {
  try {
    return readFileSync(join(homeDir, relPath), 'utf8').trim()
  } catch {
    return ''
  }
}

export function readMemorySnippet(homeDir, shownChars) {
  const text = readHomeFile(homeDir, 'BODY.md')
  if (!text) return '(empty)'
  if (text.length <= shownChars) return text
  const remaining = text.length - shownChars
  return `${text.slice(0, shownChars)}\n[${remaining} more chars in BODY.md; call \`mote_recall\` when something might be there]`
}

export function countSkills(homeDir) {
  const skillsRoot = join(homeDir, 'skills')
  if (!existsSync(skillsRoot)) return 0
  let count = 0
  const stack = [skillsRoot]
  while (stack.length > 0) {
    const dir = stack.pop()
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (entry.name !== '.git' && entry.name !== 'node_modules') {
          stack.push(join(dir, entry.name))
        }
      } else if (entry.isFile() && entry.name === 'SKILL.md') {
        count += 1
      }
    }
  }
  return count
}

export function countProblems(homeDir) {
  const problemsRoot = join(homeDir, 'problems')
  if (!existsSync(problemsRoot)) return 0
  try {
    return readdirSync(problemsRoot, { withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
      .length
  } catch {
    return 0
  }
}

/**
 * Single-pass template expansion ported from mote/home.py system_prompt():
 * supports {name} and {name? conditional text} without re-evaluating braces inside SOUL/BODY.
 */
export function renderSystemPrompt({
  homeDir,
  bodyInPrompt = DEFAULT_CONFIG.bodyInPrompt,
  recallPolicy = DEFAULT_CONFIG.recallPolicy,
  recallAutoLevel = DEFAULT_CONFIG.recallAutoLevel,
  freezePromptPerSession = DEFAULT_CONFIG.freezePromptPerSession,
  harnessDocPath = HARNESS_DOC_PATH,
  promptTemplatePath = PROMPT_TEMPLATE_PATH,
}) {
  const template = readFileSync(promptTemplatePath, 'utf8')
  const values = {
    home: homeDir,
    git: isGitTracked(homeDir),
    frozen: freezePromptPerSession,
    harnessDoc: harnessDocPath,
    bodyInPrompt: String(bodyInPrompt),
    soul: readHomeFile(homeDir, 'SOUL.md') || DEFAULT_SOUL.trim(),
    memory: readMemorySnippet(homeDir, bodyInPrompt),
    skills: String(countSkills(homeDir)),
    recallGuidance: buildRecallGuidance({ recallPolicy, recallAutoLevel }),
  }
  return template.replace(/\{(\w+)(?:\?([^}]*))?\}/g, (_match, key, condText) => {
    if (!(key in values)) return _match
    if (condText !== undefined) {
      return values[key] ? condText : ''
    }
    return String(values[key])
  }).trim()
}

export function getHomeStatus(homeDir, bodyInPrompt = DEFAULT_CONFIG.bodyInPrompt) {
  const soul = readHomeFile(homeDir, 'SOUL.md')
  const body = readHomeFile(homeDir, 'BODY.md')
  const tracked = isGitTracked(homeDir)
  let recentCommits = []
  if (tracked) {
    const logRes = runGit(homeDir, ['log', '-n', '5', '--oneline'])
    if (logRes.ok) {
      recentCommits = logRes.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    }
  }
  return {
    homeDir,
    exists: existsSync(homeDir),
    tracked,
    soulChars: soul.length,
    bodyChars: body.length,
    bodyInPrompt,
    bodyTruncatedChars: Math.max(0, body.length - bodyInPrompt),
    skillsCount: countSkills(homeDir),
    problemsCount: countProblems(homeDir),
    globalToolCalls: readGlobalToolCounter(homeDir),
    recentCommits,
  }
}
