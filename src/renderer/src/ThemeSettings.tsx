import { ChevronRightIcon, CodeIcon, EnterIcon, Pencil1Icon, PlusIcon } from '@radix-ui/react-icons'
import {
  AlertDialog,
  Button,
  Flex,
  Grid,
  Heading,
  Select,
  TextField,
  Tooltip,
} from '@radix-ui/themes'
import { Accordion, Label } from 'radix-ui'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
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
import { ErrorNotice, SelectField } from './controls'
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
        <Heading as="h2" size="4" id="appearance-heading">
          Appearance
        </Heading>
        <Flex align="center" gap="2">
          <Tooltip
            side="bottom"
            align="end"
            maxWidth="min(32ch, var(--radix-tooltip-content-available-width))"
            content="To import your current VS Code setup, run Developer: Generate Color Theme From Current Settings in its Command Palette and save the JSON."
          >
            <Button
              variant="surface"
              type="button"
              disabled={actionsDisabled}
              onClick={() =>
                void run(async () => {
                  const draft = await onImport()
                  if (draft) edit(draft)
                })
              }
            >
              <EnterIcon width={16} height={16} /> Import VS Code theme
            </Button>
          </Tooltip>
          <Button
            variant="surface"
            type="button"
            disabled={actionsDisabled}
            onClick={() =>
              edit({ base: custom?.base ?? active.id, name: '', colors: custom?.colors ?? {} })
            }
          >
            <PlusIcon width={16} height={16} /> New theme
          </Button>
        </Flex>
      </header>
      <Grid className="theme-choice">
        <Label.Root htmlFor="active-theme">Color theme</Label.Root>
        <Flex align="center" gap="2">
          <SelectField
            id="active-theme"
            disabled={actionsDisabled}
            value={active.id}
            onValueChange={(id) => void change({ action: 'select', id })}
          >
            {(['dark', 'light'] as const).map((scheme) => (
              <Select.Group key={scheme}>
                <Select.Label>Built-in {scheme} themes</Select.Label>
                {builtInThemes
                  .filter((theme) => colorScheme(theme.colors) === scheme)
                  .map((theme) => (
                    <Select.Item key={theme.id} value={theme.id}>
                      {theme.name}
                    </Select.Item>
                  ))}
              </Select.Group>
            ))}
            {!!appearance?.customThemes?.length && (
              <Select.Group>
                <Select.Label>My themes</Select.Label>
                {appearance.customThemes.map((theme) => (
                  <Select.Item key={theme.id} value={theme.id}>
                    {theme.name}
                  </Select.Item>
                ))}
              </Select.Group>
            )}
          </SelectField>
          {custom && (
            <Button
              variant="surface"
              type="button"
              disabled={disabled || busy || !!editing}
              onClick={() => edit(custom)}
            >
              <Pencil1Icon width={14} height={14} /> Edit theme
            </Button>
          )}
        </Flex>
      </Grid>
      {editing && (
        <ThemeEditor
          initial={editing}
          disabled={disabled || busy}
          onCancel={() => edit()}
          onChange={change}
        />
      )}
      {error && <ErrorNotice>{error}</ErrorNotice>}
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
  const [openGroups, setOpenGroups] = useState(['Interface'])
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
        if (event.key === 'Escape' && !event.defaultPrevented && !disabled) onCancel()
      }}
    >
      <fieldset disabled={disabled}>
        <legend>{draft.id ? 'Edit theme' : 'New theme'}</legend>
        <Label.Root className="theme-name">
          Theme name
          <TextField.Root
            ref={nameInput}
            value={draft.name}
            maxLength={80}
            required
            pattern=".*\S.*"
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </Label.Root>
        <ThemePreview colors={preview} />
        <Accordion.Root type="multiple" value={openGroups} onValueChange={setOpenGroups}>
          {Object.entries(colorGroups).map(([group, labels]) => (
            <Accordion.Item className="theme-group" key={group} value={group}>
              <Accordion.Header asChild>
                <Heading as="h3" size="2">
                  <Accordion.Trigger asChild>
                    <Button variant="ghost" className="disclosure-trigger">
                      {group}
                      <ChevronRightIcon aria-hidden="true" />
                    </Button>
                  </Accordion.Trigger>
                </Heading>
              </Accordion.Header>
              <Accordion.Content
                className="disclosure-content"
                forceMount
                onInvalidCapture={() => {
                  // Reveal invalid fields before Chromium tries to focus them.
                  if (!openGroups.includes(group))
                    flushSync(() => setOpenGroups((groups) => [...groups, group]))
                }}
              >
                <Grid className="theme-fields">
                  {Object.entries(labels).map(([key, label]) => {
                    const token = key as ColorToken
                    const value = draft.colors[token] ?? base.colors[token]
                    const update = (color: string) =>
                      setDraft({ ...draft, colors: { ...draft.colors, [token]: color } })
                    return (
                      <div key={token} className="theme-field">
                        <Label.Root htmlFor={`theme-${token}`}>{label}</Label.Root>
                        <Flex className="color-inputs">
                          <input
                            type="color"
                            aria-label={`Pick ${label.toLowerCase()} color`}
                            value={preview[token]}
                            onChange={(event) => update(event.target.value)}
                          />
                          <Tooltip content="Use a six-digit hex color, such as #667788">
                            <TextField.Root
                              id={`theme-${token}`}
                              spellCheck={false}
                              autoComplete="off"
                              value={value}
                              pattern="#[0-9a-fA-F]{6}"
                              required
                              onChange={(event) => update(event.target.value)}
                            />
                          </Tooltip>
                        </Flex>
                      </div>
                    )
                  })}
                </Grid>
              </Accordion.Content>
            </Accordion.Item>
          ))}
        </Accordion.Root>
        <Flex align="center" justify="end" gap="2" className="theme-editor-actions">
          {draft.id && (
            <AlertDialog.Root>
              <AlertDialog.Trigger>
                <Button type="button" variant="ghost" className="theme-delete">
                  Delete theme
                </Button>
              </AlertDialog.Trigger>
              <AlertDialog.Content maxWidth="390px">
                <AlertDialog.Title>Delete theme</AlertDialog.Title>
                <AlertDialog.Description>
                  Delete “{initial.name}” and switch to {base.name}?
                </AlertDialog.Description>
                <Flex justify="end" gap="2" mt="4">
                  <AlertDialog.Cancel>
                    <Button variant="surface">Keep theme</Button>
                  </AlertDialog.Cancel>
                  <AlertDialog.Action>
                    <Button
                      onClick={() => draft.id && void onChange({ action: 'delete', id: draft.id })}
                    >
                      Confirm delete
                    </Button>
                  </AlertDialog.Action>
                </Flex>
              </AlertDialog.Content>
            </AlertDialog.Root>
          )}
          <Button variant="surface" type="button" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="solid" type="submit">
            Save and apply
          </Button>
        </Flex>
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
          <CodeIcon width={14} height={14} /> <code>config.ts</code>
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
