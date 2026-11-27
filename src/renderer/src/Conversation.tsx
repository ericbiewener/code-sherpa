import {
  ArrowDown,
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
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
  const [atBottom, setAtBottom] = useState(true)
  const scroll = useRef<HTMLDivElement>(null)
  const activeCard = useRef<HTMLElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const sticky = useRef(true)
  const busy = ['starting', 'running', 'waiting'].includes(session.status)

  const pages = session.messages.filter((m) => m.step && m.step.kind !== 'answer')
  const [historyId, setHistoryId] = useState('')
  const latest = pages.at(-1)
  const selectedIndex = pages.findIndex((m) => m.id === historyId)
  const pageIndex = selectedIndex < 0 ? pages.length - 1 : selectedIndex
  const activePage = pages[pageIndex]
  const firstPageNumber = pages[0]?.step?.kind === 'overview' ? 0 : 1
  const stepNumber = pageIndex + firstPageNumber
  const viewingOverview = activePage?.step?.kind === 'overview'
  const previousPage = pages[pageIndex - 1]
  const firstVisiblePage = previousPage?.step?.kind === 'overview' ? previousPage : activePage
  const start = firstVisiblePage ? session.messages.indexOf(firstVisiblePage) : 0
  const next = pages[pageIndex + 1]
  let advanceLabel = 'Next step'
  if (viewingOverview) advanceLabel = 'Begin walkthrough'
  else if (!latest) advanceLabel = 'Request overview'
  else if (next) advanceLabel = 'Continue from latest'
  const visible = session.snapshot
    ? session.messages.slice(start, next ? session.messages.indexOf(next) : undefined)
    : session.messages
  const activeId = activePage?.id
  const previousStep = useRef<string | undefined>(undefined)
  const latestMessage = visible.at(-1)
  useLayoutEffect(() => {
    const element = scroll.current
    if (!element) return
    if (activeId && previousStep.current !== activeId) {
      activeCard.current?.scrollIntoView({ block: 'start' })
    } else if (sticky.current && latestMessage?.id !== activeId) {
      element.scrollTop = element.scrollHeight
    }
    previousStep.current = activeId
  }, [activeId, latestMessage])

  useEffect(() => {
    if (composer.current) {
      composer.current.style.height = 'auto'
      composer.current.style.height = `${Math.min(composer.current.scrollHeight, 200)}px`
    }
  }, [])
  useEffect(() => {
    composer.current?.focus()
  }, [])

  async function send() {
    if (busy || sending || session.settingsMigration || !draft.trim()) return
    const text =
      historyId && next && activePage?.step
        ? `About ${viewingOverview ? 'the PR overview' : `step ${stepNumber}`}, “${activePage.step.title}”: ${draft.trim()}`
        : draft.trim()
    setHistoryId('')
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

  function selectPage(id: string) {
    setHistoryId(id === latest?.id ? '' : id)
  }

  async function advance() {
    if (viewingOverview && next) {
      selectPage(next.id)
      return
    }
    setHistoryId('')
    setSending(true)
    await perform(() => api.nextStep(session.id))
    setSending(false)
  }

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
        <nav className="review-nav" aria-label="Walkthrough navigation">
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
          {!!pages.length && (
            <select
              aria-label="Walkthrough step"
              value={activeId}
              onChange={(e) => selectPage(e.target.value)}
            >
              {pages.map((m, i) => (
                <option key={m.id} value={m.id}>
                  {m.step?.kind === 'overview'
                    ? 'Overview'
                    : `${i + firstPageNumber}. ${m.step?.title}`}
                </option>
              ))}
            </select>
          )}
        </nav>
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
      <div
        className="transcript"
        ref={scroll}
        onScroll={() => {
          const element = scroll.current
          if (!element) return
          sticky.current = element.scrollHeight - element.scrollTop - element.clientHeight < 100
          setAtBottom(sticky.current)
        }}
      >
        <div className="transcript-inner">
          {visible.map((message) =>
            message.step ? (
              <StepCard
                key={message.id}
                ref={message.id === activeId ? activeCard : undefined}
                step={message.step}
                number={stepNumber}
                id={session.id}
                api={api}
                perform={perform}
              />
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
                  <summary>This step could not be displayed. View the agent’s response</summary>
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
          {busy && !session.interactions.length && (
            <div className="working-indicator">
              <Loader2 size={14} className="spin" />
              {session.status === 'starting'
                ? 'Connecting to your agent…'
                : `${agentNames[session.harness]} is working…`}
            </div>
          )}
          {session.error && (
            <div className="session-error" role="alert">
              <strong>The session needs attention</strong>
              <pre>{session.error}</pre>
              <p>Check your CLI login or configuration, then send a message to reconnect.</p>
            </div>
          )}
        </div>
      </div>
      {!atBottom && (
        <button
          type="button"
          className="jump-bottom secondary-button"
          onClick={() => {
            sticky.current = true
            scroll.current?.scrollTo({ top: scroll.current.scrollHeight, behavior: 'smooth' })
          }}
        >
          <ArrowDown size={14} />
          Latest activity
        </button>
      )}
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
          {session.snapshot && (viewingOverview || !latest?.step?.final) && (
            <button
              type="button"
              className="secondary-button"
              disabled={busy || sending || !!session.settingsMigration}
              onClick={() => void advance()}
            >
              {advanceLabel}
            </button>
          )}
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
