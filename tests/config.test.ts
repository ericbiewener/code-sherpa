import { chmod, lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { ConfigStore, configFilePath, defaultConfig } from '../src/main/config'
import { inspectProfiles, resolveExecutable } from '../src/main/integrations'
import { migrateCommand, readConfig } from '../src/main/legacy-settings'
import {
  builtInThemes,
  colorScheme,
  colorTokens,
  defaultTheme,
  hexColor,
  resolveTheme,
} from '../src/shared/themes'
import {
  agentSettingsSchema,
  configSchema,
  walkthroughSettingsSchema,
} from '../src/shared/validation'

const codex = { name: 'Work', harness: 'codex' as const, options: { model: 'test-model' } }
const legacyConfig = {
  version: 1,
  defaultProfileId: 'codex',
  profiles: [
    {
      id: 'codex',
      name: 'Work',
      harness: 'codex',
      command: 'codex --model test-model --dangerously-bypass-approvals-and-sandbox',
    },
  ],
}
let directory: string
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'sherpa-config-'))
})
afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

it('keeps portable configuration outside installation and session storage', () => {
  expect(configFilePath({ HOME: directory, SHERPA_DATA_DIR: '/different' })).toBe(
    join(directory, '.config/code-sherpa/config.json'),
  )
  expect(configFilePath({ XDG_CONFIG_HOME: directory })).toBe(
    join(directory, 'code-sherpa/config.json'),
  )
  expect(configFilePath({ SHERPA_CONFIG_FILE: join(directory, 'custom.json') })).toBe(
    join(directory, 'custom.json'),
  )
  expect(() => configFilePath({ SHERPA_CONFIG_FILE: './relative.json' })).toThrow('absolute')
})

it('persists structured settings and defaults an empty name to the selected integration', async () => {
  const store = new ConfigStore(join(directory, 'config.json'))
  expect(await store.load()).toEqual({ version: 2, profiles: [] })
  const config = await store.addProfile({ ...codex, name: '' })
  expect(config.profiles[0]).toMatchObject({
    name: 'Codex',
    harness: 'codex',
    options: codex.options,
  })
  expect(await new ConfigStore(store.path).load()).toEqual(config)
  expect(await readFile(store.path, 'utf8')).not.toContain('command')
})

it('saves checkout preferences independently of integration profiles', async () => {
  const store = new ConfigStore(join(directory, 'config.json'))
  await store.load()
  await store.addProfile(codex)
  const settings = {
    checkoutDirectory: '~/Repos',
    worktreeNameTemplate: '{owner}.{repo}.{branch}',
    searchDepth: 2,
  }
  await store.updateWalkthroughSettings(settings)
  await store.addProfile({ name: 'Pi', harness: 'pi', options: {} })
  const saved = await new ConfigStore(store.path).load()
  expect(saved.walkthrough).toEqual(settings)
  expect(saved.profiles).toHaveLength(2)
  const [, , refreshed] = await Promise.all([
    store.updateWalkthroughSettings({ searchDepth: 3 }, 'merge'),
    store.updateWalkthroughSettings({ checkoutDirectory: undefined }, 'merge'),
    store.load(),
  ])
  expect(refreshed.walkthrough).toEqual({
    worktreeNameTemplate: settings.worktreeNameTemplate,
    searchDepth: 3,
  })
  await store.updateWalkthroughSettings({})
  expect((await store.load()).walkthrough).toEqual({})
})

