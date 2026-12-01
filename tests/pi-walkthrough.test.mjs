import { expect, it, vi } from 'vitest'
import walkthroughExtension from '../src/main/agents/pi-walkthrough.mjs'

function setup() {
  const events = new Map()
  let tool
  walkthroughExtension({
    on: (name, handler) => events.set(name, handler),
    registerTool: (definition) => {
      tool = definition
    },
  })
  const ctx = { model: { api: 'anthropic-messages' }, abort: vi.fn() }
  const emit = (name, event) => events.get(name)(event, ctx)
  const request = (tools = [{ name: tool.name }]) =>
    emit('before_provider_request', { payload: { model: 'qwen', tools } })
  const settle = (outcome = 'completed') => emit('agent_before_settle', { outcome })
  const start = (prompt) => emit('before_agent_start', { prompt })
  return { ctx, emit, request, settle, start, tool }
}

const overviewPrompt =
  'Inspect the PR.\n\nDeliver the requested overview JSON as arguments to submit_walkthrough.'
const page = {
  kind: 'overview',
  title: 'Update fallback',
  step: [{ text: 'Use one.', codeRefs: [] }],
}

it('forces only the final submission and restores free tool choice for follow-up chat', async () => {
  const { request, settle, start, tool } = setup()
  start(overviewPrompt)
  expect(request()).toBeUndefined()
  expect(settle('aborted')).toBeUndefined()
  expect(settle()).toMatchObject({ continue: true })
  expect(request([])).toBeUndefined()
  expect(request()).toMatchObject({ tool_choice: { type: 'tool', name: tool.name } })
  expect(settle()).toBeUndefined()
  expect(await tool.execute('call', page)).toMatchObject({ details: page, terminate: true })
  start('Why change the fallback?')
  expect(request()).toBeUndefined()
  expect(settle()).toBeUndefined()
})

it('allows a valid submission during research and validates the requested kind and code references', async () => {
  const { settle, start, tool } = setup()
  start(overviewPrompt)
  await expect(tool.execute('call', { ...page, kind: 'step' })).rejects.toThrow('overview')
  const invalid = { path: '../file', startLine: 2, endLine: 1 }
  await expect(
    tool.execute('call', { ...page, step: [{ text: 'See code.', codeRefs: [invalid] }] }),
  ).rejects.toThrow()
  expect((await tool.execute('call', page)).details).toEqual(page)
  expect(settle()).toBeUndefined()
})

it('gives Pi one chance to correct invalid arguments before stopping', () => {
  const { ctx, emit, request, start } = setup()
  start(overviewPrompt)
  const event = { toolResults: [{ toolName: 'submit_walkthrough', isError: true }] }
  emit('turn_end', event)
  expect(ctx.abort).not.toHaveBeenCalled()
  expect(request()).toMatchObject({ tool_choice: { name: 'submit_walkthrough' } })
  emit('turn_end', event)
  expect(ctx.abort).toHaveBeenCalledOnce()
})
