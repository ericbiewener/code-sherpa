#!/usr/bin/env node
// Exercise real git operations against a local, fork-style PR ref.
import { execFileSync } from 'node:child_process'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const origin = process.env.SHERPA_FIXTURE_ORIGIN
const args = process.argv.slice(2)
if (args[0] === 'pr' && args[1] === 'view') {
  console.log(
    JSON.stringify({
      title: 'Consolidate config',
      body: 'Move defaults together.',
      baseRefName: 'main',
      headRefName: 'feature',
      baseRefOid: git('-C', origin, 'rev-parse', 'main'),
      headRefOid: git('-C', origin, 'rev-parse', 'feature'),
    }),
  )
} else if (args[0] === 'repo' && args[1] === 'clone') {
  git('clone', ...args.slice(args.indexOf('--') + 1), origin, args[3])
  if (process.env.SHERPA_FIXTURE_REMOTE)
    git('-C', args[3], 'remote', 'set-url', 'origin', process.env.SHERPA_FIXTURE_REMOTE)
} else process.exit(2)
