import {
  type Appearance,
  type CustomTheme,
  colorScheme,
  colorTokens,
  defaultTheme,
  findBuiltIn,
  githubLightTheme,
  githubSyntaxColors,
  type Theme,
  type ThemeColors,
} from '../shared/themes'

// Old portable configs store only a base ID and color overrides. Keep the original palettes
// here so the config reader can recover their exact colors.
const originalTheme: Theme = {
  id: 'sherpa',
  name: 'Sherpa',
  colors: {
    bg: '#151915',
    text: '#e3e7dc',
    muted: '#88917e',
    accent: '#c3d6a1',
    'on-accent': '#192019',
    'surface-tint': '#ffffff',
    'border-tint': '#ffffff',
    shade: '#000000',
    error: '#eeaaa0',
    'error-tint': '#cd5d4b',
    'code-bg': '#111510',
    'diff-add': '#233824',
    'diff-remove': '#412725',
    'diff-mark': '#756029',
    ...githubSyntaxColors,
  },
}

const dark = {
  ...originalTheme.colors,
  'syntax-comment': '#b1bcc8',
  'syntax-ignored': '#b1bcc8',
  'syntax-keyword': '#ff9d93',
}
const light: ThemeColors = {
  bg: '#f7f9fb',
  text: '#202d38',
  muted: '#546676',
  accent: '#235f95',
  'on-accent': '#ffffff',
  'surface-tint': '#344e68',
  'border-tint': '#102a43',
  shade: '#718395',
  error: '#9d3028',
  'error-tint': '#bd493e',
  'code-bg': '#f1f5f9',
  'diff-add': '#dbeedf',
  'diff-remove': '#f7e1e1',
  'diff-mark': '#f2d68b',
  'syntax-text': '#25374a',
  'syntax-comment': '#495e6d',
  'syntax-keyword': '#922b49',
  'syntax-constant': '#174e8c',
  'syntax-variable': '#754011',
  'syntax-function': '#633a87',
  'syntax-tag': '#215d3c',
  'syntax-string': '#235871',
  'syntax-invalid': '#9b3324',
  'syntax-control': '#641d2c',
  'syntax-ignored': '#495e6d',
}

