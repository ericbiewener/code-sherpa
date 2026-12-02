import { createHash } from 'node:crypto'
import { lstat, mkdir, readdir, realpath, rmdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import type { WalkthroughSettings } from '../shared/types'
import { command } from './git'

export interface CheckoutRequest {
  repositoryUrl: string
  headRepositoryUrl?: string
  branch: string
  head: string
  number: string
}

interface Worktree {
  path: string
  head?: string
  branch?: string
  bare?: boolean
  prunable?: boolean
}

const locations = new Map<string, string>()

export function repositoryIdentity(remote: string): string | undefined {
  try {
    const scp = /^(?:[^@/]+@)?([^/:]+):([^/].*)$/.exec(remote)
    const url = new URL(scp ? `ssh://${scp[1]}/${scp[2]}` : remote)
    if (!['https:', 'http:', 'ssh:', 'git:'].includes(url.protocol)) return
    const path = url.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '')
    if (path.split('/').length !== 2) return
    return `${url.hostname}/${path}`.toLowerCase()
  } catch {
    return undefined
  }
}

export function checkoutDirectory(input: string, env: NodeJS.ProcessEnv): string {
  const home = env.HOME || homedir()
  const path = input === '~' ? home : input.startsWith('~/') ? join(home, input.slice(2)) : input
  if (!isAbsolute(path)) throw new Error('Use an absolute checkout directory path or ~/path')
  return path
}

