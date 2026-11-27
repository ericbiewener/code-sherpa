import { readFile, realpath, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { type ParseError, parse as parseJsonc, printParseErrorCode } from 'jsonc-parser'
import { parse as parsePlist } from 'plist'
import { z } from 'zod'
import {
  type ColorToken,
  type CustomTheme,
  colorScheme,
  defaultTheme,
  githubLightTheme,
  type ThemeColors,
} from '../shared/themes'

const ruleSchema = z.object({
  scope: z.union([z.string(), z.array(z.string())]).optional(),
  settings: z
    .object({ foreground: z.string().optional(), background: z.string().optional() })
    .optional(),
})
const themeFileSchema = z.object({
  name: z.string().optional(),
  type: z.string().optional(),
  include: z.string().optional(),
  colors: z.record(z.string(), z.unknown()).optional(),
  tokenColors: z.union([z.array(ruleSchema), z.string()]).optional(),
  settings: z.array(ruleSchema).optional(), // TextMate .tmTheme palette
  semanticHighlighting: z.boolean().optional(),
  semanticTokenColors: z
    .record(z.string(), z.union([z.string(), z.object({ foreground: z.string().optional() })]))
    .optional(),
})
type ThemeFile = z.infer<typeof themeFileSchema>
type LoadedTheme = Omit<ThemeFile, 'include' | 'settings' | 'tokenColors'> & {
  tokenColors: z.infer<typeof ruleSchema>[]
}

const exportHint =
  'In VS Code, run “Developer: Generate Color Theme From Current Settings” to export a standalone theme.'

async function loadTheme(file: string): Promise<LoadedTheme> {
  const root = dirname(file)
  const visited = new Set<string>()
  let remainingBytes = 4 * 1024 * 1024

  async function read(path: string): Promise<ThemeFile> {
    const kind = extname(path).toLowerCase()
    if (!['.json', '.jsonc', '.tmtheme'].includes(kind))
      throw new Error(`Choose a .json, .jsonc, or .tmTheme color theme file. ${exportHint}`)
    const info = await stat(path)
    if (!info.isFile() || info.size > remainingBytes)
      throw new Error('Choose a theme with at most 4 MB of theme files.')
    remainingBytes -= info.size
    const text = (await readFile(path, 'utf8')).replace(/^\uFEFF/, '')
    let raw: unknown
    if (kind === '.tmtheme') {
      try {
        raw = parsePlist(text)
      } catch {
        throw new Error(`Could not read the TextMate palette in ${basename(path)}.`)
      }
    } else {
      const errors: ParseError[] = []
      raw = parseJsonc(text, errors, { allowTrailingComma: true })
      if (errors.length) {
        const { offset, error } = errors[0]
        const line = text.slice(0, offset).split('\n').length
        throw new Error(
          `Invalid JSON in ${basename(path)} at line ${line} (${printParseErrorCode(error)}).`,
        )
      }
    }
    const parsed = themeFileSchema.safeParse(raw)
    if (!parsed.success)
      throw new Error(
        `Invalid theme field in ${basename(path)}: ${parsed.error.issues[0].path.join('.') || 'theme'}.`,
      )
    return parsed.data
  }

  async function referencedFile(from: string, ref: string): Promise<string> {
    if (!ref || isAbsolute(ref) || /^[a-z][a-z\d+.-]*:/i.test(ref))
      throw new Error(`Theme references must be local relative paths. ${exportHint}`)
    const path = await realpath(resolve(dirname(from), ref)).catch(() => {
      throw new Error(`Could not find the referenced theme file “${ref}”. ${exportHint}`)
    })
    const child = relative(root, path)
    if (child === '..' || child.startsWith(`..${sep}`) || isAbsolute(child))
      throw new Error(`The theme references a file outside its folder. ${exportHint}`)
    return path
  }

  async function load(path: string): Promise<LoadedTheme> {
    if (visited.has(path)) throw new Error(`Circular theme include in ${basename(path)}.`)
    if (visited.size >= 32) throw new Error('The theme includes too many nested files.')
    visited.add(path)
    const doc = await read(path)
    const parent = doc.include ? await load(await referencedFile(path, doc.include)) : undefined
    let rules = doc.tokenColors ?? doc.settings ?? []
    if (typeof rules === 'string') {
      const palette = await read(await referencedFile(path, rules))
      if (!palette.settings)
        throw new Error('The referenced tokenColors file must contain TextMate settings.')
      rules = palette.settings
    }
    return {
      name: doc.name,
      type: doc.type ?? parent?.type,
      colors: { ...parent?.colors, ...doc.colors },
      tokenColors: [...(parent?.tokenColors ?? []), ...rules],
      semanticHighlighting: doc.semanticHighlighting ?? parent?.semanticHighlighting,
      semanticTokenColors: { ...parent?.semanticTokenColors, ...doc.semanticTokenColors },
    }
  }
  return load(file)
}

function hex(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/i.test(value)) return
  const digits = value.slice(1).toLowerCase()
  const expanded =
    digits.length <= 4 ? [...digits].map((digit) => digit.repeat(2)).join('') : digits
  return `#${expanded}`
}