const legacyThemes: Theme[] = [
  originalTheme,
  {
    id: 'midnight-fjord',
    name: 'Midnight Fjord',
    colors: {
      ...dark,
      bg: '#151e30',
      text: '#e0eaf9',
      muted: '#9aaac4',
      accent: '#9bc6ff',
      'on-accent': '#0d2545',
      'code-bg': '#101828',
      'diff-add': '#1c3837',
      'diff-remove': '#432c3a',
      'diff-mark': '#514829',
      'syntax-keyword': '#ff9fb1',
      'syntax-function': '#bcaeff',
    },
  },
  {
    id: 'ember',
    name: 'Ember',
    colors: {
      ...dark,
      bg: '#261c19',
      text: '#f0e3d7',
      muted: '#b6a192',
      accent: '#ffb382',
      'on-accent': '#3a2014',
      'code-bg': '#1d1513',
      'diff-add': '#303a27',
      'diff-remove': '#4b2823',
      'diff-mark': '#584226',
      'syntax-string': '#eed39d',
      'syntax-constant': '#a3d4d3',
    },
  },
  {
    id: 'deep-current',
    name: 'Deep Current',
    colors: {
      ...dark,
      bg: '#102326',
      text: '#d9ede9',
      muted: '#91adae',
      accent: '#76d9c8',
      'on-accent': '#0b302b',
      'code-bg': '#0b1b20',
      'diff-add': '#183b33',
      'diff-remove': '#402b32',
      'diff-mark': '#474728',
      'syntax-keyword': '#f4a6bc',
      'syntax-function': '#9ad5ef',
    },
  },
  {
    id: 'amethyst',
    name: 'Amethyst',
    colors: {
      ...dark,
      bg: '#231d30',
      text: '#ede5f3',
      muted: '#afa0be',
      accent: '#d1aff4',
      'on-accent': '#30203e',
      'code-bg': '#1a1525',
      'diff-add': '#243a35',
      'diff-remove': '#462a39',
      'diff-mark': '#53422f',
      'syntax-keyword': '#f3a1d1',
      'syntax-string': '#a2dcce',
    },
  },
  {
    id: 'graphite',
    name: 'Graphite',
    colors: {
      ...dark,
      bg: '#1c1d20',
      text: '#efefec',
      muted: '#a2a3a8',
      accent: '#eed072',
      'on-accent': '#292516',
      'code-bg': '#141517',
      'diff-add': '#27372e',
      'diff-remove': '#402b2e',
      'diff-mark': '#50452a',
      'syntax-keyword': '#efad86',
      'syntax-function': '#e3c989',
      'syntax-string': '#a8d7bd',
    },
  },
  {
    id: 'alpine-day',
    name: 'Alpine Day',
    colors: {
      ...light,
      bg: '#f4f7ef',
      text: '#293325',
      muted: '#596851',
      accent: '#42632e',
      'code-bg': '#edf2e7',
      'diff-add': '#d7eacb',
      'syntax-string': '#315c34',
    },
  },
  {
    id: 'sandstone',
    name: 'Sandstone',
    colors: {
      ...light,
      bg: '#fbf4e8',
      text: '#392e24',
      muted: '#736251',
      accent: '#915027',
      'surface-tint': '#745132',
      'code-bg': '#f6edde',
      'diff-add': '#e1ecd1',
      'diff-remove': '#f6ded3',
      'diff-mark': '#ecd19a',
      'syntax-keyword': '#883c27',
    },
  },
  {
    id: 'sea-glass',
    name: 'Sea Glass',
    colors: {
      ...light,
      bg: '#edf7f4',
      text: '#203633',
      muted: '#476b63',
      accent: '#196b60',
      'surface-tint': '#1e6057',
      'code-bg': '#e5f0ed',
      'diff-add': '#cde7d9',
      'diff-remove': '#f4dfe1',
      'diff-mark': '#ebdca4',
      'syntax-function': '#4e477c',
    },
  },
  {
    id: 'rose-quartz',
    name: 'Rose Quartz',
    colors: {
      ...light,
      bg: '#fbf2f4',
      text: '#3c2d38',
      muted: '#765e6c',
      accent: '#904667',
      'surface-tint': '#75445c',
      'code-bg': '#f6ebef',
      'diff-add': '#dbe9dc',
      'diff-remove': '#f5dbe2',
      'diff-mark': '#edd5a3',
      'syntax-keyword': '#89395e',
    },
  },
  { id: 'blueprint', name: 'Blueprint', colors: light },
]

function rebaseTheme(
  id: string,
  name: string,
  legacy: Theme,
  overrides: Partial<ThemeColors>,
): CustomTheme {
  const colors = { ...legacy.colors, ...overrides }
  const base = colorScheme(colors) === 'light' ? githubLightTheme : defaultTheme
  return {
    id,
    name,
    base: base.id,
    colors: Object.fromEntries(
      colorTokens
        .filter((key) => colors[key] !== base.colors[key])
        .map((key) => [key, colors[key]]),
    ),
  }
}

export function migrateAppearance(appearance: Appearance): Appearance {
  const saved = appearance.customThemes ?? []
  const activePreset =
    !saved.some(({ id }) => id === appearance.theme) &&
    legacyThemes.find(({ id }) => id === appearance.theme)
  if (!activePreset && !saved.length) return appearance
  const reserved = new Set(saved.map(({ id }) => id))
  const renamed = new Map<string, string>()
  const customThemes = saved.map((theme) => {
    const oldBase = legacyThemes.find(({ id }) => id === theme.base)
    if (!oldBase) return theme
    // Hand-authored configs can have a custom ID that a new editor preset now uses.
    if (findBuiltIn(theme.id) && !renamed.has(theme.id)) {
      let id = `custom-${theme.id}`
      let suffix = 2
      while (reserved.has(id)) id = `custom-${theme.id}-${suffix++}`
      renamed.set(theme.id, id)
      reserved.add(id)
    }
    return rebaseTheme(renamed.get(theme.id) ?? theme.id, theme.name, oldBase, theme.colors)
  })
  if (activePreset)
    customThemes.push(rebaseTheme(activePreset.id, activePreset.name, activePreset, {}))
  return { theme: renamed.get(appearance.theme) ?? appearance.theme, customThemes }
}
