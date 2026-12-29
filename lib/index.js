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

export { DEFAULT_CONFIG, resolveConfig, buildLearnPrompt, expandHomePath } from './defaults.js'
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
  HARNESS_DOC_PATH,
  PROMPT_TEMPLATE_PATH,
} from './home.js'
export { recall, extractTerms, buildWindows } from './recall.js'
export { createMoteSteerMessage } from './plugin.js'
