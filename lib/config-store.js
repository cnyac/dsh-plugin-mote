import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { DEFAULT_CONFIG, expandHomePath, normalizeConfigPatch } from './defaults.js'

export const MOTE_CONFIG_FILENAME = 'mote.json'

export function defaultConfigFilePath() {
  const dshHome = process.env.DSH_HOME || process.env.DSH_STATE_DIR || join(homedir(), '.dsh')
  return join(dshHome, MOTE_CONFIG_FILENAME)
}

/**
 * Layered hot-editable configuration store:
 *   composition defaults (cordis.patch.yml) < user persisted JSON (<dshHome>/mote.json)
 *
 * Mirrors DSH out-of-tree plugin best practice so the Settings UI can read/write
 * preferences live without modifying profile YAML or restarting the host.
 */
export class MoteConfigStore {
  constructor({ path = defaultConfigFilePath(), base = {} } = {}) {
    this.path = path
    this.base = normalizeConfigPatch(base, {
      ...DEFAULT_CONFIG,
      homeDir: (process.env.MOTE_HOME && process.env.MOTE_HOME.trim()) || DEFAULT_CONFIG.homeDir,
    })
    this.config = this._withResolvedHome(this.base)
    this.watchers = new Set()
    this.load()
  }

  _withResolvedHome(normalized) {
    return {
      ...normalized,
      homePath: expandHomePath(normalized.homeDir),
    }
  }

  load() {
    if (!this.path || !existsSync(this.path)) return this.config
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf8'))
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return this.config
      const merged = normalizeConfigPatch(raw, this.base)
      this.config = this._withResolvedHome(merged)
    } catch {
      // Keep last valid config if the file is unreadable or corrupt
    }
    return this.config
  }

  get() {
    return this.config
  }

  update(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new Error('config patch must be a JSON object')
    }
    if (patch.homeDir !== undefined && (typeof patch.homeDir !== 'string' || patch.homeDir.trim().length === 0)) {
      throw new Error('homeDir must be a non-empty path string')
    }
    const nextNormalized = normalizeConfigPatch(patch, this.config)
    this.config = this._withResolvedHome(nextNormalized)
    this.persist()
    for (const fn of this.watchers) {
      try {
        fn(this.config)
      } catch {
        // best-effort watcher notification
      }
    }
    return this.config
  }

  reset() {
    this.config = this._withResolvedHome(this.base)
    this.persist()
    for (const fn of this.watchers) {
      try {
        fn(this.config)
      } catch {
        // best-effort
      }
    }
    return this.config
  }

  watch(callback) {
    this.watchers.add(callback)
    return () => this.watchers.delete(callback)
  }

  persist() {
    if (!this.path) return
    const { homePath: _ignored, ...serializable } = this.config
    mkdirSync(dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, `${JSON.stringify(serializable, null, 2)}\n`, 'utf8')
    renameSync(tmp, this.path)
  }
}
