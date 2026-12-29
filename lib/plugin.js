import { randomUUID } from 'node:crypto'
import { MoteConfigStore } from './config-store.js'
import { buildLearnPrompt, DEFAULT_CONFIG, LEARN_MODES, RECALL_AUTO_LEVELS, RECALL_POLICIES } from './defaults.js'
import {
  commitHome,
  ensureHome,
  getHomeStatus,
  HARNESS_DOC_PATH,
  readGlobalToolCounter,
  renderSystemPrompt,
  writeGlobalToolCounter,
} from './home.js'
import { recall } from './recall.js'

const MAX_BODY_BYTES = 64 * 1024

export const MOTE_CONFIG_ROUTE = '/api/mote/config'
export const MOTE_STATUS_ROUTE = '/api/mote/status'
export const MOTE_RESET_COUNTER_ROUTE = '/api/mote/reset-counter'
export const MOTE_COMMIT_ROUTE = '/api/mote/commit'

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value
  Object.freeze(value)
  for (const child of Object.values(value)) {
    if (child !== null && typeof child === 'object' && !Object.isFrozen(child)) {
      deepFreeze(child)
    }
  }
  return value
}

/**
 * Construct a valid DSH UserMessage with required `id`, `role: 'user'`, `content`, and `source`.
 * Passing a bare object without `role`/`id` breaks DSH sessions with HTTP 422 (Discussion #14970/#15005).
 */
export function createMoteSteerMessage(text) {
  return deepFreeze({
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'mote' },
  })
}

export function createMoteContextMessage(text) {
  return deepFreeze({
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'mote' },
  })
}

function extractUserText(eventData) {
  const content = eventData?.content
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  return content
    .filter(block => block && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text.trim())
    .filter(Boolean)
    .join(' ')
    .trim()
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(payload))
}

function readJsonBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    let total = 0
    const chunks = []
    req.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += buf.length
      if (total > MAX_BODY_BYTES) {
        rejectBody(new Error('request body too large'))
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) {
        resolveBody({})
        return
      }
      try {
        resolveBody(JSON.parse(raw))
      } catch {
        rejectBody(new Error('invalid JSON body'))
      }
    })
    req.on('error', rejectBody)
  })
}

