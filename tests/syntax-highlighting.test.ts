import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { HighlightedLine } from '../src/renderer/src/HighlightedLine'
import { highlightCodeLines } from '../src/renderer/src/syntax'
import type { CodeLine } from '../src/shared/walkthrough'

it.each([
  ['src/Example.TSX', 'export const Example = () => <div title="hello" />'],
  ['src/script.py', 'def greet(name): return "Hello"'],
  ['src/main.rs', 'fn main() { println!("Hello"); }'],
  ['include/example.hpp', 'const char* name = "hello";'],
  ['Dockerfile.production', 'FROM node:22'],
  ['.env.local', 'NAME="hello"'],
])('detects the language of %s', async (path, text) => {
  const [line] = await highlightCodeLines([{ text, head: 1, kind: 'source' }], path, 'HEAD')
  expect(line.tokens?.map((token) => token.content).join('')).toBe(text)
  expect(new Set(line.tokens?.map((token) => token.color)).size).toBeGreaterThan(1)
})

it('retains multiline syntax and exact whitespace in source excerpts', async () => {
  const text = ['/* comment', '\tcontinued */', '', 'const text = "<tag> & 🌲"']
  const lines: CodeLine[] = text.map((text, i) => ({ text, head: i + 10, kind: 'source' }))
  const highlighted = await highlightCodeLines(lines, 'file.ts', 'HEAD')
  expect(highlighted.map((line) => line.tokens?.map((token) => token.content).join(''))).toEqual(
    text,
  )
  const commentColor = highlighted[0].tokens?.[0].color
  expect(commentColor).toBeTruthy()
  expect(highlighted[1].tokens?.[0].color).toBe(commentColor)
  expect(highlighted[3].tokens?.[0].color).not.toBe(commentColor)
})

it.each(['HEAD', 'BASE'] as const)(
  'keeps multiline grammar state separate on both sides of a %s diff',
  async (commit) => {
    const lines: CodeLine[] = [
      { kind: 'source', text: '/*', head: 1, base: 1 },
      { kind: 'remove', text: 'old comment', base: 2 },
      { kind: 'add', text: 'new comment */', head: 2 },
      { kind: 'source', text: 'const answer = 42', head: 3, base: 3 },
      { kind: 'remove', text: '*/', base: 4 },
      { kind: 'add', text: 'const next = "ready"', head: 4 },
    ]
    const result = await highlightCodeLines(lines, 'config.ts', commit)
    const commentColor = result[0].tokens?.[0].color
    expect(commentColor).toBeTruthy()
    expect(result[1].tokens?.[0].color).toBe(commentColor)
    expect(result[2].tokens?.[0].color).toBe(commentColor)
    expect(result[4].tokens?.[0].color).toBe(commentColor)
    expect(result[5].tokens?.[0].color).not.toBe(commentColor)
    if (commit === 'BASE') expect(result[3].tokens?.[0].color).toBe(commentColor)
    else expect(result[3].tokens?.[0].color).toBe(result[5].tokens?.[0].color)
    expect(result.map(({ tokens: _, ...line }) => line)).toEqual(lines)
  },
)

it('keeps unknown files readable without guessing a language', async () => {
  const lines: CodeLine[] = [{ kind: 'source', text: '  <hello> & world\t', head: 1 }]
  expect(await highlightCodeLines(lines, 'notes.unknown', 'HEAD')).toEqual(lines)
  expect(await highlightCodeLines(lines, 'LICENSE', 'BASE')).toEqual(lines)
  expect(await highlightCodeLines([], 'file.ts', 'HEAD')).toEqual([])
})

it('preserves a marked range across syntax tokens, including partial tokens', async () => {
  const text = 'const answer = "ready"'
  const [line] = await highlightCodeLines([{ kind: 'source', text, head: 1 }], 'file.ts', 'HEAD')
  const html = renderToStaticMarkup(createElement(HighlightedLine, { ...line, from: 2, to: 12 }))
  const mark = html.match(/<mark>(.*?)<\/mark>/)?.[1]
  expect(mark?.replace(/<[^>]*>/g, '')).toBe(text.slice(2, 12))
  expect(mark).toContain('class="syntax-token"')
  expect(html.match(/<mark>/g)).toHaveLength(1)
})

it('renders repository markup as literal text', async () => {
  const text = '<script>alert("hello")</script>'
  const [line] = await highlightCodeLines([{ kind: 'source', text, head: 1 }], 'file.html', 'HEAD')
  const html = renderToStaticMarkup(createElement(HighlightedLine, line))
  expect(html).not.toContain('<script>')
  expect(html).toContain('&lt;')
  expect(html).toContain('&gt;')
})
