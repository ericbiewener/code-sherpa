import type { TranscriptItem } from '../../shared/types'
import type { WalkthroughStep } from '../../shared/walkthrough'

function isWalkthroughPage(
  message: TranscriptItem,
): message is TranscriptItem & { step: WalkthroughStep } {
  return !!message.step && message.step.kind !== 'answer'
}

export interface WalkthroughPage {
  id: string
  title: string
  number: number
  final?: boolean
}

interface TranscriptSection {
  page?: WalkthroughPage
  messages: TranscriptItem[]
}

export function walkthroughSections(messages: TranscriptItem[]): TranscriptSection[] {
  const sections: TranscriptSection[] = []
  let section: TranscriptSection = { messages: [] }
  let stepNumber = 0
  for (const message of walkthroughTranscript(messages)) {
    if (isWalkthroughPage(message)) {
      section = {
        page: {
          id: message.id,
          title: message.step.title,
          number: message.step.kind === 'overview' ? 0 : ++stepNumber,
          final: message.step.final,
        },
        messages: [],
      }
    }
    if (!section.messages.length) sections.push(section)
    section.messages.push(message)
  }
  return sections.length ? sections : [section]
}

function isWalkthroughRequest(message: TranscriptItem) {
  // Older transcripts stored the button's label without marking its origin.
  return (
    message.walkthroughRequest ??
    ([
      'Begin walkthrough',
      'Continue walkthrough',
      'Request PR overview',
      'Present the first step',
    ].includes(message.text) ||
      message.text.startsWith('Start walkthrough of '))
  )
}

export function walkthroughTranscript(messages: TranscriptItem[]) {
  const turns: TranscriptItem[][] = []
  for (const message of messages) {
    const current = turns.at(-1)
    if (!current || message.role === 'user') turns.push([message])
    else current.push(message)
  }

  return turns.flatMap((turn) => {
    if (!turn.some(isWalkthroughPage)) return turn
    return turn.filter(
      (message) => message.step || (message.role === 'user' && !isWalkthroughRequest(message)),
    )
  })
}
