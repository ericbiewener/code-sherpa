// These keys are shared by the settings editor, portable config, and CSS custom properties.
export const colorGroups = {
  Interface: {
    bg: 'Background',
    text: 'Text',
    muted: 'Secondary text',
    accent: 'Accent',
    'on-accent': 'Text on accent',
    'surface-tint': 'Surface tint',
    'border-tint': 'Border tint',
    shade: 'Shadows and insets',
    error: 'Error text',
    'error-tint': 'Error tint',
  },
  'Code review': {
    'code-bg': 'Code background',
    'diff-add': 'Added line',
    'diff-remove': 'Removed line',
    'diff-mark': 'Highlighted range',
  },
  'Syntax highlighting': {
    'syntax-text': 'Plain code',
    'syntax-comment': 'Comments',
    'syntax-keyword': 'Keywords',
    'syntax-constant': 'Constants and types',
    'syntax-variable': 'Variables',
    'syntax-function': 'Functions',
    'syntax-tag': 'Tags',
    'syntax-string': 'Strings',
    'syntax-invalid': 'Invalid syntax',
    'syntax-control': 'Control characters',
    'syntax-ignored': 'Ignored diff metadata',
  },
} as const

type Group = typeof colorGroups
export type ColorToken = { [K in keyof Group]: keyof Group[K] }[keyof Group]
export type ThemeColors = Record<ColorToken, string>
export const colorTokens = Object.values(colorGroups).flatMap(Object.keys) as ColorToken[]
export const hexColor = /^#[\da-f]{6}$/i

export interface Theme {
  id: string
  name: string
  colors: ThemeColors
}

export interface CustomTheme {
  id: string
  name: string
  base: string
  colors: Partial<ThemeColors>
}

export interface Appearance {
  theme: string
  customThemes?: CustomTheme[]
}

export type ThemeChange =
  | { action: 'select' | 'delete'; id: string }
  | { action: 'create'; theme: Omit<CustomTheme, 'id'> }
  | { action: 'update'; theme: CustomTheme }

// Shiki's GitHub Dark Default grammar emits these foregrounds.
export const githubSyntaxColors = {
  'syntax-text': '#e6edf3',
  'syntax-comment': '#8b949e',
  'syntax-keyword': '#ff7b72',
  'syntax-constant': '#79c0ff',
  'syntax-variable': '#ffa657',
  'syntax-function': '#d2a8ff',
  'syntax-tag': '#7ee787',
  'syntax-string': '#a5d6ff',
  'syntax-invalid': '#ffa198',
  'syntax-control': '#f0f6fc',
  'syntax-ignored': '#161b22',
} satisfies Partial<ThemeColors>

export const originalTheme: Theme = {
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

export const builtInThemes: Theme[] = [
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

export function findBuiltIn(id: string) {
  return builtInThemes.find((theme) => theme.id === id)
}

export function resolveTheme(appearance?: Appearance): Theme {
  if (!appearance) return originalTheme
  const custom = appearance.customThemes?.find((theme) => theme.id === appearance.theme)
  if (!custom) return findBuiltIn(appearance.theme) ?? originalTheme
  const base = findBuiltIn(custom.base) ?? originalTheme
  return { id: custom.id, name: custom.name, colors: { ...base.colors, ...custom.colors } }
}

// Match native controls and embedded images to the actual background, including custom colors.
export function colorScheme(colors: ThemeColors): 'light' | 'dark' {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = Number.parseInt(colors.bg.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? 'light' : 'dark'
}
