import { apply } from './plugin.js'

export const name = 'dsh-plugin-mote'
export const inject = ['systemPrompt', 'tools']

// DSH's loader unwraps a package's default export before starting the Cordis plugin.
// Attaching `name` and `inject` directly onto `apply` guarantees injected services
// survive loader unwrapping.
Object.defineProperties(apply, {
  name: { value: name, enumerable: true },
  inject: { value: inject, enumerable: true },
})

export { apply }
export default apply

export {
  DEFAULT_CONFIG,
  RECALL_POLICIES,
  RECALL_AUTO_LEVELS,
  LEARN_MODES,
  resolveConfig,
  normalizeConfigPatch,
  buildRecallGuidance,
  buildLearnPrompt,
  expandHomePath,
} from './defaults.js'
export { MoteConfigStore, defaultConfigFilePath, MOTE_CONFIG_FILENAME } from './config-store.js'
export {
  ensureHome,
  commitHome,
  trackGit,
  isGitTracked,
  renderSystemPrompt,
  readMemorySnippet,
  countSkills,
  countProblems,
  getHomeStatus,
  readGlobalToolCounter,
  writeGlobalToolCounter,
  HARNESS_DOC_PATH,
  PROMPT_TEMPLATE_PATH,
} from './home.js'
export { recall, extractTerms, buildWindows } from './recall.js'
export {
  createMoteSteerMessage,
  createMoteContextMessage,
  MOTE_CONFIG_ROUTE,
  MOTE_STATUS_ROUTE,
  MOTE_RESET_COUNTER_ROUTE,
  MOTE_COMMIT_ROUTE,
} from './plugin.js'
