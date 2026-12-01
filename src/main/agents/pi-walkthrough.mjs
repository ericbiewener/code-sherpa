import { z } from 'zod'
import { submissionInstructions, submissionSchema, submissionTool } from './pi-submission.ts'

// This entry point runs in the user's Pi process, outside Electron.
export default function walkthroughExtension(pi) {
  let expectedKind
  let submitted
  let finalizing
  let invalidCalls

  pi.on('before_agent_start', (event) => {
    expectedKind = Object.keys(submissionInstructions).find((kind) =>
      event.prompt?.endsWith(`\n\n${submissionInstructions[kind]}`),
    )
    submitted = false
    finalizing = false
    invalidCalls = 0
  })

  pi.registerTool({
    name: submissionTool,
    label: 'Submit walkthrough',
    description:
      'Present a completed PR overview, walkthrough step, or follow-up answer with code references.',
    promptGuidelines: [
      'Read the review files as needed, then call submit_walkthrough as your final action to deliver the requested page. Answer ordinary questions in chat.',
    ],
    parameters: z.toJSONSchema(submissionSchema, { io: 'input', target: 'draft-7' }),
    async execute(_id, args) {
      const page = submissionSchema.parse(args)
      if (expectedKind && page.kind !== expectedKind)
        throw new Error(`Submit kind "${expectedKind}" for this request.`)
      if (submitted) throw new Error('A walkthrough page has already been submitted for this turn.')
      submitted = true
      return {
        content: [{ type: 'text', text: JSON.stringify(page) }],
        details: page,
        terminate: true,
      }
    },
  })

  pi.on('turn_end', (event, ctx) => {
    if (
      submitted ||
      !event.toolResults.some((result) => result.toolName === submissionTool && result.isError)
    )
      return
    invalidCalls++
    finalizing = true
    if (invalidCalls >= 2) ctx.abort()
  })

  // Leave tool choice open during research. If the model finishes in prose,
  // request one final submission within the same user turn.
  pi.on('agent_before_settle', (event) => {
    if (!expectedKind || submitted || finalizing || event.continue || event.outcome !== 'completed')
      return
    finalizing = true
    return {
      continue: true,
      entries: [
        {
          type: 'custom_message',
          customType: submissionTool,
          content: submissionInstructions[expectedKind],
          display: false,
        },
      ],
    }
  })

  pi.on('before_provider_request', ({ payload }, ctx) => {
    // Compaction and other auxiliary requests may have no walkthrough tool.
    if (
      !finalizing ||
      submitted ||
      !Array.isArray(payload?.tools) ||
      !payload.tools.some((tool) => (tool.name ?? tool.function?.name) === submissionTool)
    )
      return
    switch (ctx.model?.api) {
      case 'anthropic-messages':
        return {
          ...payload,
          thinking: undefined,
          tool_choice: { type: 'tool', name: submissionTool, disable_parallel_tool_use: true },
        }
      case 'openai-completions':
        return { ...payload, tool_choice: { type: 'function', function: { name: submissionTool } } }
      case 'openai-responses':
      case 'azure-openai-responses':
      case 'openai-codex-responses':
        return { ...payload, tool_choice: { type: 'function', name: submissionTool } }
    }
  })
}
