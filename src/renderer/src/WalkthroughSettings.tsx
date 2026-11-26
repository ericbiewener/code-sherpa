import { useEffect, useState } from 'react'
import type { WalkthroughSettings as Settings } from '../../shared/types'
import { walkthroughSettingsSchema } from '../../shared/validation'
import { cleanError } from './ui'

export function WalkthroughSettings({
  settings,
  disabled,
  onSave,
}: {
  settings?: Settings
  disabled: boolean
  onSave: (settings: Settings) => Promise<void>
}) {
  const [directory, setDirectory] = useState(settings?.checkoutDirectory ?? '')
  const [template, setTemplate] = useState(settings?.worktreeNameTemplate ?? '')
  const [depth, setDepth] = useState(settings?.searchDepth ?? 1)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    setDirectory(settings?.checkoutDirectory ?? '')
    setTemplate(settings?.worktreeNameTemplate ?? '')
    setDepth(settings?.searchDepth ?? 1)
  }, [settings?.checkoutDirectory, settings?.worktreeNameTemplate, settings?.searchDepth])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    setSaved(false)
    const result = walkthroughSettingsSchema.safeParse({
      checkoutDirectory: directory.trim() || undefined,
      worktreeNameTemplate: template.trim() || undefined,
      searchDepth: depth,
    })
    if (!result.success) {
      setError(result.error.issues[0].message)
      return
    }
    try {
      await onSave(result.data)
      setSaved(true)
    } catch (error) {
      setError(cleanError(error))
    }
  }

  return (
    <section className="checkout-settings" aria-labelledby="checkout-settings-heading">
      <header className="settings-section-heading">
        <h2 id="checkout-settings-heading">Checkout settings</h2>
      </header>
      <form
        className="walkthrough-form"
        onSubmit={(event) => void save(event)}
        onChange={() => setSaved(false)}
      >
        <label>
          Checkout directory
          <input
            aria-label="Checkout directory"
            aria-describedby="checkout-directory-hint"
            value={directory}
            onChange={(event) => setDirectory(event.target.value)}
            placeholder="~/Repos"
            disabled={disabled}
            spellCheck={false}
          />
          <span className="settings-hint" id="checkout-directory-hint">
            Reuse a clean checkout at the PR commit, or create a worktree here. Leave blank to use
            app storage.
          </span>
        </label>
        <label>
          Worktree naming convention
          <input
            aria-label="Worktree naming convention"
            aria-describedby="worktree-name-hint"
            value={template}
            onChange={(event) => setTemplate(event.target.value)}
            placeholder="{repo}.{branch}"
            disabled={disabled}
            spellCheck={false}
          />
          <span className="settings-hint" id="worktree-name-hint">
            Use {'{repo}'}, {'{branch}'}, {'{owner}'}, or {'{pr}'}. Branch slashes become hyphens.
          </span>
        </label>
        <label>
          Repository search depth
          <select
            aria-label="Repository search depth"
            value={depth}
            onChange={(event) => setDepth(Number(event.target.value))}
            disabled={disabled}
          >
            <option value={1}>1 — immediate subdirectories</option>
            <option value={2}>2 — include organization folders</option>
            <option value={3}>3 levels</option>
            <option value={4}>4 levels</option>
          </select>
        </label>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        {saved && (
          <p className="settings-hint" role="status">
            Checkout settings saved.
          </p>
        )}
        <div className="walkthrough-actions">
          <button type="submit" className="secondary-button" disabled={disabled}>
            Save checkout settings
          </button>
        </div>
      </form>
    </section>
  )
}
