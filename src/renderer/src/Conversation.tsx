import {
  ArrowUpIcon,
  CheckIcon,
  CodeIcon,
  Cross2Icon,
  InfoCircledIcon,
  KeyboardIcon,
  LockClosedIcon,
  QuestionMarkCircledIcon,
  StopIcon,
} from '@radix-ui/react-icons'
import {
  Button,
  Callout,
  Card,
  Flex,
  IconButton,
  Select,
  Spinner,
  TextArea,
  TextField,
} from '@radix-ui/themes'
import { Label, ToggleGroup } from 'radix-ui'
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
import { Disclosure, SelectField } from './controls'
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

export function Conversation({ session, profiles, api, draft, onDraft, perform }: Props) {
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
    <Button
      variant="surface"
      type="button"
      disabled={busy || sending || !!session.settingsMigration}
      onClick={() => (firstStep ? jumpToPage(firstStep.id) : void advance())}
    >
      Begin walkthrough
    </Button>
  )
  const advanceButton =
    session.snapshot &&
    (viewingOverview
      ? beginButton
      : !latest?.final && (
          <Button
            variant="surface"
            type="button"
            disabled={busy || sending || !!session.settingsMigration}
            onClick={() => void advance()}
          >
            {!latest ? 'Request overview' : readingHistory ? 'Continue from latest' : 'Next step'}
          </Button>
        ))

  return (
    <div className={session.snapshot ? 'conversation guided-review' : 'conversation'}>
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
          <Disclosure label="Previous command">
            <code className="legacy-command">{session.settingsMigration.command}</code>
            <ul>
              {[...new Set(session.settingsMigration.issues)].map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </Disclosure>
          <Label.Root>
            Resume with settings
            <SelectField
              label="Resume with settings"
              required
              placeholder="Choose settings"
              value={replacementProfile}
              onValueChange={setReplacementProfile}
            >
              {profiles
                .filter((profile) => profile.harness === session.harness && !profile.migration)
                .map((profile) => (
                  <Select.Item key={profile.id} value={profile.id}>
                    {profile.name}
                  </Select.Item>
                ))}
            </SelectField>
          </Label.Root>
          <Button variant="solid" type="submit" disabled={!replacementProfile}>
            Use these settings
          </Button>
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
                      <Disclosure
                        key={message.id}
                        className="step-format-error"
                        label="This step could not be displayed. View the agent’s response"
                      >
                        <pre>{message.text}</pre>
                        <Button
                          variant="surface"
                          type="button"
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
                        </Button>
                      </Disclosure>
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
                  <Flex className="working-indicator">
                    <Spinner size="1" />
                    {session.status === 'starting'
                      ? 'Connecting to your agent…'
                      : `${agentNames[session.harness]} is working…`}
                  </Flex>
                )}
                {index === sections.length - 1 && session.error && (
                  <Callout.Root className="session-error" role="alert">
                    <div>
                      <strong>The session needs attention</strong>
                      <pre>{session.error}</pre>
                      <p>
                        Check your CLI login or configuration, then send a message to reconnect.
                      </p>
                    </div>
                  </Callout.Root>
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
        <Flex align="center" gap="3">
          <div className={`composer ${busy ? 'busy' : ''}`}>
            <TextArea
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
            <Flex align="center" justify="between" gap="3" mt="2" className="composer-bottom">
              <span>
                <AgentIcon harness={session.harness} size={14} />
                {session.model ?? agentNames[session.harness]}
              </span>
              {busy ? (
                <Button
                  variant="ghost"
                  type="button"
                  className="stop-button"
                  aria-label="Stop turn"
                  onClick={() => void perform(() => api.interrupt(session.id))}
                >
                  <StopIcon width={12} height={12} fill="currentColor" />
                  Stop
                </Button>
              ) : (
                <IconButton
                  variant="solid"
                  type="button"
                  className="send-button"
                  aria-label="Send message"
                  disabled={!draft.trim() || sending || !!session.settingsMigration}
                  onClick={() => void send()}
                >
                  <ArrowUpIcon width={19} height={19} />
                </IconButton>
              )}
            </Flex>
          </div>
          {advanceButton}
        </Flex>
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
        <InfoCircledIcon width={13} height={13} />
        <span>{message.text}</span>
      </div>
    )
  if (message.role === 'tool')
    return (
      <Disclosure
        className={`tool-message ${message.state}`}
        label={
          <>
            {message.state === 'running' ? (
              <Spinner size="1" />
            ) : message.state === 'error' ? (
              <Cross2Icon width={14} height={14} />
            ) : (
              <CheckIcon width={14} height={14} />
            )}
            <span>{message.title || 'Tool result'}</span>
            {message.input && <code>{toolSummary(message.input)}</code>}
          </>
        }
      >
        <div className="tool-body">
          {message.input && (
            <>
              <Flex className="tool-label">
                <KeyboardIcon width={12} height={12} />
                INPUT
              </Flex>
              <pre>{message.input}</pre>
            </>
          )}
          {message.text && (
            <>
              <Flex className="tool-label">
                <CodeIcon width={12} height={12} />
                OUTPUT
              </Flex>
              <pre>{message.text}</pre>
            </>
          )}
          {!message.text && !message.input && (
            <p>{message.state === 'running' ? 'Waiting for output…' : 'No output returned.'}</p>
          )}
        </div>
      </Disclosure>
    )
  if (!message.text && message.role === 'assistant') return null
  return (
    <article className={`message ${message.role}`}>
      <Flex className="message-meta">
        {message.role === 'assistant' && (
          <span>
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
      </Flex>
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
    <Card asChild variant="classic">
      <section
        className="interaction-card"
        aria-label={isQuestion ? 'Agent question' : 'Approval request'}
      >
        <Flex className="interaction-heading">
          {isQuestion ? (
            <QuestionMarkCircledIcon width={18} height={18} />
          ) : (
            <LockClosedIcon width={18} height={18} />
          )}
          <strong>{interaction.title}</strong>
          <span>YOUR INPUT</span>
        </Flex>
        {interaction.detail && <pre className="interaction-detail">{interaction.detail}</pre>}
        {interaction.questions?.map((q) => (
          <div className="question" key={q.id}>
            <Label.Root htmlFor={`question-${interaction.id}-${q.id}`}>{q.label}</Label.Root>
            {q.options && (
              <ToggleGroup.Root
                className="question-options"
                aria-label={q.label}
                disabled={busy}
                {...(q.multiple
                  ? {
                      type: 'multiple' as const,
                      value: (answers[q.id] ?? '').split(', ').filter(Boolean),
                      onValueChange: (values: string[]) =>
                        setAnswers((old) => ({ ...old, [q.id]: values.join(', ') })),
                    }
                  : {
                      type: 'single' as const,
                      value: answers[q.id] ?? '',
                      onValueChange: (value: string) => {
                        if (value) setAnswers((old) => ({ ...old, [q.id]: value }))
                      },
                    })}
              >
                {q.options.map((option) => (
                  <ToggleGroup.Item key={option} value={option} asChild>
                    <Button variant="surface" size="1">
                      {option}
                    </Button>
                  </ToggleGroup.Item>
                ))}
              </ToggleGroup.Root>
            )}
            {q.multiline ? (
              <TextArea
                id={`question-${interaction.id}-${q.id}`}
                resize="vertical"
                rows={5}
                value={answers[q.id] ?? ''}
                onChange={(e) => setAnswers((old) => ({ ...old, [q.id]: e.target.value }))}
                disabled={busy}
              />
            ) : (
              <TextField.Root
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
        <Flex justify="end" gap="2" mt="4">
          <Button
            variant="surface"
            type="button"
            disabled={busy}
            onClick={() => void respond(false)}
          >
            {isQuestion ? 'Cancel' : 'Deny'}
          </Button>
          <Button
            variant="solid"
            type="button"
            disabled={
              busy || (isQuestion && interaction.questions?.some((q) => !answers[q.id]?.trim()))
            }
            onClick={() => void respond(true)}
          >
            {busy && <Spinner size="1" />}
            {isQuestion ? 'Send answer' : (interaction.approveLabel ?? 'Allow once')}
          </Button>
        </Flex>
      </section>
    </Card>
  )
}
