import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, shell } from 'electron'
import { colorScheme, resolveTheme } from '../shared/themes'
import type { AppConfig } from '../shared/types'
import {
  agentSettingsSchema,
  idSchema,
  newSessionSchema,
  promptSchema,
  replySchema,
  walkthroughSettingsSchema,
} from '../shared/validation'
import { codeRefSchema } from '../shared/walkthrough'
import { errorMessage } from './agents/transport'
import { ConfigStore, configFilePath, defaultConfig } from './config'
import { shellEnvironment } from './discovery'
import { SessionManager } from './session-manager'
import { SessionStore } from './store'
import { importVSCodeTheme } from './vscode-theme'

const directory = fileURLToPath(new URL('.', import.meta.url))
const appIcon = join(directory, '../../logo.png')
const backgroundTest = process.env.SHERPA_E2E_BACKGROUND === '1'
if (backgroundTest && process.platform === 'darwin') app.setActivationPolicy('accessory')
// Useful for isolated development/testing, without touching normal conversation data.
if (process.env.SHERPA_DATA_DIR) app.setPath('userData', process.env.SHERPA_DATA_DIR)
app.setName('Code Sherpa')
let window: BrowserWindow | null = null
let manager: SessionManager | undefined
let quitting = false

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (backgroundTest) return
    window?.show()
    window?.focus()
  })
  void app
    .whenReady()
    .then(async () => {
      if (!app.isPackaged) app.dock?.setIcon(join(directory, '../../build/macos-icon.png'))
      const env = await shellEnvironment()
      const configStore = new ConfigStore(configFilePath(env))
      let config = defaultConfig()
      let configError: string | undefined
      try {
        config = await configStore.load()
      } catch (error) {
        configError = errorMessage(error)
      }
      manager = new SessionManager(
        new SessionStore(join(app.getPath('userData'), 'sessions.json')),
        config,
        env,
        app.isPackaged ? homedir() : process.cwd(),
        (state) => {
          if (window && !window.isDestroyed())
            window.webContents.send('sherpa:state-changed', state)
        },
        undefined,
        configStore.path,
      )
      const applyConfig = (next: AppConfig) => {
        config = next
        manager?.setConfig(next)
        const { colors } = resolveTheme(next.appearance)
        nativeTheme.themeSource = colorScheme(colors)
        window?.setBackgroundColor(colors.bg)
      }
      if (configError) manager.setConfigError(configError)
      await manager.load()

      const handle = (channel: string, callback: (...args: unknown[]) => unknown) => {
        ipcMain.handle(channel, (event, ...args: unknown[]) => {
          if (
            !window ||
            event.sender !== window.webContents ||
            event.senderFrame !== window.webContents.mainFrame
          )
            throw new Error('Untrusted IPC sender')
          return callback(...args)
        })
      }
      handle('sherpa:state', () => manager?.snapshot())
      handle('sherpa:theme', async (input) => applyConfig(await configStore.changeTheme(input)))
      handle('sherpa:import-vscode-theme', async () => {
        if (!window) return null
        const { canceled, filePaths } = await dialog.showOpenDialog(window, {
          title: 'Import VS Code theme',
          properties: ['openFile'],
          filters: [{ name: 'Color theme', extensions: ['json', 'jsonc', 'tmTheme'] }],
        })
        return canceled || !filePaths[0] ? null : importVSCodeTheme(filePaths[0])
      })
      handle('sherpa:profile-add', async (input) => {
        applyConfig(await configStore.addProfile(agentSettingsSchema.parse(input)))
      })
      handle('sherpa:profile-clone', async (id) => {
        const { config: next, profileId } = await configStore.cloneProfile(idSchema.parse(id))
        applyConfig(next)
        return profileId
      })
      handle('sherpa:profile-update', async (id, input) => {
        applyConfig(
          await configStore.updateProfile(idSchema.parse(id), agentSettingsSchema.parse(input)),
        )
      })
      handle('sherpa:profile-delete', async (id) => {
        applyConfig(await configStore.deleteProfile(idSchema.parse(id)))
      })
      handle('sherpa:config-reload', async () => {
        try {
          applyConfig(await configStore.load())
        } catch (error) {
          manager?.setConfigError(errorMessage(error))
          throw error
        }
      })
      handle('sherpa:walkthrough-settings', async (input, mode) => {
        applyConfig(
          await configStore.updateWalkthroughSettings(
            walkthroughSettingsSchema.parse(input),
            mode === 'merge' ? 'merge' : 'replace',
          ),
        )
      })
      handle('sherpa:create', async (input) => {
        const parsed = newSessionSchema.parse(input)
        return parsed.prUrl
          ? manager?.createWalkthrough({ ...parsed, prUrl: parsed.prUrl })
          : manager?.create(parsed)
      })
      handle('sherpa:configure-session', (id, profileId) =>
        manager?.configureSession(idSchema.parse(id), idSchema.parse(profileId)),
      )
      handle('sherpa:close', (id) => manager?.close(idSchema.parse(id)))
      handle('sherpa:send', (id, text) =>
        manager?.send(idSchema.parse(id), promptSchema.parse(text)),
      )
      handle('sherpa:interrupt', (id) => manager?.interrupt(idSchema.parse(id)))
      handle('sherpa:respond', (id, request, reply) =>
        manager?.respond(idSchema.parse(id), idSchema.parse(request), replySchema.parse(reply)),
      )
      handle('sherpa:next-step', (id) => manager?.nextStep(idSchema.parse(id)))
      handle('sherpa:reference', (id, ref) =>
        manager?.reference(idSchema.parse(id), codeRefSchema.parse(ref)),
      )
      handle('sherpa:open-reference', async (id, ref) => {
        const url = await manager?.referenceLink(idSchema.parse(id), codeRefSchema.parse(ref))
        if (url) await shell.openExternal(url)
      })
      handle('sherpa:open-checkout', async (id) => {
        const url = await manager?.checkoutLink(idSchema.parse(id))
        if (url) await shell.openExternal(url)
      })
      handle('sherpa:open', async (value) => {
        if (typeof value !== 'string') throw new Error('Invalid URL')
        const url = new URL(value)
        if (!['https:', 'http:'].includes(url.protocol))
          throw new Error('Only web links can be opened')
        await shell.openExternal(url.toString())
      })
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
          { role: 'editMenu' },
          { role: 'viewMenu' },
          { role: 'windowMenu' },
        ]),
      )
      createWindow(config)
      app.on('activate', () => {
        if (backgroundTest) return
        if (!window) createWindow(config)
        else window.show()
      })
    })
    .catch((error) => {
      if (backgroundTest) console.error('Code Sherpa could not start', error)
      else dialog.showErrorBox('Code Sherpa could not start', String(error))
      app.quit()
    })
}

function createWindow(config: AppConfig) {
  const { colors } = resolveTheme(config.appearance)
  nativeTheme.themeSource = colorScheme(colors)
  window = new BrowserWindow({
    show: false,
    focusable: !backgroundTest,
    width: 1000,
    height: 760,
    minWidth: 640,
    minHeight: 600,
    title: 'Code Sherpa',
    icon: appIcon,
    backgroundColor: colors.bg,
    frame: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(directory, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: !backgroundTest,
    },
  })
  window.once('ready-to-show', () => {
    if (backgroundTest) return
    window?.maximize()
    window?.show()
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) =>
    callback(false),
  )
  window.webContents.session.setPermissionCheckHandler(() => false)
  window.on('closed', () => {
    window = null
  })
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL)
    if (!backgroundTest) window.webContents.openDevTools()
  } else void window.loadFile(join(directory, '../renderer/index.html'))
}

app.on('window-all-closed', () => app.quit())
app.on('before-quit', (event) => {
  if (quitting || !manager) return
  event.preventDefault()
  quitting = true
  void manager.dispose().finally(() => app.quit())
})
