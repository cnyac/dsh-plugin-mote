import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'
import plugin, {
  apply,
  buildRecallGuidance,
  commitHome,
  countSkills,
  createMoteContextMessage,
  createMoteSteerMessage,
  ensureHome,
  inject,
  isGitTracked,
  MOTE_COMMIT_ROUTE,
  MOTE_CONFIG_ROUTE,
  MOTE_RESET_COUNTER_ROUTE,
  MOTE_STATUS_ROUTE,
  MoteConfigStore,
  name,
  readGlobalToolCounter,
  recall,
} from '../lib/index.js'
import { COUNTER_FILENAME, runGit } from '../lib/home.js'

function createTempDir(prefix = 'dsh-plugin-mote-test-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

function createMockCtx({ agentsMap = new Map() } = {}) {
  const sections = []
  const registeredTools = new Map()
  const listeners = new Map()
  const routes = new Map()
  const logs = []
  const effects = []

  const webServer = {
    register(route) {
      routes.set(route.path, route)
      return () => routes.delete(route.path)
    },
  }

  const agents = {
    get: id => agentsMap.get(id),
  }

  const ctx = {
    sections,
    registeredTools,
    listeners,
    routes,
    logs,
    webServer,
    agents,
    logger: {
      info: msg => logs.push({ level: 'info', msg }),
      warn: msg => logs.push({ level: 'warn', msg }),
    },
    get(serviceName) {
      if (serviceName === 'agents') return agents
      if (serviceName === 'webServer') return webServer
      return undefined
    },
    effect(fn) {
      const d = fn()
      effects.push(d)
      return d
    },
    inject(deps, cb) {
      if (Array.isArray(deps) && deps.includes('webServer')) {
        cb(ctx)
      }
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

  return ctx
}

function invokeRoute(route, { method = 'GET', body = null } = {}) {
  return new Promise((resolveRes, rejectRes) => {
    const req = new EventEmitter()
    req.method = method
    let statusCode = 200
    let headers = {}
    let rawBody = ''
    const res = {
      writeHead(code, hdrs) {
        statusCode = code
        headers = hdrs || {}
      },
      end(data) {
        rawBody = data ? String(data) : ''
        resolveRes({
          status: statusCode,
          headers,
          json: rawBody ? JSON.parse(rawBody) : null,
        })
      },
    }
    Promise.resolve(route.handler(req, res)).catch(rejectRes)
    queueMicrotask(() => {
      if (body !== null) {
        req.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8'))
      }
      req.emit('end')
    })
  })
}

test('Cordis export contract preserves name and inject after default-export unwrap', () => {
  assert.equal(name, 'dsh-plugin-mote')
  assert.deepEqual(inject, ['systemPrompt', 'tools'])
  assert.equal(plugin, apply)
  assert.equal(plugin.name, 'dsh-plugin-mote')
  assert.deepEqual(plugin.inject, ['systemPrompt', 'tools'])
})

test('ensureHome initializes SOUL.md, BODY.md, skills/, and inert git excluding .env and counter file', () => {
  const homeDir = createTempDir()
  try {
    const info = ensureHome(homeDir, { autoGit: true })
    assert.equal(info.tracked, true)
    assert.equal(isGitTracked(homeDir), true)
    assert.equal(existsSync(join(homeDir, 'SOUL.md')), true)
    assert.equal(existsSync(join(homeDir, 'BODY.md')), true)
    assert.equal(existsSync(join(homeDir, 'skills')), true)
    assert.equal(existsSync(join(homeDir, 'problems')), false)

    writeFileSync(join(homeDir, 'BODY.md'), '# Setup\nUses Windows PowerShell.\n', 'utf8')
    writeFileSync(join(homeDir, 'secrets.env'), 'API_KEY=super-secret\n', 'utf8')
    writeFileSync(join(homeDir, COUNTER_FILENAME), '{"toolCalls":42}\n', 'utf8')

    const committed = commitHome(homeDir, 'update body')
    assert.deepEqual(committed, ['BODY.md'])

    const trackedFiles = runGit(homeDir, ['ls-files']).stdout
    assert.ok(!trackedFiles.includes('secrets.env'))
    assert.ok(!trackedFiles.includes(COUNTER_FILENAME))
  } finally {
    rmSync(homeDir, { recursive: true, force: true })
  }
})

test('recall searches English & Chinese markdown, excludes SOUL.md, and attaches enclosing SKILL.md header', () => {
  const homeDir = createTempDir()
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

    assert.equal(recall(homeDir, 'xylophone'), 'nothing found')

    const enResult = recall(homeDir, 'kubectl canary rollback')
    assert.ok(enResult.includes('## skills/deploy/SKILL.md (the entry of this skill)'))
    assert.ok(enResult.includes('Production deployment rules'))
    assert.ok(enResult.includes('[skills/deploy/rollback.md:'))
    assert.ok(enResult.includes('kubectl rollout undo'))

    const zhResult = recall(homeDir, '怎么提交发票报销')
    assert.ok(zhResult.includes('BODY.md'))
    assert.ok(zhResult.includes('每月 25 号前提交发票报销'))
    assert.equal(countSkills(homeDir), 1)
  } finally {
    rmSync(homeDir, { recursive: true, force: true })
  }
})

test('recallPolicy guidance differs across session_and_compaction, always, and auto levels', () => {
  const gSession = buildRecallGuidance({ recallPolicy: 'session_and_compaction', recallAutoLevel: 'normal' })
  const gAlways = buildRecallGuidance({ recallPolicy: 'always', recallAutoLevel: 'normal' })
  const gLow = buildRecallGuidance({ recallPolicy: 'auto', recallAutoLevel: 'low' })
  const gNormal = buildRecallGuidance({ recallPolicy: 'auto', recallAutoLevel: 'normal' })
  const gHigh = buildRecallGuidance({ recallPolicy: 'auto', recallAutoLevel: 'high' })

  assert.ok(gSession.includes('compaction'))
  assert.ok(gAlways.includes('every task'))
  assert.ok(gLow.includes('HIGH bar'))
  assert.ok(gNormal.includes('balanced'))
  assert.ok(gHigh.includes('proactive'))
})

test('system prompt freezes per session and refreshes + injects checkpoint after compaction', () => {
  const homeDir = createTempDir()
  const cfgDir = createTempDir('dsh-mote-cfg-')
  try {
    ensureHome(homeDir, { autoGit: false })
    writeFileSync(join(homeDir, 'BODY.md'), 'Initial memory {home} {{literal}}\n', 'utf8')

    const injected = []
    const agentsMap = new Map([
      ['sess-1', { id: 'sess-1', inject: msg => injected.push(msg) }],
    ])
    const ctx = createMockCtx({ agentsMap })
    const dispose = apply(ctx, {
      homeDir,
      configFile: join(cfgDir, 'mote.json'),
      recallPolicy: 'session_and_compaction',
      freezePromptPerSession: true,
      autoGit: false,
    })

    const section = ctx.sections[0]
    const snap1 = section.text({ session: { id: 'sess-1' } })
    assert.ok(snap1.includes('Initial memory {home} {{literal}}'))

    // Mid-session edit does NOT break KV cache snapshot
    writeFileSync(join(homeDir, 'BODY.md'), 'Updated memory after edit\n', 'utf8')
    assert.equal(section.text({ session: { id: 'sess-1' } }), snap1)

    // Compaction fires: summary + end should inject ONLY ONE valid UserMessage and unfreeze snapshot
    ctx.emit('session/event', { id: 'sess-1' }, { type: 'compaction/start', data: { turn: 2 } })
    ctx.emit('session/event', { id: 'sess-1' }, { type: 'compaction/summary', data: {} })
    ctx.emit('session/event', { id: 'sess-1' }, { type: 'compaction/end', data: {} })

    assert.equal(injected.length, 1)
    assert.equal(injected[0].role, 'user')
    assert.equal(typeof injected[0].id, 'string')
    assert.equal(injected[0].source?.kind, 'mote')
    assert.ok(injected[0].content[0].text.includes('mote_recall'))

    // Prompt snapshot was invalidated by compaction so updated BODY.md now loads
    const snapAfterCompact = section.text({ session: { id: 'sess-1' } })
    assert.ok(snapAfterCompact.includes('Updated memory after edit'))

    dispose()
  } finally {
    rmSync(homeDir, { recursive: true, force: true })
    rmSync(cfgDir, { recursive: true, force: true })
  }
})

test('session cumulative learnMode accumulates across turns, honors cooldown, resets counter, and auto-commits', () => {
  const homeDir = createTempDir()
  const cfgDir = createTempDir('dsh-mote-cfg-')
  try {
    const ctx = createMockCtx()
    const dispose = apply(ctx, {
      homeDir,
      configFile: join(cfgDir, 'mote.json'),
      learnMode: 'session',
      learnAfter: 5,
      learnCooldownTurns: 2,
      customLearnGuidance: 'Prefer concise Chinese bullet points.',
      autoGit: true,
    })

    const steered = []
    const agent = { id: 'a1', steer: m => steered.push(m) }
    const ac = new AbortController()

    // Turn 1: 3 calls (total 3 < 5) -> no reflection
    ctx.emit('session/event', { id: 'a1' }, { type: 'turn/start', data: { turn: 1 } })
    for (let i = 0; i < 3; i += 1) ctx.emit('tools/result', { agent })
    ctx.emit('agent/turn-stopping', { agent, turn: 1, signal: ac.signal })
    ctx.emit('session/event', { id: 'a1' }, { type: 'turn/end', data: { turn: 1 } })
    assert.equal(steered.length, 0)

    // Turn 2: 2 more calls (cumulative 5 >= 5) -> triggers ONCE, resets cumulative counter to 0
    ctx.emit('session/event', { id: 'a1' }, {
      type: 'user/message',
      data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Ship v0.2' }] },
    })
    ctx.emit('session/event', { id: 'a1' }, { type: 'turn/start', data: { turn: 2 } })
    ctx.emit('tools/result', { agent })
    ctx.emit('tools/result', { agent })
    ctx.emit('agent/turn-stopping', { agent, turn: 2, signal: ac.signal })

    assert.equal(steered.length, 1)
    assert.equal(steered[0].role, 'user')
    assert.ok(steered[0].content[0].text.includes('Prefer concise Chinese bullet points.'))
    assert.equal(Object.isFrozen(steered[0]), true)

    // Tool call during reflection is ignored and second turn-stopping does not re-steer
    ctx.emit('tools/result', { agent })
    ctx.emit('agent/turn-stopping', { agent, turn: 2, signal: ac.signal })
    assert.equal(steered.length, 1)

    writeFileSync(join(homeDir, 'BODY.md'), '# Learned\nCumulative counter works.\n', 'utf8')
    ctx.emit('session/event', { id: 'a1' }, { type: 'turn/end', data: { turn: 2 } })
    assert.equal(runGit(homeDir, ['log', '-1', '--pretty=%s']).stdout.trim(), 'Ship v0.2')

    // Turn 3: 6 calls (>= 5) but cooldown (0 < 2) blocks immediate re-trigger
    ctx.emit('session/event', { id: 'a1' }, { type: 'turn/start', data: { turn: 3 } })
    for (let i = 0; i < 6; i += 1) ctx.emit('tools/result', { agent })
    ctx.emit('agent/turn-stopping', { agent, turn: 3, signal: ac.signal })
    ctx.emit('session/event', { id: 'a1' }, { type: 'turn/end', data: { turn: 3 } })
    assert.equal(steered.length, 1)

    // Turn 4: cooldown still 1 < 2 -> blocked
    ctx.emit('session/event', { id: 'a1' }, { type: 'turn/start', data: { turn: 4 } })
    ctx.emit('agent/turn-stopping', { agent, turn: 4, signal: ac.signal })
    ctx.emit('session/event', { id: 'a1' }, { type: 'turn/end', data: { turn: 4 } })
    assert.equal(steered.length, 1)

    // Turn 5: cooldown now 2 >= 2 and cumulative calls = 6 >= 5 -> triggers second reflection
    ctx.emit('session/event', { id: 'a1' }, { type: 'turn/start', data: { turn: 5 } })
    ctx.emit('agent/turn-stopping', { agent, turn: 5, signal: ac.signal })
    assert.equal(steered.length, 2)

    dispose()
  } finally {
    rmSync(homeDir, { recursive: true, force: true })
    rmSync(cfgDir, { recursive: true, force: true })
  }
})

test('global cumulative learnMode persists counter across sessions and resets on trigger', () => {
  const homeDir = createTempDir()
  const cfgDir = createTempDir('dsh-mote-cfg-')
  try {
    const ctx1 = createMockCtx()
    const dispose1 = apply(ctx1, {
      homeDir,
      configFile: join(cfgDir, 'mote.json'),
      learnMode: 'global',
      learnAfter: 4,
      learnCooldownTurns: 0,
      autoGit: false,
    })

    const agent1 = { id: 's1', steer: () => {} }
    ctx1.emit('tools/result', { agent: agent1 })
    ctx1.emit('tools/result', { agent: agent1 })
    assert.equal(readGlobalToolCounter(homeDir), 2)
    dispose1()

    // Simulate restart in a fresh plugin instance + new session
    const ctx2 = createMockCtx()
    const dispose2 = apply(ctx2, {
      homeDir,
      configFile: join(cfgDir, 'mote.json'),
      learnMode: 'global',
      learnAfter: 4,
      learnCooldownTurns: 0,
      autoGit: false,
    })
    const steered = []
    const agent2 = { id: 's2', steer: m => steered.push(m) }
    ctx2.emit('tools/result', { agent: agent2 })
    ctx2.emit('tools/result', { agent: agent2 })
    ctx2.emit('agent/turn-stopping', { agent: agent2, turn: 1, signal: new AbortController().signal })

    assert.equal(steered.length, 1)
    assert.equal(readGlobalToolCounter(homeDir), 0)
    dispose2()
  } finally {
    rmSync(homeDir, { recursive: true, force: true })
    rmSync(cfgDir, { recursive: true, force: true })
  }
})

test('HTTP config/status/reset-counter/commit routes hot-apply settings and toggle active mounts', async () => {
  const homeDir = createTempDir()
  const cfgDir = createTempDir('dsh-mote-cfg-')
  const configFile = join(cfgDir, 'mote.json')
  try {
    const ctx = createMockCtx()
    const dispose = apply(ctx, { homeDir, configFile, autoGit: true })

    assert.equal(ctx.sections.length, 1)
    assert.equal(ctx.registeredTools.has('mote_recall'), true)

    const cfgRoute = ctx.routes.get(MOTE_CONFIG_ROUTE)
    const statusRoute = ctx.routes.get(MOTE_STATUS_ROUTE)
    const resetRoute = ctx.routes.get(MOTE_RESET_COUNTER_ROUTE)
    const commitRoute = ctx.routes.get(MOTE_COMMIT_ROUTE)
    assert.ok(cfgRoute && statusRoute && resetRoute && commitRoute)

    // GET config
    const getRes = await invokeRoute(cfgRoute, { method: 'GET' })
    assert.equal(getRes.status, 200)
    assert.equal(getRes.json.config.learnAfter, 80)
    assert.equal(getRes.json.config.recallPolicy, 'session_and_compaction')

    // POST partial update -> hot-applies & persists to mote.json
    const postRes = await invokeRoute(cfgRoute, {
      method: 'POST',
      body: { learnAfter: 120, recallPolicy: 'auto', recallAutoLevel: 'low' },
    })
    assert.equal(postRes.status, 200)
    assert.equal(postRes.json.config.learnAfter, 120)
    assert.equal(postRes.json.config.recallPolicy, 'auto')
    assert.equal(postRes.json.config.recallAutoLevel, 'low')

    // Re-read store from disk to verify persistence
    const reloaded = new MoteConfigStore({ path: configFile })
    assert.equal(reloaded.get().learnAfter, 120)
    assert.equal(reloaded.get().recallAutoLevel, 'low')

    // Disable via hot config -> unmounts prompt section and tool
    const disableRes = await invokeRoute(cfgRoute, { method: 'POST', body: { enabled: false } })
    assert.equal(disableRes.status, 200)
    assert.equal(ctx.sections.length, 0)
    assert.equal(ctx.registeredTools.has('mote_recall'), false)

    // Re-enable -> remounts cleanly
    const enableRes = await invokeRoute(cfgRoute, { method: 'POST', body: { enabled: true } })
    assert.equal(enableRes.status, 200)
    assert.equal(ctx.sections.length, 1)
    assert.equal(ctx.registeredTools.has('mote_recall'), true)

    // Status + reset counter + manual commit
    ctx.emit('tools/result', { agent: { id: 's-http' } })
    const st1 = await invokeRoute(statusRoute, { method: 'GET' })
    assert.equal(st1.status, 200)
    assert.equal(st1.json.maxSessionToolCalls, 1)

    const rst = await invokeRoute(resetRoute, { method: 'POST' })
    assert.equal(rst.status, 200)
    assert.equal(rst.json.status.maxSessionToolCalls, 0)

    writeFileSync(join(homeDir, 'BODY.md'), '# Manual commit test\n', 'utf8')
    const cmt = await invokeRoute(commitRoute, { method: 'POST', body: { message: 'settings commit' } })
    assert.equal(cmt.status, 200)
    assert.deepEqual(cmt.json.changed, ['BODY.md'])

    dispose()
  } finally {
    rmSync(homeDir, { recursive: true, force: true })
    rmSync(cfgDir, { recursive: true, force: true })
  }
})

test('client.js lazy-CJS bundle registers settings.section and settings.section.icon cleanly', () => {
  const clientCode = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  let loadedSpec = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(spec) {
          loadedSpec = spec
        },
      },
    },
    document: { documentElement: { lang: 'zh-CN' } },
  }
  vm.runInNewContext(clientCode, sandbox)
  assert.ok(loadedSpec)
  assert.equal(loadedSpec.id, 'dsh-plugin-mote')

  const mockReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: init => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: fn => fn,
  }
  const mod = loadedSpec.factory((id) => {
    if (id === 'react') return mockReact
    throw new Error(`unexpected require: ${id}`)
  })

  assert.equal(mod.name, 'dsh-plugin-mote-client')
  assert.deepEqual([...mod.inject], ['slots'])
  assert.equal(typeof mod.apply, 'function')

  const registeredSlots = []
  const mockClientCtx = {
    get: () => ({ getSnapshot: () => ({ language: 'zh-CN' }) }),
    slots: {
      inject(slotName, cb) {
        const dispose = cb()
        return () => dispose?.()
      },
      register(opts, comp) {
        registeredSlots.push({ opts, comp })
        return () => {}
      },
    },
  }

  const dispose = mod.apply(mockClientCtx)
  assert.equal(registeredSlots.length, 2)
  assert.equal(registeredSlots[0].opts.name, 'settings.section')
  assert.equal(registeredSlots[0].opts.id, 'mote')
  assert.equal(registeredSlots[0].opts.label(), 'Mote 记忆')
  assert.equal(registeredSlots[1].opts.name, 'settings.section.icon')
  assert.equal(registeredSlots[1].opts.id, 'mote')

  // Render icon component to verify no runtime error
  const iconEl = registeredSlots[1].comp({ size: 16 })
  assert.equal(iconEl.type, 'svg')

  dispose()
})

test('createMoteSteerMessage and createMoteContextMessage produce deeply frozen valid UserMessages', () => {
  for (const msg of [createMoteSteerMessage('reflect'), createMoteContextMessage('compacted')]) {
    assert.equal(msg.role, 'user')
    assert.equal(typeof msg.id, 'string')
    assert.equal(msg.source.kind, 'mote')
    assert.equal(Object.isFrozen(msg), true)
    assert.equal(Object.isFrozen(msg.content), true)
  }
})
