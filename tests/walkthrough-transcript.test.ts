import { expect, it } from 'vitest'
import { walkthroughTranscript } from '../src/renderer/src/walkthroughTranscript'
import type { TranscriptItem } from '../src/shared/types'

function message(
  role: TranscriptItem['role'],
  text: string,
  extra: Partial<TranscriptItem> = {},
): TranscriptItem {
  return { id: text, role, text, createdAt: 1, ...extra }
}

const step = message('assistant', 'Step 1', {
  step: { title: 'Step 1', step: [{ text: 'The fallback changed.', codeRefs: [] }] },
})
const progress = [message('assistant', 'Inspecting the diff.'), message('tool', 'Read config.ts')]

it.each([
  message('user', 'Begin walkthrough'),
  message('user', 'Continue walkthrough'),
  message('user', 'Generate a step', { walkthroughRequest: true }),
])('shows live preparation for "$text" until a step is available', (request) => {
  const discussion = [
    message('user', 'Why change the fallback?'),
    message('assistant', 'For new callers.'),
  ]
  const preparing = [...discussion, request, ...progress]
  expect(walkthroughTranscript(preparing)).toEqual(preparing)
  const stopped = [...preparing, message('notice', 'Turn stopped.')]
  expect(walkthroughTranscript(stopped)).toEqual(stopped)

  const followUp = message('user', 'Which callers?')
  expect(
    walkthroughTranscript([...preparing, step, message('tool', 'Read callers.ts'), followUp]),
  ).toEqual([...discussion, step, followUp])
})

it('preserves typed requests and discussions that produce a follow-up answer', () => {
  const typed = message('user', 'Begin walkthrough', { walkthroughRequest: false })
  const answer = message('assistant', 'Follow-up', {
    step: { kind: 'answer', title: 'Follow-up', step: [{ text: 'All callers.', codeRefs: [] }] },
  })
  const followUp = [message('user', 'Which callers?'), ...progress, answer]
  expect(walkthroughTranscript([typed, ...progress, step, ...followUp])).toEqual([
    typed,
    step,
    ...followUp,
  ])
})
