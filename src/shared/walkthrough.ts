import { z } from 'zod'

const coordinate = z.number().int().positive().max(100_000_000)
const highlight = z.object({
  startLine: coordinate,
  startColumn: coordinate,
  endLine: coordinate,
  endColumn: coordinate,
})
export const codeRefSchema = z
  .object({
    path: z
      .string()
      .min(1)
      .max(4096)
      .refine(
        (path) =>
          // biome-ignore lint/suspicious/noControlCharactersInRegex: Control characters cannot appear in review paths.
          !/[\\\x00-\x1f]/.test(path) &&
          !/^[A-Za-z]:/.test(path) &&
          path
            .split('/')
            .every(
              (part) => !!part && part !== '.' && part !== '..' && part.toLowerCase() !== '.git',
            ),
      ),
    commit: z.enum(['HEAD', 'BASE']).default('HEAD'),
    kind: z.enum(['source', 'diff']).default('source'),
    startLine: coordinate,
    endLine: coordinate,
    highlight: highlight.optional(),
  })
  .refine(
    (ref) =>
      ref.endLine >= ref.startLine &&
      ref.endLine - ref.startLine < 300 &&
      (!ref.highlight ||
        (ref.highlight.startLine >= ref.startLine &&
          ref.highlight.endLine <= ref.endLine &&
          (ref.highlight.endLine > ref.highlight.startLine ||
            (ref.highlight.endLine === ref.highlight.startLine &&
              ref.highlight.endColumn >= ref.highlight.startColumn)))),
  )
export const stepSchema = z.object({
  kind: z.enum(['overview', 'step', 'answer']).optional(),
  title: z.string().trim().min(1).max(200),
  step: z
    .array(
      z.object({
        text: z
          .string()
          .trim()
          .min(1)
          .describe(
            'The Markdown explanation shown to the reviewer. Include the concrete changes and their effect.',
          ),
        codeRefs: z
          .array(codeRefSchema)
          .max(12)
          .describe('Verified code excerpts for this explanation, or an empty array.'),
      }),
    )
    .min(1)
    .max(30),
  final: z
    .boolean()
    .optional()
    .describe(
      'Set true only on the last walkthrough step. Omit for overviews and follow-up answers.',
    ),
})
const sha = z.string().regex(/^[a-f0-9]{40}$/)
export const snapshotSchema = z.object({
  base: sha,
  head: sha,
  title: z.string(),
  checkout: z.object({ path: z.string(), owned: z.boolean() }).optional(),
})
export type CodeRef = z.infer<typeof codeRefSchema>
export type WalkthroughStep = z.infer<typeof stepSchema>
export type Snapshot = z.infer<typeof snapshotSchema>
export interface CodeLine {
  text: string
  base?: number
  head?: number
  kind: 'source' | 'add' | 'remove'
}

// Some agents introduce the JSON with a sentence on a separate line.
function stepPayload(text: string) {
  const start = text.search(/^[^\S\r\n]*(?:```(?:json|walkthrough)?[ \t]*\r?\n\s*)?\{/im)
  return start < 0 ? '' : text.slice(start).trim()
}

export function looksLikeStep(text: string) {
  if (/^\s*(?:```(?:json|walkthrough)?\s*)?\{\s*"(?:title|step|kind)"/i.test(text)) return true
  // In a conversational reply, an example may have an unrelated "kind".
  return /^(?:```(?:json|walkthrough)?\s*)?\{\s*"kind"\s*:\s*"(?:overview|step|answer)"/i.test(
    stepPayload(text),
  )
}

export function parseStep(text: string): WalkthroughStep | undefined {
  const json = stepPayload(text)
    .replace(/^```(?:json|walkthrough)?\s*\n([\s\S]*)\n[ \t]*```$/i, '$1')
    .trimStart()
  if (!json.startsWith('{')) return
  try {
    return stepSchema.safeParse(JSON.parse(json)).data
  } catch {
    return
  }
}
