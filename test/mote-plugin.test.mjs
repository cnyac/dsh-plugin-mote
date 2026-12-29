import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import plugin, {
  apply,
  commitHome,
  countSkills,
  createMoteSteerMessage,
  ensureHome,
  inject,
  isGitTracked,
  name,
  recall,
  renderSystemPrompt,
} from '../lib/index.js'
import { runGit } from '../lib/home.js'

function createTempHome() {
  return mkdtempSync(join(tmpdir(), 'dsh-plugin-mote-test-'))
}

function createMockCtx() {
  const sections = []
  const registeredTools = new Map()
  const listeners = new Map()
  const logs = []

  return {
    sections,
    registeredTools,
    listeners,
    logs,
    logger: {
      info: msg => logs.push({ level: 'info', msg }),
      warn: msg => logs.push({ level: 'warn', msg }),
    },
    systemPrompt: {
      section(def) {
        sections.push(def)
        return () => {
          const idx = sections.indexOf(def)
          if (idx >= 0) sections.splice(idx, 1)
        }
      },
    },
    tools: {
      register(def) {
        // Mirror DSH assertToolDefinition checks from packages/core/tools/src/entries.ts
        assert.equal(typeof def.name, 'string')
        assert.ok(def.name !== 'run_code')
        assert.equal(typeof def.output, 'object')
        assert.equal(typeof def.output.schema, 'object')
        assert.equal(typeof def.output.render, 'function')
        assert.equal(typeof def.execute, 'function')
        registeredTools.set(def.name, def)
        return () => registeredTools.delete(def.name)
      },
    },
    on(eventName, fn) {
      if (!listeners.has(eventName)) listeners.set(eventName, [])
      listeners.get(eventName).push(fn)
      return () => {
        const list = listeners.get(eventName)
        if (!list) return
        const idx = list.indexOf(fn)
        if (idx >= 0) list.splice(idx, 1)
      }
    },
    emit(eventName, ...args) {
      for (const fn of listeners.get(eventName) ?? []) {
        fn(...args)
      }
    },
  }
}

test('Cordis export contract preserves name and inject after default-export unwrap', () => {
  assert.equal(name, 'dsh-plugin-mote')
  assert.deepEqual(inject, ['systemPrompt', 'tools'])
  assert.equal(plugin, apply)
  assert.equal(plugin.name, 'dsh-plugin-mote')
  assert.deepEqual(plugin.inject, ['systemPrompt', 'tools'])
})

test('ensureHome initializes SOUL.md, BODY.md, skills/, and inert git without committing .env secrets', () => {
  const homeDir = createTempHome()
  try {
    const info = ensureHome(homeDir, { autoGit: true })
    assert.equal(info.tracked, true)
    assert.equal(isGitTracked(homeDir), true)
    assert.equal(existsSync(join(homeDir, 'SOUL.md')), true)
    assert.equal(existsSync(join(homeDir, 'BODY.md')), true)
    assert.equal(existsSync(join(homeDir, 'skills')), true)
    // Mote principle: problems/ is not pre-created by code
    assert.equal(existsSync(join(homeDir, 'problems')), false)

    // Write both a normal note and a secret .env file
    writeFileSync(join(homeDir, 'BODY.md'), '# Setup\nUses Windows PowerShell.\n', 'utf8')
    writeFileSync(join(homeDir, 'secrets.env'), 'API_KEY=super-secret\n', 'utf8')

    const committed = commitHome(homeDir, 'update body')
    assert.deepEqual(committed, ['BODY.md'])

    const trackedFiles = runGit(homeDir, ['ls-files']).stdout
    assert.ok(!trackedFiles.includes('secrets.env'), 'secret .env must never be committed')
  } finally {
    rmSync(homeDir, { recursive: true, force: true })
  }
})

