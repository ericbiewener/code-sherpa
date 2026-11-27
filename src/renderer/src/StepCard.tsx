import { ExternalLink } from 'lucide-react'
import { type Ref, useEffect, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { SherpaAPI } from '../../shared/types'
import type { CodeRef, WalkthroughStep } from '../../shared/walkthrough'
import type { Perform } from './App'
import { HighlightedLine } from './HighlightedLine'
import type { HighlightedCodeLine } from './syntax'
import { cleanError } from './ui'

type Actions = { api: SherpaAPI; perform: Perform }
export function MessageMarkdown({ text, api, perform }: Actions & { text: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: ({ href, children }) => (
          <a
            href={href}
            onClick={(event) => {
              event.preventDefault()
              if (href) void perform(() => api.openExternal(href))
            }}
          >
            {children}
          </a>
        ),
        img: ({ alt }) => <span className="image-placeholder">[Image: {alt ?? 'image'}]</span>,
      }}
    >
      {text}
    </Markdown>
  )
}

export function StepCard({
  ref,
  step,
  number,
  id,
  api,
  perform,
}: Actions & { ref?: Ref<HTMLElement>; step: WalkthroughStep; number: number; id: string }) {
  return (
    <article ref={ref} className="review-step message assistant">
      <header>
        <span>
          {step.kind === 'overview'
            ? 'PR overview'
            : step.kind === 'answer'
              ? 'Follow-up'
              : `Step ${number}`}
          {step.final && ' · Wrap-up'}
        </span>
        <h2>{step.title}</h2>
      </header>
      {step.step.map((block, index) => (
        <section
          // biome-ignore lint/suspicious/noArrayIndexKey: Blocks in a completed step are immutable.
          key={index}
          className={`review-row${block.codeRefs.length ? '' : ' prose-only'}`}
        >
          <div className="message-content">
            <MessageMarkdown text={block.text} api={api} perform={perform} />
          </div>
          {!!block.codeRefs.length && (
            <div className="review-references">
              {block.codeRefs.map((ref, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: Each reference has a fixed position in its block.
                <ReferenceCard key={i} reference={ref} id={id} api={api} perform={perform} />
              ))}
            </div>
          )}
        </section>
      ))}
    </article>
  )
}

function ReferenceCard({
  reference,
  id,
  api,
  perform,
}: Actions & { reference: CodeRef; id: string }) {
  const key = JSON.stringify(reference)
  const [lines, setLines] = useState<HighlightedCodeLine[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setLines(undefined)
    setError('')
    const ref: CodeRef = JSON.parse(key)
    void api.readReference(id, ref).then(
      async (rows) => {
        if (!active) return
        setLines(rows)
        try {
          const { highlightCodeLines } = await import('./syntax')
          const highlighted = await highlightCodeLines(rows, ref.path, ref.commit)
          if (active) setLines(highlighted)
        } catch {
          // Keep the plain code visible if the highlighter cannot load.
        }
      },
      (e) => {
        if (active) setError(cleanError(e))
      },
    )
    return () => {
      active = false
    }
  }, [id, key, api])
  return (
    <figure className="reference-card">
      <figcaption>
        <span className="ref-revision">{reference.commit}</span>
        <code>
          {reference.path}:{reference.startLine}–{reference.endLine}
        </code>
        <button
          type="button"
          aria-label={`Open ${reference.path} in VS Code`}
          title="Open in VS Code"
          onClick={() => void perform(() => api.openReference(id, reference))}
        >
          <ExternalLink size={15} />
        </button>
      </figcaption>
      {error ? (
        <p className="ref-error" role="alert">
          {error}
        </p>
      ) : !lines ? (
        <p>Loading code…</p>
      ) : (
        <pre>
          <code>
            {lines.map((line) => {
              const number = line[reference.commit === 'BASE' ? 'base' : 'head']
              const h = reference.highlight
              const marked =
                number !== undefined && h && number >= h.startLine && number <= h.endLine
              return (
                <span
                  key={`${line.kind}:${line.head ?? line.base}`}
                  className={`code-line ${line.kind}`}
                >
                  <span className="line-number">{number ?? line.base ?? line.head}</span>
                  <span className="line-sign">
                    {line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : ' '}
                  </span>
                  <HighlightedLine
                    text={line.text}
                    tokens={line.tokens}
                    from={marked ? (number === h.startLine ? h.startColumn - 1 : 0) : undefined}
                    to={
                      marked
                        ? number === h.endLine
                          ? h.endColumn - 1
                          : line.text.length
                        : undefined
                    }
                  />
                  {'\n'}
                </span>
              )
            })}
          </code>
        </pre>
      )}
    </figure>
  )
}