// Sherpa stores opaque RGB. Composite translucent VS Code colors on the surface where they render.
function flatten(color: string, background: string) {
  if (color.length === 7) return color
  const alpha = Number.parseInt(color.slice(7), 16) / 255
  const channels = [1, 3, 5].map((i) => {
    const fg = Number.parseInt(color.slice(i, i + 2), 16)
    const bg = Number.parseInt(background.slice(i, i + 2), 16)
    return Math.round(fg * alpha + bg * (1 - alpha))
      .toString(16)
      .padStart(2, '0')
  })
  return `#${channels.join('')}`
}

const workbenchRoles = {
  muted: ['descriptionForeground', 'editorLineNumber.foreground'],
  accent: ['button.background', 'textLink.foreground', 'focusBorder'],
  'surface-tint': ['input.foreground', 'foreground'],
  'border-tint': ['contrastBorder', 'panel.border', 'input.border', 'sideBar.border'],
  shade: ['widget.shadow', 'scrollbar.shadow'],
  error: ['errorForeground', 'editorError.foreground'],
  'error-tint': ['inputValidation.errorBackground', 'errorForeground', 'editorError.foreground'],
  'diff-add': ['diffEditor.insertedLineBackground', 'diffEditor.insertedTextBackground'],
  'diff-remove': ['diffEditor.removedLineBackground', 'diffEditor.removedTextBackground'],
  'diff-mark': [
    'editor.findMatchHighlightBackground',
    'editor.findMatchBackground',
    'editor.selectionBackground',
  ],
} satisfies Partial<Record<ColorToken, string[]>>

// Representative general scopes for each of the syntax colors exposed by the theme editor.
const syntaxRoles = {
  'syntax-comment': {
    semantic: ['comment'],
    scopes: ['comment', 'punctuation.definition.comment'],
  },
  'syntax-keyword': {
    semantic: ['keyword'],
    scopes: ['keyword', 'keyword.control', 'storage.type', 'storage.modifier', 'storage'],
  },
  'syntax-constant': {
    semantic: ['number', 'enumMember', 'type'],
    scopes: ['constant.numeric', 'constant', 'support.type', 'entity.name.type'],
  },
  'syntax-variable': {
    semantic: ['variable', 'parameter', 'property'],
    scopes: ['variable', 'variable.other', 'variable.parameter'],
  },
  'syntax-function': {
    semantic: ['function', 'method'],
    scopes: ['entity.name.function', 'support.function', 'variable.function'],
  },
  'syntax-tag': { semantic: [], scopes: ['entity.name.tag', 'support.class.component'] },
  'syntax-string': { semantic: ['string'], scopes: ['string', 'string.quoted'] },
  'syntax-invalid': { semantic: [], scopes: ['invalid.illegal', 'invalid'] },
  'syntax-control': {
    semantic: [],
    scopes: ['carriage-return', 'constant.character.control', 'constant.character.escape'],
  },
  'syntax-ignored': {
    semantic: [],
    scopes: ['markup.ignored', 'markup.untracked', 'meta.diff.header'],
  },
} satisfies Partial<Record<ColorToken, { semantic: string[]; scopes: string[] }>>

function importBase(
  type: string | undefined,
  background: string | undefined,
  name: string,
  foreground: string | undefined,
) {
  switch (type?.toLowerCase()) {
    case 'light':
    case 'vs':
    case 'hclight':
    case 'hc-light':
      return githubLightTheme
    case 'dark':
    case 'vs-dark':
    case 'hc':
    case 'hcdark':
    case 'hc-black':
    case 'hc-dark':
      return defaultTheme
  }
  if (background && background.slice(7) !== '00')
    return colorScheme({ bg: background }) === 'light' ? githubLightTheme : defaultTheme
  const words = name.toLowerCase().split(/[^a-z]+/)
  if (words.includes('light')) return githubLightTheme
  if (words.includes('dark')) return defaultTheme
  return foreground && colorScheme({ bg: foreground }) === 'dark' ? githubLightTheme : defaultTheme
}

