import { CopyIcon, Pencil1Icon, PlusIcon, TrashIcon } from '@radix-ui/react-icons'
import { Button, Flex, Heading, IconButton, Tooltip } from '@radix-ui/themes'
import { useState } from 'react'
import type { AgentSettings, AppState, ProfileInfo, SherpaAPI } from '../../shared/types'
import { ErrorNotice } from './controls'
import { IntegrationEditor } from './IntegrationEditor'
import { AgentIcon, agentNames, cleanError } from './ui'

interface Props {
  state: AppState
  api: SherpaAPI
  onState: (state: AppState) => void
  disabled: boolean
}

export function Integrations({ state, api, onState, disabled }: Props) {
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<{ id: string; focusName?: boolean }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const actionsDisabled = disabled || busy || adding || !!editing || !!state.configError
  function cancelEdit() {
    setAdding(false)
    setEditing(undefined)
    setError('')
  }
  async function save(settings: AgentSettings) {
    setBusy(true)
    try {
      if (editing) await api.updateProfile(editing.id, settings)
      else await api.addProfile(settings)
      onState(await api.getState())
      cancelEdit()
    } finally {
      setBusy(false)
    }
  }
  async function clone(profile: ProfileInfo) {
    if (actionsDisabled) return
    setBusy(true)
    setError('')
    try {
      const id = await api.cloneProfile(profile.id)
      onState(await api.getState())
      setEditing({ id, focusName: true })
    } catch (error) {
      setError(cleanError(error))
    } finally {
      setBusy(false)
    }
  }
  async function remove(profile: ProfileInfo) {
    setBusy(true)
    setError('')
    try {
      await api.deleteProfile(profile.id)
      onState(await api.getState())
    } catch (error) {
      setError(cleanError(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-labelledby="integrations-heading">
      <header className="settings-section-heading">
        <Heading as="h2" size="4" id="integrations-heading">
          Integrations
        </Heading>
        <Button
          variant="surface"
          type="button"
          disabled={actionsDisabled}
          onClick={() => {
            setAdding(true)
            setError('')
          }}
        >
          <PlusIcon width={16} height={16} />
          Add integration
        </Button>
      </header>
      {state.configError && (
        <ErrorNotice>
          {state.configError}
          <Button
            variant="ghost"
            type="button"
            onClick={() => void api.reloadConfig().catch((error) => setError(cleanError(error)))}
          >
            Retry
          </Button>
        </ErrorNotice>
      )}
      <ul className="command-list" aria-label="Saved integrations">
        {state.profiles.map((profile) => (
          <li key={profile.id}>
            {editing?.id === profile.id ? (
              <IntegrationEditor
                profile={profile}
                focusName={editing.focusName}
                busy={busy || disabled}
                onSave={save}
                onCancel={cancelEdit}
              />
            ) : (
              <>
                <Flex align="center" gap="1">
                  <Flex align="center" gap="4" className="integration-summary">
                    <AgentIcon harness={profile.harness} size={28} />
                    <span className="command-label">
                      <strong>{profile.name}</strong>
                      <span>
                        {agentNames[profile.harness]}
                        {profile.options.model ? ` · ${profile.options.model}` : ''}
                      </span>
                    </span>
                  </Flex>
                  <Tooltip content="Edit settings">
                    <IconButton
                      variant="ghost"
                      type="button"
                      className="command-action"
                      aria-label={`Edit ${profile.name}`}
                      disabled={actionsDisabled}
                      onClick={() => {
                        setEditing({ id: profile.id })
                        setError('')
                      }}
                    >
                      <Pencil1Icon width={15} height={15} />
                    </IconButton>
                  </Tooltip>
                  <Tooltip content="Clone integration">
                    <IconButton
                      variant="ghost"
                      type="button"
                      className="command-action"
                      aria-label={`Clone ${profile.name}`}
                      disabled={actionsDisabled}
                      onClick={() => void clone(profile)}
                    >
                      <CopyIcon width={15} height={15} />
                    </IconButton>
                  </Tooltip>
                  <Tooltip content="Delete settings">
                    <IconButton
                      variant="ghost"
                      type="button"
                      className="command-action command-delete"
                      aria-label={`Delete ${profile.name}`}
                      disabled={actionsDisabled}
                      onClick={() => void remove(profile)}
                    >
                      <TrashIcon width={15} height={15} />
                    </IconButton>
                  </Tooltip>
                </Flex>
                {profile.error && <p className="profile-error">{profile.error}</p>}
              </>
            )}
          </li>
        ))}
      </ul>
      {!state.profiles.length && !adding && !state.configError && (
        <p className="empty-commands">
          No integrations saved. Choose an integration to configure your first agent.
        </p>
      )}
      {adding && <IntegrationEditor busy={busy || disabled} onSave={save} onCancel={cancelEdit} />}
      {error && <ErrorNotice>{error}</ErrorNotice>}
    </section>
  )
}
