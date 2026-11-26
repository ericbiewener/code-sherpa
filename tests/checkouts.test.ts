import { execFileSync } from 'node:child_process'
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  type CheckoutRequest,
  checkoutDirectory,
  discoverCheckout,
  parseWorktrees,
  repositoryIdentity,
  worktreeName,
} from '../src/main/checkouts'
import { SessionStore } from '../src/main/store'
import {
  discardReview,
  editorLink,
  parsePullRequestUrl,
  prepareReview,
  readReference,
  validateReviewCheckout,
} from '../src/main/walkthrough'
import { codeRefSchema } from '../src/shared/walkthrough'

let root: string
let directory: string
let origin: string
let env: NodeJS.ProcessEnv
let request: CheckoutRequest
const url = 'https://github.com/acme/widget'
const pr = parsePullRequestUrl(`${url}/pull/42`)

function git(cwd: string, ...args: string[]) {
  return execFileSync(
    'git',
    ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@localhost', ...args],
    { cwd, env, encoding: 'utf8', stdio: 'pipe' },
  ).trim()
}

async function clone(path: string, remote = url) {
  await mkdir(path, { recursive: true })
  git(path, 'clone', origin, '.')
  git(path, 'remote', 'set-url', 'origin', remote)
  return realpath(path)
}

const reviewRoot = (name = 'review') => join(root, 'data', 'walkthroughs', name)

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'sherpa-checkouts-')))
  directory = join(root, 'checkouts')
  origin = join(root, 'source')
  await mkdir(directory)
  await mkdir(origin)
  const bin = join(root, 'bin')
  await mkdir(bin)
  const fixture = resolve('tests/fixtures/gh.mjs')
  await chmod(fixture, 0o755)
  await symlink(fixture, join(bin, 'gh'))
  env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    SHERPA_FIXTURE_ORIGIN: origin,
    SHERPA_FIXTURE_REMOTE: url,
    GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_COUNT: '3',
    GIT_CONFIG_KEY_0: `url.${origin}.insteadOf`,
    GIT_CONFIG_VALUE_0: url,
    GIT_CONFIG_KEY_1: 'core.hooksPath',
    GIT_CONFIG_VALUE_1: '/dev/null',
    GIT_CONFIG_KEY_2: 'commit.gpgsign',
    GIT_CONFIG_VALUE_2: 'false',
  }
  git(origin, 'init', '-b', 'main')
  await writeFile(join(origin, 'example.ts'), 'const value = 0\n')
  git(origin, 'add', '.')
  git(origin, 'commit', '-m', 'Base')
  git(origin, 'switch', '-c', 'feature')
  await writeFile(join(origin, 'example.ts'), 'const value = 1\n')
  git(origin, 'commit', '-am', 'Head')
  git(origin, 'update-ref', 'refs/pull/42/head', 'HEAD')
  request = { ...pr, branch: 'feature', head: git(origin, 'rev-parse', 'HEAD') }
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

it('normalizes repository identity without conflating owners or hosts', () => {
  for (const remote of [
    url,
    `${url}.git`,
    'git@github.com:acme/widget.git',
    'ssh://git@github.com/acme/widget.git',
  ])
    expect(repositoryIdentity(remote)).toBe('github.com/acme/widget')
  expect(repositoryIdentity('git@other.example:acme/widget.git')).not.toBe(repositoryIdentity(url))
  expect(repositoryIdentity('https://github.com/other/widget')).not.toBe(repositoryIdentity(url))
  expect(repositoryIdentity('/tmp/widget')).toBeUndefined()
})

it('finds a renamed main checkout and revalidates cached locations', async () => {
  const path = await clone(join(directory, 'renamed'))
  expect((await discoverCheckout(directory, request, {}, env)).checkout).toBe(path)
  git(path, 'switch', 'main')
  expect((await discoverCheckout(directory, request, {}, env)).checkout).toBeUndefined()
  await rm(path, { recursive: true })
  expect(await discoverCheckout(directory, request, {}, env)).toEqual({ repository: undefined })
})

it('discovers registered worktrees outside the search root and handles NUL-delimited paths', async () => {
  const path = await clone(join(directory, 'widget'))
  git(path, 'switch', 'main')
  const linked = join(root, 'a linked\nworktree')
  git(path, 'worktree', 'add', linked, 'feature')
  const output = execFileSync('git', ['-C', path, 'worktree', 'list', '--porcelain', '-z'], {
    env,
    encoding: 'utf8',
  })
  expect(parseWorktrees(output).map((tree) => tree.path)).toEqual([path, linked])
  expect((await discoverCheckout(directory, request, {}, env)).checkout).toBe(linked)
})

