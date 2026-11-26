import type { SyntaxToken } from './syntax'

export function HighlightedLine({
  text,
  tokens = [{ content: text }],
  from,
  to,
}: {
  text: string
  tokens?: SyntaxToken[]
  from?: number
  to?: number
}) {
  function range(start: number, end: number) {
    let column = 0
    return tokens.map((token) => {
      const offset = column
      column += token.content.length
      if (column <= start || offset >= end) return null
      const font = token.fontStyle ?? 0
      return (
        <span
          key={offset}
          className={token.color ? 'syntax-token' : undefined}
          style={{
            color: token.color,
            fontStyle: font & 1 ? 'italic' : undefined,
            fontWeight: font & 2 ? 'bold' : undefined,
            textDecoration: font & 4 ? 'underline' : undefined,
          }}
        >
          {token.content.slice(Math.max(0, start - offset), end - offset)}
        </span>
      )
    })
  }
  if (from === undefined || to === undefined) return range(0, text.length)
  const start = Math.min(text.length, Math.max(0, from))
  const end = Math.min(text.length, Math.max(start, to))
  return (
    <>
      {range(0, start)}
      <mark>{range(start, end)}</mark>
      {range(end, text.length)}
    </>
  )
}
