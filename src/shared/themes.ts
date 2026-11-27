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

// Adapt editor palettes to the interface, diff backgrounds and syntax roles used by Sherpa.
// Some foregrounds are adjusted for legibility on added, removed and marked lines.
type EditorColors = Pick<
  ThemeColors,
  | 'bg'
  | 'text'
  | 'muted'
  | 'accent'
  | 'error'
  | 'code-bg'
  | 'diff-add'
  | 'diff-remove'
  | 'diff-mark'
  | 'syntax-comment'
  | 'syntax-keyword'
  | 'syntax-constant'
  | 'syntax-variable'
  | 'syntax-function'
  | 'syntax-tag'
  | 'syntax-string'
>

function editorTheme(id: string, name: string, colors: EditorColors): Theme {
  const dark = colorScheme(colors) === 'dark'
  const tint = dark ? '#ffffff' : colors.text
  return {
    id,
    name,
    colors: {
      ...colors,
      'on-accent': dark ? colors.bg : '#ffffff',
      'surface-tint': tint,
      'border-tint': tint,
      shade: dark ? '#000000' : colors.muted,
      'error-tint': colors.error,
      'syntax-text': colors.text,
      'syntax-invalid': colors.error,
      'syntax-control': colors.text,
      'syntax-ignored': colors['syntax-comment'],
    },
  }
}

export const defaultTheme = editorTheme('github-dark-default', 'GitHub Dark Default', {
  bg: '#010409',
  text: '#e6edf3',
  muted: '#8b949e',
  accent: '#58a6ff',
  error: '#ff7b72',
  'code-bg': '#0d1117',
  'diff-add': '#10231c',
  'diff-remove': '#2c171c',
  'diff-mark': '#332b15',
  'syntax-comment': '#8b949e',
  'syntax-keyword': '#ff7b72',
  'syntax-constant': '#79c0ff',
  'syntax-variable': '#ffa657',
  'syntax-function': '#d2a8ff',
  'syntax-tag': '#7ee787',
  'syntax-string': '#a5d6ff',
})

export const githubLightTheme = editorTheme('github-light-default', 'GitHub Light Default', {
  bg: '#f6f8fa',
  text: '#1f2328',
  muted: '#59636e',
  accent: '#0969da',
  error: '#cf222e',
  'code-bg': '#ffffff',
  'diff-add': '#e6ffec',
  'diff-remove': '#ffebe9',
  'diff-mark': '#fff2c2',
  'syntax-comment': '#636c76',
  'syntax-keyword': '#cf222e',
  'syntax-constant': '#0550ae',
  'syntax-variable': '#953800',
  'syntax-function': '#7e4ad8',
  'syntax-tag': '#116329',
  'syntax-string': '#0a3069',
})

