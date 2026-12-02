import { randomUUID } from 'node:crypto'
import { realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import type {
  AgentAdapter,
  AgentEvent,
  AppConfig,
  AppState,
  InteractionReply,
  NewSession,
  ProfileInfo,
  Session,
} from '../shared/types'
import { agentSettingsSchema } from '../shared/validation'
import { type CodeRef, parseStep, type Snapshot } from '../shared/walkthrough'
import { createAdapter } from './agents'
import type { AdapterOptions } from './agents/base'
import { errorMessage } from './agents/transport'
import { inspectProfiles, integrationEnvironment, resolveExecutable } from './integrations'
import { migrateCommand } from './legacy-settings'
import type { SessionStore } from './store'
import {
  checkoutEditorLink,
  discardReview,
  editorLink,
  ensureReviewHead,
  firstStepPrompt,
  overviewPrompt,
  parsePullRequestUrl,
  prepareReview,
  readReference,
} from './walkthrough'

interface Connection {
  adapter: AgentAdapter
  ready: Promise<void>
}

export class SessionManager {
  private sessions = new Map<string, Session>()
  private connections = new Map<string, Connection>()
  private stopping = new Set<string>()
  private broadcastTimer?: NodeJS.Timeout
  private saveTimer?: NodeJS.Timeout
  private storageError?: string
  private closing = false
  private profiles: ProfileInfo[]
  private configError?: string

  constructor(
    private store: SessionStore,
    private config: AppConfig,
    private env: NodeJS.ProcessEnv,
    private defaultCwd: string,
    private broadcast: (state: AppState) => void,
    private adapterFactory: (options: AdapterOptions) => AgentAdapter = createAdapter,
    private configPath = '',
  ) {
    this.profiles = inspectProfiles(config.profiles, env)
  }

  async load() {
    try {
      for (const session of await this.store.load()) {
        if (!session.settings) {
          const migrated = migrateCommand(
            session.launchCommand ?? session.harness,
            session.profileName ?? '',
            session.harness,
          )
          session.settings = migrated.settings
          session.settingsMigration = migrated.migration
        }
        this.sessions.set(session.id, session)
      }
    } catch (error) {
      this.storageError = errorMessage(error)
    }
  }

  snapshot(): AppState {
    return {
      config: this.config,
      profiles: this.profiles,
      configPath: this.configPath,
      configError: this.configError,
      sessions: [...this.sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt),
      defaultCwd: this.defaultCwd,
      storageError: this.storageError,
    }
  }

  setConfig(config: AppConfig) {
    this.config = config
    this.profiles = inspectProfiles(config.profiles, this.env)
    this.configError = undefined
    this.changed()
  }

  setConfigError(error: string) {
    this.configError = error
    this.changed()
  }

  refreshProfiles() {
    this.profiles = inspectProfiles(this.config.profiles, this.env)
    this.changed()
  }

  async create(input: NewSession, review?: { id: string; snapshot: Snapshot }): Promise<string> {
    if (!isAbsolute(input.cwd)) throw new Error('Choose an absolute project folder path')
    const cwd = await realpath(input.cwd)
    if (!(await stat(cwd)).isDirectory()) throw new Error('The project path must be a directory')
    const profile = this.config.profiles.find((p) => p.id === input.profileId)
    if (!profile) throw new Error('Choose an existing launch profile')
    if (profile.migration)
      throw new Error('Review and save this integration’s settings before starting a session.')
    const { harness } = profile
    resolveExecutable(profile.executable ?? harness, this.env)
    if (
      input.resumeId &&
      [...this.sessions.values()].some(
        (s) => s.harness === harness && s.resumeId === input.resumeId,
      )
    ) {
      throw new Error('This conversation is already in the sidebar')
    }
    const session: Session = {
      resumeId: input.resumeId,
      harness,
      settings: this.profileSettings(profile),
      profileId: profile.id,
      profileName: profile.name,
      cwd,
      id: review?.id ?? randomUUID(),
      snapshot: review?.snapshot,
      title: input.prUrl ?? (input.resumeId ? 'Resumed conversation' : 'New conversation'),
      prUrl: input.prUrl,
      status: 'starting',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
      interactions: [],
    }
    this.sessions.set(session.id, session)
    if (input.initialPrompt) {
      // Sending owns initialization so the prompt waits for startup dialogs,
      // remains visible on failure, and is cancelled if the session is closed.
      session.status = 'idle'
      void this.send(
        session.id,
        input.initialPrompt,
        review ? { label: 'Start walkthrough of ' + input.prUrl, kind: 'overview' } : undefined,
      )
      return session.id
    }
    this.changed()
    try {
      const connection = this.connect(session)
      // Return the local ID immediately so startup dialogs are answerable while
      // the native harness is still initializing.
      void connection.ready
        .then(() => {
          if (this.connections.get(session.id) !== connection) return
          session.status = session.interactions.length ? 'waiting' : 'idle'
          this.changed()
        })
        .catch((error) => {
          if (this.connections.get(session.id) === connection) this.fail(session, error)
        })
    } catch (error) {
      this.fail(session, error)
    }
    return session.id
  }

  async createWalkthrough(input: NewSession & { prUrl: string }) {
    const id = randomUUID()
    const cwd = join(dirname(this.store.path), 'walkthroughs', id)
    const pr = parsePullRequestUrl(input.prUrl)
    const snapshot = await prepareReview(cwd, pr, this.env, this.config.walkthrough)
    try {
      return await this.create(
        {
          profileId: input.profileId,
          cwd,
          prUrl: pr.url,
          initialPrompt: `${overviewPrompt}\nPR: ${snapshot.title}\n${pr.url}`,
        },
        { id, snapshot },
      )
    } catch (error) {
      await discardReview(cwd, snapshot, this.env)
      throw error
    }
  }

  nextStep(id: string) {
    const session = this.get(id)
    if (!session.snapshot) throw new Error('Open a guided walkthrough to continue.')
    const latest = session.messages.findLast((m) => m.step && m.step.kind !== 'answer')?.step
    if (!latest)
      return this.send(id, `${overviewPrompt}\nPR: ${session.snapshot.title}`, {
        label: 'Request PR overview',
        kind: 'overview',
      })
    if (latest.kind === 'overview')
      return this.send(id, `${firstStepPrompt}\nPR: ${session.snapshot.title}`, {
        label: 'Begin walkthrough',
        kind: 'step',
      })
    return this.send(
      id,
      'Choose and present one next walkthrough step based on our entire discussion and the remaining PR changes. Use the walkthrough JSON format.',
      { label: 'Continue walkthrough', kind: 'step' },
    )
  }

  private review(id: string) {
    const session = this.get(id)
    if (!session.snapshot) throw new Error('This session has no review checkout.')
    return { root: session.cwd, snapshot: session.snapshot }
  }

  reference(id: string, ref: CodeRef) {
    const { root, snapshot } = this.review(id)
    return readReference(root, snapshot, ref, this.env)
  }

  async referenceLink(id: string, ref: CodeRef) {
    const { root, snapshot } = this.review(id)
    if (ref.commit === 'HEAD') await ensureReviewHead(root, snapshot, this.env)
    return editorLink(root, ref)
  }

  checkoutLink(id: string) {
    const { root, snapshot } = this.review(id)
    return checkoutEditorLink(root, snapshot)
  }

  private profileSettings(profile: AppConfig['profiles'][number]) {
    const { id: _, migration: __, ...settings } = profile
    return agentSettingsSchema.parse(settings)
  }

  configureSession(id: string, profileId: string) {
    const session = this.get(id)
    if (!session.settingsMigration || this.connections.has(id))
      throw new Error('Only legacy sessions awaiting settings review can be reconfigured')
    const profile = this.config.profiles.find((profile) => profile.id === profileId)
    if (!profile || profile.harness !== session.harness || profile.migration)
      throw new Error('Choose reviewed settings for the same integration')
    session.settings = this.profileSettings(profile)
    session.profileId = profile.id
    session.profileName = profile.name
    delete session.settingsMigration
    delete session.launchCommand
    session.error = undefined
    session.status = 'idle'
    this.changed()
  }

  private connect(session: Session): Connection {
    const existing = this.connections.get(session.id)
    if (existing) return existing
    if (session.settingsMigration)
      throw new Error('Choose reviewed integration settings to resume this conversation.')
    const executable = resolveExecutable(session.settings?.executable ?? session.harness, this.env)
    const adapter = this.adapterFactory({
      session,
      executable,
      env: integrationEnvironment(session.settings, this.env),
      emit: (event) => {
        if (this.connections.get(session.id)?.adapter === adapter && !this.stopping.has(session.id))
          this.apply(session, event)
      },
    })
    const connection = { adapter, ready: Promise.resolve() }
    this.connections.set(session.id, connection)
    connection.ready = Promise.resolve().then(() => adapter.start())
    return connection
  }

  async send(id: string, text: string, walkthrough?: { label: string; kind: 'overview' | 'step' }) {
    const session = this.get(id)
    if (this.stopping.has(id) || ['running', 'waiting', 'starting'].includes(session.status))
      throw new Error('Wait for the current turn or stop it first')
    session.error = undefined
    session.status = 'starting'
    session.updatedAt = Date.now()
    session.messages.push({
      id: randomUUID(),
      role: 'user',
      text: walkthrough?.label ?? text,
      walkthroughRequest: session.snapshot ? !!walkthrough : undefined,
      createdAt: Date.now(),
    })
    if (session.title === 'New conversation') session.title = text.replace(/\s+/g, ' ').slice(0, 70)
    this.changed()
    let connection: Connection | undefined
    try {
      connection = this.connect(session)
      await connection.ready
      if (session.snapshot) await ensureReviewHead(session.cwd, session.snapshot, this.env)
      // An interrupted startup or removed session must never launch a prompt.
      if (this.connections.get(id) !== connection || this.closing) return
      session.status = 'running'
      this.changed()
      await connection.adapter.send(text, walkthrough?.kind)
    } catch (error) {
      if (
        (!connection || this.connections.get(id) === connection) &&
        this.sessions.has(id) &&
        !this.closing
      )
        this.fail(session, error)
    }
  }

  private apply(session: Session, event: AgentEvent) {
    switch (event.type) {
      case 'message': {
        const index = session.messages.findIndex((m) => m.id === event.message.id)
        const message =
          event.message.role === 'tool'
            ? { ...event.message, text: limitOutput(event.message.text) }
            : event.message
        if (
          session.snapshot &&
          message.role === 'assistant' &&
          message.state === 'complete' &&
          message.step === undefined
        )
          message.step = parseStep(message.text)
        if (index === -1) session.messages.push(message)
        else
          session.messages[index] = {
            ...session.messages[index],
            ...message,
            createdAt: session.messages[index].createdAt,
          }
        break
      }
      case 'delta': {
        let message = session.messages.find((m) => m.id === event.id)
        if (!message) {
          message = {
            id: event.id,
            role: 'assistant',
            text: '',
            createdAt: Date.now(),
            state: 'running',
          }
          session.messages.push(message)
        }
        message.text += event.text
        if (message.role === 'tool') message.text = limitOutput(message.text)
        break
      }
      case 'session':
        if (event.resumeId) session.resumeId = event.resumeId
        if (event.model) session.model = event.model
        break
      case 'status':
        session.status =
          session.interactions.length && event.status === 'running' ? 'waiting' : event.status
        if (event.status === 'idle') {
          for (const message of session.messages)
            if (message.state === 'running') message.state = 'complete'
        }
        break
      case 'interaction':
        if (!session.interactions.some((i) => i.id === event.interaction.id))
          session.interactions.push(event.interaction)
        session.status = 'waiting'
        break
      case 'interaction-resolved':
        session.interactions = session.interactions.filter((i) => i.id !== event.id)
        if (!session.interactions.length && session.status === 'waiting') session.status = 'running'
        break
      case 'error':
        this.fail(session, new Error(event.message))
        return
    }
    session.updatedAt = Date.now()
    this.changed()
  }

  private fail(session: Session, error: unknown) {
    this.disconnect(session.id)
    session.status = 'error'
    session.error = errorMessage(error)
    session.interactions = []
    for (const message of session.messages) if (message.state === 'running') message.state = 'error'
    this.changed()
  }

  async interrupt(id: string) {
    const session = this.get(id)
    const connection = this.connections.get(id)
    if (!connection || this.stopping.has(id)) return
    this.stopping.add(id)
    let timer: NodeJS.Timeout | undefined
    try {
      if (session.status !== 'starting') {
        // Hard-close if a harness cannot acknowledge cancellation promptly.
        await Promise.race([
          connection.adapter.interrupt(),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 5000)
          }),
        ])
      }
    } catch {
      // Closing the process below also stops agents whose interrupt RPC failed.
    } finally {
      clearTimeout(timer)
      // Reconnect using the saved ID on the next turn. This prevents late
      // completion events from an interrupted turn corrupting a newer turn.
      this.disconnect(id)
      this.stopping.delete(id)
    }
    session.interactions = []
    session.status = 'idle'
    session.error = undefined
    for (const message of session.messages) if (message.state === 'running') message.state = 'error'
    session.messages.push({
      id: randomUUID(),
      role: 'notice',
      text: 'Turn stopped.',
      createdAt: Date.now(),
    })
    this.changed()
  }

  async respond(id: string, interactionId: string, reply: InteractionReply) {
    const session = this.get(id)
    const connection = this.connections.get(id)
    if (!connection || !session.interactions.some((i) => i.id === interactionId))
      throw new Error('This request has already ended')
    await connection.adapter.respond(interactionId, reply)
  }

  rename(id: string, title: string) {
    this.get(id).title = title
    this.changed()
  }

  async close(id: string) {
    const session = this.get(id)
    if (['starting', 'running', 'waiting'].includes(session.status)) await this.interrupt(id)
    this.disconnect(id)
  }

  remove(id: string) {
    this.get(id)
    this.disconnect(id)
    this.sessions.delete(id)
    this.changed()
  }

  private disconnect(id: string) {
    const connection = this.connections.get(id)
    this.connections.delete(id)
    connection?.adapter.dispose()
  }

  private get(id: string) {
    const session = this.sessions.get(id)
    if (!session) throw new Error('Session not found')
    return session
  }

  private changed() {
    if (this.closing) return
    if (!this.broadcastTimer)
      this.broadcastTimer = setTimeout(() => {
        this.broadcastTimer = undefined
        this.broadcast(this.snapshot())
      }, 40)
    if (!this.saveTimer)
      this.saveTimer = setTimeout(() => {
        this.saveTimer = undefined
        void this.persist()
      }, 300)
  }

  private async persist() {
    try {
      await this.store.save([...this.sessions.values()])
    } catch (error) {
      this.storageError = errorMessage(error)
      this.broadcast(this.snapshot())
    }
  }

  async dispose() {
    this.closing = true
    clearTimeout(this.broadcastTimer)
    clearTimeout(this.saveTimer)
    for (const id of this.connections.keys()) this.disconnect(id)
    await this.persist()
  }
}

function limitOutput(text: string) {
  return text.length > 100_000 ? `[Earlier output omitted]\n${text.slice(-100_000)}` : text
}
