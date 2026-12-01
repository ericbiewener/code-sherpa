import { join } from 'node:path'
import { parseStep } from '../../shared/walkthrough'
import { BaseAdapter } from './base'
import { contentText } from './codex'
import { submissionInstructions, submissionSchema, submissionTool } from './pi-submission'
import { AgentProcess, display, errorMessage, type WireRecord } from './transport'

export class PiAdapter extends BaseAdapter {
  private process?: AgentProcess
  private assistantId?: string
  private providerError?: string
  private requestedPage?: 'overview' | 'step'
  private submitted = false
  private rejectedSubmission = false

  async start() {
    const { executable, session, env } = this.options
    const resumeId = session.resumeId
    const args = ['--mode', 'rpc']
    const settings = session.settings?.harness === 'pi' ? session.settings.options : {}
    if (session.snapshot) {
      // The external Pi process needs the unpacked extension when the app is packaged.
      const extension = join(import.meta.dirname, 'pi-walkthrough.mjs').replace(
        /([/\\])app\.asar([/\\])/,
        '$1app.asar.unpacked$2',
      )
      args.push('--tools', `read,grep,find,ls,${submissionTool}`, '--extension', extension)
    }
    if (settings.provider) args.push('--provider', settings.provider)
    if (settings.model) args.push('--model', settings.model)
    if (settings.thinking) args.push('--thinking', settings.thinking)
    if (resumeId) args.push('--session', resumeId)
    this.process = new AgentProcess(
      executable,
      args,
      session.cwd,
      env,
      (record) => this.receive(record),
      (error) => this.emit({ type: 'error', message: error.message }),
    )
    await this.syncState()
    if (resumeId && session.messages.length === 0) {
      const history = await this.process.call('get_messages', {}, 'pi')
      for (const m of history.messages ?? []) {
        if (m.role === 'user' || m.role === 'assistant')
          this.message(m.role, contentText(m.content), { state: 'complete' })
        if (
          m.role === 'toolResult' &&
          session.snapshot &&
          m.toolName === submissionTool &&
          !m.isError
        )
          this.presentSubmission(m.toolCallId, m.details)
        else if (m.role === 'toolResult')
          this.message('tool', contentText(m.content), {
            id: m.toolCallId,
            title: m.toolName,
            state: m.isError ? 'error' : 'complete',
          })
      }
    }
  }

  private async syncState() {
    const process = this.process
    if (!process) throw new Error('Pi process is not connected')
    const state = await process.call('get_state', {}, 'pi')
    this.emit({
      type: 'session',
      resumeId: state.sessionFile ?? state.sessionId,
      model: state.model ? `${state.model.provider}/${state.model.id}` : undefined,
    })
  }

  async send(text: string, walkthroughKind?: 'overview' | 'step') {
    this.providerError = undefined
    this.requestedPage = walkthroughKind
    this.submitted = false
    this.rejectedSubmission = false
    const process = this.process
    if (!process) throw new Error('Pi process is not connected')
    const message = walkthroughKind ? `${text}\n\n${submissionInstructions[walkthroughKind]}` : text
    const result = await process.call('prompt', { message }, 'pi')
    if (result.disposition === 'handled') await this.finishTurn()
  }

  private async finishTurn() {
    this.cancelRequests()
    if (this.rejectedSubmission && !this.submitted)
      throw new Error(
        'Pi could not submit a valid walkthrough page. See the failed submission for details.',
      )
    if (this.providerError) throw new Error(this.providerError)
    if (this.requestedPage && !this.submitted)
      throw new Error(
        `Pi finished without submitting a valid ${this.requestedPage}. Request the page again to retry.`,
      )
    this.requestedPage = undefined
    this.emit({ type: 'status', status: 'idle' })
    await this.syncState()
  }

  private presentSubmission(id: string, details: unknown) {
    const page = submissionSchema.safeParse(details)
    if (!page.success || (this.requestedPage && page.data.kind !== this.requestedPage)) {
      this.message('tool', 'Pi returned an invalid walkthrough submission.', {
        id,
        title: submissionTool,
        state: 'error',
      })
      return false
    }
    this.message('assistant', page.data.title, { id, step: page.data, state: 'complete' })
    return true
  }