export const builtInThemes: Theme[] = [
  defaultTheme,
  editorTheme('one-dark-pro', 'One Dark Pro', {
    bg: '#21252b',
    text: '#abb2bf',
    muted: '#9da5b3',
    accent: '#61afef',
    error: '#e8888f',
    'code-bg': '#282c34',
    'diff-add': '#273b33',
    'diff-remove': '#402d35',
    'diff-mark': '#3e362c',
    'syntax-comment': '#a1a7b2',
    'syntax-keyword': '#cf84e6',
    'syntax-constant': '#d19a66',
    'syntax-variable': '#ed8992',
    'syntax-function': '#61afef',
    'syntax-tag': '#ed8992',
    'syntax-string': '#98c379',
  }),
  editorTheme('dracula', 'Dracula', {
    bg: '#21222c',
    text: '#f8f8f2',
    muted: '#a1a8c6',
    accent: '#bd93f9',
    error: '#ff7979',
    'code-bg': '#282a36',
    'diff-add': '#283d39',
    'diff-remove': '#422d3b',
    'diff-mark': '#3c332f',
    'syntax-comment': '#9aa5cb',
    'syntax-keyword': '#ff79c6',
    'syntax-constant': '#bd93f9',
    'syntax-variable': '#ffb86c',
    'syntax-function': '#50fa7b',
    'syntax-tag': '#ff79c6',
    'syntax-string': '#f1fa8c',
  }),
  editorTheme('ayu-dark', 'Ayu Dark', {
    bg: '#0d1017',
    text: '#bfbdb6',
    muted: '#8c96a6',
    accent: '#e6b450',
    error: '#f26d78',
    'code-bg': '#10141c',
    'diff-add': '#1c2923',
    'diff-remove': '#2c1f27',
    'diff-mark': '#352d1c',
    'syntax-comment': '#919ba7',
    'syntax-keyword': '#ff8f40',
    'syntax-constant': '#d2a6ff',
    'syntax-variable': '#d2a6ff',
    'syntax-function': '#ffb454',
    'syntax-tag': '#39bae6',
    'syntax-string': '#aad94c',
  }),
  editorTheme('night-owl', 'Night Owl', {
    bg: '#011627',
    text: '#d6deeb',
    muted: '#93a7b7',
    accent: '#82aaff',
    error: '#ff7470',
    'code-bg': '#011627',
    'diff-add': '#162c30',
    'diff-remove': '#302234',
    'diff-mark': '#23374b',
    'syntax-comment': '#90a3a3',
    'syntax-keyword': '#c792ea',
    'syntax-constant': '#f78c6c',
    'syntax-variable': '#d7dbe0',
    'syntax-function': '#82aaff',
    'syntax-tag': '#caece6',
    'syntax-string': '#ecc48d',
  }),
  editorTheme('vscode-dark-2026', 'VS Code Dark 2026', {
    bg: '#191a1b',
    text: '#bbbebf',
    muted: '#989898',
    accent: '#48a0c7',
    error: '#f48771',
    'code-bg': '#121314',
    'diff-add': '#17231a',
    'diff-remove': '#2d1919',
    'diff-mark': '#182e3a',
    'syntax-comment': '#8b949e',
    'syntax-keyword': '#72aedf',
    'syntax-constant': '#79c0ff',
    'syntax-variable': '#ffa657',
    'syntax-function': '#d2a8ff',
    'syntax-tag': '#7ee787',
    'syntax-string': '#a5d6ff',
  }),
  githubLightTheme,
  editorTheme('atom-one-light', 'Atom One Light', {
    bg: '#eaeaeb',
    text: '#383a42',
    muted: '#626570',
    accent: '#305ec3',
    error: '#b4313f',
    'code-bg': '#fafafa',
    'diff-add': '#e6f2e7',
    'diff-remove': '#f9e7e8',
    'diff-mark': '#e7eafa',
    'syntax-comment': '#686a72',
    'syntax-keyword': '#a626a4',
    'syntax-constant': '#855b00',
    'syntax-variable': '#383a42',
    'syntax-function': '#325fc1',
    'syntax-tag': '#b33e34',
    'syntax-string': '#3a7339',
  }),
  editorTheme('ayu-light', 'Ayu Light', {
    bg: '#f8f9fa',
    text: '#5c6166',
    muted: '#616a77',
    accent: '#925400',
    error: '#b72f3a',
    'code-bg': '#fcfcfc',
    'diff-add': '#eaf3e5',
    'diff-remove': '#fbeaec',
    'diff-mark': '#f8ebcf',
    'syntax-comment': '#64676b',
    'syntax-keyword': '#a4470e',
    'syntax-constant': '#775299',
    'syntax-variable': '#775299',
    'syntax-function': '#856000',
    'syntax-tag': '#216d87',
    'syntax-string': '#557500',
  }),
  editorTheme('light-owl', 'Light Owl', {
    bg: '#f0f0f0',
    text: '#403f53',
    muted: '#596879',
    accent: '#176c67',
    error: '#b23438',
    'code-bg': '#fbfbfb',
    'diff-add': '#e1f3ec',
    'diff-remove': '#f8e6e9',
    'diff-mark': '#e2ecf0',
    'syntax-comment': '#5d6981',
    'syntax-keyword': '#8641b1',
    'syntax-constant': '#9c0b79',
    'syntax-variable': '#403f53',
    'syntax-function': '#385fae',
    'syntax-tag': '#8641b1',
    'syntax-string': '#9e4949',
  }),
  editorTheme('vscode-light-2026', 'VS Code Light 2026', {
    bg: '#fafafd',
    text: '#202020',
    muted: '#606060',
    accent: '#0069cc',
    error: '#ad0707',
    'code-bg': '#ffffff',
    'diff-add': '#e9f4e9',
    'diff-remove': '#fcebec',
    'diff-mark': '#e2effa',
    'syntax-comment': '#636c76',
    'syntax-keyword': '#0550ae',
    'syntax-constant': '#0550ae',
    'syntax-variable': '#953800',
    'syntax-function': '#7e4ad8',
    'syntax-tag': '#116329',
    'syntax-string': '#0a3069',
  }),
]

export function findBuiltIn(id: string) {
  return builtInThemes.find((theme) => theme.id === id)
}

export function resolveTheme(appearance?: Appearance): Theme {
  if (!appearance) return defaultTheme
  const custom = appearance.customThemes?.find((theme) => theme.id === appearance.theme)
  if (!custom) return findBuiltIn(appearance.theme) ?? defaultTheme
  const base = findBuiltIn(custom.base) ?? defaultTheme
  return { id: custom.id, name: custom.name, colors: { ...base.colors, ...custom.colors } }
}

// Match native controls and embedded images to the actual background, including custom colors.
export function colorScheme(colors: Pick<ThemeColors, 'bg'>): 'light' | 'dark' {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = Number.parseInt(colors.bg.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? 'light' : 'dark'
}