it('ships complete editor palettes and defaults to GitHub Dark Default', async () => {
  const names = (scheme: 'dark' | 'light') =>
    builtInThemes.filter((theme) => colorScheme(theme.colors) === scheme).map((theme) => theme.name)
  expect(names('dark')).toEqual([
    'GitHub Dark Default',
    'One Dark Pro',
    'Dracula',
    'Ayu Dark',
    'Night Owl',
    'VS Code Dark 2026',
  ])
  expect(names('light')).toEqual([
    'GitHub Light Default',
    'Atom One Light',
    'Ayu Light',
    'Light Owl',
    'VS Code Light 2026',
  ])
  expect(new Set(builtInThemes.map((theme) => theme.id)).size).toBe(builtInThemes.length)
  for (const { colors } of builtInThemes) {
    expect(Object.keys(colors).sort()).toEqual([...colorTokens].sort())
    expect(Object.values(colors).every((color) => hexColor.test(color))).toBe(true)
  }
  const store = new ConfigStore(join(directory, 'config.json'))
  expect(resolveTheme((await store.load()).appearance)).toBe(defaultTheme)
  await store.changeTheme({ action: 'select', id: 'ayu-light' })
  expect((await store.load()).appearance).toEqual({ theme: 'ayu-light' })
})

it('merges theme changes with other settings and protects preset definitions', async () => {
  const store = new ConfigStore(join(directory, 'config.json'))
  const theme = { name: 'My paper', base: 'github-light-default', colors: { accent: '#462b40' } }
  await Promise.all([store.addProfile(codex), store.changeTheme({ action: 'create', theme })])
  const { appearance, profiles } = await store.load()
  expect(profiles).toHaveLength(1)
  const custom = appearance?.customThemes?.[0]
  if (!custom) throw new Error('Missing custom theme')
  expect(appearance).toEqual({ theme: custom.id, customThemes: [{ ...theme, id: custom.id }] })
  expect(resolveTheme(appearance).colors).toMatchObject({ bg: '#f6f8fa', accent: '#462b40' })
  const saved = await readFile(store.path, 'utf8')
  for (const change of [
    { action: 'create', theme: { ...theme, base: 'missing' } },
    { action: 'create', theme: { ...theme, colors: { accent: 'url(example)' } } },
    { action: 'create', theme: { ...theme, colors: { unknown: '#ff00ff' } } },
    { action: 'update', theme: { ...theme, id: 'dracula' } },
    { action: 'delete', id: 'github-light-default' },
    { action: 'select', id: 'missing' },
  ]) {
    await expect(async () => store.changeTheme(change)).rejects.toThrow()
    expect(await readFile(store.path, 'utf8')).toBe(saved)
  }
})

it('keeps a retired preset selectable with its original colors after switching themes', async () => {
  const store = new ConfigStore(join(directory, 'config.json'))
  const oldFile = JSON.stringify({ ...defaultConfig(), appearance: { theme: 'sea-glass' } })
  await writeFile(store.path, oldFile)
  const migrated = (await store.load()).appearance
  expect(migrated?.customThemes).toMatchObject([
    { id: 'sea-glass', name: 'Sea Glass', base: 'github-light-default' },
  ])
  const theme = resolveTheme(migrated)
  expect(theme.colors).toMatchObject({ bg: '#edf7f4', 'syntax-function': '#4e477c' })
  expect(await readFile(store.path, 'utf8')).toBe(oldFile)
  await store.changeTheme({ action: 'select', id: 'one-dark-pro' })
  await store.changeTheme({ action: 'select', id: 'sea-glass' })
  expect((await new ConfigStore(store.path).load()).appearance).toEqual(migrated)
})

it('preserves custom colors and selection when an old custom ID matches a new preset', () => {
  const oldCustom = {
    id: 'dracula',
    name: 'My Dracula',
    base: 'ember',
    colors: { accent: '#ffccff' },
  }
  const config = readConfig({
    ...defaultConfig(),
    appearance: {
      theme: 'dracula',
      customThemes: [oldCustom, { ...oldCustom, id: 'custom-dracula' }],
    },
  })
  const active = resolveTheme(config.appearance)
  expect(active).toMatchObject({
    id: 'custom-dracula-2',
    name: 'My Dracula',
    colors: { accent: '#ffccff', bg: '#261c19', 'diff-add': '#303a27', 'syntax-string': '#eed39d' },
  })
  expect(config.appearance?.customThemes).toHaveLength(2)
  expect(readConfig(config)).toEqual(config)
})

