import { Settings, X } from 'lucide-react'

export function Navigation({
  settingsOpen,
  disabled,
  onToggleSettings,
}: {
  settingsOpen: boolean
  disabled: boolean
  onToggleSettings: () => void
}) {
  const Icon = settingsOpen ? X : Settings
  const label = settingsOpen ? 'Close settings' : 'Open settings'

  return (
    <header className="app-header">
      <span className="app-name">Code Sherpa</span>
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
