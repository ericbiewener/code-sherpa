import { ChatBubbleIcon, CommitIcon } from '@radix-ui/react-icons'
import { Button, Heading } from '@radix-ui/themes'
import { useId } from 'react'
import type { Session } from '../../shared/types'
import { agentNames, statusLabels } from './ui'

export function SessionHistory({
  sessions,
  title,
  label,
  busy,
  onResume,
}: {
  sessions: Session[]
  title: string
  label: string
  busy: boolean
  onResume: (id: string) => void
}) {
  const titleId = useId()
  if (!sessions.length) return null
  return (
    <section className="session-history" aria-labelledby={titleId}>
      <Heading as="h2" size="4" id={titleId}>
        {title}
      </Heading>
      <ul aria-label={label}>
        {sessions.map((session) => {
          const Icon = session.prUrl ? CommitIcon : ChatBubbleIcon
          return (
            <li key={session.id}>
              <Button
                variant="ghost"
                type="button"
                className="session-resume"
                disabled={busy}
                onClick={() => onResume(session.id)}
              >
                <Icon width={18} height={18} />
                <span className="session-summary">
                  <strong>{session.title}</strong>
                  <span>
                    {session.settings?.name || session.profileName || agentNames[session.harness]}
                    {' · '}
                    <time dateTime={new Date(session.updatedAt).toISOString()}>
                      {new Date(session.updatedAt).toLocaleString()}
                    </time>
                  </span>
                </span>
                {session.status !== 'idle' && (
                  <span className="session-history-status" data-status={session.status}>
                    {statusLabels[session.status]}
                  </span>
                )}
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