it.each([
  { checkoutDirectory: 'relative/path' },
  { worktreeNameTemplate: '../{repo}' },
  { worktreeNameTemplate: '{unknown}' },
  { worktreeNameTemplate: '{repo}/{branch}' },
  { searchDepth: 0 },
  { searchDepth: 5 },
])('rejects invalid checkout settings: %j', (settings) => {
  expect(walkthroughSettingsSchema.safeParse(settings).success).toBe(false)
})

it('migrates legacy commands without changing the source until the next save', async () => {
  const store = new ConfigStore(join(directory, 'config.json'))
  const original = JSON.stringify(legacyConfig)
  await writeFile(store.path, original)
  expect((await store.load()).profiles[0]).toEqual({
    id: 'codex',
    ...codex,
    options: {
      model: 'test-model',
      approvalPolicy: 'never',
      sandbox: 'danger-full-access',
    },
  })
  expect(await readFile(store.path, 'utf8')).toBe(original)
  await store.addProfile({ name: '', harness: 'pi', options: {} })
  expect((await store.load()).version).toBe(2)
})

it.each([
  [
    'codex -c \'model="example"\' -c \'model_reasoning_effort="medium"\'',
    'codex',
    { model: 'example', reasoningEffort: 'medium' },
  ],
  [
    'codex -c "model=test-model" -c "model_reasoning_effort=medium" -c "approval_policy=never"',
    'codex',
    { model: 'test-model', reasoningEffort: 'medium', approvalPolicy: 'never' },
  ],
  [
    'claude --model sonnet --effort high --dangerously-skip-permissions --max-turns 12',
    'claude',
    { model: 'sonnet', effort: 'high', permissionMode: 'bypassPermissions', maxTurns: 12 },
  ],
  [
    'pi --provider openai --model example --thinking=xhigh',
    'pi',
    { provider: 'openai', model: 'example', thinking: 'xhigh' },
  ],
])('converts supported options: %s', (command, harness, options) => {
  expect(migrateCommand(command, 'Work')).toEqual({ settings: { name: 'Work', harness, options } })
})

it.each([
  'codex --profile work',
  'codex | cat',
  'env FOO=bar codex',
  '$AGENT --model example',
  'codex --sandbox mystery',
])('preserves unsupported legacy configuration for explicit review: %s', (command) => {
  const profile = readConfig({ version: 1, profiles: [{ id: 'old', name: 'Old', command }] })
    .profiles[0]
  expect(profile.migration?.command).toBe(command)
  expect(profile.migration?.issues.length).toBeGreaterThan(0)
  expect(inspectProfiles([profile], {})[0].error).toContain('Review')
})

it('requires unknown legacy executables to choose an integration; known wrappers retain their path', () => {
  expect(migrateCommand('"/path with spaces/my-agent"', 'Old').migration?.needsIntegration).toBe(
    true,
  )
  expect(migrateCommand('"/path with spaces/my-agent"', 'Work', 'pi')).toEqual({
    settings: {
      name: 'Work',
      harness: 'pi',
      executable: '/path with spaces/my-agent',
      options: {},
    },
  })
})

it('preserves external changes and concurrent edits while replacing reviewed settings', async () => {
  const store = new ConfigStore(join(directory, 'config.json'))
  await store.load()
  const external = {
    version: 1,
    defaultProfileId: 'old',
    profiles: [{ id: 'old', name: 'Old', command: 'codex --profile work' }],
  }
  await writeFile(store.path, JSON.stringify(external))
  await Promise.all([
    store.addProfile(codex),
    store.addProfile({ name: 'Pi', harness: 'pi', options: {} }),
  ])
  const saved = await store.load()
  expect(saved.profiles).toHaveLength(3)
  expect(saved.defaultProfileId).toBe('old')
  expect(saved.profiles[0].migration?.command).toBe('codex --profile work')
  await store.updateProfile('old', codex)
  expect((await store.load()).profiles[0]).toEqual({ id: 'old', ...codex })
  expect((await store.load()).profiles.slice(1)).toEqual(saved.profiles.slice(1))
})

