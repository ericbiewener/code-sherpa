import { ArrowLeft, Settings, X } from 'lucide-react'
import type { Session } from '../../shared/types'

export function Navigation({
  session,
  settingsOpen,
  disabled,
  onBack,
  onOpenCheckout,
  onOpenPullRequest,
  onToggleSettings,
}: {
  session?: Session
  settingsOpen: boolean
  disabled: boolean
  onBack: () => void
  onOpenCheckout: (id: string) => void
  onOpenPullRequest: (url: string) => void
  onToggleSettings: () => void
}) {
  const Icon = settingsOpen ? X : Settings
  const label = settingsOpen ? 'Close settings' : 'Open settings'

  return (
    <header className={session ? 'app-header review-nav' : 'app-header'}>
      {session ? (
        <>
          <button
            type="button"
            className="icon-button"
            aria-label="Walkthroughs"
            title="Back to walkthroughs"
            disabled={disabled}
            onClick={onBack}
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          {session.snapshot && (
            <>
              <strong className="review-title" title={session.snapshot.title}>
                {session.snapshot.title}
              </strong>
              <button
                type="button"
                className="icon-button"
                aria-label="Open checkout in VS Code"
                title="Open checkout directory in VS Code"
                onClick={() => onOpenCheckout(session.id)}
              >
                <span className="vscode-logo" aria-hidden="true" />
              </button>
            </>
          )}
          {session.prUrl && (
            <a
              className="review-url"
              href={session.prUrl}
              title={session.prUrl}
              onClick={(event) => {
                event.preventDefault()
                onOpenPullRequest(event.currentTarget.href)
              }}
            >
              {session.prUrl}
            </a>
          )}
        </>
      ) : (
        <span className="app-name">Code Sherpa</span>
      )}
      <button
        type="button"
        className="icon-button settings-toggle"
        aria-label={label}
        title={label}
        aria-expanded={settingsOpen}
        disabled={disabled}
        onClick={onToggleSettings}
      >
        <Icon size={20} aria-hidden="true" />
      </button>
    </header>
  )
}
