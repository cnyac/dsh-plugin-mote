/**
 * dsh-plugin-mote Web Client half (zero-build lazy-CJS factory).
 *
 * Registers `settings.section` (id: 'mote') and `settings.section.icon`
 * via `ctx.slots.inject(...)`, so it appears automatically in both:
 *   - Settings -> Mote
 *   - Plugins -> dsh-plugin-mote configuration view
 *
 * Reads/writes live preferences through the Host plugin's authenticated HTTP routes:
 *   GET/POST /api/mote/config
 *   GET      /api/mote/status
 *   POST     /api/mote/reset-counter
 *   POST     /api/mote/commit
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-mote',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    const React = require('react')
    const h = React.createElement

    const CONFIG_URL = '/api/mote/config'
    const STATUS_URL = '/api/mote/status'
    const RESET_COUNTER_URL = '/api/mote/reset-counter'
    const COMMIT_URL = '/api/mote/commit'

    const DICTS = {
      zh: {
        sectionLabel: 'Mote 记忆',
        title: 'Mote 记忆与自进化设置',
        subtitle: '按需检索、累计工具调用反思、Git 透明可回滚（保存后热生效，无需重启）。',
        loading: '正在读取 Mote 配置…',
        loadError: '加载失败：',
        saveBtn: '保存并立即生效',
        saving: '保存中…',
        saved: '设置已保存并热生效',
        resetBtn: '恢复默认',
        resetDone: '已恢复默认设置',
        refreshBtn: '刷新状态',
        resetCounterBtn: '归零工具计数',
        counterResetDone: '累计工具计数已归零',
        commitNowBtn: '立即 Git Commit',
        commitNone: '当前没有未提交的变更',
        commitDone: '已提交变更：',
        dirtyBadge: '有未保存更改',

        statusCardTitle: '运行状态',
        statHome: '知识库目录',
        statGit: 'Git 版本库',
        statGitOn: '已开启',
        statGitOff: '未初始化',
        statBody: 'BODY.md 占用',
        statSkills: 'Skills 数量',
        statProblems: '未决 Problems',
        statCalls: '当前累计工具调用',
        statRecentCommits: '最近 Git 提交',

        cardGeneral: '基础与版本控制',
        enabled: '启用 Mote 插件',
        enabledHint: '总开关：关闭后停止注入 Prompt、注销 mote_recall 工具并暂停反思与自动提交。',
        homeDir: 'Mote Home 目录',
        homeDirHint: '存放 SOUL.md / BODY.md / skills/ / problems/ 的目录，支持 ~ 展开；目录不存在时自动初始化。',
        autoGit: '每轮结束自动 Git Commit',
        autoGitHint: '自动记录每次自进化变更并强制排除 .env 密钥文件，方便随时 git diff / revert。',

        cardRecall: '搜记忆策略（mote_recall）',
        recallPolicy: '触发时机预设',
        recallPolicyHint: '控制 System Prompt 引导模型何时主动调用 mote_recall，避免闲聊时频繁搜索。',
        policySessionCompaction: '开头和压缩后搜（推荐）',
        policySessionCompactionDesc: '仅在新会话开始及上下文压缩后触发一次检索，中间普通追问不重复搜。',
        policyAlways: '每一次都搜',
        policyAlwaysDesc: '原版 mote 策略：每轮任务开始前都先查一次记忆和技能。',
        policyAuto: '让模型自主判断',
        policyAutoDesc: '交由模型自行判断是否需要调用 mote_recall，可在下方调节触发倾向。',
        recallAutoLevel: '自主判断触发倾向（温度）',
        recallAutoLevelHint: '仅在「让模型自主判断」模式下生效。',
        autoLow: '较少触发',
        autoLowDesc: '高门槛：只在用户明确提及过往偏好或遇到专有难题时才搜。',
        autoNormal: '正常触发',
        autoNormalDesc: '平衡：涉及历史流程、项目规范或长期偏好时搜，简单问答跳过。',
        autoHigh: '较多触发',
        autoHighDesc: '偏积极：进入新主题或拿不准约定时优先先查证。',
        recallLimit: '单次最大返回窗口数',
        recallLimitHint: 'mote_recall 默认最多返回几段匹配上下文（1–20，默认 5）。',
        recallWidth: '单窗口最大字符数',
        recallWidthHint: '每段匹配结果截断长度（200–6000，默认 1200）。',

        cardReflect: '反思与自进化（Reflection）',
        learnMode: '反思计数方式',
        learnModeHint: 'DSH 工具较细碎，推荐使用「会话内累计」或「跨会话全局累计」配合较高门槛。',
        modeSession: '会话内跨轮累计（推荐）',
        modeGlobal: '跨会话全局累计（持久化）',
        modeTurn: '单轮工具计数（原版 mote）',
        modeOff: '关闭自动反思',
        learnAfter: '反思触发门槛（工具调用次数）',
        learnAfterHint: '累计达到该次数后在回合结束前热缓存反思一次并归零计数器（默认 80；0 表示关闭）。',
        learnCooldownTurns: '反思冷却轮数',
        learnCooldownTurnsHint: '两次自动反思之间至少间隔几轮对话，防止连续触发（0–50，默认 2）。',
        readLinesLimit: 'Skill 单文件建议行数上限',
        readLinesLimitHint: '反思时提示模型超过该行数应拆分为子文件并从 SKILL.md 链接（默认 300）。',
        outputCap: '单次读取建议字符上限',
        outputCapHint: '反思时提示模型单文件读取字符预算（默认 8000）。',
        customLearnGuidance: '自定义反思补充规则（可选）',
        customLearnGuidanceHint: '追加到反思指令末尾，例如：「优先用中文总结；一次性生活杂事不要写入 skills/」。',
        customLearnPlaceholder: '留空则完全沿用原版 mote 反思规则…',

        cardPrompt: '上下文与缓存（Prompt & Cache）',
        bodyInPrompt: 'BODY.md 头部注入预算（字符）',
        bodyInPromptHint: '每次会话常驻注入 BODY.md 最前面多少字符，超出部分按需 recall（默认 4000）。',
        freezePrompt: '会话内冻结 System Prompt（保 KV Cache）',
        freezePromptHint: '开启后会话中途修改 BODY.md/skills 留到下个新会话或压缩后生效，最大化缓存命中。',
        promptOrder: 'System Prompt 段落顺序值',
        promptOrderHint: '控制 mote:home 段落的排序权重（默认 120，数值越小越靠前）。',
      },
      en: {
        sectionLabel: 'Mote',
        title: 'Mote Memory & Self-Improvement',
        subtitle: 'On-demand recall, cumulative tool-call reflection, and transparent Git history (hot-applies immediately).',
        loading: 'Loading Mote settings…',
        loadError: 'Failed to load: ',
        saveBtn: 'Save & Apply',
        saving: 'Saving…',
        saved: 'Settings saved and applied live',
        resetBtn: 'Reset Defaults',
        resetDone: 'Restored default settings',
        refreshBtn: 'Refresh',
        resetCounterBtn: 'Reset Tool Counter',
        counterResetDone: 'Tool-call counter reset to 0',
        commitNowBtn: 'Git Commit Now',
        commitNone: 'No uncommitted changes in home',
        commitDone: 'Committed: ',
        dirtyBadge: 'Unsaved changes',

        statusCardTitle: 'Live Status',
        statHome: 'Home Directory',
        statGit: 'Git Tracking',
        statGitOn: 'Active',
        statGitOff: 'Not tracked',
        statBody: 'BODY.md Size',
        statSkills: 'Skills',
        statProblems: 'Open Problems',
        statCalls: 'Tool Calls Counted',
        statRecentCommits: 'Recent Git Commits',

        cardGeneral: 'General & Version Control',
        enabled: 'Enable Mote Plugin',
        enabledHint: 'Master switch: stops prompt injection, unregisters mote_recall, and pauses reflection & auto-commit.',
        homeDir: 'Mote Home Directory',
        homeDirHint: 'Folder for SOUL.md, BODY.md, skills/, and problems/ (~ supported). Auto-initialized if missing.',
        autoGit: 'Auto Git Commit per Turn',
        autoGitHint: 'Automatically commits self-improvement edits on turn end while excluding .env secret files.',

        cardRecall: 'Recall Policy (mote_recall)',
        recallPolicy: 'When to Recall',
        recallPolicyHint: 'Controls how the system prompt guides the model to invoke mote_recall.',
        policySessionCompaction: 'Session Start & After Compaction (Recommended)',
        policySessionCompactionDesc: 'Recall once at session start and again after conversation compaction; skip routine follow-ups.',
        policyAlways: 'Every Turn',
        policyAlwaysDesc: 'Original mote style: search memory and skills before every task.',
        policyAuto: 'Model Decides (Auto)',
        policyAutoDesc: 'Let the model decide when to search, tuned by the eagerness level below.',
        recallAutoLevel: 'Auto-Recall Eagerness',
        recallAutoLevelHint: 'Only used when "Model Decides (Auto)" is selected.',
        autoLow: 'Low (Sparingly)',
        autoLowDesc: 'High bar: only recall when past preferences are referenced or hitting recurring domain issues.',
        autoNormal: 'Normal (Balanced)',
        autoNormalDesc: 'Balanced: recall for workflows, conventions, and preferences; skip simple one-offs.',
        autoHigh: 'High (Proactive)',
        autoHighDesc: 'Proactive: check memory first whenever entering a new subject or uncertain convention.',
        recallLimit: 'Max Recall Windows',
        recallLimitHint: 'Default max snippets returned by mote_recall (1–20, default 5).',
        recallWidth: 'Max Chars per Window',
        recallWidthHint: 'Clip threshold per returned snippet (200–6000, default 1200).',

        cardReflect: 'Reflection & Self-Improvement',
        learnMode: 'Counting Mode',
        learnModeHint: 'DSH uses many fine-grained tool calls; cumulative counting prevents reflecting every single turn.',
        modeSession: 'Cumulative per Session (Recommended)',
        modeGlobal: 'Cumulative Global (Persisted across Sessions)',
        modeTurn: 'Single Turn (Original mote)',
        modeOff: 'Disabled',
        learnAfter: 'Reflection Threshold (Tool Calls)',
        learnAfterHint: 'Trigger one warm-cache reflection when tool calls reach this threshold, then reset counter (default 80; 0 = off).',
        learnCooldownTurns: 'Reflection Cooldown (Turns)',
        learnCooldownTurnsHint: 'Minimum turns between two automatic reflections (0–50, default 2).',
        readLinesLimit: 'Skill File Line Budget',
        readLinesLimitHint: 'Line limit communicated at reflection time before splitting into linked topic files (default 300).',
        outputCap: 'Single Read Char Budget',
        outputCapHint: 'Character cap communicated at reflection time (default 8000).',
        customLearnGuidance: 'Custom Reflection Guidance (Optional)',
        customLearnGuidanceHint: 'Appended to the reflection prompt (e.g. "Write concise bullets; ignore one-off errands").',
        customLearnPlaceholder: 'Leave empty to use original mote reflection rules verbatim…',

        cardPrompt: 'Context & Prompt Cache',
        bodyInPrompt: 'BODY.md Prompt Budget (Chars)',
        bodyInPromptHint: 'Leading characters of BODY.md injected into every session; overflow is searched via mote_recall (default 4000).',
        freezePrompt: 'Freeze System Prompt per Session (KV Cache)',
        freezePromptHint: 'Keep the session prompt immutable until next session or compaction for maximum prompt cache hit rate.',
        promptOrder: 'System Prompt Section Order',
        promptOrderHint: 'Sort weight for the mote:home section (default 120).',
      },
    }

    function detectLang(ctx) {
      try {
        const localeSvc = ctx?.get?.('locale') ?? ctx?.locale
        const snap = localeSvc?.getSnapshot?.()
        const raw = String(snap?.language ?? snap?.locale ?? snap?.current ?? '').toLowerCase()
        if (raw.startsWith('zh')) return 'zh'
        if (raw.startsWith('en')) return 'en'
      } catch {
        // ignore
      }
      if (typeof document !== 'undefined' && String(document.documentElement?.lang || '').toLowerCase().startsWith('zh')) {
        return 'zh'
      }
      return 'zh'
    }

    const styles = {
      root: {
        padding: '20px 24px 36px',
        maxWidth: '760px',
        color: 'var(--text-primary, inherit)',
        fontSize: '13px',
        lineHeight: 1.5,
      },
      header: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: '12px',
        marginBottom: '16px',
        flexWrap: 'wrap',
      },
      title: {
        margin: 0,
        fontSize: '18px',
        fontWeight: 600,
      },
      subtitle: {
        margin: '4px 0 0',
        fontSize: '12px',
        opacity: 0.72,
      },
      card: {
        border: '1px solid var(--border-subtle, rgba(128,128,128,0.22))',
        borderRadius: '10px',
        padding: '14px 16px',
        marginBottom: '14px',
        background: 'var(--surface-secondary, rgba(128,128,128,0.05))',
      },
      cardTitle: {
        margin: '0 0 12px',
        fontSize: '13px',
        fontWeight: 600,
        letterSpacing: '0.01em',
      },
      row: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: '16px',
        padding: '8px 0',
        borderTop: '1px solid var(--border-subtle, rgba(128,128,128,0.12))',
      },
      rowFirst: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: '16px',
        padding: '4px 0 8px',
      },
      labelWrap: {
        flex: '1 1 auto',
        minWidth: 0,
      },
      label: {
        fontWeight: 500,
        display: 'block',
      },
      hint: {
        fontSize: '12px',
        opacity: 0.68,
        marginTop: '2px',
      },
      input: {
        padding: '6px 9px',
        borderRadius: '6px',
        border: '1px solid var(--border-default, rgba(128,128,128,0.32))',
        background: 'var(--surface-primary, rgba(128,128,128,0.08))',
        color: 'inherit',
        fontSize: '13px',
        outline: 'none',
      },
      textarea: {
        width: '100%',
        boxSizing: 'border-box',
        marginTop: '8px',
        padding: '8px 10px',
        borderRadius: '6px',
        border: '1px solid var(--border-default, rgba(128,128,128,0.32))',
        background: 'var(--surface-primary, rgba(128,128,128,0.08))',
        color: 'inherit',
        fontSize: '12px',
        fontFamily: 'inherit',
        minHeight: '64px',
        resize: 'vertical',
      },
      optionGrid: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        gap: '8px',
        marginTop: '8px',
      },
      optionCard: (active) => ({
        textAlign: 'left',
        padding: '9px 11px',
        borderRadius: '8px',
        cursor: 'pointer',
        color: 'inherit',
        border: active
          ? '1.5px solid var(--accent-primary, #3b82f6)'
          : '1px solid var(--border-subtle, rgba(128,128,128,0.24))',
        background: active
          ? 'var(--accent-subtle, rgba(59,130,246,0.12))'
          : 'var(--surface-primary, rgba(128,128,128,0.04))',
      }),
      btnPrimary: (disabled) => ({
        padding: '7px 14px',
        borderRadius: '7px',
        border: 'none',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.55 : 1,
        fontWeight: 500,
        fontSize: '13px',
        background: 'var(--accent-primary, #2563eb)',
        color: '#ffffff',
      }),
      btnGhost: {
        padding: '6px 11px',
        borderRadius: '7px',
        border: '1px solid var(--border-default, rgba(128,128,128,0.3))',
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
        fontSize: '12px',
      },
      statGrid: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
        gap: '8px',
      },
      statBox: {
        padding: '8px 10px',
        borderRadius: '7px',
        background: 'var(--surface-primary, rgba(128,128,128,0.06))',
        border: '1px solid var(--border-subtle, rgba(128,128,128,0.15))',
      },
      notice: (isError) => ({
        marginBottom: '12px',
        padding: '8px 12px',
        borderRadius: '7px',
        fontSize: '12px',
        border: isError ? '1px solid rgba(239,68,68,0.45)' : '1px solid rgba(34,197,94,0.45)',
        background: isError ? 'rgba(239,68,68,0.1)' : 'rgba(34,197,94,0.1)',
      }),
    }

    function MoteNavIcon(props) {
      const size = (props && props.size) || 16
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('path', { d: 'M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z' }),
        h('path', { d: 'M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z' }),
        h('path', { d: 'M12 5v13' }),
      )
    }

    function makeSettingsComponent(ctx) {
      return function MoteSettingsSection() {
        const [lang, setLang] = React.useState(() => detectLang(ctx))
        const [draft, setDraft] = React.useState(null)
        const [savedJson, setSavedJson] = React.useState('')
        const [status, setStatus] = React.useState(null)
        const [loading, setLoading] = React.useState(true)
        const [saving, setSaving] = React.useState(false)
        const [notice, setNotice] = React.useState(null)

        const dict = DICTS[lang] || DICTS.zh
        const t = (key) => dict[key] ?? DICTS.en[key] ?? key

        React.useEffect(() => {
          const localeSvc = ctx?.get?.('locale') ?? ctx?.locale
          if (typeof localeSvc?.subscribe !== 'function') return undefined
          return localeSvc.subscribe(() => setLang(detectLang(ctx)))
        }, [])

        const fetchAll = React.useCallback(async () => {
          setLoading(true)
          try {
            const [cfgRes, stRes] = await Promise.all([
              fetch(CONFIG_URL, { credentials: 'same-origin' }),
              fetch(STATUS_URL, { credentials: 'same-origin' }),
            ])
            const cfgData = await cfgRes.json().catch(() => ({}))
            if (!cfgRes.ok) throw new Error(cfgData.error || `HTTP ${cfgRes.status}`)
            const stData = stRes.ok ? await stRes.json().catch(() => null) : null
            setDraft(cfgData.config)
            setSavedJson(JSON.stringify(cfgData.config))
            setStatus(stData)
            setNotice(null)
          } catch (err) {
            setNotice({ isError: true, text: `${t('loadError')}${err instanceof Error ? err.message : String(err)}` })
          } finally {
            setLoading(false)
          }
        }, [lang])

        React.useEffect(() => {
          void fetchAll()
        }, [fetchAll])

        const patchField = (key, value) => {
          setDraft((prev) => (prev ? { ...prev, [key]: value } : prev))
        }

        const handleSave = async () => {
          if (!draft) return
          setSaving(true)
          setNotice(null)
          try {
            const res = await fetch(CONFIG_URL, {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(draft),
            })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
            setDraft(data.config)
            setSavedJson(JSON.stringify(data.config))
            setNotice({ isError: false, text: t('saved') })
            const stRes = await fetch(STATUS_URL, { credentials: 'same-origin' })
            if (stRes.ok) setStatus(await stRes.json().catch(() => null))
          } catch (err) {
            setNotice({ isError: true, text: err instanceof Error ? err.message : String(err) })
          } finally {
            setSaving(false)
          }
        }

        const handleReset = async () => {
          setSaving(true)
          setNotice(null)
          try {
            const res = await fetch(CONFIG_URL, {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ reset: true }),
            })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
            setDraft(data.config)
            setSavedJson(JSON.stringify(data.config))
            setNotice({ isError: false, text: t('resetDone') })
            const stRes = await fetch(STATUS_URL, { credentials: 'same-origin' })
            if (stRes.ok) setStatus(await stRes.json().catch(() => null))
          } catch (err) {
            setNotice({ isError: true, text: err instanceof Error ? err.message : String(err) })
          } finally {
            setSaving(false)
          }
        }

        const handleResetCounter = async () => {
          try {
            const res = await fetch(RESET_COUNTER_URL, {
              method: 'POST',
              credentials: 'same-origin',
            })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
            if (data.status) setStatus(data.status)
            setNotice({ isError: false, text: t('counterResetDone') })
          } catch (err) {
            setNotice({ isError: true, text: err instanceof Error ? err.message : String(err) })
          }
        }

        const handleCommitNow = async () => {
          try {
            const res = await fetch(COMMIT_URL, {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ message: 'manual commit from settings' }),
            })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
            if (data.status) setStatus(data.status)
            const changed = Array.isArray(data.changed) ? data.changed : []
            setNotice({
              isError: false,
              text: changed.length > 0 ? `${t('commitDone')}${changed.join(', ')}` : t('commitNone'),
            })
          } catch (err) {
            setNotice({ isError: true, text: err instanceof Error ? err.message : String(err) })
          }
        }

        if (loading && !draft) {
          return h('div', { style: styles.root }, h('div', { style: { opacity: 0.7 } }, t('loading')))
        }

        if (!draft) {
          return h(
            'div',
            { style: styles.root },
            notice ? h('div', { style: styles.notice(true) }, notice.text) : null,
            h('button', { type: 'button', style: styles.btnGhost, onClick: fetchAll }, t('refreshBtn')),
          )
        }

        const isDirty = JSON.stringify(draft) !== savedJson
        const activeCallsDisplay = status
          ? (draft.learnMode === 'global'
            ? `${status.globalToolCalls ?? 0} / ${draft.learnAfter}`
            : `${status.maxSessionToolCalls ?? 0} / ${draft.learnAfter}`)
          : '—'

        const toggleControl = (checked, onChange) =>
          h('input', {
            type: 'checkbox',
            checked: Boolean(checked),
            onChange: (e) => onChange(Boolean(e.target.checked)),
            style: { width: '16px', height: '16px', cursor: 'pointer', marginTop: '2px' },
          })

        const numberControl = (value, min, max, onChange) =>
          h('input', {
            type: 'number',
            value: value ?? 0,
            min,
            max,
            onChange: (e) => {
              const n = Number(e.target.value)
              if (Number.isFinite(n)) onChange(n)
            },
            style: { ...styles.input, width: '96px', textAlign: 'right' },
          })

        const renderRow = (first, labelText, hintText, control) =>
          h(
            'div',
            { style: first ? styles.rowFirst : styles.row },
            h(
              'div',
              { style: styles.labelWrap },
              h('span', { style: styles.label }, labelText),
              hintText ? h('div', { style: styles.hint }, hintText) : null,
            ),
            control,
          )

        return h(
          'div',
          { style: styles.root },
          // Header + Save Actions
          h(
            'div',
            { style: styles.header },
            h(
              'div',
              null,
              h('h2', { style: styles.title }, t('title')),
              h('p', { style: styles.subtitle }, t('subtitle')),
            ),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
              isDirty
                ? h('span', { style: { fontSize: '12px', color: 'var(--accent-primary, #3b82f6)' } }, t('dirtyBadge'))
                : null,
              h('button', { type: 'button', style: styles.btnGhost, onClick: handleReset, disabled: saving }, t('resetBtn')),
              h(
                'button',
                { type: 'button', style: styles.btnPrimary(saving || !isDirty), onClick: handleSave, disabled: saving || !isDirty },
                saving ? t('saving') : t('saveBtn'),
              ),
            ),
          ),

          notice ? h('div', { style: styles.notice(notice.isError) }, notice.text) : null,

          // 1. Live Status Card
          status
            ? h(
                'div',
                { style: styles.card },
                h(
                  'div',
                  { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' } },
                  h('h3', { style: { ...styles.cardTitle, margin: 0 } }, t('statusCardTitle')),
                  h(
                    'div',
                    { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                    h('button', { type: 'button', style: styles.btnGhost, onClick: fetchAll }, t('refreshBtn')),
                    h('button', { type: 'button', style: styles.btnGhost, onClick: handleResetCounter }, t('resetCounterBtn')),
                    h('button', { type: 'button', style: styles.btnGhost, onClick: handleCommitNow }, t('commitNowBtn')),
                  ),
                ),
                h(
                  'div',
                  { style: styles.statGrid },
                  h('div', { style: styles.statBox },
                    h('div', { style: styles.hint }, t('statGit')),
                    h('div', { style: { fontWeight: 600, marginTop: '2px' } }, status.tracked ? t('statGitOn') : t('statGitOff')),
                  ),
                  h('div', { style: styles.statBox },
                    h('div', { style: styles.hint }, t('statBody')),
                    h('div', { style: { fontWeight: 600, marginTop: '2px' } }, `${status.bodyChars} / ${draft.bodyInPrompt}`),
                  ),
                  h('div', { style: styles.statBox },
                    h('div', { style: styles.hint }, t('statSkills')),
                    h('div', { style: { fontWeight: 600, marginTop: '2px' } }, String(status.skillsCount ?? 0)),
                  ),
                  h('div', { style: styles.statBox },
                    h('div', { style: styles.hint }, t('statProblems')),
                    h('div', { style: { fontWeight: 600, marginTop: '2px' } }, String(status.problemsCount ?? 0)),
                  ),
                  h('div', { style: styles.statBox },
                    h('div', { style: styles.hint }, t('statCalls')),
                    h('div', { style: { fontWeight: 600, marginTop: '2px' } }, activeCallsDisplay),
                  ),
                ),
                h('div', { style: { ...styles.hint, marginTop: '8px', wordBreak: 'break-all' } }, `${t('statHome')}: ${status.homeDir}`),
                Array.isArray(status.recentCommits) && status.recentCommits.length > 0
                  ? h(
                      'div',
                      { style: { marginTop: '8px', fontSize: '11.5px', opacity: 0.78 } },
                      h('div', { style: { fontWeight: 500, marginBottom: '2px' } }, t('statRecentCommits')),
                      ...status.recentCommits.slice(0, 4).map((line, i) =>
                        h('div', { key: i, style: { fontFamily: 'monospace' } }, line),
                      ),
                    )
                  : null,
              )
            : null,

          // 2. General & Version Control
          h(
            'div',
            { style: styles.card },
            h('h3', { style: styles.cardTitle }, t('cardGeneral')),
            renderRow(true, t('enabled'), t('enabledHint'), toggleControl(draft.enabled, (v) => patchField('enabled', v))),
            renderRow(
              false,
              t('homeDir'),
              t('homeDirHint'),
              h('input', {
                type: 'text',
                value: draft.homeDir || '',
                onChange: (e) => patchField('homeDir', e.target.value),
                placeholder: '~/.mote-dsh',
                style: { ...styles.input, width: '240px' },
              }),
            ),
            renderRow(false, t('autoGit'), t('autoGitHint'), toggleControl(draft.autoGit, (v) => patchField('autoGit', v))),
          ),

          // 3. Recall Policy Card
          h(
            'div',
            { style: styles.card },
            h('h3', { style: styles.cardTitle }, t('cardRecall')),
            h('div', { style: styles.label }, t('recallPolicy')),
            h('div', { style: styles.hint }, t('recallPolicyHint')),
            h(
              'div',
              { style: styles.optionGrid },
              [
                { value: 'session_and_compaction', title: t('policySessionCompaction'), desc: t('policySessionCompactionDesc') },
                { value: 'always', title: t('policyAlways'), desc: t('policyAlwaysDesc') },
                { value: 'auto', title: t('policyAuto'), desc: t('policyAutoDesc') },
              ].map((opt) =>
                h(
                  'button',
                  {
                    key: opt.value,
                    type: 'button',
                    onClick: () => patchField('recallPolicy', opt.value),
                    style: styles.optionCard(draft.recallPolicy === opt.value),
                  },
                  h('div', { style: { fontWeight: 600, fontSize: '12.5px' } }, opt.title),
                  h('div', { style: { fontSize: '11.5px', opacity: 0.72, marginTop: '3px' } }, opt.desc),
                ),
              ),
            ),

            draft.recallPolicy === 'auto'
              ? h(
                  'div',
                  { style: { marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--border-subtle, rgba(128,128,128,0.14))' } },
                  h('div', { style: styles.label }, t('recallAutoLevel')),
                  h('div', { style: styles.hint }, t('recallAutoLevelHint')),
                  h(
                    'div',
                    { style: styles.optionGrid },
                    [
                      { value: 'low', title: t('autoLow'), desc: t('autoLowDesc') },
                      { value: 'normal', title: t('autoNormal'), desc: t('autoNormalDesc') },
                      { value: 'high', title: t('autoHigh'), desc: t('autoHighDesc') },
                    ].map((opt) =>
                      h(
                        'button',
                        {
                          key: opt.value,
                          type: 'button',
                          onClick: () => patchField('recallAutoLevel', opt.value),
                          style: styles.optionCard(draft.recallAutoLevel === opt.value),
                        },
                        h('div', { style: { fontWeight: 600, fontSize: '12.5px' } }, opt.title),
                        h('div', { style: { fontSize: '11.5px', opacity: 0.72, marginTop: '3px' } }, opt.desc),
                      ),
                    ),
                  ),
                )
              : null,

            h('div', { style: { marginTop: '10px' } },
              renderRow(false, t('recallLimit'), t('recallLimitHint'), numberControl(draft.recallLimit, 1, 20, (v) => patchField('recallLimit', v))),
              renderRow(false, t('recallWidth'), t('recallWidthHint'), numberControl(draft.recallWidth, 200, 6000, (v) => patchField('recallWidth', v))),
            ),
          ),

          // 4. Reflection & Self-Improvement Card
          h(
            'div',
            { style: styles.card },
            h('h3', { style: styles.cardTitle }, t('cardReflect')),
            renderRow(
              true,
              t('learnMode'),
              t('learnModeHint'),
              h(
                'select',
                {
                  value: draft.learnMode,
                  onChange: (e) => patchField('learnMode', e.target.value),
                  style: { ...styles.input, minWidth: '210px' },
                },
                h('option', { value: 'session' }, t('modeSession')),
                h('option', { value: 'global' }, t('modeGlobal')),
                h('option', { value: 'turn' }, t('modeTurn')),
                h('option', { value: 'off' }, t('modeOff')),
              ),
            ),
            renderRow(false, t('learnAfter'), t('learnAfterHint'), numberControl(draft.learnAfter, 0, 500, (v) => patchField('learnAfter', v))),
            renderRow(false, t('learnCooldownTurns'), t('learnCooldownTurnsHint'), numberControl(draft.learnCooldownTurns, 0, 50, (v) => patchField('learnCooldownTurns', v))),
            renderRow(false, t('readLinesLimit'), t('readLinesLimitHint'), numberControl(draft.readLinesLimit, 50, 2000, (v) => patchField('readLinesLimit', v))),
            renderRow(false, t('outputCap'), t('outputCapHint'), numberControl(draft.outputCap, 500, 32000, (v) => patchField('outputCap', v))),
            h(
              'div',
              { style: { paddingTop: '10px', borderTop: '1px solid var(--border-subtle, rgba(128,128,128,0.12))' } },
              h('div', { style: styles.label }, t('customLearnGuidance')),
              h('div', { style: styles.hint }, t('customLearnGuidanceHint')),
              h('textarea', {
                value: draft.customLearnGuidance || '',
                onChange: (e) => patchField('customLearnGuidance', e.target.value),
                placeholder: t('customLearnPlaceholder'),
                style: styles.textarea,
              }),
            ),
          ),

          // 5. Context & Prompt Cache Card
          h(
            'div',
            { style: styles.card },
            h('h3', { style: styles.cardTitle }, t('cardPrompt')),
            renderRow(true, t('bodyInPrompt'), t('bodyInPromptHint'), numberControl(draft.bodyInPrompt, 200, 32000, (v) => patchField('bodyInPrompt', v))),
            renderRow(false, t('freezePrompt'), t('freezePromptHint'), toggleControl(draft.freezePromptPerSession, (v) => patchField('freezePromptPerSession', v))),
            renderRow(false, t('promptOrder'), t('promptOrderHint'), numberControl(draft.promptOrder, -1000, 1000, (v) => patchField('promptOrder', v))),
          ),
        )
      }
    }

    const name = 'dsh-plugin-mote-client'
    const inject = ['slots']

    function apply(ctx) {
      if (!ctx?.slots) return
      const MoteSettingsSection = makeSettingsComponent(ctx)
      const getLabel = () => {
        const lang = detectLang(ctx)
        return (DICTS[lang] || DICTS.zh).sectionLabel
      }

      const disposeSection = ctx.slots.inject('settings.section', () =>
        ctx.slots.register(
          {
            name: 'settings.section',
            id: 'mote',
            order: 65,
            label: getLabel,
          },
          MoteSettingsSection,
        ),
      )

      const disposeIcon = ctx.slots.inject('settings.section.icon', () =>
        ctx.slots.register(
          {
            name: 'settings.section.icon',
            id: 'mote',
          },
          MoteNavIcon,
        ),
      )

      return () => {
        disposeSection?.()
        disposeIcon?.()
      }
    }

    Object.defineProperties(apply, {
      name: { value: name, enumerable: true },
      inject: { value: inject, enumerable: true },
    })

    exports.name = name
    exports.inject = inject
    exports.apply = apply
    exports.default = apply

    return module.exports
  },
})