it.each([false, true])(
  'preserves dotfile symlinks including missing targets (%s)',
  async (missing) => {
    const target = join(directory, 'dotfiles/config.json')
    await mkdir(join(directory, 'dotfiles'))
    if (!missing) await writeFile(target, JSON.stringify(legacyConfig))
    const path = join(directory, 'config.json')
    await symlink('dotfiles/config.json', path)
    const store = new ConfigStore(path)
    const config = await store.addProfile(codex)
    await store.updateProfile(config.profiles[config.profiles.length - 1].id, {
      ...codex,
      name: 'Edited',
    })
    expect((await lstat(path)).isSymbolicLink()).toBe(true)
    expect(JSON.parse(await readFile(target, 'utf8')).profiles.at(-1).name).toBe('Edited')
    for (const profile of config.profiles) await store.deleteProfile(profile.id)
    expect(await store.load()).toEqual({ version: 2, profiles: [] })
    expect((await lstat(path)).isSymbolicLink()).toBe(true)
  },
)

it('preserves invalid files and refuses to overwrite changes since the last read', async () => {
  const store = new ConfigStore(join(directory, 'config.json'))
  await writeFile(store.path, '{broken')
  await expect(store.load()).rejects.toThrow('unchanged')
  await expect(store.save(defaultConfig())).rejects.toThrow('preserved')
  await expect(store.addProfile(codex)).rejects.toThrow('unchanged')
  expect(await readFile(store.path, 'utf8')).toBe('{broken')
  await writeFile(store.path, JSON.stringify(defaultConfig()))
  const config = await store.load()
  await writeFile(store.path, JSON.stringify(legacyConfig))
  await expect(store.save(config)).rejects.toThrow('changed on disk')
  expect(await store.load()).toEqual(readConfig(legacyConfig))
})

it('validates integration-specific fields and protects existing entries from invalid edits', async () => {
  const store = new ConfigStore(join(directory, 'config.json'))
  const config = await store.addProfile(codex)
  const original = await readFile(store.path, 'utf8')
  expect(() =>
    store.updateProfile(config.profiles[0].id, { ...codex, name: 'x'.repeat(81) }),
  ).toThrow()
  await expect(store.updateProfile('missing', codex)).rejects.toThrow('no longer exist')
  await expect(store.deleteProfile('missing')).rejects.toThrow('no longer exist')
  expect(await readFile(store.path, 'utf8')).toBe(original)
  expect(() =>
    configSchema.parse({ ...config, profiles: [config.profiles[0], config.profiles[0]] }),
  ).toThrow('unique')
  expect(() => configSchema.parse({ ...config, defaultProfileId: 'missing' })).toThrow(
    'existing default',
  )
  for (const input of [
    { ...codex, command: 'codex' },
    { ...codex, harness: 'guess' },
    { ...codex, options: { permissionMode: 'bypassPermissions' } },
    { name: '', harness: 'pi', options: { provider: 'openai' } },
    { name: '', harness: 'claude', options: { maxTurns: 0 } },
  ])
    expect(() => agentSettingsSchema.parse(input)).toThrow()
})

it('resolves literal executable names and paths without interpreting quotes, variables, or arguments', async () => {
  const executable = join(directory, 'my custom agent')
  await writeFile(executable, '#!/bin/sh\nexit 0\n')
  await chmod(executable, 0o755)
  const env = { HOME: directory, PATH: directory }
  expect(resolveExecutable('~/my custom agent', env)).toBe(executable)
  expect(resolveExecutable('my custom agent', env)).toBe(executable)
  expect(() => resolveExecutable('"~/my custom agent"', env)).toThrow()
  expect(() => resolveExecutable('my custom agent --model example', env)).toThrow('Could not find')
  expect(() => resolveExecutable('./agent', env)).toThrow('absolute')
})
