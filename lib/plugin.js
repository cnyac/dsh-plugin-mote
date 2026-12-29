import { randomUUID } from 'node:crypto'
import { buildLearnPrompt, resolveConfig } from './defaults.js'
import { commitHome, ensureHome, HARNESS_DOC_PATH, renderSystemPrompt } from './home.js'
import { recall } from './recall.js'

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

export function apply(ctx, rawConfig = {}) {
  const cfg = resolveConfig(rawConfig)
  if (!cfg.enabled) {
    ctx.logger?.info?.('dsh-plugin-mote: disabled by config')
    return
  }

  ensureHome(cfg.homeDir, { autoGit: cfg.autoGit })

  /**
   * Frozen system prompt snapshots per session/agent ID.
   * Built once per session and kept immutable so provider KV prompt cache holds
   * from the first step to the last — matching slavingia/mote exactly.
   * @type {Map<string, string>}
   */
  const frozenPrompts = new Map()

  /**
   * Per-agent turn tracking for learn_after reflection and git commit labels.
   * @type {Map<string, { toolCalls: number, reflectedTurn: number | null, inReflection: boolean, label: string }>}
   */
  const turnStates = new Map()

  function getTurnState(id) {
    let state = turnStates.get(id)
    if (!state) {
      state = { toolCalls: 0, reflectedTurn: null, inReflection: false, label: 'mote turn' }
      turnStates.set(id, state)
    }
    return state
  }

  // 1. Register frozen per-session system prompt section (SOUL.md + top of BODY.md + skills count)
  const disposeSection = ctx.systemPrompt.section({
    name: 'mote:home',
    order: cfg.promptOrder,
    interpolate: false,
    retirement: 'Mote persistent home memory and skills are no longer active.',
    text: (assembleCtx) => {
      const sessionKey =
        assembleCtx?.session?.id ??
        assembleCtx?.agent?.id ??
        (typeof assembleCtx?.scope === 'string' ? assembleCtx.scope : null)
      if (sessionKey && frozenPrompts.has(sessionKey)) {
        return frozenPrompts.get(sessionKey)
      }
      const rendered = renderSystemPrompt({
        homeDir: cfg.homeDir,
        bodyInPrompt: cfg.bodyInPrompt,
        harnessDocPath: HARNESS_DOC_PATH,
      })
      if (sessionKey) {
        frozenPrompts.set(sessionKey, rendered)
      }
      return rendered
    },
  })

  // 2. Register single minimal on-demand search tool: mote_recall
  // Conforms strictly to DSH ToolDefinition contract (parameters + output { schema, render } + execute).
  const disposeTool = ctx.tools.register({
    name: 'mote_recall',
    description:
      `Search your mote home (${cfg.homeDir}) — BODY.md, skills/, problems/, and any other Markdown notes — ` +
      `for lines matching keywords. Returns matching line windows with file paths, line numbers, and enclosing SKILL.md headers. ` +
      `Use this instead of listing the skills/ directory.`,
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Keywords or short phrase to search across memory, skills, and problems.',
        },
        limit: {
          type: 'number',
          description: `Maximum matching windows to return (default ${cfg.recallLimit}, max 20).`,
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
      const query = typeof args?.query === 'string' ? args.query.trim() : ''
      if (!query) {
        return 'nothing found'
      }
      const requestedLimit = Number(args?.limit)
      const limit = Number.isFinite(requestedLimit) && requestedLimit >= 1
        ? Math.min(20, Math.floor(requestedLimit))
        : cfg.recallLimit

      return recall(cfg.homeDir, query, {
        limit,
        width: cfg.recallWidth,
      })
    },
  })

  // 3. Count tool calls per turn (excluding the reflection step itself)
  const disposeToolResult = ctx.on('tools/result', (exec) => {
    const agentId = exec?.agent?.id
    if (!agentId) return
    const state = getTurnState(agentId)
    if (!state.inReflection) {
      state.toolCalls += 1
    }
  })

  // 4. learn_after reflection at agent/turn-stopping via agent.steer() (warm prompt cache!)
  const disposeTurnStopping = ctx.on('agent/turn-stopping', ({ agent, turn, signal }) => {
    if (cfg.learnAfter <= 0) return
    if (!agent?.id || typeof agent.steer !== 'function') return
    if (signal?.aborted) return

    const state = getTurnState(agent.id)
    if (state.reflectedTurn === turn) return
    if (state.toolCalls < cfg.learnAfter) return

    state.reflectedTurn = turn
    state.inReflection = true

    const learnPrompt = buildLearnPrompt({
      homeDir: cfg.homeDir,
      readLinesLimit: cfg.readLinesLimit,
      outputCap: cfg.outputCap,
    })

    try {
      agent.steer(createMoteSteerMessage(learnPrompt))
      ctx.logger?.info?.(
        `dsh-plugin-mote: triggered learn_after reflection (turn=${turn}, toolCalls=${state.toolCalls})`,
      )
    } catch (error) {
      state.inReflection = false
      ctx.logger?.warn?.(`dsh-plugin-mote: failed to steer reflection: ${String(error)}`)
    }
  })

  // 5. Track turn boundaries, capture commit label from user message, and auto-commit on turn/end
  const disposeSessionEvent = ctx.on('session/event', (session, event) => {
    const sessionId = session?.id
    if (!sessionId || !event?.type) return
    const state = getTurnState(sessionId)

    if (event.type === 'user/message') {
      const msg = event.data?.message ?? event.data
      const sourceKind = msg?.source?.kind
      if (sourceKind === 'user') {
        const text = extractUserText(msg)
        if (text) state.label = text
      }
      return
    }

    if (event.type === 'turn/start') {
      state.toolCalls = 0
      state.inReflection = false
      return
    }

    if (event.type === 'turn/end') {
      state.toolCalls = 0
      state.inReflection = false
      if (cfg.autoGit) {
        const changed = commitHome(cfg.homeDir, state.label || 'mote turn')
        if (changed.length > 0) {
          const preview = changed.slice(0, 5).join(', ')
          const extra = changed.length > 5 ? ` and ${changed.length - 5} more` : ''
          ctx.logger?.info?.(`dsh-plugin-mote: committed to ${cfg.homeDir}: ${preview}${extra}`)
        }
      }
    }
  })

  // 6. Clean up per-session frozen snapshot and turn state when an agent disposes
  const disposeAgentDisposed = ctx.on('agent/disposed', (payload) => {
    const agentId = payload?.agent?.id ?? payload?.id
    if (!agentId) return
    frozenPrompts.delete(agentId)
    turnStates.delete(agentId)
  })

  ctx.logger?.info?.(
    `dsh-plugin-mote: active (home=${cfg.homeDir}, bodyInPrompt=${cfg.bodyInPrompt}, learnAfter=${cfg.learnAfter}, autoGit=${cfg.autoGit})`,
  )

  return () => {
    disposeSection?.()
    disposeTool?.()
    disposeToolResult?.()
    disposeTurnStopping?.()
    disposeSessionEvent?.()
    disposeAgentDisposed?.()
    frozenPrompts.clear()
    turnStates.clear()
  }
}
