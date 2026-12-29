#!/usr/bin/env node
import { expandHomePath } from '../lib/defaults.js'
import { commitHome, ensureHome, getHomeStatus, runGit, trackGit } from '../lib/home.js'
import { recall } from '../lib/recall.js'

function parseArgs(argv) {
  const args = [...argv]
  let homeOverride = null
  const positional = []

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--home' && i + 1 < args.length) {
      homeOverride = args[i + 1]
      i += 1
    } else {
      positional.push(args[i])
    }
  }
  return {
    homeDir: expandHomePath(homeOverride ?? process.env.MOTE_HOME),
    command: positional[0] ?? 'help',
    rest: positional.slice(1),
  }
}

function printHelp() {
  console.log(`dsh-mote — manage your Mote home for DeepSeek Harness

Usage:
  dsh-mote init [--home <dir>]              Initialize home folder (SOUL.md, BODY.md, skills/, git)
  dsh-mote recall <words...> [--home <dir>] Search BODY.md, skills/, and problems/
  dsh-mote status [--home <dir>]            Show home stats, BODY.md budget, skills & git status
  dsh-mote git [--home <dir>]               Put home under git tracking
  dsh-mote commit [msg] [--home <dir>]      Commit pending changes in home
  dsh-mote log [n] [--home <dir>]           Show recent git commits in home
  dsh-mote diff [--home <dir>]              Show git diff in home

Environment:
  MOTE_HOME   Override home path (default: ~/.mote-dsh)`)
}

const { homeDir, command, rest } = parseArgs(process.argv.slice(2))

switch (command) {
  case 'init': {
    const res = ensureHome(homeDir, { autoGit: true })
    console.log(`Initialized mote home at ${res.homeDir} (git=${res.tracked ? 'on' : 'off'})`)
    break
  }
  case 'recall': {
    const query = rest.join(' ').trim()
    if (!query) {
      console.error('Usage: dsh-mote recall <words...>')
      process.exit(1)
    }
    console.log(recall(homeDir, query))
    break
  }
  case 'status': {
    const st = getHomeStatus(homeDir)
    console.log(`Home:       ${st.homeDir} (${st.exists ? 'ready' : 'not initialized'})`)
    console.log(`Git:        ${st.tracked ? 'tracked' : 'untracked'}`)
    console.log(`SOUL.md:    ${st.soulChars} chars`)
    console.log(`BODY.md:    ${st.bodyChars} chars (prompt budget: ${st.bodyInPrompt}, overflow: ${st.bodyTruncatedChars})`)
    console.log(`Skills:     ${st.skillsCount}`)
    console.log(`Problems:   ${st.problemsCount}`)
    console.log(`Tool calls: ${st.globalToolCalls} (global persisted)`)
    if (st.recentCommits.length > 0) {
      console.log('Recent commits:')
      for (const line of st.recentCommits) console.log(`  ${line}`)
    }
    break
  }
  case 'git': {
    ensureHome(homeDir, { autoGit: false })
    const created = trackGit(homeDir)
    console.log(created ? `Git tracking enabled in ${homeDir}` : `Already under git: ${homeDir}`)
    break
  }
  case 'commit': {
    const msg = rest.join(' ').trim() || 'manual commit'
    const changed = commitHome(homeDir, msg)
    if (changed.length === 0) {
      console.log('Nothing to commit.')
    } else {
      console.log(`Committed ${changed.length} file(s): ${changed.join(', ')}`)
    }
    break
  }
  case 'log': {
    const count = Number(rest[0]) > 0 ? String(Math.floor(Number(rest[0]))) : '10'
    const res = runGit(homeDir, ['log', '-n', count, '--stat'])
    if (!res.ok) {
      console.error(res.stderr || 'Failed to read git log.')
      process.exit(1)
    }
    console.log(res.stdout.trim() || '(no commits)')
    break
  }
  case 'diff': {
    const res = runGit(homeDir, ['diff', ...rest])
    if (!res.ok) {
      console.error(res.stderr || 'Failed to read git diff.')
      process.exit(1)
    }
    console.log(res.stdout || '(no unstaged changes)')
    break
  }
  default:
    printHelp()
    break
}
