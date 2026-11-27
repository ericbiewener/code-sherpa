import {
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  CircleHelp,
  FileCode2,
  FolderOpen,
  Info,
  Loader2,
  ShieldCheck,
  Square,
  Terminal,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type {
  Interaction,
  InteractionReply,
  ProfileInfo,
  Session,
  SherpaAPI,
  TranscriptItem,
} from '../../shared/types'
import type { Perform } from './App'
import { MessageMarkdown, StepCard } from './StepCard'
import { AgentIcon, agentNames } from './ui'
import { WalkthroughIndex } from './WalkthroughIndex'
import { walkthroughSections } from './walkthroughTranscript'

interface Props {
  profiles: ProfileInfo[]
  session: Session
  api: SherpaAPI
  draft: string
  onDraft: (text: string) => void
  perform: Perform
  onBack: () => void
  backLabel: string
  navigating: boolean
}

function mostVisibleReference(transcript: HTMLElement) {
  const viewport = transcript.getBoundingClientRect()
  let bestRatio = 0
  let location: string | undefined
  for (const card of transcript.querySelectorAll<HTMLElement>('[data-code-reference]')) {
    const rect = card.getBoundingClientRect()
    const width =
      Math.min(rect.right, viewport.right, window.innerWidth) -
      Math.max(rect.left, viewport.left, 0)
    const height =
      Math.min(rect.bottom, viewport.bottom, window.innerHeight) -
      Math.max(rect.top, viewport.top, 0)
    if (width <= 0 || height <= 0) continue
    const ratio = (width * height) / (rect.width * rect.height)
    if (ratio > bestRatio) {
      bestRatio = ratio
      location = card.dataset.codeReference
      if (ratio === 1) break
    }
  }
  return location
}

export function Conversation({
  session,
  profiles,
  api,
  draft,
  onDraft,
  perform,
  onBack,
  backLabel,
  navigating,
}: Props) {
  const [sending, setSending] = useState(false)
  const [replacementProfile, setReplacementProfile] = useState('')
  const scroll = useRef<HTMLDivElement>(null)
  const [readingId, setReadingId] = useState<string>()
  const composer = useRef<HTMLTextAreaElement>(null)
  const sticky = useRef(true)
  const guided = !!session.snapshot
  const busy = ['starting', 'running', 'waiting'].includes(session.status)

  const sections = useMemo(
    () =>
      guided
        ? walkthroughSections(session.messages)
        : [{ page: undefined, messages: session.messages }],
    [guided, session.messages],
  )
  const pages = sections.flatMap(({ page }) => (page ? [page] : []))
  const latest = pages.at(-1)
  const activePage = pages.find((page) => page.id === readingId) ?? latest
  const readingHistory = activePage !== latest
  const viewingOverview = activePage?.number === 0
  const latestId = latest?.id
  const previousLatest = useRef<string>(undefined)
  const latestMessage = sections.at(-1)?.messages.at(-1)
  const jumpToPage = useCallback((id: string) => {
    document.getElementById(`walkthrough-page-${id}`)?.scrollIntoView({ block: 'start' })
    setReadingId(id)
  }, [])

  const updateReadingPosition = useCallback(() => {
    const element = scroll.current
    if (!element?.clientHeight) return
    const threshold = element.getBoundingClientRect().top + Math.min(64, element.clientHeight / 3)
    const cards = element.querySelectorAll<HTMLElement>('[data-page-id]')
    let current = cards[0]
    for (const card of cards) {
      if (card.getBoundingClientRect().top > threshold) break
      current = card
    }
    setReadingId(current?.dataset.pageId)
  }, [])

  useLayoutEffect(() => {
    const element = scroll.current
    if (!element?.clientHeight) return
    if (latestId && previousLatest.current !== latestId) {
      if (!previousLatest.current || sticky.current) jumpToPage(latestId)
    } else if (sticky.current && latestMessage?.id !== latestId) {
      element.scrollTop = element.scrollHeight
    }
    previousLatest.current = latestId
  }, [latestId, latestMessage, jumpToPage])

  useEffect(() => {
    const element = scroll.current
    if (!guided || !element) return
    const observer = new ResizeObserver(updateReadingPosition)
    observer.observe(element)
    if (element.firstElementChild) observer.observe(element.firstElementChild)
    return () => observer.disconnect()
  }, [guided, updateReadingPosition])

  useEffect(() => {
    if (composer.current) {
      composer.current.style.height = 'auto'
      composer.current.style.height = `${Math.min(composer.current.scrollHeight, 200)}px`
    }
  }, [])
  useEffect(() => {
    composer.current?.focus()
  }, [])

  const addReference = useCallback((location: string) => {
    const input = composer.current
    if (!input) return
    let fence = '`'
    while (location.includes(fence)) fence += '`'
    const content = fence.length === 1 ? location : ` ${location} `
    input.focus({ preventScroll: true })
    // Use Chromium's native text edit so the composer keeps its selection and undo history.
    document.execCommand('insertText', false, `${fence}${content}${fence}`)
  }, [])

  useEffect(() => {
    if (!guided) return
    function onKeyDown(event: KeyboardEvent) {
      if (
        !event.metaKey ||
        event.key.toLowerCase() !== 'l' ||
        event.altKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.isComposing
      )
        return
      const location = scroll.current && mostVisibleReference(scroll.current)
      if (!location) return
      event.preventDefault()
      if (!event.repeat) addReference(location)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [guided, addReference])

  async function send() {
    const text = draft.trim()
    if (busy || sending || session.settingsMigration || !text) return
    setSending(true)
    sticky.current = true
    onDraft('')
    await perform(async () => {
      try {
        await api.sendMessage(session.id, text)
      } catch (error) {
        onDraft(draft)
        throw error
      }
    })
    setSending(false)
    composer.current?.focus()
  }

  async function advance() {
    sticky.current = true
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
    setSending(true)
    await perform(() => api.nextStep(session.id))
    setSending(false)
  }

  const firstStep = pages.find((page) => page.number === 1)
  const beginButton = (
    <button
      type="button"
      className="secondary-button"
      disabled={busy || sending || !!session.settingsMigration}
      onClick={() => (firstStep ? jumpToPage(firstStep.id) : void advance())}
    >
      Begin walkthrough
    </button>
  )
  const advanceButton =
    session.snapshot &&
    (viewingOverview
      ? beginButton
      : !latest?.final && (
          <button
            type="button"
            className="secondary-button"
            disabled={busy || sending || !!session.settingsMigration}
            onClick={() => void advance()}
          >
            {!latest ? 'Request overview' : readingHistory ? 'Continue from latest' : 'Next step'}
          </button>
        ))

  return (
    <div className={session.snapshot ? 'conversation guided-review' : 'conversation'}>
      <header className="conversation-header">
        <button type="button" className="secondary-button" onClick={onBack} disabled={navigating}>
          <ArrowLeft size={15} />
          {backLabel}
        </button>
        <span className="conversation-command">
          {session.settings?.name || session.profileName || agentNames[session.harness]}
        </span>
      </header>
      {session.snapshot && (
        <div className="review-nav">
          <div>
            <div className="review-heading">
              <strong>{session.snapshot.title}</strong>
              <button
                type="button"
                className="checkout-link"
                aria-label="Open checkout in VS Code"
                title="Open checkout directory in VS Code"
                onClick={() => void perform(() => api.openCheckout(session.id))}
              >
                <FolderOpen size={14} />
                Open in VS Code
              </button>
            </div>
            <span>{session.prUrl}</span>
          </div>
        </div>
      )}
      {session.settingsMigration && (
        <form
          className="session-settings-recovery"
          onSubmit={(event) => {
            event.preventDefault()
            void perform(() => api.configureSession(session.id, replacementProfile))
          }}
        >
          <p>
            This session’s old command needs review. Save settings for {agentNames[session.harness]}{' '}
            in Manage integrations, then choose them here to resume.
          </p>
          <details>
            <summary>Previous command</summary>
            <code className="legacy-command">{session.settingsMigration.command}</code>
            <ul>
              {[...new Set(session.settingsMigration.issues)].map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </details>
          <label>
            Resume with settings
            <select
              aria-label="Resume with settings"
              required
              value={replacementProfile}
              onChange={(event) => setReplacementProfile(event.target.value)}
            >
              <option value="" disabled>
                Choose settings
              </option>
              {profiles
                .filter((profile) => profile.harness === session.harness && !profile.migration)
                .map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.name}
                  </option>
                ))}
            </select>
          </label>
          <button type="submit" className="primary-button" disabled={!replacementProfile}>
            Use these settings
          </button>
        </form>
      )}
      <div className="transcript-pane">
        <div
          className="transcript"
          ref={scroll}
          onScroll={({ currentTarget: element }) => {
            sticky.current = element.scrollHeight - element.scrollTop - element.clientHeight < 100
            updateReadingPosition()
          }}
        >
          <div className="transcript-inner">
            {sections.map(({ page, messages }, index) => (
              <div
                className="transcript-section"
                key={page?.id ?? 'preamble'}
                data-page-id={page?.id}
                id={page ? `walkthrough-page-${page.id}` : undefined}
              >
                {messages.map((message) =>
                  message.step ? (
                    <StepCard
                      key={message.id}
                      step={message.step}
                      number={page?.number ?? 0}
                      id={session.id}
                      api={api}
                      perform={perform}
                      onAddReference={addReference}
                    >
                      {message.step.kind === 'overview' && beginButton}
                    </StepCard>
                  ) : session.snapshot &&
                    message.role === 'assistant' &&
                    /^\s*(?:```(?:json|walkthrough)?\s*)?\{\s*"(?:title|step|kind)"/i.test(
                      message.text,
                    ) ? (
                    message.state === 'running' ? (
                      <div key={message.id} className="notice-message">
                        {activePage ? 'Preparing walkthrough response…' : 'Preparing PR overview…'}
                      </div>
                    ) : (
                      <details key={message.id} className="step-format-error">
                        <summary>
                          This step could not be displayed. View the agent’s response
                        </summary>
                        <pre>{message.text}</pre>
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={busy}
                          onClick={() =>
                            void perform(() =>
                              api.sendMessage(
                                session.id,
                                'Resend the last explanation using the walkthrough JSON format and valid code references.',
                              ),
                            )
                          }
                        >
                          Request corrected step
                        </button>
                      </details>
                    )
                  ) : (
                    <Message
                      key={message.id}
                      message={message}
                      harness={session.harness}
                      api={api}
                      perform={perform}
                    />
                  ),
                )}
                {index === sections.length - 1 && busy && !session.interactions.length && (
                  <div className="working-indicator">
                    <Loader2 size={14} className="spin" />
                    {session.status === 'starting'
                      ? 'Connecting to your agent…'
                      : `${agentNames[session.harness]} is working…`}
                  </div>
                )}
                {index === sections.length - 1 && session.error && (
                  <div className="session-error" role="alert">
                    <strong>The session needs attention</strong>
                    <pre>{session.error}</pre>
                    <p>Check your CLI login or configuration, then send a message to reconnect.</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        {!!pages.length && (
          <WalkthroughIndex pages={pages} currentId={activePage?.id} onSelect={jumpToPage} />
        )}
      </div>
      <div className="composer-area">
        {session.interactions.map((interaction) => (
          <InteractionCard
            key={interaction.id}
            interaction={interaction}
            onRespond={(reply) => api.respond(session.id, interaction.id, reply)}
            perform={perform}
          />
        ))}
        <div className="composer-row">
          <div className={`composer ${busy ? 'busy' : ''}`}>
            <textarea
              ref={composer}
              value={draft}
              aria-label="Message your agent"
              placeholder={`Message ${agentNames[session.harness]}…`}
              rows={2}
              onChange={(e) => onDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void send()
                }
              }}
            />
            <div className="composer-bottom">
              <span>
                <AgentIcon harness={session.harness} size={14} />
                {session.model ?? agentNames[session.harness]}
              </span>
              {busy ? (
                <button
                  type="button"
                  className="stop-button"
                  aria-label="Stop turn"
                  onClick={() => void perform(() => api.interrupt(session.id))}
                >
                  <Square size={12} fill="currentColor" />
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  className="send-button"
                  aria-label="Send message"
                  disabled={!draft.trim() || sending || !!session.settingsMigration}
                  onClick={() => void send()}
                >
                  <ArrowUp size={19} />
                </button>
              )}
            </div>
          </div>
          {advanceButton}
        </div>
        <div className="composer-hint">
          <span>
            {busy
              ? 'You can draft your next message while the agent works.'
              : 'Enter to send · Shift + Enter for a new line'}
          </span>
        </div>
      </div>
    </div>
  )
}

function Message({
  message,
  harness,
  api,
  perform,
}: {
  message: TranscriptItem
  harness: Session['harness']
  api: SherpaAPI
  perform: Perform
}) {
  if (message.role === 'notice')
    return (
      <div className="notice-message">
        <Info size={13} />
        <span>{message.text}</span>
      </div>
    )
  if (message.role === 'tool')
    return (
      <details className={`tool-message ${message.state}`}>
        <summary>
          {message.state === 'running' ? (
            <Loader2 size={14} className="spin" />
          ) : message.state === 'error' ? (
            <X size={14} />
          ) : (
            <Check size={14} />
          )}
          <span>{message.title || 'Tool result'}</span>
          {message.input && <code>{toolSummary(message.input)}</code>}
          <ChevronDown size={14} />
        </summary>
        <div className="tool-body">
          {message.input && (
            <>
              <div className="tool-label">
                <Terminal size={12} />
                INPUT
              </div>
              <pre>{message.input}</pre>
            </>
          )}
          {message.text && (
            <>
              <div className="tool-label">
                <FileCode2 size={12} />
                OUTPUT
              </div>
              <pre>{message.text}</pre>
            </>
          )}
          {!message.text && !message.input && (
            <p>{message.state === 'running' ? 'Waiting for output…' : 'No output returned.'}</p>
          )}
        </div>
      </details>
    )
  if (!message.text && message.role === 'assistant') return null
  return (
    <article className={`message ${message.role}`}>
      <div className="message-meta">
        {message.role === 'assistant' && (
          <span className={harness}>
            <AgentIcon harness={harness} size={15} />
          </span>
        )}
        <strong>{message.role === 'user' ? 'You' : agentNames[harness]}</strong>
        <time>
          {new Date(message.createdAt).toLocaleTimeString([], {
            hour: 'numeric',
            minute: '2-digit',
          })}
        </time>
      </div>
      <div className="message-content">
        <MessageMarkdown text={message.text} api={api} perform={perform} />
      </div>
    </article>
  )
}

function toolSummary(input: string) {
  try {
    const value = JSON.parse(input)
    return String(value.command ?? value.file_path ?? value.path ?? value.pattern ?? input).slice(
      0,
      100,
    )
  } catch {
    return input.split('\n')[0].slice(0, 100)
  }
}

function InteractionCard({
  interaction,
  onRespond,
  perform,
}: {
  interaction: Interaction
  onRespond: (reply: InteractionReply) => Promise<void>
  perform: Perform
}) {
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries((interaction.questions ?? []).map((q) => [q.id, q.defaultValue ?? ''])),
  )
  const [busy, setBusy] = useState(false)
  const isQuestion = interaction.kind === 'question'
  async function respond(approved: boolean) {
    setBusy(true)
    await perform(() => onRespond({ approved, answers }))
    setBusy(false)
  }
  return (
    <section
      className="interaction-card"
      aria-label={isQuestion ? 'Agent question' : 'Approval request'}
    >
      <div className="interaction-heading">
        {isQuestion ? <CircleHelp size={18} /> : <ShieldCheck size={18} />}
        <strong>{interaction.title}</strong>
        <span>YOUR INPUT</span>
      </div>
      {interaction.detail && <pre className="interaction-detail">{interaction.detail}</pre>}
      {interaction.questions?.map((q) => (
        <div className="question" key={q.id}>
          <label htmlFor={`question-${interaction.id}-${q.id}`}>{q.label}</label>
          {q.options && (
            <div className="question-options">
              {q.options.map((option) => (
                <button
                  type="button"
                  key={option}
                  disabled={busy}
                  className={
                    (
                      q.multiple
                        ? (answers[q.id] ?? '').split(', ').includes(option)
                        : answers[q.id] === option
                    )
                      ? 'chosen'
                      : ''
                  }
                  onClick={() =>
                    setAnswers((old) => {
                      const selected = (old[q.id] ?? '').split(', ').filter(Boolean)
                      return {
                        ...old,
                        [q.id]: q.multiple
                          ? (selected.includes(option)
                              ? selected.filter((x) => x !== option)
                              : [...selected, option]
                            ).join(', ')
                          : option,
                      }
                    })
                  }
                >
                  {option}
                </button>
              ))}
            </div>
          )}
          {q.multiline ? (
            <textarea
              id={`question-${interaction.id}-${q.id}`}
              rows={5}
              value={answers[q.id] ?? ''}
              onChange={(e) => setAnswers((old) => ({ ...old, [q.id]: e.target.value }))}
              disabled={busy}
            />
          ) : (
            <input
              id={`question-${interaction.id}-${q.id}`}
              type={q.secret ? 'password' : 'text'}
              value={answers[q.id] ?? ''}
              onChange={(e) => setAnswers((old) => ({ ...old, [q.id]: e.target.value }))}
              placeholder={q.options ? 'Choose above, or write your own answer' : 'Your answer'}
              disabled={busy}
            />
          )}
        </div>
      ))}
      <div className="interaction-actions">
        <button
          type="button"
          className="secondary-button"
          disabled={busy}
          onClick={() => void respond(false)}
        >
          {isQuestion ? 'Cancel' : 'Deny'}
        </button>
        <button
          type="button"
          className="primary-button"
          disabled={
            busy || (isQuestion && interaction.questions?.some((q) => !answers[q.id]?.trim()))
          }
          onClick={() => void respond(true)}
        >
          {busy && <Loader2 size={14} className="spin" />}
          {isQuestion ? 'Send answer' : (interaction.approveLabel ?? 'Allow once')}
        </button>
      </div>
    </section>
  )
}
