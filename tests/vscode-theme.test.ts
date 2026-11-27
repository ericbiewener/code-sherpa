import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { importVSCodeTheme } from '../src/main/vscode-theme'
import { themeChangeSchema } from '../src/shared/validation'

let directory: string
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'sherpa-theme-'))
})
afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

async function write(name: string, content: string | object) {
  const path = join(directory, name)
  await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content))
  return path
}

it('converts inherited JSONC colors, TextMate rules and semantic tokens to portable RGB settings', async () => {
  await write('base.json', {
    colors: { 'editor.background': '#FFF', 'editor.foreground': '#123', foreground: '#456' },
    tokenColors: [
      { scope: ['markup.quote'] },
      { scope: 'comment.line', settings: { foreground: '#666' } },
      { scope: 'keyword', settings: { foreground: '#fff' } },
      {
        scope: ['entity.name.function, support.function', 'entity.name.tag'],
        settings: { foreground: '#090' },
      },
    ],
    semanticTokenColors: { function: { foreground: '#F0F' }, number: '#bad' },
  })
  const file = await write(
    'paper-color-theme.jsonc',
    `\uFEFF{
    // Child rules override the parent.
    "include": "./base.json",
    "colors": {
      "sideBar.background": "#eee",
      "button.background": "#abc",
      "symbolIcon.constantForeground": ["#aff5b4", "#7ee787"],
      "diffEditor.insertedLineBackground": "#00FF0080",
      "diffEditor.removedLineBackground": "#f008",
    },
    "tokenColors": [{ "scope": ["keyword"], "settings": { "foreground": "#333" } }],
    "semanticTokenColors": { "number": "#FEDCBA" },
  }`,
  )
  const draft = await importVSCodeTheme(file)
  expect(draft).toMatchObject({
    name: 'paper',
    base: 'github-light-default',
    colors: {
      bg: '#eeeeee',
      text: '#445566',
      'code-bg': '#ffffff',
      'syntax-text': '#112233',
      accent: '#aabbcc',
      'on-accent': '#000000',
      'diff-add': '#7fff7f',
      'diff-remove': '#ff7777',
      'syntax-keyword': '#333333',
      'syntax-comment': '#666666',
      'syntax-tag': '#009900',
      'syntax-function': '#ff00ff',
      'syntax-constant': '#fedcba',
    },
  })
  expect(draft.colors).not.toHaveProperty('diff-mark')
  expect(themeChangeSchema.safeParse({ action: 'create', theme: draft }).success).toBe(true)
})

it('uses TextMate global settings and referenced syntax palettes', async () => {
  const palette = await write(
    'Warm.tmTheme',
    `<?xml version="1.0"?>
    <plist version="1.0"><dict><key>name</key><string>Warm</string><key>settings</key><array>
    <dict><key>settings</key><dict><key>background</key><string>#321</string><key>foreground</key><string>#fee</string></dict></dict>
    <dict><key>scope</key><string>string.quoted</string><key>settings</key><dict><key>foreground</key><string>#c90</string></dict></dict>
    </array></dict></plist>`,
  )
  const file = await write('Embers.json', {
    name: 'Embers',
    tokenColors: './Warm.tmTheme',
    semanticHighlighting: false,
    semanticTokenColors: { string: '#ffffff' },
  })
  const result = await importVSCodeTheme(file)
  expect(result).toMatchObject({
    name: 'Embers',
    base: 'github-dark-default',
    colors: { bg: '#332211', 'code-bg': '#332211', text: '#ffeeee', 'syntax-string': '#cc9900' },
  })
  expect((await importVSCodeTheme(palette)).colors).toEqual(result.colors)
})

it('imports a syntax-only theme and infers a light base from its name', async () => {
  const file = await write('Light High Contrast.json', {
    semanticTokenColors: { comment: '#123', 'function.declaration:typescript': '#459' },
    tokenColors: [{ scope: 'source.css entity.name.tag', settings: { foreground: '#391' } }],
  })
  expect(await importVSCodeTheme(file)).toEqual({
    name: 'Light High Contrast',
    base: 'github-light-default',
    colors: { 'syntax-comment': '#112233', 'syntax-function': '#445599', 'syntax-tag': '#339911' },
  })
})

it.each([
  ['broken.json', '{ invalid }', /Invalid JSON.*line 1/],
  ['package.json', { name: 'Theme pack', contributes: { themes: [] } }, /no colors/],
  ['empty.json', { colors: { 'editor.background': 'wrong' } }, /no colors/],
  ['bad.json', { tokenColors: { hi: true } }, /Invalid theme field/],
  ['missing.json', { include: './absent.json' }, /Could not find/],
  ['cycle.json', { include: './cycle.json' }, /Circular/],
  ['remote.json', { include: 'https://example.org/theme.json' }, /local relative paths/],
] as const)('reports an actionable error for %s', async (filename, content, message) => {
  await expect(importVSCodeTheme(await write(filename, content))).rejects.toThrow(message)
})

it('keeps indirect file references within the selected folder', async () => {
  const other = await write('outside.json', { colors: { 'editor.background': '#fff' } })
  await mkdir(join(directory, 'themes'))
  await symlink(other, join(directory, 'themes/link.json'))
  for (const include of ['../outside.json', 'link.json']) {
    const file = await write('themes/test.json', { include })
    await expect(importVSCodeTheme(file)).rejects.toThrow('outside its folder')
  }
})