test('recall searches English & Chinese markdown, excludes SOUL.md, and attaches enclosing SKILL.md header', () => {
  const homeDir = createTempHome()
  try {
    ensureHome(homeDir, { autoGit: false })
    writeFileSync(join(homeDir, 'SOUL.md'), 'Secret soul phrase xylophone should never be recalled.\n', 'utf8')
    writeFileSync(
      join(homeDir, 'BODY.md'),
      '# User\nPreferred package manager is pnpm.\n\n## 报销\n每月 25 号前提交发票报销。\n',
      'utf8',
    )

    const skillDir = join(homeDir, 'skills', 'deploy')
    mkdirSync(skillDir, { recursive: true })
    writeFileSync(
      join(skillDir, 'SKILL.md'),
      'name: deploy\ndescription: Production deployment rules and rollback checklist.\n\nAlways run tests before shipping.\n',
      'utf8',
    )
    writeFileSync(
      join(skillDir, 'rollback.md'),
      'Rollback guide\n\nLine 1\nLine 2\nLine 3\nLine 4\nRun `kubectl rollout undo deployment/api` when canary errors spike.\n',
      'utf8',
    )

    // SOUL.md is excluded
    assert.equal(recall(homeDir, 'xylophone'), 'nothing found')

    // Skill topic file hit includes enclosing SKILL.md head + file head + line marker
    const enResult = recall(homeDir, 'kubectl canary rollback')
    assert.ok(enResult.includes('## skills/deploy/SKILL.md (the entry of this skill)'))
    assert.ok(enResult.includes('Production deployment rules'))
    assert.ok(enResult.includes('[skills/deploy/rollback.md:'))
    assert.ok(enResult.includes('kubectl rollout undo'))

    // Chinese query without spaces matches via CJK bigram terms
    const zhResult = recall(homeDir, '怎么提交发票报销')
    assert.ok(zhResult.includes('BODY.md'))
    assert.ok(zhResult.includes('每月 25 号前提交发票报销'))

    assert.equal(countSkills(homeDir), 1)
  } finally {
    rmSync(homeDir, { recursive: true, force: true })
  }
})

test('system prompt truncates BODY.md, never expands braces inside BODY.md, and stays frozen per session', () => {
  const homeDir = createTempHome()
  try {
    ensureHome(homeDir, { autoGit: false })
    const longBody = 'A'.repeat(250) + ' literal {home} {{var}} ' + 'B'.repeat(250)
    writeFileSync(join(homeDir, 'BODY.md'), longBody, 'utf8')

    const ctx = createMockCtx()
    const dispose = apply(ctx, { homeDir, bodyInPrompt: 280, autoGit: false })

    assert.equal(ctx.sections.length, 1)
    const section = ctx.sections[0]
    assert.equal(section.interpolate, false)

    const firstSnap = section.text({ session: { id: 'sess-1' } })
    assert.ok(firstSnap.includes('literal {home} {{var}}'))
    assert.ok(firstSnap.includes('more chars in BODY.md'))

    // Edit BODY.md mid-session: sess-1 MUST remain frozen for KV cache stability
    writeFileSync(join(homeDir, 'BODY.md'), 'COMPLETELY NEW MEMORY', 'utf8')
    const secondSnapSameSession = section.text({ session: { id: 'sess-1' } })
    assert.equal(secondSnapSameSession, firstSnap)

    // New session sees the updated BODY.md
    const newSessionSnap = section.text({ session: { id: 'sess-2' } })
    assert.ok(newSessionSnap.includes('COMPLETELY NEW MEMORY'))

    // Disposing agent clears its cached snapshot
    ctx.emit('agent/disposed', { agent: { id: 'sess-1' } })
    const postDisposeSnap = section.text({ session: { id: 'sess-1' } })
    assert.ok(postDisposeSnap.includes('COMPLETELY NEW MEMORY'))

    dispose()
  } finally {
    rmSync(homeDir, { recursive: true, force: true })
  }
})

