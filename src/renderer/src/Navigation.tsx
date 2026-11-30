import { ArrowLeftIcon, Cross2Icon, GearIcon } from '@radix-ui/react-icons'
import { IconButton, Link, Tooltip } from '@radix-ui/themes'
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
  const Icon = settingsOpen ? Cross2Icon : GearIcon
  const label = settingsOpen ? 'Close settings' : 'Open settings'

  return (
    <header className={session ? 'app-header review-nav' : 'app-header'}>
      {session ? (
        <>
          <Tooltip content="Back to walkthroughs">
            <IconButton
              variant="ghost"
              type="button"
              aria-label="Walkthroughs"
              disabled={disabled}
              onClick={onBack}
            >
              <ArrowLeftIcon width={18} height={18} aria-hidden="true" />
            </IconButton>
          </Tooltip>
          {session.snapshot && (
            <>
              <Tooltip content={session.snapshot.title}>
                <strong className="review-title">{session.snapshot.title}</strong>
              </Tooltip>
              <Tooltip content="Open checkout directory in VS Code">
                <IconButton
                  variant="ghost"
                  type="button"
                  aria-label="Open checkout in VS Code"
                  onClick={() => onOpenCheckout(session.id)}
                >
                  <span className="vscode-logo" aria-hidden="true" />
                </IconButton>
              </Tooltip>
            </>
          )}
          {session.prUrl && (
            <Tooltip content={session.prUrl}>
              <Link
                className="review-url"
                href={session.prUrl}
                onClick={(event) => {
                  event.preventDefault()
                  onOpenPullRequest(event.currentTarget.href)
                }}
              >
                {session.prUrl}
              </Link>
            </Tooltip>
          )}
        </>
      ) : (
        <span className="app-name">Code Sherpa</span>
      )}
      <Tooltip content={label}>
        <IconButton
          variant="ghost"
          type="button"
          className="settings-toggle"
          aria-label={label}
          aria-expanded={settingsOpen}
          disabled={disabled}
          onClick={onToggleSettings}
        >
          <Icon width={20} height={20} aria-hidden="true" />
        </IconButton>
      </Tooltip>
    </header>
  )
}
