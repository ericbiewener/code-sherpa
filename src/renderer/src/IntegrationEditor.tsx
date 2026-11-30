import { Button, Flex, Grid, Select, Spinner, TextField } from '@radix-ui/themes'
import { Label } from 'radix-ui'
import { useEffect, useRef, useState } from 'react'
import {
  type AgentProfile,
  type AgentSettings,
  agentConfigDirectories,
  agentNames,
  claudeEfforts,
  codexEfforts,
  type Harness,
  harnesses,
  piThinkingLevels,
} from '../../shared/types'
import { agentSettingsSchema } from '../../shared/validation'
import { Disclosure, ErrorNotice, SelectField } from './controls'
import { cleanError } from './ui'

export function IntegrationEditor({
  profile,
  focusName = false,
  busy,
  onSave,
  onCancel,
}: {
  profile?: AgentProfile
  focusName?: boolean
  busy: boolean
  onSave: (settings: AgentSettings) => Promise<void>
  onCancel: () => void
}) {
  const [harness, setHarness] = useState<Harness | ''>(
    profile?.migration?.needsIntegration ? '' : (profile?.harness ?? ''),
  )
  const [name, setName] = useState(profile?.name ?? '')
  const nameInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focusName) {
      nameInput.current?.focus()
      nameInput.current?.select()
    }
  }, [focusName])
  const [executable, setExecutable] = useState(profile?.executable ?? '')
  const [configDir, setConfigDir] = useState(profile?.configDir ?? '')
  const [options, setOptions] = useState<Record<string, string | number | undefined>>({
    ...profile?.options,
  })
  const [error, setError] = useState('')
  const option = (key: string, value: string | number) =>
    setOptions((current) => ({ ...current, [key]: value === '' ? undefined : value }))
  const select = (
    label: string,
    key: string,
    choices: readonly (string | readonly [string, string])[],
  ) => (
    <Label.Root>
      {label}
      <SelectField
        label={label}
        disabled={busy}
        value={String(options[key] ?? 'agent-default')}
        onValueChange={(value) => option(key, value === 'agent-default' ? '' : value)}
      >
        <Select.Item value="agent-default">Agent default</Select.Item>
        {choices.map((choice) => {
          const [value, title] = typeof choice === 'string' ? [choice, choice] : choice
          return (
            <Select.Item key={value} value={value}>
              {title}
            </Select.Item>
          )
        })}
      </SelectField>
    </Label.Root>
  )
  return (
    <form
      className="integration-editor"
      aria-busy={busy}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented && !busy) onCancel()
      }}
      onSubmit={async (event) => {
        event.preventDefault()
        if (busy) return
        setError('')
        const parsed = agentSettingsSchema.safeParse({
          name,
          harness,
          ...(executable.trim() ? { executable: executable.trim() } : {}),
          ...(configDir.trim() ? { configDir: configDir.trim() } : {}),
          options,
        })
        if (!parsed.success) {
          setError(parsed.error.issues.map((issue) => issue.message).join('. '))
          return
        }
        try {
          await onSave(parsed.data)
        } catch (error) {
          setError(cleanError(error))
        }
      }}
    >
      <fieldset disabled={busy}>
        <Label.Root>
          Integration
          <SelectField
            label="Integration"
            required
            disabled={busy}
            placeholder="Choose an integration"
            value={harness}
            onValueChange={(value) => {
              setHarness(value as Harness)
              setOptions({})
              setConfigDir('')
              setError('')
            }}
          >
            {harnesses.map((type) => (
              <Select.Item key={type} value={type}>
                {agentNames[type]}
              </Select.Item>
            ))}
          </SelectField>
        </Label.Root>
        {profile?.migration && (
          <div className="migration-notice">
            <p>Review the settings converted from this saved command:</p>
            <code className="legacy-command">{profile.migration.command}</code>
            <ul>
              {[...new Set(profile.migration.issues)].map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
            <p>
              Saving replaces the old command with the settings shown here. Configure any remaining
              options in the agent’s own configuration.
            </p>
          </div>
        )}
        {harness && (
          <>
            <Label.Root>
              Name
              <TextField.Root
                ref={nameInput}
                value={name}
                maxLength={80}
                placeholder={agentNames[harness]}
                onChange={(event) => setName(event.target.value)}
              />
            </Label.Root>
            <p className="settings-hint">
              Blank options use {agentNames[harness]}’s own settings. Changes apply to new sessions.
            </p>
            <Grid columns="2" gap="4">
              {harness === 'pi' && (
                <Label.Root>
                  Provider
                  <TextField.Root
                    value={options.provider ?? ''}
                    maxLength={200}
                    placeholder="Agent default"
                    onChange={(event) => option('provider', event.target.value.trim())}
                  />
                </Label.Root>
              )}
              <Label.Root>
                Model
                <TextField.Root
                  value={options.model ?? ''}
                  maxLength={200}
                  placeholder="Agent default"
                  onChange={(event) => option('model', event.target.value.trim())}
                />
              </Label.Root>
              {harness === 'codex' && (
                <>
                  {select('Reasoning effort', 'reasoningEffort', codexEfforts)}
                  {select('Approval policy', 'approvalPolicy', [
                    ['untrusted', 'Ask for untrusted commands'],
                    ['on-request', 'Ask when needed'],
                    ['never', 'Never ask'],
                  ])}
                  {select('Sandbox', 'sandbox', [
                    ['read-only', 'Read only'],
                    ['workspace-write', 'Write to workspace'],
                    ['danger-full-access', 'Full access'],
                  ])}
                </>
              )}
              {harness === 'claude' && (
                <>
                  {select('Effort', 'effort', claudeEfforts)}
                  {select('Permission mode', 'permissionMode', [
                    ['default', 'Ask for permissions'],
                    ['acceptEdits', 'Accept file edits'],
                    ['plan', 'Plan only'],
                    ['dontAsk', 'Deny unapproved tools'],
                    ['auto', 'Automatic review'],
                    ['bypassPermissions', 'Bypass permissions'],
                  ])}
                  <Label.Root>
                    Maximum turns
                    <TextField.Root
                      type="number"
                      min={1}
                      max={10000}
                      step={1}
                      value={options.maxTurns ?? ''}
                      placeholder="Agent default"
                      onChange={(event) =>
                        option(
                          'maxTurns',
                          event.target.value === '' ? '' : Number(event.target.value),
                        )
                      }
                    />
                  </Label.Root>
                </>
              )}
              {harness === 'pi' && select('Thinking level', 'thinking', piThinkingLevels)}
            </Grid>
            {harness === 'pi' && (
              <p className="settings-hint">
                A provider requires a model. Tool access follows Pi’s configuration and extensions.
              </p>
            )}
            <Label.Root>
              Configuration directory ({agentConfigDirectories[harness].variable})
              <TextField.Root
                aria-label={agentConfigDirectories[harness].variable}
                value={configDir}
                maxLength={4096}
                spellCheck={false}
                placeholder={`Inherited environment or ${agentConfigDirectories[harness].defaultPath}`}
                onChange={(event) => setConfigDir(event.target.value)}
              />
            </Label.Root>
            <p className="settings-hint">
              Optional. Use an absolute path or ~/path, without quotes. Leave blank to inherit your
              environment or the agent’s default.
            </p>
            <Disclosure
              className="executable-settings"
              defaultOpen={!!profile?.executable}
              label="Executable location"
            >
              <Label.Root>
                Executable path
                <TextField.Root
                  value={executable}
                  maxLength={4096}
                  spellCheck={false}
                  placeholder={`${harness} (from PATH)`}
                  onChange={(event) => setExecutable(event.target.value)}
                />
              </Label.Root>
              <p className="settings-hint">
                Optional path to the installed executable. Paths with spaces need no quotes.
              </p>
            </Disclosure>
          </>
        )}
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <Flex justify="end" gap="2">
          <Button variant="solid" type="submit" disabled={!harness || busy}>
            {busy && <Spinner size="1" />}Save settings
          </Button>
          <Button variant="surface" type="button" onClick={onCancel}>
            Cancel
          </Button>
        </Flex>
      </fieldset>
    </form>
  )
}
