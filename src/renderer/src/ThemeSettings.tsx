import { FileCode2, FileInput, Pencil, Plus } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import {
  type Appearance,
  builtInThemes,
  type ColorToken,
  type CustomTheme,
  colorGroups,
  colorScheme,
  colorTokens,
  defaultTheme,
  findBuiltIn,
  hexColor,
  resolveTheme,
  type ThemeChange,
  type ThemeColors,
} from '../../shared/themes'
import { themeVariables } from './theme'
import { cleanError } from './ui'

type Draft = Omit<CustomTheme, 'id'> & { id?: string }

export function ThemeSettings({
  appearance,
  disabled,
  onChange,
  onImport,
}: {
  appearance?: Appearance
  disabled: boolean
  onChange: (change: ThemeChange) => Promise<void>
  onImport: () => Promise<Omit<CustomTheme, 'id'> | null>
}) {
  const active = resolveTheme(appearance)
  const custom = appearance?.customThemes?.find((theme) => theme.id === active.id)
  const [editing, setEditing] = useState<Draft>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function edit(next?: Draft) {
    setEditing(next)
    setError('')
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(cleanError(cause))
    } finally {
      setBusy(false)
    }
  }

  function change(input: ThemeChange) {
    return run(async () => {
      await onChange(input)
      edit()
    })
  }

  const actionsDisabled = disabled || busy || !!editing
  return (
    <section className="theme-settings" aria-labelledby="appearance-heading">
      <header className="settings-section-heading">
        <h2 id="appearance-heading">Appearance</h2>
        <div className="theme-choice-controls">
          <button
            type="button"
            className="secondary-button"
            aria-describedby="theme-import-tip"
            {...{ interestfor: 'theme-import-tip' }}
            disabled={actionsDisabled}
            onClick={() =>
              void run(async () => {
                const draft = await onImport()
                if (draft) edit(draft)
              })
            }
          >
            <FileInput size={16} /> Import VS Code theme
          </button>
          <span id="theme-import-tip" role="tooltip" popover="hint">
            To import your current VS Code setup, run Developer: Generate Color Theme From Current
            Settings in its Command Palette and save the JSON.
          </span>
          <button
            type="button"
            className="secondary-button"
            disabled={actionsDisabled}
            onClick={() =>
              edit({ base: custom?.base ?? active.id, name: '', colors: custom?.colors ?? {} })
            }
          >
            <Plus size={16} /> New theme
          </button>
        </div>
      </header>
      <div className="theme-choice">
        <label htmlFor="active-theme">Color theme</label>
        <div className="theme-choice-controls">
          <select
            id="active-theme"
            disabled={actionsDisabled}
            value={active.id}
            onChange={(event) => void change({ action: 'select', id: event.target.value })}
          >
            {(['dark', 'light'] as const).map((scheme) => (
              <optgroup key={scheme} label={`Built-in ${scheme} themes`}>
                {builtInThemes
                  .filter((theme) => colorScheme(theme.colors) === scheme)
                  .map((theme) => (
                    <option key={theme.id} value={theme.id}>
                      {theme.name}
                    </option>
                  ))}
              </optgroup>
            ))}
            {!!appearance?.customThemes?.length && (
              <optgroup label="My themes">
                {appearance.customThemes.map((theme) => (
                  <option key={theme.id} value={theme.id}>
                    {theme.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {custom && (
            <button
              type="button"
              className="secondary-button"
              disabled={disabled || busy || !!editing}
              onClick={() => edit(custom)}
            >
              <Pencil size={14} /> Edit theme
            </button>
          )}
        </div>
      </div>
      {editing && (
        <ThemeEditor
          initial={editing}
          disabled={disabled || busy}
          onCancel={() => edit()}
          onChange={change}
        />
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}

function ThemeEditor({
  initial,
  disabled,
  onChange,
  onCancel,
}: {
  initial: Draft
  disabled: boolean
  onChange: (change: ThemeChange) => Promise<void>
  onCancel: () => void
}) {
  const [draft, setDraft] = useState(initial)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const nameInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    nameInput.current?.focus()
  }, [])
  const base = findBuiltIn(draft.base) ?? defaultTheme
  const preview = { ...base.colors }
  for (const token of colorTokens) {
    const value = draft.colors[token]
    if (value && hexColor.test(value)) preview[token] = value
  }

  function save(event: FormEvent) {
    event.preventDefault()
    if (disabled) return
    const colors = Object.fromEntries(
      Object.entries(draft.colors).filter(
        ([token, value]) => value.toLowerCase() !== base.colors[token as ColorToken],
      ),
    )
    const theme = { base: base.id, name: draft.name.trim(), colors }
    void onChange(
      draft.id
        ? { action: 'update', theme: { ...theme, id: draft.id } }
        : { action: 'create', theme },
    )
  }

  return (
    <form
      className="theme-editor"
      onSubmit={save}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !disabled) onCancel()
      }}
    >
      <fieldset disabled={disabled}>
        <legend>{draft.id ? 'Edit theme' : 'New theme'}</legend>
        <label className="theme-name">
          Theme name
          <input
            ref={nameInput}
            value={draft.name}
            maxLength={80}
            required
            pattern=".*\S.*"
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </label>
        <ThemePreview colors={preview} />
        {Object.entries(colorGroups).map(([group, labels]) => (
          <details className="theme-group" key={group} open={group === 'Interface'}>
            <summary>{group}</summary>
            <div className="theme-fields">
              {Object.entries(labels).map(([key, label]) => {
                const token = key as ColorToken
                const value = draft.colors[token] ?? base.colors[token]
                const update = (color: string) =>
                  setDraft({ ...draft, colors: { ...draft.colors, [token]: color } })
                return (
                  <div key={token} className="theme-field">
                    <label htmlFor={`theme-${token}`}>{label}</label>
                    <div className="color-inputs">
                      <input
                        type="color"
                        aria-label={`Pick ${label.toLowerCase()} color`}
                        value={preview[token]}
                        onChange={(event) => update(event.target.value)}
                      />
                      <input
                        id={`theme-${token}`}
                        spellCheck={false}
                        autoComplete="off"
                        value={value}
                        pattern="#[0-9a-fA-F]{6}"
                        required
                        title="Use a six-digit hex color, such as #667788"
                        onChange={(event) => update(event.target.value)}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </details>
        ))}
        <div className="theme-editor-actions">
          {draft.id && (
            <button className="theme-delete" type="button" onClick={() => setConfirmDelete(true)}>
              Delete theme
            </button>
          )}
          <button type="button" className="secondary-button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary-button">
            Save and apply
          </button>
        </div>
        {confirmDelete && draft.id && (
          <div className="theme-confirm">
            <p>
              Delete “{initial.name}” and switch to {base.name}?
            </p>
            <button
              type="button"
              className="secondary-button"
              onClick={() => setConfirmDelete(false)}
            >
              Keep theme
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => draft.id && void onChange({ action: 'delete', id: draft.id })}
            >
              Confirm delete
            </button>
          </div>
        )}
      </fieldset>
    </form>
  )
}

function ThemePreview({ colors }: { colors: ThemeColors }) {
  return (
    <figure
      className="theme-preview"
      style={{ ...themeVariables(colors), colorScheme: colorScheme(colors) }}
      aria-label="Theme preview"
    >
      <figcaption>
        <span>Preview</span>
        <strong>Update retry settings</strong>
      </figcaption>
      <div className="reference-card">
        <div className="theme-preview-file">
          <FileCode2 size={14} /> <code>config.ts</code>
        </div>
        <code>
          <span className="code-line" style={{ color: 'var(--syntax-comment)' }}>
            <span className="line-sign" />
            {'// Retry failed requests'}
          </span>
          <span className="code-line remove">
            <span className="line-sign">−</span>
            <span style={{ color: 'var(--syntax-keyword)' }}>const</span> retries ={' '}
            <span style={{ color: 'var(--syntax-constant)' }}>1</span>
          </span>
          <span className="code-line add">
            <span className="line-sign">+</span>
            <span style={{ color: 'var(--syntax-keyword)' }}>const</span> retries ={' '}
            <mark>
              <span style={{ color: 'var(--syntax-constant)' }}>3</span>
            </mark>
          </span>
        </code>
      </div>
    </figure>
  )
}
