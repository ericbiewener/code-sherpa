import { createHighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import { type BundledLanguage, bundledLanguages } from 'shiki/langs'
import githubDark from 'shiki/themes/github-dark-default.mjs'
import type { ThemedToken } from 'shiki/types'
import { githubSyntaxColors } from '../../shared/themes'
import type { CodeLine, CodeRef } from '../../shared/walkthrough'

export type SyntaxToken = Pick<ThemedToken, 'content' | 'color' | 'fontStyle'>
export type HighlightedCodeLine = CodeLine & { tokens?: SyntaxToken[] }

// Keep GitHub's grammar scopes and font styles. CSS variables let an already
// highlighted reference follow the application palette without re-tokenizing it.
const colorReplacements = Object.fromEntries(
  Object.entries(githubSyntaxColors).map(([token, color]) => [color, `var(--${token})`]),
)

const fileLanguages: Record<string, BundledLanguage> = {
  dockerfile: 'docker',
  containerfile: 'docker',
  makefile: 'make',
  gnumakefile: 'make',
  'cmakelists.txt': 'cmake',
  gemfile: 'ruby',
  rakefile: 'ruby',
  '.bashrc': 'shellscript',
  '.bash_profile': 'shellscript',
  '.zshrc': 'shellscript',
  '.zprofile': 'shellscript',
  '.profile': 'shellscript',
}
const extensionLanguages: Record<string, BundledLanguage> = {
  h: 'c',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hxx: 'cpp',
  hh: 'cpp',
  pyi: 'python',
  tf: 'terraform',
  tfvars: 'terraform',
  kt: 'kotlin',
  kts: 'kotlin',
  csproj: 'xml',
  svg: 'xml',
  htm: 'html',
}

function languageForPath(path: string): BundledLanguage | undefined {
  const name = path.split('/').at(-1)?.toLowerCase() ?? ''
  if (Object.hasOwn(fileLanguages, name)) return fileLanguages[name]
  if (name === '.env' || name.startsWith('.env.')) return 'dotenv'
  if (/^(dockerfile|containerfile)\./.test(name)) return 'docker'
  const extension = name.includes('.') ? name.split('.').at(-1) : undefined
  if (!extension) return
  if (Object.hasOwn(extensionLanguages, extension)) return extensionLanguages[extension]
  if (Object.hasOwn(bundledLanguages, extension)) return extension as BundledLanguage
}

let highlighter: ReturnType<typeof createHighlighterCore> | undefined

export async function highlightCodeLines(
  lines: CodeLine[],
  path: string,
  commit: CodeRef['commit'],
): Promise<HighlightedCodeLine[]> {
  const language = languageForPath(path)
  if (!language || !lines.length) return lines
  try {
    highlighter ??= createHighlighterCore({
      themes: [githubDark],
      langs: [],
      engine: createJavaScriptRegexEngine(),
    })
    const instance = await highlighter
    await instance.loadLanguage(bundledLanguages[language])
    const result: HighlightedCodeLine[] = lines.map((line) => ({ ...line }))
    // Tokenize each revision as a whole so multiline syntax survives the gutters
    // and removed text cannot change the grammar state of added text.
    for (const [side, kind] of [
      ['BASE', 'remove'],
      ['HEAD', 'add'],
    ] as const) {
      if (side !== commit && !lines.some((line) => line.kind === kind)) continue
      const indices = lines.flatMap((line, i) =>
        line.kind === 'source' || line.kind === kind ? [i] : [],
      )
      const tokens = instance.codeToTokensBase(indices.map((i) => lines[i].text).join('\n'), {
        lang: language,
        theme: githubDark.name,
        colorReplacements,
      })
      indices.forEach((index, i) => {
        if (side === commit || lines[index].kind === kind) result[index].tokens = tokens[i]
      })
    }
    return result
  } catch {
    // A failed grammar must never hide the underlying reference.
    return lines
  }
}