function scopeColor(scopes: Map<string, string>, candidates: string[]) {
  for (const scope of candidates) {
    const exact = scopes.get(scope)
    if (exact) return exact
  }
  for (const scope of candidates) {
    for (const [key, color] of scopes) {
      if (key.startsWith(`${scope}.`)) return color
    }
    const parts = scope.split('.')
    while (parts.length > 1) {
      parts.pop()
      const parent = scopes.get(parts.join('.'))
      if (parent) return parent
    }
  }
}

export async function importVSCodeTheme(file: string): Promise<Omit<CustomTheme, 'id'>> {
  const theme = await loadTheme(await realpath(file))
  const workbench = (...keys: string[]) => keys.map((key) => hex(theme.colors?.[key])).find(Boolean)
  const scopes = new Map<string, string>()
  const contextualScopes = new Map<string, string>()
  let plainText: string | undefined
  let plainBackground: string | undefined
  for (const rule of theme.tokenColors) {
    if (!rule.settings) continue
    const foreground = hex(rule.settings.foreground)
    const selectors = [rule.scope ?? '']
      .flat()
      .flatMap((scope) => scope.split(','))
      .map((scope) => scope.trim())
    if (!selectors.length || selectors.every((scope) => !scope)) {
      plainText = foreground ?? plainText
      plainBackground = hex(rule.settings.background) ?? plainBackground
    } else if (foreground) {
      for (const selector of selectors) {
        if (!selector) continue
        const parts = selector.split(/\s+/)
        const leaf = parts.at(-1)
        if (parts.length === 1) scopes.set(selector, foreground)
        else if (leaf && !parts.includes('-')) contextualScopes.set(leaf, foreground)
      }
    }
  }

  const editor = workbench('editor.background') ?? plainBackground
  const surface = workbench('sideBar.background', 'panel.background') ?? editor
  const editorText = workbench('editor.foreground') ?? plainText
  const filename = basename(file, extname(file)).replace(/[-_.]color[-_.]theme$/i, '')
  const name =
    [theme.name, filename].map((value) => value?.replace(/[\r\n\0]+/g, ' ').trim()).find(Boolean) ||
    'Imported theme'
  const base = importBase(
    theme.type,
    editor ?? surface,
    name,
    editorText ?? workbench('foreground'),
  )
  const colors: Partial<ThemeColors> = {}
  const set = (key: ColorToken, color: string | undefined, backdrop: string) => {
    if (color) colors[key] = flatten(color, backdrop)
  }
  set('bg', surface, base.colors.bg)
  const bg = colors.bg ?? base.colors.bg
  set('code-bg', editor, base.colors['code-bg'])
  const code = colors['code-bg'] ?? base.colors['code-bg']
  set('text', workbench('foreground') ?? editorText, bg)
  set('syntax-text', editorText ?? workbench('foreground'), code)
  for (const [token, keys] of Object.entries(workbenchRoles)) {
    set(token as ColorToken, workbench(...keys), token.startsWith('diff-') ? code : bg)
  }
  if (colors.accent || workbench('button.foreground')) {
    const accent = colors.accent ?? base.colors.accent
    set(
      'on-accent',
      workbench('button.foreground') ??
        (colorScheme({ bg: accent }) === 'light' ? '#000000' : '#ffffff'),
      accent,
    )
  }

  const semanticColors = new Map<string, string>()
  const specializedColors = new Map<string, string>()
  if (theme.semanticHighlighting !== false) {
    for (const [selector, style] of Object.entries(theme.semanticTokenColors ?? {})) {
      const color = hex(typeof style === 'string' ? style : style.foreground)
      if (!color) continue
      const [kind] = selector.split(/[.:]/)
      if (kind === selector) semanticColors.set(kind, color)
      else specializedColors.set(kind, color)
    }
  }
  for (const [token, { semantic, scopes: candidates }] of Object.entries(syntaxRoles)) {
    // A single Sherpa color serves every language. Use narrower rules only if a general rule is missing.
    const color =
      semantic.map((key) => semanticColors.get(key)).find(Boolean) ??
      scopeColor(scopes, candidates) ??
      semantic.map((key) => specializedColors.get(key)).find(Boolean) ??
      scopeColor(contextualScopes, candidates) ??
      (semantic.length ? semanticColors.get('*') : undefined)
    set(token as ColorToken, color, code)
  }
  if (!Object.keys(colors).length)
    throw new Error(`This file contains no colors that Code Sherpa can import. ${exportHint}`)
  return { name: name.slice(0, 80), base: base.id, colors }
}
