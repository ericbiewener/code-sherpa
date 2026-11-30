import { ChatBubbleIcon, ExternalLinkIcon } from '@radix-ui/react-icons'
import { Heading, IconButton, Link, Tooltip } from '@radix-ui/themes'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { SherpaAPI } from '../../shared/types'
import type { CodeRef, WalkthroughStep } from '../../shared/walkthrough'
import type { Perform } from './App'
import { HighlightedLine } from './HighlightedLine'
import type { HighlightedCodeLine } from './syntax'
import { cleanError } from './ui'

type Actions = { api: SherpaAPI; perform: Perform }
type ReferenceActions = Actions & { onAddReference: (location: string) => void }
export function MessageMarkdown({ text, api, perform }: Actions & { text: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: ({ href, children }) => (
          <Link
            href={href}
            onClick={(event) => {
              event.preventDefault()
              if (href) void perform(() => api.openExternal(href))
            }}
          >
            {children}
          </Link>
        ),
        img: ({ alt }) => <span className="image-placeholder">[Image: {alt ?? 'image'}]</span>,
      }}
    >
      {text}
    </Markdown>
  )
}

export function StepCard({
  children,
  step,
  number,
  id,
  api,
  perform,
  onAddReference,
}: ReferenceActions & {
  children?: ReactNode
  step: WalkthroughStep
  number: number
  id: string
}) {
  return (
    <article className="review-step message assistant">
      <header>
        <span>
          {step.kind === 'overview'
            ? 'PR overview'
            : step.kind === 'answer'
              ? 'Follow-up'
              : `Step ${number}`}
          {step.final && ' · Wrap-up'}
        </span>
        <Heading as="h2" size="4">
          {step.title}
        </Heading>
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
                <ReferenceCard
                  // biome-ignore lint/suspicious/noArrayIndexKey: Each reference has a fixed position in its block.
                  key={i}
                  reference={ref}
                  id={id}
                  api={api}
                  perform={perform}
                  onAddReference={onAddReference}
                />
              ))}
            </div>
          )}
        </section>
      ))}
      {children}
    </article>
  )
}

function ReferenceCard({
  reference,
  id,
  api,
  perform,
  onAddReference,
}: ReferenceActions & { reference: CodeRef; id: string }) {
  const location = `${reference.path}:${reference.startLine}–${reference.endLine}`
  const key = JSON.stringify(reference)
  const figure = useRef<HTMLElement>(null)
  const [lines, setLines] = useState<HighlightedCodeLine[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    const element = figure.current
    if (!element) return
    let active = true
    setLines(undefined)
    setError('')
    const ref: CodeRef = JSON.parse(key)
    async function load() {
      try {
        const rows = await api.readReference(id, ref)
        if (!active) return
        setLines(rows)
        try {
          const { highlightCodeLines } = await import('./syntax')
          const highlighted = await highlightCodeLines(rows, ref.path, ref.commit)
          if (active) setLines(highlighted)
        } catch {
          // Keep the plain code visible if the highlighter cannot load.
        }
      } catch (e) {
        if (active) setError(cleanError(e))
      }
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        observer.disconnect()
        void load()
      },
      { root: element.closest('.transcript'), rootMargin: '400px 0px' },
    )
    observer.observe(element)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [id, key, api])
  return (
    <figure className="reference-card" data-code-reference={location} ref={figure}>
      <figcaption>
        <span className="ref-revision">{reference.commit}</span>
        <code>{location}</code>
        <Tooltip content="Add to chat (⌘L adds the most visible reference)">
          <IconButton
            variant="ghost"
            type="button"
            aria-label={`Add ${location} to chat`}
            onClick={() => onAddReference(location)}
          >
            <ChatBubbleIcon width={15} height={15} />
          </IconButton>
        </Tooltip>
        <Tooltip content="Open in VS Code">
          <IconButton
            variant="ghost"
            type="button"
            aria-label={`Open ${reference.path} in VS Code`}
            onClick={() => void perform(() => api.openReference(id, reference))}
          >
            <ExternalLinkIcon width={15} height={15} />
          </IconButton>
        </Tooltip>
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
