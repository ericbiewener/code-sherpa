import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { editorLink, readReference } from '../src/main/walkthrough'
import { codeRefSchema, looksLikeStep, parseStep, type Snapshot } from '../src/shared/walkthrough'

let root: string
let snapshot: Snapshot
const original = 'example #1.ts'
const updated = 'renamed #1.ts'
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'sherpa-citations-'))
  const cwd = join(root, 'head')
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Tests',
        '-c',
        'user.email=test@localhost',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim()
  await mkdir(cwd)
  git('init')
  await writeFile(join(cwd, original), 'alpha\nbeta\nold\ngamma\ndelta\n')
  await writeFile(join(cwd, 'deleted'), 'removed\n')
  git('add', '.')
  git('commit', '-m', 'Base')
  const base = git('rev-parse', 'HEAD')
  await rename(join(cwd, original), join(cwd, updated))
  await writeFile(join(cwd, updated), 'alpha\nbeta\nnew\ngamma\ndelta\n')
  await rm(join(cwd, 'deleted'))
  await writeFile(join(cwd, 'added'), 'fresh\n')
  await symlink(join(root, 'outside'), join(cwd, 'link'))
  git('add', '.')
  git('commit', '-m', 'Head')
  snapshot = { base, head: git('rev-parse', 'HEAD'), title: 'Example' }
  git('worktree', 'add', '--detach', join(root, 'base'), base)
})
afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true })
})

it('reads a complete walkthrough payload after introductory prose', () => {
  const overview = {
    kind: 'overview',
    title: 'Use question replies',
    step: [{ text: '## Purpose\n\nReturn `{ "status": "question" }`.', codeRefs: [] }],
  }
  const json = JSON.stringify(overview, null, 2)
  for (const payload of [
    json,
    ['```json', json, '```'].join('\n'),
    ['```walkthrough', json, '```'].join('\n'),
  ]) {
    expect(parseStep(payload)).toEqual(overview)
    const reply = `I have a full picture of the change now.\n\n${payload}`
    expect(parseStep(reply)).toEqual(overview)
  }
})

it('recognizes a prefaced walkthrough while it streams and validates it before rendering', () => {
  const partial = 'Ready.\n\n{"kind":"step","title":"Check the reply","step":['
  expect(looksLikeStep(partial)).toBe(true)
  expect(parseStep(partial)).toBeUndefined()
  expect(parseStep(`${partial}]}`)).toBeUndefined()
  expect(looksLikeStep('The function returns `{"kind":"question"}`.')).toBe(false)
  expect(looksLikeStep('The function returns\n\n```json\n{"kind":"question"}\n```')).toBe(false)
})

it('resolves a renamed hunk from either side against the pinned blobs', async () => {
  await writeFile(join(root, 'head', updated), 'local edit\n')
  for (const [path, commit] of [
    [original, 'BASE'],
    [updated, 'HEAD'],
  ]) {
    const ref = codeRefSchema.parse({ path, commit, kind: 'diff', startLine: 2, endLine: 4 })
    expect(
      (await readReference(root, snapshot, ref, process.env)).map((row) => [row.kind, row.text]),
    ).toEqual([
      ['source', 'beta'],
      ['remove', 'old'],
      ['add', 'new'],
      ['source', 'gamma'],
    ])
  }
})
it('renders additions and removals on their available side', async () => {
  for (const [path, commit, kind] of [
    ['added', 'HEAD', 'add'],
    ['deleted', 'BASE', 'remove'],
  ]) {
    const ref = codeRefSchema.parse({ path, commit, kind: 'diff', startLine: 1, endLine: 1 })
    expect(await readReference(root, snapshot, ref, process.env)).toMatchObject([
      { kind, [commit.toLowerCase()]: 1 },
    ])
  }
})
it('links to the selected revision and escapes special characters', async () => {
  const ref = codeRefSchema.parse({
    path: original,
    commit: 'BASE',
    startLine: 2,
    endLine: 4,
    highlight: { startLine: 3, endLine: 3, startColumn: 2, endColumn: 3 },
  })
  expect(await editorLink(root, ref)).toMatch(/\/base\/example%20%231.ts:3:2$/)
})
it('rejects unsafe references, non-files and out-of-bounds lines', async () => {
  const ref = { path: updated, startLine: 1, endLine: 2 }
  for (const path of ['../escape', '/file', '.git/config'])
    expect(codeRefSchema.safeParse({ ...ref, path }).success).toBe(false)
  for (const change of [{ path: 'link' }, { endLine: 10 }])
    await expect(
      readReference(root, snapshot, codeRefSchema.parse({ ...ref, ...change }), process.env),
    ).rejects.toThrow()
  expect(parseStep('{"title":"Partial","step":[')).toBeUndefined()
})
