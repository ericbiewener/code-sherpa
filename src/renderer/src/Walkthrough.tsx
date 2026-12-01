import { ArrowRightIcon, CommitIcon } from '@radix-ui/react-icons'
import { Button, Flex, Heading, Select, Spinner, TextField } from '@radix-ui/themes'
import { Label } from 'radix-ui'
import { useState } from 'react'
import type { AppState, NewSession, ProfileInfo, Session } from '../../shared/types'
import { ErrorNotice, SelectField } from './controls'
import { SessionHistory } from './SessionHistory'
import { agentNames, cleanError } from './ui'

function lastWalkthroughProfile(walkthroughs: Session[], profiles: ProfileInfo[]) {
  let latest: Session | undefined
  for (const session of walkthroughs) {
    if (!latest || session.createdAt > latest.createdAt) latest = session
  }
  if (!latest) return
  const { profileId, profileName, settings, harness } = latest
  if (profileId) return profiles.find((profile) => profile.id === profileId)

  // Older sessions saved a profile name but no ID. Names can be shared.
  const matches = profiles.filter(
    (profile) => profile.harness === harness && profile.name === (profileName ?? settings?.name),
  )
  return matches.length === 1 ? matches[0] : undefined
}

export function Walkthrough({
  state,
  busy,
  onStart,
  onResume,
  onManageIntegrations,
  onReload,
}: {
  state: AppState
  busy: boolean
  onStart: (input: NewSession) => Promise<void>
  onResume: (id: string) => void
  onManageIntegrations: () => void
  onReload: () => Promise<void>
}) {
  const [url, setUrl] = useState('')
  const [profileId, setProfileId] = useState<string>()
  const [error, setError] = useState('')
  const walkthroughs = state.sessions.filter((session) => session.prUrl)
  const profile =
    state.profiles.find((item) => item.id === profileId) ??
    lastWalkthroughProfile(walkthroughs, state.profiles) ??
    state.profiles.find((item) => item.id === state.config.defaultProfileId) ??
    state.profiles[0]

  async function start(event: React.FormEvent) {
    event.preventDefault()
    if (busy || !profile || state.configError || profile.error) return
    setError('')
    try {
      const prUrl = url.trim()
      const parsed = new URL(prUrl)
      if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
        setError('Enter an HTTP or HTTPS pull request URL.')
        return
      }
      await onStart({
        profileId: profile.id,
        cwd: state.defaultCwd,
        prUrl,
      })
    } catch (error) {
      setError(cleanError(error))
    }
  }

  return (
    <section className="walkthrough-page">
      <div className="walkthrough-icon">
        <CommitIcon width={26} height={26} />
      </div>
      <Heading as="h1" size="6">
        PR Walkthrough
      </Heading>
      <p className="walkthrough-intro">
        Review a pull request with your agent, one step at a time. Ask about any change or open the
        referenced code in VS Code.
      </p>
      {state.configError && (
        <ErrorNotice>
          {state.configError}
          <Button
            variant="ghost"
            type="button"
            onClick={() => void onReload().catch((e) => setError(cleanError(e)))}
          >
            Retry
          </Button>
        </ErrorNotice>
      )}
      <form className="walkthrough-form" onSubmit={(event) => void start(event)} aria-busy={busy}>
        <Label.Root>
          PR URL
          <TextField.Root
            type="url"
            required
            value={url}
            maxLength={8192}
            placeholder="https://github.com/owner/repo/pull/123"
            spellCheck={false}
            autoComplete="off"
            disabled={busy}
            onChange={(event) => {
              setUrl(event.target.value)
              setError('')
            }}
          />
        </Label.Root>
        <Label.Root>
          Agent settings
          <SelectField
            label="Agent settings"
            required
            placeholder="No integrations saved"
            value={profile?.id ?? ''}
            disabled={busy || !state.profiles.length || !!state.configError}
            onValueChange={(value) => {
              setProfileId(value)
              setError('')
            }}
          >
            {state.profiles.map((item) => (
              <Select.Item key={item.id} value={item.id}>
                {item.name} · {agentNames[item.harness]}
              </Select.Item>
            ))}
          </SelectField>
        </Label.Root>
        {profile?.error && <ErrorNotice>{profile.error}</ErrorNotice>}
        {!state.profiles.length && !state.configError && (
          <p className="empty-commands">Add an integration to start your first walkthrough.</p>
        )}
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <Flex justify="between" gap="3" className="walkthrough-actions">
          <Button variant="surface" type="button" disabled={busy} onClick={onManageIntegrations}>
            Manage integrations
          </Button>
          <Button
            variant="solid"
            type="submit"
            disabled={busy || !url.trim() || !profile || !!state.configError || !!profile.error}
          >
            {busy ? <Spinner size="1" /> : <ArrowRightIcon width={16} height={16} />}
            {busy ? 'Preparing checkout…' : 'Start walkthrough'}
          </Button>
        </Flex>
      </form>
      <SessionHistory
        sessions={walkthroughs}
        title="Recent walkthroughs"
        label="Saved walkthroughs"
        busy={busy}
        onResume={onResume}
      />
    </section>
  )
}