  private receive(record: WireRecord) {
    switch (record.type) {
      case 'agent_start':
        this.emit({ type: 'status', status: 'running' })
        break
      case 'message_start':
        if (record.message?.role === 'assistant' && !this.requestedPage)
          this.assistantId = this.message('assistant', '', { state: 'running' })
        break
      case 'message_update':
        if (record.assistantMessageEvent?.type === 'text_delta' && !this.requestedPage) {
          this.assistantId ??= this.message('assistant', '', { state: 'running' })
          this.emit({
            type: 'delta',
            id: this.assistantId,
            text: record.assistantMessageEvent.delta,
          })
        }
        break
      case 'message_end':
        if (record.message?.role === 'assistant') {
          const text = contentText(record.message.content)
          // On requested pages the final text is a draft until the tool submits it.
          if (
            !this.requestedPage ||
            (record.message.stopReason === 'toolUse' && text && !parseStep(text))
          )
            this.message('assistant', text, { id: this.assistantId, state: 'complete' })
          this.assistantId = undefined
          this.providerError =
            record.message.stopReason === 'error'
              ? record.message.errorMessage || 'Pi provider request failed'
              : undefined
        }
        break
      case 'tool_execution_start':
        if (this.options.session.snapshot && record.toolName === submissionTool) break
        this.message('tool', '', {
          id: record.toolCallId,
          title: record.toolName,
          input: display(record.args),
          state: 'running',
        })
        break
      case 'tool_execution_update':
      case 'tool_execution_end':
        if (this.options.session.snapshot && record.toolName === submissionTool) {
          if (record.type !== 'tool_execution_end') break
          if (!record.isError) {
            if (!this.submitted)
              this.submitted = this.presentSubmission(record.toolCallId, record.result?.details)
            break
          }
          this.rejectedSubmission = true
        }
        this.message(
          'tool',
          contentText((record.result ?? record.partialResult)?.content) ||
            display(record.result ?? record.partialResult),
          {
            id: record.toolCallId,
            title: record.toolName,
            state:
              record.type === 'tool_execution_update'
                ? 'running'
                : record.isError
                  ? 'error'
                  : 'complete',
          },
        )
        break
      case 'agent_settled':
        void this.finishTurn().catch((error) =>
          this.emit({ type: 'error', message: errorMessage(error) }),
        )
        break
      case 'auto_retry_start':
        this.message(
          'notice',
          `Retrying (${record.attempt}/${record.maxAttempts}): ${record.errorMessage}`,
        )
        break
      case 'extension_error':
        this.message('notice', `Extension error: ${record.error}`)
        break
      case 'extension_ui_request':
        void this.extensionRequest(record).catch((error) =>
          this.emit({ type: 'error', message: errorMessage(error) }),
        )
        break
    }
  }

  private async extensionRequest(record: WireRecord) {
    if (record.method === 'notify') {
      this.message('notice', record.message ?? '')
      return
    }
    if (!['confirm', 'select', 'input', 'editor'].includes(record.method)) return
    const controller = new AbortController()
    const timer =
      typeof record.timeout === 'number'
        ? setTimeout(() => controller.abort(), record.timeout)
        : undefined
    const reply = await this.ask(
      {
        id: record.id,
        kind: record.method === 'confirm' ? 'approval' : 'question',
        title: record.title ?? 'Pi needs your input',
        detail: record.message,
        questions:
          record.method === 'confirm'
            ? undefined
            : [
                {
                  id: 'value',
                  label: record.title ?? 'Your response',
                  options: record.options,
                  multiline: record.method === 'editor',
                  defaultValue: record.prefill,
                },
              ],
      },
      controller.signal,
    )
    clearTimeout(timer)
    if (this.disposed || controller.signal.aborted) return
    await this.process?.write({
      type: 'extension_ui_response',
      id: record.id,
      ...(record.method === 'confirm'
        ? { confirmed: reply.approved }
        : reply.approved
          ? { value: reply.answers?.value ?? '' }
          : { cancelled: true }),
    })
  }

  async interrupt() {
    this.cancelRequests()
    await this.process?.call('abort', {}, 'pi')
  }

  override dispose() {
    super.dispose()
    this.process?.dispose()
  }
}