it('can discover from a .git file when the main checkout is outside the directory', async () => {
  const path = await clone(join(root, 'outside'))
  git(path, 'switch', 'main')
  const linked = join(directory, 'unrelated-name')
  git(path, 'worktree', 'add', linked, 'feature')
  expect((await lstat(join(linked, '.git'))).isFile()).toBe(true)
  expect((await discoverCheckout(directory, request, {}, env)).checkout).toBe(linked)
})

it('honors search depth and skips repositories from other owners', async () => {
  await clone(join(directory, 'widget'), 'https://github.com/other/widget')
  const nested = await clone(join(directory, 'work', 'renamed'))
  expect((await discoverCheckout(directory, request, {}, env)).repository).toBeUndefined()
  expect((await discoverCheckout(directory, request, { searchDepth: 2 }, env)).checkout).toBe(
    nested,
  )
})

it('matches fork remotes and permits detached checkouts at the pinned commit', async () => {
  const fork = 'https://github.com/contributor/widget'
  const path = await clone(join(directory, 'fork'), fork)
  git(path, 'checkout', '--detach', request.head)
  expect(
    (await discoverCheckout(directory, { ...request, headRepositoryUrl: fork }, {}, env)).checkout,
  ).toBe(path)
})

it('continues to another clone if the first matching repository is dirty', async () => {
  const dirty = await clone(join(directory, 'widget'))
  await writeFile(join(dirty, 'example.ts'), 'local edits\n')
  const clean = await clone(join(directory, 'second'))
  expect((await discoverCheckout(directory, request, {}, env)).checkout).toBe(clean)
})

it('reuses a checkout, resolves editor links, persists ownership, and preserves it on cleanup', async () => {
  const path = await clone(join(directory, 'widget'))
  const snapshot = await prepareReview(reviewRoot(), pr, env, { checkoutDirectory: directory })
  expect(snapshot.checkout).toEqual({ path, owned: false })
  expect(await realpath(join(reviewRoot(), 'head'))).toBe(path)
  const ref = codeRefSchema.parse({ path: 'example.ts', kind: 'source', startLine: 1, endLine: 1 })
  expect(await readReference(reviewRoot(), snapshot, ref, env)).toMatchObject([
    { text: 'const value = 1' },
  ])
  expect(await editorLink(reviewRoot(), ref)).toBe(`vscode://file${path}/example.ts:1:1`)
  const store = new SessionStore(join(root, 'sessions.json'))
  await store.save([
    {
      id: 'test',
      harness: 'codex',
      title: 'Review',
      cwd: reviewRoot(),
      snapshot,
      status: 'idle',
      createdAt: 0,
      updatedAt: 0,
      messages: [],
      interactions: [],
    },
  ])
  expect((await store.load())[0].snapshot?.checkout).toEqual(snapshot.checkout)
  await discardReview(reviewRoot(), snapshot, env)
  expect(git(path, 'rev-parse', 'HEAD')).toBe(request.head)
  expect(
    parseWorktrees(
      execFileSync('git', ['-C', path, 'worktree', 'list', '--porcelain', '-z'], {
        env,
        encoding: 'utf8',
      }),
    ),
  ).toHaveLength(1)
})

it.each(['dirty', 'stale', 'untracked'])(
  'creates a detached worktree without modifying a %s checkout',
  async (state) => {
    const path = await clone(join(directory, 'widget'))
    if (state === 'dirty') await writeFile(join(path, 'example.ts'), 'local edits\n')
    if (state === 'stale') git(path, 'reset', '--hard', 'origin/main')
    if (state === 'untracked') await writeFile(join(path, 'local.txt'), 'keep me')
    const before = git(path, 'status', '--porcelain')
    const head = git(path, 'rev-parse', 'HEAD')
    const snapshot = await prepareReview(reviewRoot(), pr, env, { checkoutDirectory: directory })
    expect(snapshot.checkout).toEqual({ path: join(directory, 'widget.feature'), owned: true })
    expect(git(path, 'status', '--porcelain')).toBe(before)
    expect(git(path, 'rev-parse', 'HEAD')).toBe(head)
    if (!snapshot.checkout) throw new Error('Missing checkout')
    expect(git(snapshot.checkout.path, 'rev-parse', 'HEAD')).toBe(request.head)
    expect(git(snapshot.checkout.path, 'branch', '--show-current')).toBe('')
    await discardReview(reviewRoot(), snapshot, env)
    expect(await statOrMissing(join(directory, 'widget.feature'))).toBeUndefined()
  },
)