test('learn_after steers exactly once with valid DSH UserMessage and turn/end auto-commits changes', async () => {
  const homeDir = createTempHome()
  try {
    const ctx = createMockCtx()
    const dispose = apply(ctx, { homeDir, learnAfter: 3, autoGit: true })

    // Verify mote_recall tool works end-to-end
    const recallTool = ctx.registeredTools.get('mote_recall')
    assert.ok(recallTool)
    const rawOut = await recallTool.execute({ query: 'nonexistent_xyz' }, { signal: new AbortController().signal })
    assert.equal(rawOut, 'nothing found')
    assert.deepEqual(recallTool.output.render({}, rawOut), [{ type: 'text', text: 'nothing found' }])

    const steered = []
    const agent = {
      id: 'agent-1',
      steer(msg) {
        steered.push(msg)
      },
    }
    const controller = new AbortController()

    // Simulate turn 1 with 2 tool calls (< learnAfter=3): should NOT steer
    ctx.emit('session/event', { id: 'agent-1' }, { type: 'turn/start', data: { turn: 1 } })
    ctx.emit('tools/result', { agent })
    ctx.emit('tools/result', { agent })
    ctx.emit('agent/turn-stopping', { agent, turn: 1, signal: controller.signal })
    assert.equal(steered.length, 0)
    ctx.emit('session/event', { id: 'agent-1' }, { type: 'turn/end', data: { turn: 1 } })

    // Simulate turn 2 with 3 tool calls (>= learnAfter=3): should steer ONCE
    ctx.emit('session/event', { id: 'agent-1' }, {
      type: 'user/message',
      data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Fix deploy pipeline' }] },
    })
    ctx.emit('session/event', { id: 'agent-1' }, { type: 'turn/start', data: { turn: 2 } })
    ctx.emit('tools/result', { agent })
    ctx.emit('tools/result', { agent })
    ctx.emit('tools/result', { agent })
    ctx.emit('agent/turn-stopping', { agent, turn: 2, signal: controller.signal })

    assert.equal(steered.length, 1)
    const steerMsg = steered[0]
    // Critical DSH regression check (Discussion #14970 / #15005): must carry id, role:'user', content, source
    assert.equal(typeof steerMsg.id, 'string')
    assert.ok(steerMsg.id.length > 0)
    assert.equal(steerMsg.role, 'user')
    assert.equal(steerMsg.source?.kind, 'mote')
    assert.ok(Array.isArray(steerMsg.content))
    assert.ok(steerMsg.content[0].text.includes('nothing to keep'))
    assert.equal(Object.isFrozen(steerMsg), true)

    // Tool calls during reflection do not trigger a second steer for the same turn
    ctx.emit('tools/result', { agent })
    ctx.emit('agent/turn-stopping', { agent, turn: 2, signal: controller.signal })
    assert.equal(steered.length, 1)

    // Reflection edits a skill file; turn/end commits it automatically with the user message label
    const skillDir = join(homeDir, 'skills', 'ci')
    mkdirSync(skillDir, { recursive: true })
    writeFileSync(join(skillDir, 'SKILL.md'), 'name: ci\ndescription: CI fixes\n\nPin Node 22.\n', 'utf8')
    ctx.emit('session/event', { id: 'agent-1' }, { type: 'turn/end', data: { turn: 2 } })

    const lastCommit = runGit(homeDir, ['log', '-1', '--pretty=%s']).stdout.trim()
    assert.equal(lastCommit, 'Fix deploy pipeline')

    dispose()
  } finally {
    rmSync(homeDir, { recursive: true, force: true })
  }
})

test('createMoteSteerMessage returns a deeply frozen valid UserMessage', () => {
  const msg = createMoteSteerMessage('reflect now')
  assert.equal(msg.role, 'user')
  assert.equal(typeof msg.id, 'string')
  assert.deepEqual(msg.content, [{ type: 'text', text: 'reflect now' }])
  assert.deepEqual(msg.source, { kind: 'mote' })
  assert.equal(Object.isFrozen(msg), true)
  assert.equal(Object.isFrozen(msg.content), true)
  assert.equal(Object.isFrozen(msg.content[0]), true)
})

test('learn_after respects learnAfter=0 and aborted signals', () => {
  const homeDir = createTempHome()
  try {
    const ctx = createMockCtx()
    const dispose = apply(ctx, { homeDir, learnAfter: 0, autoGit: false })
    const steered = []
    const agent = { id: 'agent-zero', steer: m => steered.push(m) }
    ctx.emit('tools/result', { agent })
    ctx.emit('tools/result', { agent })
    ctx.emit('agent/turn-stopping', { agent, turn: 1, signal: new AbortController().signal })
    assert.equal(steered.length, 0)
    dispose()

    const ctx2 = createMockCtx()
    const dispose2 = apply(ctx2, { homeDir, learnAfter: 1, autoGit: false })
    const steered2 = []
    const agent2 = { id: 'agent-abort', steer: m => steered2.push(m) }
    const ac = new AbortController()
    ac.abort()
    ctx2.emit('tools/result', { agent: agent2 })
    ctx2.emit('agent/turn-stopping', { agent: agent2, turn: 1, signal: ac.signal })
    assert.equal(steered2.length, 0)
    dispose2()
  } finally {
    rmSync(homeDir, { recursive: true, force: true })
  }
})