export function worktreeName(request: CheckoutRequest, template = '{repo}.{branch}') {
  const [, owner, repo] = new URL(request.repositoryUrl).pathname.split('/')
  const values: Record<string, string> = { owner, repo, branch: request.branch, pr: request.number }
  const name = template
    .replace(/\{(repo|branch|owner|pr)\}/g, (_, token: string) =>
      values[token].replace(/[^\p{L}\p{N}._-]+/gu, '-'),
    )
    .replace(/[. ]+$/g, '')
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Directory names must exclude control characters.
  if (!name || name === '.' || name === '..' || /[{}\\/:*?"<>|\x00-\x1f]/.test(name))
    throw new Error('The worktree naming template must produce a single directory name')
  // Keep room for collision suffixes, including on filesystems with byte limits.
  if (Buffer.byteLength(name) > 180)
    return `${Array.from(name).slice(0, 40).join('')}-${createHash('sha256').update(name).digest('hex').slice(0, 12)}`
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ? `_${name}` : name
}

export function parseWorktrees(output: string): Worktree[] {
  const result: Worktree[] = []
  for (const record of output.split('\0\0')) {
    const tree: Worktree = { path: '' }
    for (const field of record.split('\0')) {
      if (field.startsWith('worktree ')) tree.path = field.slice(9)
      else if (field.startsWith('HEAD ')) tree.head = field.slice(5)
      else if (field.startsWith('branch ')) tree.branch = field.slice(7)
      else if (field === 'bare') tree.bare = true
      else if (field === 'prunable' || field.startsWith('prunable ')) tree.prunable = true
    }
    if (tree.path) result.push(tree)
  }
  return result
}

export async function checkoutMatches(path: string, head: string, env: NodeJS.ProcessEnv) {
  try {
    const run = command(path, env, 10000)
    if ((await run('git', ['rev-parse', 'HEAD'])).trim() !== head) return false
    return !(await run('git', [
      'status',
      '--porcelain=v1',
      '-z',
      '--untracked-files=normal',
      '--ignore-submodules=none',
    ]))
  } catch {
    return false
  }
}

async function isRepository(path: string) {
  if (await lstat(join(path, '.git')).catch(() => undefined)) return true
  // Also recognize a bare repository as a source for new worktrees.
  return (
    !!(await stat(join(path, 'HEAD')).catch(() => undefined))?.isFile() &&
    !!(await stat(join(path, 'objects')).catch(() => undefined))?.isDirectory()
  )
}

async function* candidates(root: string, depth: number, preferred: string[]) {
  for (const path of preferred) yield path
  const seen = new Set<string>()
  const queue = [{ path: root, level: 0 }]
  for (let i = 0; i < queue.length; i++) {
    const { path, level } = queue[i]
    const canonical = await realpath(path).catch(() => undefined)
    if (!canonical || seen.has(canonical)) continue
    seen.add(canonical)
    if (await isRepository(path)) {
      yield path
      continue
    }
    if (level >= depth) continue
    const entries = await readdir(path, { withFileTypes: true }).catch(() => [])
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (
        entry.name.startsWith('.') ||
        ['node_modules', 'vendor', 'dist', 'build'].includes(entry.name)
      )
        continue
      if (entry.isDirectory() || entry.isSymbolicLink())
        queue.push({ path: join(path, entry.name), level: level + 1 })
    }
  }
}

export async function discoverCheckout(
  root: string,
  request: CheckoutRequest,
  settings: WalkthroughSettings,
  env: NodeJS.ProcessEnv,
  walkthroughsDirectory: string,
): Promise<{ repository?: string; checkout?: string }> {
  const identity = repositoryIdentity(request.repositoryUrl)
  const identities = new Set(
    [identity, repositoryIdentity(request.headRepositoryUrl ?? '')].filter(Boolean),
  )
  const key = `${root}\0${identity}`
  const repo = new URL(request.repositoryUrl).pathname.split('/').at(-1) as string
  const preferred = [
    locations.get(key),
    join(root, repo),
    join(root, worktreeName(request, settings.worktreeNameTemplate)),
  ].filter((path): path is string => !!path)
  const seen = new Set<string>()
  const inspected = new Set<string>()
  let repository: string | undefined
  let fallback: { repository: string; checkout: string; onBranch: boolean } | undefined
  for await (const candidate of candidates(root, settings.searchDepth ?? 1, preferred)) {
    if (inspected.has(candidate)) continue
    inspected.add(candidate)
    if (!(await isRepository(candidate))) continue
    const run = command(candidate, env, 10000)
    let trees: Worktree[]
    try {
      const common = await realpath(
        (await run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'])).trim(),
      )
      if (seen.has(common)) continue
      seen.add(common)
      const remotes = await run('git', ['config', '--get-regexp', '^remote[.].*[.]url$'])
      if (
        !remotes
          .trim()
          .split('\n')
          .some((line) => identities.has(repositoryIdentity(line.slice(line.indexOf(' ') + 1))))
      )
        continue
      trees = parseWorktrees(await run('git', ['worktree', 'list', '--porcelain', '-z']))
    } catch {
      continue
    }
    repository ??= candidate
    trees.sort(
      (a, b) =>
        Number(b.branch === `refs/heads/${request.branch}`) -
        Number(a.branch === `refs/heads/${request.branch}`),
    )
    for (const tree of trees) {
      // A previous walkthrough's private head or base is never the user's checkout.
      if (tree.bare || tree.prunable || dirname(dirname(tree.path)) === walkthroughsDirectory)
        continue
      const path = await realpath(tree.path).catch(() => undefined)
      if (!path) continue
      if (tree.head === request.head && (await checkoutMatches(path, request.head, env))) {
        locations.set(key, candidate)
        return { repository: candidate, checkout: path }
      }
      const onBranch = tree.branch === `refs/heads/${request.branch}`
      if (!fallback || (onBranch && !fallback.onBranch))
        fallback = { repository: candidate, checkout: path, onBranch }
    }
  }
  if (fallback) {
    locations.set(key, fallback.repository)
    return { repository: fallback.repository, checkout: fallback.checkout }
  }
  if (repository) locations.set(key, repository)
  else locations.delete(key)
  return { repository }
}

export async function addReviewWorktree(
  repository: string,
  directory: string,
  name: string,
  head: string,
  env: NodeJS.ProcessEnv,
) {
  const run = command(repository, env)
  const registered = new Set(
    parseWorktrees(await run('git', ['worktree', 'list', '--porcelain', '-z'])).map(
      (tree) => tree.path,
    ),
  )
  for (let suffix = 1; suffix <= 1000; suffix++) {
    const path = join(directory, name + (suffix === 1 ? '' : `-${suffix}`))
    if (registered.has(path)) continue
    try {
      await mkdir(path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
      throw error
    }
    try {
      await run('git', ['worktree', 'add', '--detach', path, head])
      return path
    } catch (error) {
      await removeReviewWorktree(repository, path, env)
      // Only remove an empty reservation, never an occupied user path.
      await rmdir(path).catch(() => {})
      throw error
    }
  }
  throw new Error('Could not find an unused worktree directory name')
}

export async function removeReviewWorktree(
  repository: string,
  path: string,
  env: NodeJS.ProcessEnv,
) {
  const run = command(repository, env)
  const trees = parseWorktrees(await run('git', ['worktree', 'list', '--porcelain', '-z']))
  if (trees.some((tree) => tree.path === path)) await run('git', ['worktree', 'remove', path])
}