it('clones a backing repository when absent and reuses the created worktree next time', async () => {
  const settings = { checkoutDirectory: directory, worktreeNameTemplate: '{owner}-{repo}-pr-{pr}' }
  const snapshot = await prepareReview(reviewRoot(), pr, env, settings)
  expect(snapshot.checkout).toEqual({ path: join(directory, 'acme-widget-pr-42'), owned: true })
  expect(await readdir(join(root, 'data', 'repositories'))).toHaveLength(1)
  const reused = await prepareReview(reviewRoot('second'), pr, env, settings)
  expect(reused.checkout).toEqual({ path: snapshot.checkout?.path, owned: false })
  await discardReview(reviewRoot('second'), reused, env)
  await discardReview(reviewRoot(), snapshot, env)
})

it('fetches missing PR commits without resetting the existing branch', async () => {
  const path = await mkdir(join(directory, 'widget')).then(() => join(directory, 'widget'))
  git(path, 'clone', '--single-branch', '--branch', 'main', origin, '.')
  git(path, 'remote', 'set-url', 'origin', url)
  const snapshot = await prepareReview(reviewRoot(), pr, env, { checkoutDirectory: directory })
  expect(git(path, 'branch', '--show-current')).toBe('main')
  if (!snapshot.checkout) throw new Error('Missing checkout')
  expect(git(snapshot.checkout.path, 'rev-parse', 'HEAD')).toBe(request.head)
})

it('sanitizes names and keeps occupied paths intact', async () => {
  expect(checkoutDirectory('~/Repos', { HOME: root })).toBe(join(root, 'Repos'))
  expect(worktreeName({ ...request, branch: 'feature/a' })).toBe('widget.feature-a')
  expect(() => worktreeName(request, '../escape')).toThrow('single directory')
  const occupied = join(directory, 'widget.feature')
  await mkdir(occupied)
  await writeFile(join(occupied, 'keep'), 'untouched')
  const snapshot = await prepareReview(reviewRoot(), pr, env, { checkoutDirectory: directory })
  expect(snapshot.checkout?.path).toBe(`${occupied}-2`)
  expect(await readFile(join(occupied, 'keep'), 'utf8')).toBe('untouched')
})

it('rejects a borrowed checkout that changes after preparation', async () => {
  const path = await clone(join(directory, 'widget'))
  const snapshot = await prepareReview(reviewRoot(), pr, env, { checkoutDirectory: directory })
  await validateReviewCheckout(snapshot, env)
  git(path, 'switch', 'main')
  await expect(validateReviewCheckout(snapshot, env)).rejects.toThrow('start a new walkthrough')
})

it('skips missing worktrees whose paths are still registered with Git', async () => {
  const path = await clone(join(directory, 'widget'))
  git(path, 'switch', 'main')
  const missing = join(directory, 'widget.feature')
  git(path, 'worktree', 'add', missing, 'feature')
  await rm(missing, { recursive: true })
  const snapshot = await prepareReview(reviewRoot(), pr, env, { checkoutDirectory: directory })
  expect(snapshot.checkout?.path).toBe(`${missing}-2`)
  expect(git(path, 'branch', '--show-current')).toBe('main')
})

it.each([true, false])(
  'rolls back preparation failure while preserving existing checkouts (borrowed: %s)',
  async (borrowed) => {
    git(origin, 'switch', '--orphan', 'unrelated')
    git(origin, 'commit', '--allow-empty', '-m', 'Unrelated base')
    git(origin, 'update-ref', 'refs/heads/main', 'HEAD')
    git(origin, 'switch', 'feature')
    const path = await clone(join(directory, 'widget'))
    if (!borrowed) git(path, 'switch', 'main')
    const before = git(path, 'rev-parse', 'HEAD')
    await expect(
      prepareReview(reviewRoot(), pr, env, { checkoutDirectory: directory }),
    ).rejects.toThrow()
    expect(git(path, 'rev-parse', 'HEAD')).toBe(before)
    expect(await statOrMissing(reviewRoot())).toBeUndefined()
    expect(await readdir(directory)).toEqual(['widget'])
    expect(git(path, 'worktree', 'list', '--porcelain')).not.toContain('prunable')
  },
)

it('cleans up a registered worktree when a post-checkout hook fails', async () => {
  const path = await clone(join(directory, 'widget'))
  const hooks = join(root, 'hooks')
  await mkdir(hooks)
  await writeFile(join(hooks, 'post-checkout'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  const hookEnv = { ...env, GIT_CONFIG_VALUE_1: hooks }
  await expect(
    prepareReview(reviewRoot(), pr, hookEnv, { checkoutDirectory: directory }),
  ).rejects.toThrow()
  expect(await statOrMissing(reviewRoot())).toBeUndefined()
  expect(git(path, 'worktree', 'list', '--porcelain')).not.toContain('prunable')
  expect(git(path, 'rev-parse', 'HEAD')).toBe(request.head)
})

async function statOrMissing(path: string) {
  return lstat(path).catch(() => undefined)
}
