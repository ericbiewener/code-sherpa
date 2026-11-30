import { Heading, Select, TextField } from '@radix-ui/themes'
import { Label } from 'radix-ui'
import { useState } from 'react'
import type { WalkthroughSettings as Settings } from '../../shared/types'
import { walkthroughSettingsSchema } from '../../shared/validation'
import { ErrorNotice, SelectField } from './controls'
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
        <Heading as="h2" size="4" id="checkout-settings-heading">
          Checkout settings
        </Heading>
      </header>
      <div className="walkthrough-form">
        <Label.Root>
          Checkout directory
          <TextField.Root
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
          {directory.error && <ErrorNotice>{directory.error}</ErrorNotice>}
        </Label.Root>
        <Label.Root>
          Worktree naming convention
          <TextField.Root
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
          {template.error && <ErrorNotice>{template.error}</ErrorNotice>}
        </Label.Root>
        <Label.Root>
          Repository search depth
          <SelectField
            label="Repository search depth"
            value={String(depth.value)}
            onValueChange={(value) => void depth.save(value)}
            disabled={disabled}
          >
            <Select.Item value="1">1 — immediate subdirectories</Select.Item>
            <Select.Item value="2">2 — include organization folders</Select.Item>
            <Select.Item value="3">3 levels</Select.Item>
            <Select.Item value="4">4 levels</Select.Item>
          </SelectField>
          {depth.error && <ErrorNotice>{depth.error}</ErrorNotice>}
        </Label.Root>
      </div>
    </section>
  )
}
