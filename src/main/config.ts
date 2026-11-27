import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readlink, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { originalTheme } from '../shared/themes'
import {
  type AgentSettings,
  type AppConfig,
  agentNames,
  type WalkthroughSettings,
} from '../shared/types'
import {
  agentSettingsSchema,
  configSchema,
  themeChangeSchema,
  walkthroughSettingsSchema,
} from '../shared/validation'
import { readConfig } from './legacy-settings'

const maxConfigLength = 1024 * 1024

export function defaultConfig(): AppConfig {
  return {
    version: 2,
    profiles: [],
  }
}

export function configFilePath(env: NodeJS.ProcessEnv): string {
  const override = env.SHERPA_CONFIG_FILE
  if (override) {
    if (!isAbsolute(override)) throw new Error('SHERPA_CONFIG_FILE must be an absolute path')
    return override
  }
  const root =
    env.XDG_CONFIG_HOME && isAbsolute(env.XDG_CONFIG_HOME)
      ? env.XDG_CONFIG_HOME
      : join(env.HOME ?? homedir(), '.config')
  return join(root, 'code-sherpa', 'config.json')
}

export class ConfigStore {
  private writes = Promise.resolve()
  private mutations = Promise.resolve()
  private blocked = false
  private lastRead: string | null | undefined
  constructor(readonly path: string) {}

  private enqueue(action: () => Promise<AppConfig>): Promise<AppConfig> {
    const result = this.mutations.then(action)
    this.mutations = result.then(
      () => {},
      () => {},
    )
    return result
  }

  load(): Promise<AppConfig> {
    return this.enqueue(() => this.read())
  }

  private async read(): Promise<AppConfig> {
    try {
      const text = await readFile(this.path, 'utf8')
      if (text.length > maxConfigLength) throw new Error('Configuration exceeds 1 MB')
      const config = readConfig(JSON.parse(text))
      this.lastRead = text
      this.blocked = false
      return config
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.blocked = false
        this.lastRead = null
        const config = defaultConfig()
        await this.save(config)
        return config
      }
      this.blocked = true
      throw new Error(
        `Could not load ${this.path}. The file is unchanged. Fix it and retry. ${String(error)}`,
      )
    }
  }

  private update(change: (config: AppConfig) => void): Promise<AppConfig> {
    return this.enqueue(async () => {
      const config = await this.read()
      change(config)
      await this.save(config)
      return config
    })
  }

  addProfile(input: AgentSettings): Promise<AppConfig> {
    const settings = agentSettingsSchema.parse(input)
    settings.name ||= agentNames[settings.harness]
    return this.update((config) => {
      config.profiles.push({ id: randomUUID(), ...settings })
    })
  }

  async cloneProfile(id: string): Promise<{ config: AppConfig; profileId: string }> {
    const profileId = randomUUID()
    const config = await this.update((config) => {
      const index = config.profiles.findIndex((profile) => profile.id === id)
      if (index === -1) throw new Error('Integration settings no longer exist')
      const source = config.profiles[index]
      const names = new Set(config.profiles.map((profile) => profile.name))
      let name: string
      let copy = 1
      do {
        const suffix = copy === 1 ? ' (copy)' : ` (copy ${copy})`
        name = source.name.slice(0, 80 - suffix.length).trimEnd() + suffix
        copy++
      } while (names.has(name))
      config.profiles.splice(index + 1, 0, { ...structuredClone(source), id: profileId, name })
    })
    return { config, profileId }
  }

  updateProfile(id: string, input: AgentSettings): Promise<AppConfig> {
    const settings = agentSettingsSchema.parse(input)
    settings.name ||= agentNames[settings.harness]
    return this.update((config) => {
      const index = config.profiles.findIndex((profile) => profile.id === id)
      if (index === -1) throw new Error('Integration settings no longer exist')
      config.profiles[index] = { id, ...settings }
    })
  }

  deleteProfile(id: string): Promise<AppConfig> {
    return this.update((config) => {
      const index = config.profiles.findIndex((profile) => profile.id === id)
      if (index === -1) throw new Error('Integration settings no longer exist')
      config.profiles.splice(index, 1)
      if (config.defaultProfileId === id) delete config.defaultProfileId
    })
  }

  updateWalkthroughSettings(
    input: WalkthroughSettings,
    mode: 'merge' | 'replace' = 'replace',
  ): Promise<AppConfig> {
    const settings = walkthroughSettingsSchema.parse(input)
    return this.update((config) => {
      config.walkthrough = mode === 'merge' ? { ...config.walkthrough, ...settings } : settings
    })
  }

  changeTheme(input: unknown): Promise<AppConfig> {
    const change = themeChangeSchema.parse(input)
    return this.update((config) => {
      config.appearance ??= { theme: originalTheme.id }
      const appearance = config.appearance
      if (change.action === 'select') {
        appearance.theme = change.id
        return
      }
      appearance.customThemes ??= []
      const themes = appearance.customThemes
      if (change.action === 'create') {
        const theme = { ...change.theme, id: randomUUID() }
        themes.push(theme)
        appearance.theme = theme.id
        return
      }
      const id = change.action === 'delete' ? change.id : change.theme.id
      const index = themes.findIndex((theme) => theme.id === id)
      if (index === -1) throw new Error('This custom theme no longer exists')
      if (change.action === 'delete') {
        const [removed] = themes.splice(index, 1)
        if (appearance.theme === id) appearance.theme = removed.base
      } else {
        themes[index] = change.theme
        appearance.theme = id
      }
    })
  }

  save(input: AppConfig): Promise<void> {
    if (this.blocked)
      return Promise.reject(
        new Error(
          'Fix the configuration file and reload it before saving. The original file has been preserved.',
        ),
      )
    const config = configSchema.parse(input)
    const write = this.writes
      .catch(() => {})
      .then(async () => {
        // Preserve dotfile symlinks: update their target instead of replacing the link.
        const target = await resolveConfigTarget(this.path)
        const current = await readFile(target, 'utf8').catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return null
          throw error
        })
        if (this.lastRead !== undefined && current !== this.lastRead) {
          throw new Error(
            'The configuration changed on disk. Reload from file before saving so external changes are not overwritten.',
          )
        }
        const text = `${JSON.stringify(config, null, 2)}\n`
        if (text.length > maxConfigLength) throw new Error('Configuration exceeds 1 MB')
        await mkdir(dirname(target), { recursive: true, mode: 0o700 })
        await writeFile(`${target}.tmp`, text, { mode: 0o600 })
        await rename(`${target}.tmp`, target)
        this.lastRead = text
      })
    this.writes = write
    return write
  }
}

async function resolveConfigTarget(path: string, depth = 0): Promise<string> {
  if (depth > 40) throw new Error('The configuration symlink contains a cycle')
  const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })
  return info?.isSymbolicLink()
    ? resolveConfigTarget(resolve(dirname(path), await readlink(path)), depth + 1)
    : path
}