export function apply(ctx, rawConfig = {}) {
  const configStore = new MoteConfigStore({
    path: typeof rawConfig?.configFile === 'string' ? rawConfig.configFile : undefined,
    base: rawConfig,
  })

  /**
   * Frozen system prompt snapshots per session/agent ID.
   * Built once per session (when freezePromptPerSession is true) so KV prompt cache holds.
   * Cleared on compaction or config change.
   * @type {Map<string, string>}
   */
  const frozenPrompts = new Map()

  /**
   * Per-agent turn/session tracking.
   * @type {Map<string, {
   *   turnToolCalls: number,
   *   sessionToolCalls: number,
   *   turnsSinceLastReflect: number,
   *   reflectedTurn: number | null,
   *   inReflection: boolean,
   *   compactionNotified: boolean,
   *   label: string
   * }>}
   */
  const turnStates = new Map()

  let globalToolCalls = 0
  let currentHomePath = configStore.get().homePath
  let disposeSection = null
  let disposeTool = null

  function getTurnState(id) {
    let state = turnStates.get(id)
    if (!state) {
      state = {
        turnToolCalls: 0,
        sessionToolCalls: 0,
        turnsSinceLastReflect: Number.POSITIVE_INFINITY,
        reflectedTurn: null,
        inReflection: false,
        compactionNotified: false,
        label: 'mote turn',
      }
      turnStates.set(id, state)
    }
    return state
  }

  function syncHomeAndCounter(cfg) {
    if (cfg.enabled) {
      ensureHome(cfg.homePath, { autoGit: cfg.autoGit })
    }
    if (cfg.homePath !== currentHomePath || globalToolCalls === 0) {
      currentHomePath = cfg.homePath
      globalToolCalls = readGlobalToolCounter(cfg.homePath)
    }
  }

  function unmountActiveRegistrations() {
    disposeSection?.()
    disposeSection = null
    disposeTool?.()
    disposeTool = null
  }

  function mountActiveRegistrations() {
    const cfg = configStore.get()
    if (!cfg.enabled) {
      unmountActiveRegistrations()
      return
    }

    if (!disposeSection) {
      disposeSection = ctx.systemPrompt.section({
        name: 'mote:home',
        order: cfg.promptOrder,
        interpolate: false,
        retirement: 'Mote persistent home memory and skills are no longer active.',
        text: (assembleCtx) => {
          const live = configStore.get()
          const sessionKey =
            assembleCtx?.session?.id ??
            assembleCtx?.agent?.id ??
            (typeof assembleCtx?.scope === 'string' ? assembleCtx.scope : null)

          if (live.freezePromptPerSession && sessionKey && frozenPrompts.has(sessionKey)) {
            return frozenPrompts.get(sessionKey)
          }

          const rendered = renderSystemPrompt({
            homeDir: live.homePath,
            bodyInPrompt: live.bodyInPrompt,
            recallPolicy: live.recallPolicy,
            recallAutoLevel: live.recallAutoLevel,
            freezePromptPerSession: live.freezePromptPerSession,
            harnessDocPath: HARNESS_DOC_PATH,
          })

          if (live.freezePromptPerSession && sessionKey) {
            frozenPrompts.set(sessionKey, rendered)
          }
          return rendered
        },
      })
    }

    if (!disposeTool) {
      disposeTool = ctx.tools.register({
        name: 'mote_recall',
        description:
          'Search your mote home (BODY.md, skills/, problems/, and any Markdown notes) ' +
          'for lines matching keywords. Returns matching line windows with file paths, line numbers, ' +
          'and enclosing SKILL.md headers. Use this instead of listing the skills/ directory.',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Keywords or short phrase to search across memory, skills, and problems.',
            },
            limit: {
              type: 'number',
              description: 'Maximum matching windows to return (optional, default from settings, max 20).',
            },
          },
          required: ['query'],
          additionalProperties: false,
        },
        output: {
          schema: { type: 'string' },
          render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : String(value) }],
        },
        async execute(args, exec) {
          if (exec?.signal?.aborted) {
            const err = new Error('mote_recall aborted')
            err.name = 'AbortError'
            throw err
          }
          const live = configStore.get()
          const query = typeof args?.query === 'string' ? args.query.trim() : ''
          if (!query) return 'nothing found'

          const requestedLimit = Number(args?.limit)
          const limit = Number.isFinite(requestedLimit) && requestedLimit >= 1
            ? Math.min(20, Math.floor(requestedLimit))
            : live.recallLimit

          return recall(live.homePath, query, {
            limit,
            width: live.recallWidth,
          })
        },
      })
    }
  }

  // Initial setup
  syncHomeAndCounter(configStore.get())
  mountActiveRegistrations()

  // React to hot config edits from the Settings UI
  const disposeConfigWatch = configStore.watch((nextCfg) => {
    syncHomeAndCounter(nextCfg)
    frozenPrompts.clear()
    unmountActiveRegistrations()
    mountActiveRegistrations()
    ctx.logger?.info?.(
      `dsh-plugin-mote: config hot-reloaded (enabled=${nextCfg.enabled}, home=${nextCfg.homePath}, recall=${nextCfg.recallPolicy}/${nextCfg.recallAutoLevel}, learn=${nextCfg.learnMode}:${nextCfg.learnAfter})`,
    )
  })

  // Count tool calls (turn, session cumulative, and optional global cumulative)
  const disposeToolResult = ctx.on('tools/result', (exec) => {
    const cfg = configStore.get()
    if (!cfg.enabled) return
    const agentId = exec?.agent?.id
    if (!agentId) return

    const state = getTurnState(agentId)
    if (state.inReflection) return

    state.turnToolCalls += 1
    state.sessionToolCalls += 1
    if (cfg.learnMode === 'global') {
      globalToolCalls += 1
      writeGlobalToolCounter(cfg.homePath, globalToolCalls)
    }
  })

  // Reflection at agent/turn-stopping via agent.steer() (warm prompt cache)
  const disposeTurnStopping = ctx.on('agent/turn-stopping', ({ agent, turn, signal }) => {
    const cfg = configStore.get()
    if (!cfg.enabled || cfg.learnMode === 'off' || cfg.learnAfter <= 0) return
    if (!agent?.id || typeof agent.steer !== 'function') return
    if (signal?.aborted) return

    const state = getTurnState(agent.id)
    if (state.reflectedTurn === turn) return
    if (state.turnsSinceLastReflect < cfg.learnCooldownTurns) return

    let observedCalls = 0
    if (cfg.learnMode === 'turn') {
      observedCalls = state.turnToolCalls
    } else if (cfg.learnMode === 'session') {
      observedCalls = state.sessionToolCalls
    } else if (cfg.learnMode === 'global') {
      observedCalls = globalToolCalls
    }

    if (observedCalls < cfg.learnAfter) return

    state.reflectedTurn = turn
    state.inReflection = true
    state.turnsSinceLastReflect = 0

    // Reset cumulative counters immediately so the next cycle counts fresh calls
    if (cfg.learnMode === 'session') {
      state.sessionToolCalls = 0
    } else if (cfg.learnMode === 'global') {
      globalToolCalls = 0
      writeGlobalToolCounter(cfg.homePath, 0)
    }

    const learnPrompt = buildLearnPrompt({
      homePath: cfg.homePath,
      readLinesLimit: cfg.readLinesLimit,
      outputCap: cfg.outputCap,
      customLearnGuidance: cfg.customLearnGuidance,
    })

    try {
      agent.steer(createMoteSteerMessage(learnPrompt))
      ctx.logger?.info?.(
        `dsh-plugin-mote: triggered reflection (mode=${cfg.learnMode}, turn=${turn}, calls=${observedCalls}/${cfg.learnAfter})`,
      )
    } catch (error) {
      state.inReflection = false
      ctx.logger?.warn?.(`dsh-plugin-mote: failed to steer reflection: ${String(error)}`)
    }
  })

  // Track turns, compaction checkpoints, user commit labels, and auto-git commit on turn/end
  const disposeSessionEvent = ctx.on('session/event', (session, event) => {
    const sessionId = session?.id
    if (!sessionId || !event?.type) return
    const cfg = configStore.get()
    const state = getTurnState(sessionId)

    if (event.type === 'user/message') {
      const msg = event.data?.message ?? event.data
      if (msg?.source?.kind === 'user') {
        const text = extractUserText(msg)
        if (text) state.label = text
      }
      return
    }

    if (event.type === 'compaction/start') {
      state.compactionNotified = false
      return
    }

    if (event.type === 'compaction/summary' || (event.type === 'compaction/end' && !event.data?.error)) {
      // Compaction replaces earlier history; drop frozen snapshot so next step refreshes BODY.md too
      frozenPrompts.delete(sessionId)
      if (cfg.enabled && cfg.recallPolicy === 'session_and_compaction' && !state.compactionNotified) {
        state.compactionNotified = true
        const liveAgent = ctx.get?.('agents')?.get?.(sessionId) ?? ctx.agents?.get?.(sessionId)
        if (liveAgent && typeof liveAgent.inject === 'function') {
          try {
            liveAgent.inject(createMoteContextMessage(
              '[Mote] Earlier conversation was just compacted. Call `mote_recall` if the current task depends on details from BODY.md, skills/, or problems/.',
            ))
            ctx.logger?.info?.(`dsh-plugin-mote: injected post-compaction recall checkpoint (session=${sessionId})`)
          } catch (error) {
            ctx.logger?.warn?.(`dsh-plugin-mote: failed to inject post-compaction hint: ${String(error)}`)
          }
        }
      }
      return
    }

    if (event.type === 'turn/start') {
      state.turnToolCalls = 0
      state.inReflection = false
      return
    }

    if (event.type === 'turn/end') {
      const endedTurn = event.data?.turn
      const reflectedThisTurn = endedTurn !== undefined && state.reflectedTurn === endedTurn
      if (!reflectedThisTurn && Number.isFinite(state.turnsSinceLastReflect)) {
        state.turnsSinceLastReflect += 1
      }
      state.turnToolCalls = 0
      state.inReflection = false

      if (cfg.enabled && cfg.autoGit) {
        const changed = commitHome(cfg.homePath, state.label || 'mote turn')
        if (changed.length > 0) {
          const preview = changed.slice(0, 5).join(', ')
          const extra = changed.length > 5 ? ` and ${changed.length - 5} more` : ''
          ctx.logger?.info?.(`dsh-plugin-mote: committed to ${cfg.homePath}: ${preview}${extra}`)
        }
      }
    }
  })

  // Clean up per-session state when agent disposes
  const disposeAgentDisposed = ctx.on('agent/disposed', (payload) => {
    const agentId = payload?.agent?.id ?? payload?.id
    if (!agentId) return
    frozenPrompts.delete(agentId)
    turnStates.delete(agentId)
  })

  // Optional HTTP routes for the DSH Settings UI (gracefully skipped on headless deployments)
  const buildStatusPayload = () => {
    const cfg = configStore.get()
    const homeStatus = getHomeStatus(cfg.homePath, cfg.bodyInPrompt)
    let maxSessionToolCalls = 0
    for (const s of turnStates.values()) {
      if (s.sessionToolCalls > maxSessionToolCalls) maxSessionToolCalls = s.sessionToolCalls
    }
    return {
      ...homeStatus,
      globalToolCalls,
      activeSessions: turnStates.size,
      maxSessionToolCalls,
      learnMode: cfg.learnMode,
      learnAfter: cfg.learnAfter,
      recallPolicy: cfg.recallPolicy,
      recallAutoLevel: cfg.recallAutoLevel,
      configPath: configStore.path,
    }
  }

  const registerWebRoutes = (webCtx) => {
    const server = webCtx?.webServer
    if (!server || typeof server.register !== 'function') return

    const registerRoute = (path, handler) => {
      const disposer = server.register({ kind: 'exact', path, handler })
      if (typeof webCtx.effect === 'function') {
        webCtx.effect(() => disposer, `mote.route(${path})`)
      }
    }

    registerRoute(MOTE_CONFIG_ROUTE, async (req, res) => {
      try {
        if (req.method === 'GET') {
          const { homePath: _ignored, ...cfg } = configStore.get()
          sendJson(res, 200, {
            config: cfg,
            defaults: DEFAULT_CONFIG,
            enums: {
              recallPolicies: RECALL_POLICIES,
              recallAutoLevels: RECALL_AUTO_LEVELS,
              learnModes: LEARN_MODES,
            },
            configPath: configStore.path,
          })
          return
        }
        if (req.method === 'POST') {
          const body = await readJsonBody(req)
          const updated = body?.reset === true ? configStore.reset() : configStore.update(body)
          const { homePath: _ignored, ...cfg } = updated
          sendJson(res, 200, { ok: true, config: cfg })
          return
        }
        sendJson(res, 405, { error: 'method not allowed' })
      } catch (error) {
        sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
    })

    registerRoute(MOTE_STATUS_ROUTE, (req, res) => {
      try {
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'method not allowed' })
          return
        }
        sendJson(res, 200, buildStatusPayload())
      } catch (error) {
        sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) })
      }
    })

    registerRoute(MOTE_RESET_COUNTER_ROUTE, (req, res) => {
      try {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method not allowed' })
          return
        }
        globalToolCalls = 0
        writeGlobalToolCounter(configStore.get().homePath, 0)
        for (const s of turnStates.values()) {
          s.sessionToolCalls = 0
          s.turnToolCalls = 0
          s.turnsSinceLastReflect = Number.POSITIVE_INFINITY
        }
        sendJson(res, 200, { ok: true, status: buildStatusPayload() })
      } catch (error) {
        sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) })
      }
    })

    registerRoute(MOTE_COMMIT_ROUTE, async (req, res) => {
      try {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method not allowed' })
          return
        }
        const body = await readJsonBody(req)
        const msg = typeof body?.message === 'string' && body.message.trim() ? body.message.trim() : 'manual commit from settings'
        const changed = commitHome(configStore.get().homePath, msg)
        sendJson(res, 200, { ok: true, changed, status: buildStatusPayload() })
      } catch (error) {
        sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
    })
  }

  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], registerWebRoutes)
  } else if (ctx.webServer) {
    registerWebRoutes(ctx)
  }

  const initial = configStore.get()
  ctx.logger?.info?.(
    `dsh-plugin-mote: active (enabled=${initial.enabled}, home=${initial.homePath}, recall=${initial.recallPolicy}/${initial.recallAutoLevel}, learn=${initial.learnMode}:${initial.learnAfter}, autoGit=${initial.autoGit})`,
  )

  return () => {
    disposeConfigWatch?.()
    unmountActiveRegistrations()
    disposeToolResult?.()
    disposeTurnStopping?.()
    disposeSessionEvent?.()
    disposeAgentDisposed?.()
    frozenPrompts.clear()
    turnStates.clear()
  }
}
