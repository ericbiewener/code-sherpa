import { Heading } from '@radix-ui/themes'
import type {
  AppState,
  WalkthroughSettings as CheckoutSettings,
  SherpaAPI,
} from '../../shared/types'
import { Integrations } from './Integrations'
import { ThemeSettings } from './ThemeSettings'
import { WalkthroughSettings } from './WalkthroughSettings'

export function Settings({
  state,
  api,
  busy,
  onState,
  onSaveCheckoutSettings,
}: {
  state: AppState
  api: SherpaAPI
  busy: boolean
  onState: (state: AppState) => void
  onSaveCheckoutSettings: (settings: CheckoutSettings) => Promise<void>
}) {
  return (
    <section className="settings-page">
      <Heading as="h1" size="6">
        Settings
      </Heading>
      <ThemeSettings
        appearance={state.config.appearance}
        disabled={busy || !!state.configError}
        onImport={api.importVSCodeTheme}
        onChange={async (change) => {
          await api.changeTheme(change)
          onState(await api.getState())
        }}
      />
      <Integrations state={state} api={api} onState={onState} disabled={busy} />
      <WalkthroughSettings
        settings={state.config.walkthrough}
        disabled={busy || !!state.configError}
        onSave={onSaveCheckoutSettings}
      />
    </section>
  )
}
