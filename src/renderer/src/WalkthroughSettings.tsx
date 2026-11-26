import { useState } from 'react'
import type { WalkthroughSettings as Settings } from '../../shared/types'
import { walkthroughSettingsSchema } from '../../shared/validation'
import { cleanError } from './ui'

type SaveChange = (change: Settings) => Promise<void>

function useCheckoutField(key: keyof Settings, savedValue: string | number, onSave: SaveChange) {
  const [draft, setDraft] = useState<{ value: string; error?: string }>()

  async function save(value: string) {
    const submitted = { value }
    setDraft(submitted)
    const result = walkthroughSettingsSchema.safeParse({
      [key]: key === 'searchDepth' ? Number(value) : value.trim() || undefined,
    })
    let error: string | undefined
    if (result.success) {
      try {
        await onSave(result.data)
      } catch (cause) {
        error = cleanError(cause)
      }
    } else {
      error = result.error.issues[0].message
    }
    // A completed save should only clear the draft it submitted.
    setDraft((current) => {
      if (current !== submitted) return current
      return error ? { value, error } : undefined
    })
  }

  return {
    value: draft?.value ?? savedValue,
    error: draft?.error,
    edit: (value: string) => setDraft({ value }),
    saveOnBlur: () => {
      if (draft) void save(draft.value)
    },
    save,
  }
}

export function WalkthroughSettings({
  settings,
  disabled,
  onSave,
}: {
  settings?: Settings
  disabled: boolean
  onSave: SaveChange
}) {
  const directory = useCheckoutField('checkoutDirectory', settings?.checkoutDirectory ?? '', onSave)
  const template = useCheckoutField(
    'worktreeNameTemplate',
    settings?.worktreeNameTemplate ?? '',
    onSave,
  )
  const depth = useCheckoutField('searchDepth', settings?.searchDepth ?? 1, onSave)

  return (
    <section className="checkout-settings" aria-labelledby="checkout-settings-heading">
      <header className="settings-section-heading">
        <h2 id="checkout-settings-heading">Checkout settings</h2>
      </header>
      <div className="walkthrough-form">
        <label>
          Checkout directory
          <input
            aria-label="Checkout directory"
            aria-describedby="checkout-directory-hint"
            aria-invalid={!!directory.error}
            value={directory.value}
            onChange={(event) => directory.edit(event.target.value)}
            onBlur={directory.saveOnBlur}
            placeholder="~/Repos"
            disabled={disabled}
            spellCheck={false}
          />
          <span className="settings-hint" id="checkout-directory-hint">
            Reuse a clean checkout at the PR commit, or create a worktree here. Leave blank to use
            app storage.
          </span>
          {directory.error && (
            <span className="inline-error" role="alert">
              {directory.error}
            </span>
          )}
        </label>
        <label>
          Worktree naming convention
          <input
            aria-label="Worktree naming convention"
            aria-describedby="worktree-name-hint"
            aria-invalid={!!template.error}
            value={template.value}
            onChange={(event) => template.edit(event.target.value)}
            onBlur={template.saveOnBlur}
            placeholder="{repo}.{branch}"
            disabled={disabled}
            spellCheck={false}
          />
          <span className="settings-hint" id="worktree-name-hint">
            Use {'{repo}'}, {'{branch}'}, {'{owner}'}, or {'{pr}'}. Branch slashes become hyphens.
          </span>
          {template.error && (
            <span className="inline-error" role="alert">
              {template.error}
            </span>
          )}
        </label>
        <label>
          Repository search depth
          <select
            aria-label="Repository search depth"
            value={depth.value}
            onChange={(event) => void depth.save(event.target.value)}
            disabled={disabled}
          >
            <option value={1}>1 — immediate subdirectories</option>
            <option value={2}>2 — include organization folders</option>
            <option value={3}>3 levels</option>
            <option value={4}>4 levels</option>
          </select>
          {depth.error && (
            <span className="inline-error" role="alert">
              {depth.error}
            </span>
          )}
        </label>
      </div>
    </section>
  )
}
