import { Button, Theme } from '@radix-ui/themes'
import { Activity, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { colorScheme, resolveTheme } from '../../shared/themes'
import type { AppState, NewSession } from '../../shared/types'
import { Conversation } from './Conversation'
import { ErrorNotice } from './controls'
import { Navigation } from './Navigation'
import { Settings } from './Settings'
import { themeVariables } from './theme'
import { cleanError } from './ui'
import { Walkthrough } from './Walkthrough'

export function App() {
  const api = window.sherpa
  const [state, setState] = useState<AppState>()
  const [selected, setSelected] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const appearance = state?.config.appearance
  const colors = useMemo(() => resolveTheme(appearance).colors, [appearance])
  const scheme = colorScheme(colors)
  const ready = !!state || !api
  useLayoutEffect(() => {
    if (!ready) return
    const style = document.documentElement.style
    style.colorScheme = scheme
    for (const [name, value] of Object.entries(themeVariables(colors)))
      style.setProperty(name, value)
  }, [colors, scheme, ready])
  const perform = useCallback(async (action: () => Promise<unknown>) => {
    try {
      await action()
    } catch (error) {
      setError(cleanError(error))
    }
  }, [])

  useEffect(() => {
    if (!api) return
    let mounted = true
    let received = false
    const unsubscribe = api.onState((state) => {
      received = true
      setState(state)
    })
    void api
      .getState()
      .then((state) => {
        if (mounted && !received) setState(state)
      })
      .catch((error) => {
        if (mounted) setError(cleanError(error))
      })
    return () => {
      mounted = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!api || (selected && !settingsOpen)) return
    const refresh = () => {
      void perform(() => api.reloadConfig())
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [selected, settingsOpen, perform])

  if (!api)
    return (
      <main className="boot-screen">
        Open the desktop app with <code>pnpm dev</code>.
      </main>
    )
  if (!state) return <main className="boot-screen">{error || 'Loading…'}</main>
  const active = state.sessions.find((session) => session.id === selected)

  const startSession = async (input: NewSession) => {
    if (pending) return
    setPending(true)
    try {
      const id = await api.createSession(input)
      setSelected(id)
      setError('')
      setState(await api.getState())
    } finally {
      setPending(false)
    }
  }

  const refreshConfig = async () => {
    setPending(true)
    setError('')
    try {
      await perform(() => api.reloadConfig())
    } finally {
      setPending(false)
    }
  }

  const showSettings = (open: boolean) => {
    setSettingsOpen(open)
    void refreshConfig()
  }

  const resumeSession = (id: string) => {
    if (pending) return
    setSelected(id)
    setError('')
  }

  return (
    <Theme appearance={scheme} panelBackground="solid" asChild>
      <main className="app-shell">
        <Navigation
          session={settingsOpen ? undefined : active}
          settingsOpen={settingsOpen}
          disabled={pending}
          onBack={() => {
            setSelected(null)
            void refreshConfig()
          }}
          onOpenCheckout={(id) => void perform(() => api.openCheckout(id))}
          onOpenPullRequest={(url) => void perform(() => api.openExternal(url))}
          onToggleSettings={() => showSettings(!settingsOpen)}
        />
        {error && (
          <ErrorNotice>
            {error}
            <Button variant="ghost" type="button" onClick={() => setError('')}>
              Dismiss
            </Button>
          </ErrorNotice>
        )}
        {state.storageError && <ErrorNotice>{state.storageError}</ErrorNotice>}
        <Activity mode={settingsOpen ? 'hidden' : 'visible'}>
          {active ? (
            <Conversation
              key={active.id}
              session={active}
              profiles={state.profiles}
              api={api}
              draft={drafts[active.id] ?? ''}
              onDraft={(text) => setDrafts((current) => ({ ...current, [active.id]: text }))}
              perform={perform}
            />
          ) : (
            <Walkthrough
              state={state}
              busy={pending}
              onStart={startSession}
              onResume={resumeSession}
              onManageIntegrations={() => showSettings(true)}
              onReload={() => api.reloadConfig()}
            />
          )}
        </Activity>
        {settingsOpen && (
          <Settings
            state={state}
            api={api}
            onState={setState}
            busy={pending}
            onSaveCheckoutSettings={async (change) => {
              await api.updateWalkthroughSettings(change, 'merge')
              setState(await api.getState())
            }}
          />
        )}
      </main>
    </Theme>
  )
}

export type Perform = (action: () => Promise<unknown>) => Promise<void>
