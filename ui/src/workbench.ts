// The Workbench store: one connection to the dsh gateway, one open Session,
// and the transcript derived from that Session's durable events.
//
// Honesty rules for this file:
// - Everything shown comes from the Host. No placeholder rows.
// - A turn's outcome is shown from events; a failure to send is shown as text.
// - Approvals are fail-closed: only 'allowed-once' executes, a Deny sends
//   'rejected', and an unanswered request simply stays pending.

import { ApiError, errorText, isUnauthorized, openStream, rpc } from './api/client'
import type { StreamUplink } from './api/client'
import type {
  AssistantFrame,
  BundleRow,
  CommandRow,
  ConfigurableProvider,
  CredentialInfo,
  PluginInspect,
  WorkspaceCreateValue,
  JobRow,
  SessionPageValue,
  SkillImportValue,
  SkillRoots,
  WorkspaceEntry,
  WorkspaceFileText,
  WorkspaceListing,
  EventFrame,
  FollowFrame,
  McpServerRow,
  ModelCatalog,
  SessionEvent,
  SessionEventEntry,
  SessionListValue,
  SessionState,
  SessionSummary,
  SettingsDescribe,
  SettingsNamespace,
  SkillRow,
  TerminalFrame,
  TerminalShell,
  WebTerminalInfo,
  WorkspaceFrame,
  WorkspaceRow,
} from './api/types'

export interface ToolCall {
  callId: string
  name: string
  args: string
  status: 'running' | 'ok' | 'error'
  result?: string
}

/** The route one turn actually ran on, as the Host recorded it. */
export interface ModelRoute {
  provider: string
  model: string
}

export type Item =
  | { kind: 'user'; key: string; text: string }
  | { kind: 'assistant'; key: string; text: string; calls: ToolCall[]; model?: ModelRoute }
  // `origin: 'client'` marks a line this page wrote. The Host's record never
  // contains it, so an opening snapshot has to keep it rather than replace it.
  | { kind: 'notice'; key: string; text: string; level: 'info' | 'error'; origin?: 'client' }

export interface Approval {
  eventId: string
  agentId: string
  toolName: string
  reason?: string
  displayReason?: string
  callId?: string
  answered?: 'allowed-once' | 'rejected'
  error?: string
}

/** One file the Host reported as changed, relative to the workspace folder. */
export interface ChangeRow {
  path: string
  absent: boolean
}

export type Connection = 'checking' | 'unauthorized' | 'ready' | 'error'

/** One destination in the rail. */
export type View = 'sessions' | 'models' | 'workspace' | 'skills' | 'mcp' | 'plugins' | 'settings'

export type ModelCategory = 'coding' | 'writing' | 'assistant'

export interface FreeTierInfo {
  /** free = free tier with limits; credits = you buy credits; plan = zero inside a plan. */
  kind: 'free' | 'credits' | 'plan' | 'none'
  label: string
  source?: string
}

export interface PublicModelProvider {
  id: string
  name: string
  /** Exact id to run on this provider (`…:free` keeps its suffix). */
  modelId?: string
  isFree: boolean
  inputCost?: number
  outputCost?: number
  /** Paid price of the same model on this provider, when a free variant exists. */
  paidInputCost?: number
  paidOutputCost?: number
  /** Paid id of the same model, when a free variant took the slot. */
  paidModelId?: string
  contextLimit?: number
  /** From `config/free-tiers.json`; absent when the provider is not listed. */
  freeTier?: FreeTierInfo
  /** Endpoint the provider publishes; absent when the Harness ships its route. */
  baseUrl?: string
  /** Wire protocol for that endpoint (`openai-completions`, `anthropic-messages`, …). */
  protocol?: string
  /** Credential reference the catalog names for this provider, if any. */
  apiKeyEnv?: string
}

export interface PublicModel {
  id: string
  name: string
  categories: ModelCategory[]
  hasFree: boolean
  providers: PublicModelProvider[]
}

export interface UserQuestion {
  id: string
  itemId?: string
  prompt: string
  options?: string[]
  answered?: string
}

export interface ImageAttachment {
  data: string
  mimeType: string
  name?: string
}

/** Inspector tabs. Every one of them reads a Host endpoint for the open session. */
export type InspectorTab = 'session' | 'files' | 'changes' | 'jobs'

export interface SubagentPaneState {
  sessionId: string
  title: string
  running: boolean
  items: Item[]
  live: string | null
}

export interface WorkbenchState {
  connection: Connection
  connectionError?: string
  view: View
  sessions: SessionSummary[]
  /** Sessions the Host reports as archived; they leave the list and the grouping. */
  archived: string[]
  workspaces?: WorkspaceRow[]
  /** Short label of the write in flight, or undefined when none runs. */
  busy?: string
  /** Provider directory from `llm/listConfigurableProviders`. */
  providers?: ConfigurableProvider[]
  /** `credentials/describe` answers, keyed by reference. No value is ever read. */
  credentials?: Record<string, CredentialInfo>
  /** Credential reference each route really reads, lower-case route → reference. */
  providerRefs?: Record<string, string>
  /** One plugin spec the Host resolved, waiting for an install click. */
  pluginPreview?: { spec: string; value: PluginInspect }
  skills?: SkillRow[]
  mcpServers?: { name: string; server: McpServerRow }[]
  bundles?: BundleRow[]
  settings?: { providers: { id: string; name: string }[]; namespaces: SettingsNamespace[] }
  panelLoading: boolean
  panelError?: string
  sessionsError?: string
  activeId?: string
  title?: string
  cwd?: string
  items: Item[]
  live: string | null
  running: boolean
  approvals: Approval[]
  /** Tools this browser auto-approves for the open session only. */
  autoAllow: string[]
  catalog?: ModelCatalog
  model?: ModelRoute
  /** Failures that had no place in the UI; newest last, bounded. */
  diagnostics: string[]
  /** A send that stopped because the configured route was refused, kept for one-click recovery. */
  routeFix?: { text: string; message: string }
  notice?: string
  creating: boolean
  /** Sessions the Host reports as pinned, in its own order. */
  pinned: string[]
  /** Oldest event seq in the loaded window; drives `load older`. */
  firstSeq?: number
  hasOlder: boolean
  loadingOlder: boolean
  tab: InspectorTab
  files?: WorkspaceListing
  file?: { path: string; text: string; lines: number; eof: boolean }
  changes?: ChangeRow[]
  jobs?: JobRow[]
  commands?: CommandRow[]
  /** Roots the local skill-copy helper reports; absent when it does not answer. */
  skillRoots?: SkillRoots
  /** `settings/describe` says the profile accepts writes. */
  settingsWritable?: boolean
  /** Bottom terminal dock. */
  terminalOpen: boolean
  terminals?: WebTerminalInfo[]
  terminalId?: string
  terminalWritable: boolean
  terminalBusy: boolean
  /** File view: open flag, its tabs, and the tab on screen. */
  editorOpen: boolean
  editorTabs: EditorTab[]
  editorActive?: string
  /** Root folder of the file view's tree, read when the view opens. */
  editorRoot?: WorkspaceEntry[]
  /** Right side inspector panel toggle (default off). */
  inspectorOpen: boolean
  /** Agent mode in chat: build or plan. */
  agentMode: 'build' | 'plan'
  /** Live public model directory for Model View. */
  publicModels?: PublicModel[]
  publicModelsSource?: string
  /** Pending ask-user questions from userQuestions/attachWait. */
  questions: UserQuestion[]
  /** Message feedback ratings keyed by item key. */
  feedback: Record<string, 'up' | 'down'>
  /** Base folder where new projects are created (configured in Settings). */
  projectsRoot: string
  /** Manager model (planning, agent teams, main coding) & Staff model (subagents, hotfixes). */
  managerModel?: { provider: string; model: string }
  staffModel?: { provider: string; model: string }
  /** Combine multiple free providers for the same model into 1 session via automatic failover. */
  poolFreeProviders: boolean
  /** Routes currently in cooldown after hitting token/rate limits (`provider|model`). */
  exhaustedRoutes: string[]
  /** cmux-style auto-opened subagent pane when a subagent is running. */
  activeSubagent?: SubagentPaneState
  /** Subagent sessions of the open session (the agent team), from `session/list`. */
  subagents?: SessionSummary[]
}

/** One file open in the file view. Text is what the Host returned. */
export interface EditorTab {
  path: string
  text: string
  language: string
}

const EMPTY: WorkbenchState = {
  connection: 'checking',
  view: 'sessions',
  sessions: [],
  archived: [],
  panelLoading: false,
  items: [],
  live: null,
  running: false,
  approvals: [],
  autoAllow: [],
  diagnostics: [],
  creating: false,
  pinned: [],
  hasOlder: false,
  loadingOlder: false,
  tab: 'session',
  terminalOpen: false,
  terminalWritable: false,
  terminalBusy: false,
  editorOpen: false,
  editorTabs: [],
  inspectorOpen: false,
  agentMode: 'build',
  questions: [],
  feedback: {},
  projectsRoot: typeof window !== 'undefined' ? (window.localStorage.getItem('agent-os.projectsRoot') ?? '') : '',
  managerModel: typeof window !== 'undefined' ? loadStoredModel('agent-os.managerModel') : undefined,
  staffModel: typeof window !== 'undefined' ? loadStoredModel('agent-os.staffModel') : undefined,
  poolFreeProviders:
    typeof window !== 'undefined' ? window.localStorage.getItem('agent-os.poolFreeProviders') !== 'false' : true,
  exhaustedRoutes: [],
}

const CWD_KEY = 'agent-os.cwd'
const SESSION_KEY = 'agent-os.session'
const PROJECTS_ROOT_KEY = 'agent-os.projectsRoot'
const MANAGER_MODEL_KEY = 'agent-os.managerModel'
const STAFF_MODEL_KEY = 'agent-os.staffModel'
const POOL_FREE_KEY = 'agent-os.poolFreeProviders'
const DEFAULT_RESET_MS = 60_000

function loadStoredModel(key: string): { provider: string; model: string } | undefined {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as { provider?: string; model?: string }
    if (parsed.provider && parsed.model) return { provider: parsed.provider, model: parsed.model }
  } catch {
    // Ignore invalid JSON
  }
  return undefined
}

export class Workbench {
  private state: WorkbenchState = EMPTY
  private listeners = new Set<() => void>()
  private followAbort?: AbortController
  private stateAbort?: AbortController
  private eventsAbort?: AbortController
  private workspaceReady?: Promise<void>
  private workspaceAbort?: AbortController
  private changesAbort?: AbortController
  private jobsAbort?: AbortController
  private questionsAbort?: AbortController
  private subagentAbort?: AbortController
  private subagentPollTimer?: number
  private exhaustedUntil = new Map<string, number>()
  private resetTimers = new Map<string, number>()
  private failoverAttempts = 0
  private failoverBusy = false
  private settingsQueue: Promise<void> = Promise.resolve()
  private clientId?: string
  private awaitingSeq?: number
  private terminalAbort?: AbortController
  private terminalUplink?: StreamUplink
  private terminalSeq = 0
  private terminalPending: string[] = []
  private terminalSent = 0
  private terminalAcked = 0
  private terminalFlush?: number
  private terminalWait?: number
  /** The view's xterm instance receives every frame through this sink. */
  private terminalSink?: (frame: TerminalFrame) => void
  private terminalSnapshot?: TerminalFrame

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState = (): WorkbenchState => this.state

  // A notice stays until the next one replaces it or the user dismisses it.
  // An error must not vanish before it can be read.
  private set(patch: Partial<WorkbenchState>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  /** First contact: learn whether this page is authenticated, then load rows. */
  async boot(): Promise<void> {
    this.set({ connection: 'checking', connectionError: undefined })
    try {
      const list = await rpc<SessionListValue>('session/list', { _request: {} })
      const rows = visible(list.items)
      this.set({ connection: 'ready', sessions: rows, sessionsError: undefined })
      void this.loadCatalog()
      void this.loadPublicModels()
      void this.loadProviderDirectory()
      void this.joinEvents()
      // Return to the Session this browser had open last, if it still exists and
      // is not archived. The archive set arrives on the workspace stream, so
      // wait for that opening value before deciding.
      const last = window.localStorage.getItem(SESSION_KEY)
      void this.joinWorkspaces().then(() => {
        if (last === null) return
        if (!rows.some((row) => row.sessionId === last)) return
        if (this.state.archived.includes(last)) {
          window.localStorage.removeItem(SESSION_KEY)
          return
        }
        void this.openSession(last)
      })
    } catch (error) {
      if (isUnauthorized(error)) {
        // No cookie yet: sign in through the dev proxy. On success the page
        // reloads with the cookie; on failure it stays on the gate card.
        const signedIn = await this.connect()
        if (!signedIn) this.set({ connection: 'unauthorized', connectionError: undefined })
        return
      }
      this.set({ connection: 'error', connectionError: errorText(error) })
    }
  }

  /**
   * Ask the dev proxy for the one-time token exchange. The proxy adds the
   * launch token it was started with, so there is nothing to type. The 303 is
   * read as an opaque redirect on purpose: the browser stores the cookie, the
   * page reloads with it, and a refused exchange stays on this page as false.
   * @returns true when a cookie was set and the page is reloading.
   */
  async connect(): Promise<boolean> {
    try {
      const response = await fetch('/auth', { redirect: 'manual', credentials: 'same-origin' })
      if (response.type === 'opaqueredirect' || response.status === 0) {
        window.location.replace('/')
        return true
      }
      return false
    } catch {
      return false
    }
  }

  async refreshSessions(): Promise<void> {
    try {
      const list = await rpc<SessionListValue>('session/list', { _request: {} })
      this.set({ sessions: visible(list.items), sessionsError: undefined })
    } catch (error) {
      this.set({ sessionsError: errorText(error) })
    }
  }

  async loadPublicModels(): Promise<void> {
    try {
      const response = await fetch('/local/models')
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const body = (await response.json()) as { ok: boolean; source?: string; models?: PublicModel[] }
      this.set({ publicModels: body.models ?? [], publicModelsSource: body.source ?? 'live' })
    } catch (error) {
      this.set({ panelError: errorText(error), publicModels: [] })
    }
  }

  toggleInspector(): void {
    const open = !this.state.inspectorOpen
    this.set({ inspectorOpen: open })
    // The inspector shows live changes and jobs, so its streams start on open.
    if (open && this.state.activeId !== undefined) void this.loadTab(this.state.tab)
  }

  async setAgentMode(mode: 'build' | 'plan'): Promise<void> {
    const sessionId = this.state.activeId
    if (sessionId === undefined) {
      this.set({ agentMode: mode })
      return
    }
    try {
      // The Host owns the mode: `/plan` enters Plan and `/plan off` leaves it.
      // The Host also blocks every non-planning tool while Plan is on, so the
      // UI only shows the mode the Host accepted.
      await rpc('commands/execute', {
        agentId: sessionId,
        line: mode === 'plan' ? '/plan' : '/plan off',
        submittedAttachments: [],
      })
    } catch (error) {
      this.set({ notice: `Could not switch mode: ${errorText(error)}` })
      return
    }
    this.set({ agentMode: mode })
    // Plan uses the Manager route, Build the Staff route.
    void this.applyRoutingDefaults(sessionId)
  }

  /** Switch the rail destination and load its data once. */
  async setView(view: View): Promise<void> {
    this.set({ view, panelError: undefined })
    await this.loadPanel(view)
  }

  /** Drop one panel's cached value, then read it again. */
  async reloadPanel(view: View): Promise<void> {
    if (view === 'workspace') {
      this.set({ panelError: undefined })
      await this.refreshWorkspaces()
      return
    }
    if (view === 'models') {
      this.set({
        publicModels: undefined,
        panelError: undefined,
        providers: undefined,
        credentials: undefined,
        providerRefs: undefined,
      })
    }
    if (view === 'skills') this.set({ skills: undefined, panelError: undefined })
    if (view === 'mcp') this.set({ mcpServers: undefined, panelError: undefined })
    if (view === 'plugins') this.set({ bundles: undefined, panelError: undefined })
    if (view === 'settings') {
      this.set({
        settings: undefined,
        panelError: undefined,
        providers: undefined,
        credentials: undefined,
        providerRefs: undefined,
      })
    }
    await this.loadPanel(view)
  }

  private async loadPanel(view: View): Promise<void> {
    try {
      if (view === 'models') {
        if (this.state.publicModels !== undefined) return
        this.set({ panelLoading: true })
        await Promise.all([this.loadPublicModels(), this.loadProviderDirectory(), this.loadCatalog()])
        this.set({ panelLoading: false })
        return
      }
      if (view === 'workspace') {
        if (this.state.workspaces !== undefined) return
        this.set({ panelLoading: true })
        // The grouping arrives on a stream, so wait for its opening value but
        // never longer than a few seconds.
        await Promise.race([this.joinWorkspaces(), new Promise((resolve) => setTimeout(resolve, 5000))])
        this.set({ panelLoading: false })
        return
      }
      if (view === 'skills') {
        if (this.state.skills !== undefined) return
        // `skills/list` takes a session and answers from that composition. An
        // archived session is never a stand-in: its folder may be gone.
        const sessionId =
          this.state.activeId ??
          this.state.sessions.find((row) => !this.state.archived.includes(row.sessionId))?.sessionId
        if (sessionId === undefined) throw new Error('Open a session first; the Host lists skills per session.')
        this.set({ panelLoading: true })
        const value = await rpc<{ skills: SkillRow[] }>('skills/list', { request: { sessionId } })
        this.set({ skills: value.skills, panelLoading: false })
        return
      }
      if (view === 'mcp') {
        if (this.state.mcpServers !== undefined) return
        this.set({ panelLoading: true })
        const described = await rpc<SettingsDescribe>('settings/describe', {})
        const row = described.namespaces.find((entry) => entry.ns === 'mcp-manager')
        const servers = (row?.value as { servers?: Record<string, McpServerRow> } | undefined)?.servers ?? {}
        this.set({
          mcpServers: Object.entries(servers).map(([name, server]) => ({ name, server })),
          panelLoading: false,
        })
        return
      }
      if (view === 'plugins') {
        if (this.state.bundles !== undefined) return
        this.set({ panelLoading: true })
        const bundles = await rpc<BundleRow[]>('pluginManager/listBundles', {})
        this.set({ bundles, panelLoading: false })
        return
      }
      if (view === 'settings') {
        if (this.state.settings !== undefined) return
        this.set({ panelLoading: true })
        const [described, providers] = await Promise.all([
          rpc<SettingsDescribe>('settings/describe', {}),
          rpc<{ id: string; name: string }[]>('llm/listProviders', {}),
        ])
        this.set({
          settings: { providers, namespaces: described.namespaces },
          settingsWritable: described.writable,
          panelLoading: false,
        })
        void this.loadProviderDirectory()
      }
    } catch (error) {
      this.set({ panelLoading: false, panelError: errorText(error) })
    }
  }

  /**
   * Follow the Workspace grouping. Its opening value carries the archive set,
   * which is what keeps archived sessions out of the list, as the shipped UI does.
   * @returns once that opening value has been applied (or the stream failed).
   */
  private joinWorkspaces(): Promise<void> {
    if (this.workspaceReady !== undefined) return this.workspaceReady
    const control = new AbortController()
    this.workspaceAbort = control
    let settle: () => void = () => {}
    this.workspaceReady = new Promise<void>((resolve) => {
      settle = resolve
    })
    void (async () => {
      try {
        for await (const frame of openStream<WorkspaceFrame>('workspace/follow', {}, control.signal)) {
          if (control.signal.aborted) return
          if (frame.type === 'baseline' || frame.type === 'replace') {
            this.set({
              workspaces: [...frame.value.items],
              archived: [...(frame.value.archivedSessionIds ?? [])],
              pinned: [...(frame.value.pinnedSessionIds ?? [])],
            })
            settle()
            continue
          }
          if (frame.type === 'upsert') {
            const items = this.state.workspaces ?? []
            const next = items.some((row) => row.workspaceId === frame.workspace.workspaceId)
              ? items.map((row) => (row.workspaceId === frame.workspace.workspaceId ? frame.workspace : row))
              : [...items, frame.workspace]
            this.set({ workspaces: next })
            continue
          }
          if (frame.type === 'remove') {
            this.set({ workspaces: (this.state.workspaces ?? []).filter((row) => row.workspaceId !== frame.workspaceId) })
            continue
          }
          if (frame.type === 'order') {
            const items = this.state.workspaces ?? []
            const known = new Map(items.map((row) => [row.workspaceId, row]))
            const next = frame.workspaceIds.map((id) => known.get(id)).filter((row): row is WorkspaceRow => row !== undefined)
            for (const row of items) if (!frame.workspaceIds.includes(row.workspaceId)) next.push(row)
            this.set({ workspaces: next })
            continue
          }
          if (frame.type === 'archived') {
            this.set({ archived: [...frame.archivedSessionIds] })
            continue
          }
          if (frame.type === 'pinned') this.set({ pinned: [...frame.pinnedSessionIds] })
        }
      } catch (error) {
        if (!control.signal.aborted) this.set({ panelError: `Workspace stream stopped: ${errorText(error)}` })
        settle()
      } finally {
        settle()
      }
    })()
    return this.workspaceReady
  }

  /** Open a new grouping generation after an add, rename or delete. */
  async refreshWorkspaces(): Promise<void> {
    this.workspaceAbort?.abort()
    this.workspaceAbort = undefined
    this.workspaceReady = undefined
    await this.joinWorkspaces()
  }

  private async loadCatalog(): Promise<void> {
    try {
      const catalog = await rpc<ModelCatalog>('session/modelCatalog', {})
      // The deployment default is not the open Session's model; never overwrite
      // a session route with it.
      this.set({
        catalog,
        model: this.state.activeId === undefined ? (catalog.default ?? this.state.model) : this.state.model,
      })
    } catch (error) {
      // No catalog is a normal state without credentials; record it quietly
      // rather than shout, but never drop it.
      this.trace('session/modelCatalog', error)
    }
  }

  /** Open or reuse a Session and start following its log. */
  async newSession(cwd: string): Promise<void> {
    const dir = cwd.trim()
    if (!dir) {
      this.set({ notice: 'Set a workspace folder first.' })
      return
    }
    this.set({ creating: true, notice: undefined })
    try {
      const wantPlan = this.state.agentMode === 'plan'
      const created = await rpc<{ sessionId: string }>('session/create', { request: { cwd: dir } })
      window.localStorage.setItem(CWD_KEY, dir)
      this.set({ creating: false })
      await this.openSession(created.sessionId)
      if (wantPlan) await this.setAgentMode('plan')
      void this.refreshSessions()
    } catch (error) {
      this.set({ creating: false, notice: errorText(error) })
    }
  }

  // ------------------------------------------------------------ workspaces

  /**
   * Register a folder as a Workspace, then open a new Session in it. The shipped
   * sidebar does the same: adding a folder also starts a session there.
   */
  async addWorkspace(path: string, startSession = true): Promise<void> {
    const dir = path.trim()
    if (dir.length === 0) return
    this.set({ busy: 'workspace', notice: undefined })
    try {
      const value = await rpc<WorkspaceCreateValue>('workspace/create', { request: { path: dir } })
      rememberWorkspace(dir)
      this.set({ busy: undefined })
      await this.refreshWorkspaces()
      if (startSession) await this.newSessionInWorkspace(value.workspace.workspaceId)
      else this.set({ notice: `Project added: ${dir}.` })
    } catch (error) {
      this.set({ busy: undefined, notice: `Could not add the project: ${errorText(error)}` })
    }
  }

  /** Pick an existing folder on disk and register it as a Project. Starts no session. */
  async openExistingProject(): Promise<void> {
    const path = await this.pickFolder()
    if (path === null) return
    await this.addWorkspace(path, false)
  }

  /** Open the Host's native folder chooser. Returns null when the user cancels. */
  async pickFolder(): Promise<string | null> {
    try {
      return await rpc<string | null>('directoryPicker/pick', {})
    } catch (error) {
      this.set({ notice: `Folder chooser failed: ${errorText(error)}` })
      return null
    }
  }

  /** Create a Session in a Workspace and open it. */
  async newSessionInWorkspace(workspaceId: string): Promise<void> {
    this.set({ creating: true, notice: undefined })
    try {
      const wantPlan = this.state.agentMode === 'plan'
      const created = await rpc<{ sessionId: string }>('session/create', { request: { workspaceId } })
      this.set({ creating: false })
      await this.refreshSessions()
      await this.openSession(created.sessionId)
      if (wantPlan) await this.setAgentMode('plan')
    } catch (error) {
      this.set({ creating: false, notice: `Could not start a session: ${errorText(error)}` })
    }
  }

  async renameWorkspace(workspaceId: string, title: string): Promise<void> {
    const text = title.trim()
    if (text.length === 0) return
    this.set({ busy: 'workspace' })
    try {
      await rpc('workspace/rename', { request: { workspaceId, title: text } })
      this.set({ busy: undefined })
      await this.refreshWorkspaces()
    } catch (error) {
      this.set({ busy: undefined, notice: `Rename failed: ${errorText(error)}` })
    }
  }

  /** Remove the registration only; files and sessions stay on disk. */
  async deleteWorkspace(workspaceId: string): Promise<void> {
    this.set({ busy: 'workspace' })
    try {
      await rpc('workspace/delete', { request: { workspaceId } })
      this.set({ busy: undefined })
      await this.refreshWorkspaces()
    } catch (error) {
      this.set({ busy: undefined, notice: `Delete failed: ${errorText(error)}` })
    }
  }

  // ------------------------------------------------------ providers and plugins

  /** Read the configurable provider directory and which keys are already stored. */
  async loadProviderDirectory(): Promise<void> {
    try {
      const providers = await rpc<ConfigurableProvider[]>('llm/listConfigurableProviders', {})
      // A route reads the reference its own settings entry names (`apiKeyEnv`),
      // which is not always `<ROUTE>_API_KEY`. Without this map a key is stored
      // under a name nothing reads, so no page can report the connection.
      const providerRefs: Record<string, string> = {}
      try {
        const described = await rpc<SettingsDescribe>('settings/describe', {})
        for (const row of providers) {
          const ns = described.namespaces.find((entry) => entry.ns === row.settingsNs)
          let value: unknown = ns?.value
          for (const key of row.settingsPath ?? []) {
            value = value !== null && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined
          }
          const declared = (value as { apiKeyEnv?: unknown } | undefined)?.apiKeyEnv
          if (typeof declared === 'string' && declared.length > 0) {
            providerRefs[row.provider.toLowerCase()] = declared
          }
        }
      } catch (error) {
        // Keep the convention below; the page still works without the map.
        this.trace('settings/describe for provider refs', error)
      }
      const refs = [...new Set(providers.map((row) => providerRefOf(row.provider, providerRefs)))]
      let credentials: Record<string, CredentialInfo> = {}
      try {
        credentials = await rpc<Record<string, CredentialInfo>>('credentials/describe', { refs })
      } catch (error) {
        this.trace('credentials/describe', error)
        credentials = {}
      }
      this.set({ providers, credentials, providerRefs })
    } catch (error) {
      this.set({ notice: `Provider list failed: ${errorText(error)}` })
    }
  }

  /**
   * Provider ids the `llm-pi-ai` settings section declares. A stored key is only
   * routable once its provider is one of them. `undefined` means the settings
   * document could not be read, so no write should guess.
   */
  private async declaredPiAiRoutes(): Promise<Set<string> | undefined> {
    try {
      const described = await rpc<SettingsDescribe>('settings/describe', {})
      const row = described.namespaces.find((entry) => entry.ns === 'llm-pi-ai')
      const providers = (row?.value as { providers?: Record<string, unknown> } | undefined)?.providers
      return new Set(Object.keys(providers ?? {}).map((id) => id.toLowerCase()))
    } catch (error) {
      this.trace('settings/describe for llm-pi-ai', error)
      return undefined
    }
  }

  /** True when the Host already lists the provider in its model catalog. */
  private hasCatalogRoute(provider: string): boolean {
    const key = provider.toLowerCase()
    const catalog = this.state.catalog
    return (
      (catalog?.groups ?? []).some((group) => group.id.toLowerCase() === key) ||
      (catalog?.failures ?? []).some((failure) => failure.id.toLowerCase() === key)
    )
  }

  /**
   * A stored key only routes when the Host declares a provider profile, which
   * the Providers tab and the Models page connect flow historically skipped.
   * Declare a minimal profile for such a provider; an existing profile is never
   * overwritten, because it may carry an endpoint or a model list.
   * @returns true when this call declared the route.
   */
  private async declareRouteIfMissing(provider: string, ref: string): Promise<boolean> {
    if (this.hasCatalogRoute(provider)) return false
    const declared = await this.declaredPiAiRoutes()
    if (declared === undefined) {
      throw new Error('the Host settings document is unavailable, so an existing route cannot be checked')
    }
    if (declared.has(provider.toLowerCase())) return false
    await this.mutateSettings('llm-pi-ai', [
      { op: 'set', path: ['providers', provider], value: { apiKeyEnv: ref } },
    ])
    return true
  }

  /**
   * Store one provider API key. `credentials/set` is the only secret write, and
   * the value crosses the wire once: nothing reads it back and nothing logs it.
   */
  async saveProviderKey(route: string, value: string): Promise<void> {
    const key = value.trim()
    if (route.length === 0 || key.length === 0) return
    this.set({ busy: 'provider', notice: undefined })
    const ref = providerRef(route, this.state)
    try {
      await rpc('credentials/set', { ref, value: key })
      let routed = false
      try {
        routed = await this.declareRouteIfMissing(route, ref)
      } catch (error) {
        this.set({ busy: undefined, notice: `Key stored for ${route}, but its route was not declared: ${errorText(error)}` })
        await this.loadProviderDirectory()
        await this.loadCatalog()
        return
      }
      this.set({
        busy: undefined,
        notice: routed ? `Key stored for ${route}; the Host now routes it.` : `Key stored for ${route}.`,
      })
      await this.loadProviderDirectory()
      await this.loadCatalog()
      this.set({ settings: undefined })
      if (this.state.view === 'settings') await this.reloadPanel('settings')
    } catch (error) {
      this.set({ busy: undefined, notice: `Key not stored: ${errorText(error)}` })
    }
  }

  /**
   * Connect the provider a Models-page card names: register the route when the
   * Harness does not ship it, then store the key under the reference that route
   * reads. Both pages then report the same connection.
   */
  async connectModelProvider(offer: PublicModelProvider, value: string): Promise<void> {
    const key = value.trim()
    if (key.length === 0) return
    const route = resolveRoute(offer.id, this.state)
    const known = (this.state.providers ?? []).some((row) => row.provider.toLowerCase() === route.toLowerCase())
    // A route added here reads the reference the catalog names, so a key already
    // in the environment under that name works without any further step.
    const ref = known ? providerRef(route, this.state) : (offer.apiKeyEnv ?? providerKeyRef(route))
    this.set({ busy: 'provider', notice: undefined })
    try {
      let registered = false
      if (!known) {
        if (offer.baseUrl === undefined) {
          throw new Error(
            `The Harness ships no route for ${offer.name}. Add it under Settings, “+ Add provider → Custom model API”, then connect again.`,
          )
        }
        const entry: Record<string, unknown> = {
          displayName: offer.name,
          api: offer.protocol ?? 'openai-completions',
          baseURL: offer.baseUrl,
          apiKeyEnv: ref,
        }
        if (offer.modelId !== undefined) entry.models = [{ id: offer.modelId }]
        await this.mutateSettings('llm-pi-ai', [{ op: 'set', path: ['providers', route], value: entry }])
        registered = true
      }
      await rpc('credentials/set', { ref, value: key })
      let routed = registered
      if (!registered) {
        try {
          routed = await this.declareRouteIfMissing(route, ref)
        } catch (error) {
          this.set({
            busy: undefined,
            notice: `Key stored for ${route}, but its route was not declared: ${errorText(error)}`,
          })
          await this.loadProviderDirectory()
          await this.loadCatalog()
          return
        }
      }
      this.set({
        busy: undefined,
        notice: registered
          ? `${offer.name} is now a Harness route and its key is stored.`
          : routed
            ? `Key stored for ${route}; the Host now routes it.`
            : `Key stored for ${route}.`,
      })
      await this.loadProviderDirectory()
      await this.loadCatalog()
      this.set({ settings: undefined })
      if (this.state.view === 'settings') await this.reloadPanel('settings')
    } catch (error) {
      this.set({ busy: undefined, notice: `${offer.name} not connected: ${errorText(error)}` })
    }
  }

  /**
   * Remove the stored key of one route. `credentials/unset` is the only secret
   * delete the Host has, and the value is never read back to do it.
   */
  async removeProviderKey(route: string): Promise<void> {
    const ref = providerRef(route, this.state)
    this.set({ busy: 'provider', notice: undefined })
    try {
      await rpc('credentials/unset', { ref })
      this.set({ busy: undefined, notice: `Key removed: ${ref}.` })
      await this.loadProviderDirectory()
      await this.loadCatalog()
      if (this.state.view === 'settings') await this.reloadPanel('settings')
    } catch (error) {
      this.set({ busy: undefined, notice: `Key not removed: ${errorText(error)}` })
    }
  }

  /** Resolve a plugin spec before installing it. */
  async inspectPlugin(spec: string): Promise<void> {
    const text = spec.trim()
    if (text.length === 0) return
    this.set({ busy: 'plugin-inspect', notice: undefined })
    try {
      const value = await rpc<PluginInspect>('pluginManager/inspect', { spec: text })
      this.set({ busy: undefined, pluginPreview: { spec: text, value } })
    } catch (error) {
      this.set({ busy: undefined, pluginPreview: undefined, notice: `Inspect failed: ${errorText(error)}` })
    }
  }

  /** Install a plugin bundle with the same pnpm path as `dsh plugin`. */
  async installPlugin(spec: string): Promise<void> {
    const text = spec.trim()
    if (text.length === 0) return
    this.set({ busy: 'plugin-install', notice: undefined })
    try {
      await rpc('pluginManager/installBundle', { spec: text })
      this.set({ busy: undefined, pluginPreview: undefined, bundles: undefined, notice: 'Plugin installed.' })
      await this.loadPanel('plugins')
    } catch (error) {
      this.set({ busy: undefined, notice: `Install failed: ${errorText(error)}` })
    }
  }

  async openSession(sessionId: string): Promise<void> {
    this.stopStreams()
    this.questionsAbort?.abort()
    this.closeSubagent()
    this.awaitingSeq = undefined
    window.localStorage.setItem(SESSION_KEY, sessionId)
    this.set({ view: 'sessions' })
    // Every inspector tab belongs to one session; drop the last session's
    // values so no tab shows another workspace's files, jobs or stats.
    this.set({
      activeId: sessionId,
      title: undefined,
      items: [],
      live: null,
      running: false,
      approvals: [],
      questions: [],
      notice: undefined,
      // Session-scoped rules and recovery bars do not survive a session change.
      autoAllow: [],
      routeFix: undefined,
      // The Session's model is the Host's to report, not the last one viewed.
      model: undefined,
      files: undefined,
      file: undefined,
      changes: undefined,
      jobs: undefined,
      subagents: undefined,
      // Terminals and open files belong to one session, so both docks close.
      terminalOpen: false,
      terminalId: undefined,
      terminalWritable: false,
      terminals: undefined,
      editorOpen: false,
      editorTabs: [],
      editorActive: undefined,
      editorRoot: undefined,
    })
    this.detachTerminal()

    const summary = this.state.sessions.find((row) => row.sessionId === sessionId)
    if (summary !== undefined) {
      const values = summary.projections?.values
      const facts = typeof values === 'object' && values !== null ? (values as Record<string, unknown>) : undefined
      const title = facts?.title
      const plan = typeof facts?.plan === 'object' && facts.plan !== null ? (facts.plan as { active?: unknown }) : undefined
      this.set({
        cwd: summary.cwd ?? this.state.cwd,
        title: typeof title === 'string' && title.trim().length > 0 ? title.trim() : this.state.title,
        // The Host's plan state decides the mode, not this browser's memory.
        agentMode: plan === undefined ? this.state.agentMode : plan.active === true ? 'plan' : 'build',
      })
    }

    const follow = new AbortController()
    this.followAbort = follow
    void this.followLoop(sessionId, follow)

    const watch = new AbortController()
    this.stateAbort = watch
    void this.stateLoop(sessionId, watch)

    const qCtrl = new AbortController()
    this.questionsAbort = qCtrl
    void this.questionsLoop(sessionId, qCtrl)

    // Track the agent team for this session from the first moment it opens.
    this.startSubagentPolling(sessionId)
    void this.pollSubagents(sessionId)

    // The session inherits the routing saved in Settings.
    void this.applyRoutingDefaults(sessionId)

    // Read the selected tab for this session, unless it needs no data.
    void this.loadTab(this.state.tab)
  }

  /** Point an opened session at the route stored in Settings. */
  private async applyRoutingDefaults(sessionId: string): Promise<void> {
    await this.applyConfiguredModel(sessionId)
  }

  /**
   * The Session keeps no model of its own: it runs whatever Settings names for
   * the current mode. Every open, mode switch and prompt calls this, so a
   * Session never keeps a stale route after the setting changes.
   * @returns true when the Host accepted the configured route (or none is set).
   */
  private async applyConfiguredModel(sessionId: string): Promise<boolean> {
    const stored = this.state.agentMode === 'plan' ? this.state.managerModel : this.state.staffModel
    if (stored === undefined) {
      // Nothing is saved for this mode, so the Session runs the deployment
      // default. Show that route without claiming a change the user did not make.
      const fallback = this.state.catalog?.default
      if (fallback !== undefined && this.state.activeId === sessionId) this.set({ model: fallback })
      return true
    }
    // A stored route may name a paid provider for a model that another
    // connected provider runs free. Run the free one first.
    const target = preferFreeRoute(stored, this.state)
    return this.switchModel(sessionId, target.provider, target.model)
  }

  /**
   * Ask the Host to run one route on a Session and record the answer. The local
   * model changes only after the Host accepts, so a refused switch can never
   * leave the UI believing it runs a model it does not.
   */
  private async switchModel(sessionId: string, provider: string, model: string): Promise<boolean> {
    const previous = this.state.model
    const changed = previous?.provider !== provider || previous?.model !== model
    // The local route only ever holds what the Host accepted, so an equal route
    // is already in force. Re-asserting it every prompt would rewrite the Host's
    // default selection on every message and buy nothing.
    if (!changed) return true
    try {
      await rpc('session/selectModel', { request: { sessionId, provider, model } })
    } catch (error) {
      const message = `Model not changed: ${errorText(error)}`
      this.set({ notice: message })
      if (this.state.activeId === sessionId) this.note(message, 'error')
      return false
    }
    if (this.state.activeId === sessionId) {
      this.set({ model: { provider, model } })
      if (changed) this.note(`Model changed to ${modelLabel(provider, model, this.state)}.`)
    }
    return true
  }

  /** Re-send the refused message after the user fixed the model in Settings. */
  async applyRouteFix(): Promise<void> {
    const sessionId = this.state.activeId
    const body = this.state.routeFix?.text
    if (sessionId === undefined || body === undefined || body.length === 0) return
    this.set({ routeFix: undefined })
    try {
      this.failoverAttempts = 0
      // Re-apply the (now corrected) Settings route on this session, then retry.
      await this.applyRoutingDefaults(sessionId)
      await rpc('session/prompt', {
        request: {
          requestId: crypto.randomUUID(),
          sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: body }],
        },
      })
    } catch (error) {
      const message = `Could not send: ${errorText(error)}`
      this.set({ notice: message })
      this.set({ routeFix: { text: body, message: `Same route refused again: ${errorText(error)}` } })
      this.note(message, 'error')
    }
  }

  /** Append one line this page wrote to the transcript, marked as client-origin. */
  private note(text: string, level: 'info' | 'error' = 'info'): void {
    this.set({
      items: [
        ...this.state.items,
        {
          kind: 'notice',
          key: `note-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          text,
          level,
          origin: 'client',
        },
      ],
    })
  }

  /**
   * Record a failure that has no home in the UI. Nothing in this store may drop
   * an error silently: either the user sees it, or the diagnostics list keeps it
   * for the inspector and the console.
   */
  private trace(scope: string, error: unknown): void {
    const line = `${scope}: ${errorText(error)}`
    this.set({ diagnostics: [...this.state.diagnostics, line].slice(-100) })
    console.warn(`[workbench] ${line}`)
  }

  /**
   * Write one settings namespace, one write at a time, and retry once when a
   * concurrent writer won the revision race. `settings/conflict` means "read the
   * current revision and re-apply": every op here is an explicit set or unset at
   * one path, so repeating it cannot double-apply anything.
   */
  private mutateSettings(ns: string, ops: Record<string, unknown>[]): Promise<SettingsNamespace> {
    const write = async (): Promise<SettingsNamespace> => {
      const described = await rpc<SettingsDescribe>('settings/describe', {})
      const revision = described.namespaces.find((entry) => entry.ns === ns)?.revision
      return rpc<SettingsNamespace>('settings/mutate', {
        ns,
        ops,
        ...(revision === undefined ? {} : { expectedRevision: revision }),
      })
    }
    const run = this.settingsQueue.then(async () => {
      try {
        return await write()
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== 'settings/conflict') throw error
        return await write()
      }
    })
    // A failed write must not stall the writes behind it.
    this.settingsQueue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private async followLoop(sessionId: string, control: AbortController): Promise<void> {
    let attempt = 0
    while (!control.signal.aborted) {
      try {
        const frames = openStream<FollowFrame>(
          'session/follow',
          // Passive read: opening a session never resumes its Agent. Only a
          // prompt does that, so browsing history costs nothing.
          {
            request: {
              address: { kind: 'session', sessionId },
              assistantStream: true,
            },
          },
          control.signal,
        )
        for await (const frame of frames) {
          if (control.signal.aborted) return
          if (attempt > 0) {
            attempt = 0
            this.set({ notice: undefined })
          }
          this.applyFollowFrame(frame)
        }
        return
      } catch (error) {
        if (control.signal.aborted) return
        const delay = Math.min(10_000, 500 * 2 ** attempt) * (0.75 + Math.random() * 0.5)
        attempt += 1
        this.set({ notice: `History stream dropped (${errorText(error)}) — reconnecting…` })
        await new Promise((r) => setTimeout(r, delay))
      }
    }
  }

  private async questionsLoop(_sessionId: string, _control: AbortController): Promise<void> {
    // Pending ask_user_question / exit_plan_mode calls are surfaced directly
    // from live assistant/message tool-call events in applyEvent().
  }

  async answerQuestion(questionId: string, answer: string): Promise<void> {
    const sessionId = this.state.activeId
    if (sessionId === undefined || answer.trim().length === 0) return
    const q = this.state.questions.find((row) => row.id === questionId)
    const itemId = q?.itemId ?? questionId
    const trimmed = answer.trim()
    const selected = q?.options?.includes(trimmed) ? [trimmed] : []
    this.set({
      questions: this.state.questions.map((row) => (row.id === questionId ? { ...row, answered: trimmed } : row)),
    })
    try {
      await rpc('userQuestions/answer', {
        agentId: sessionId,
        callId: questionId,
        answer: {
          answers: [
            {
              id: itemId,
              selected,
              ...(selected.length === 0 ? { custom: trimmed } : {}),
            },
          ],
        },
      })
    } catch (error) {
      this.set({ notice: `Could not answer question: ${errorText(error)}` })
    }
  }

  async giveFeedback(messageKey: string, rating: 'up' | 'down'): Promise<void> {
    const sessionId = this.state.activeId
    this.set({ feedback: { ...this.state.feedback, [messageKey]: rating } })
    if (sessionId === undefined) return
    try {
      await rpc('messageFeedback/put', { request: { sessionId, messageId: messageKey, rating } })
    } catch (error) {
      // The rating still shows locally; the Host just did not keep it.
      this.trace('messageFeedback/put', error)
    }
  }

  private async stateLoop(sessionId: string, control: AbortController): Promise<void> {
    try {
      const states = openStream<SessionState>('session/observeState', { request: { sessionId } }, control.signal)
      for await (const state of states) {
        if (control.signal.aborted) return
        this.set({ running: state.running })
      }
    } catch (error) {
      // A missing live Agent is not an error worth shouting about, but it is
      // still an observable failure.
      if (!control.signal.aborted) this.trace('session/observeState', error)
    }
  }

  /** Subscribe once to forwarded Host events, which carry approvals, with auto-reconnect. */
  private async joinEvents(): Promise<void> {
    if (this.eventsAbort !== undefined) return
    const control = new AbortController()
    this.eventsAbort = control
    let attempt = 0
    while (!control.signal.aborted) {
      try {
        for await (const value of openStream<EventFrame>('$events', {}, control.signal)) {
          if (control.signal.aborted) return
          if (attempt > 0) {
            attempt = 0
            this.set({ notice: undefined })
          }
          const frame = value as EventFrame
          if (frame.type === 'ready') {
            this.clientId = frame.clientId
            continue
          }
          if (frame.type === 'waterfall') {
            this.onWaterfall(frame)
            continue
          }
          if (frame.type === 'cancel') {
            this.set({ approvals: this.state.approvals.filter((row) => row.eventId !== frame.eventId) })
            continue
          }
          if (frame.type === 'emit') this.onEmit(frame)
        }
        return
      } catch (error) {
        if (control.signal.aborted) return
        const delay = Math.min(10_000, 500 * 2 ** attempt) * (0.75 + Math.random() * 0.5)
        attempt += 1
        this.set({ notice: `Host events dropped (${errorText(error)}) — reconnecting…` })
        await new Promise((r) => setTimeout(r, delay))
      }
    }
  }

  private onWaterfall(frame: Extract<EventFrame, { type: 'waterfall' }>): void {
    if (frame.event !== 'approval/request') {
      // Nothing in this UI answers other waterfalls. Delegate so the Host
      // resolves them now instead of waiting: fail-closed, not hung.
      void this.answerEvent(frame.eventId, { kind: 'next' })
      return
    }
    const request = frame.request
    const text = (key: string): string | undefined => {
      const value = request[key]
      return typeof value === 'string' ? value : undefined
    }
    const toolName = text('toolName') ?? 'tool'
    // A session rule answers the call before it ever reaches the list, and the
    // transcript says so: an auto-approval must never be invisible.
    if (this.state.autoAllow.includes(toolName)) {
      this.note(`Auto-approved ${toolName} (session rule).`)
      void this.answerEvent(frame.eventId, { kind: 'result', value: 'allowed-once' })
      return
    }
    this.set({
      approvals: [
        ...this.state.approvals,
        {
          eventId: frame.eventId,
          agentId: frame.agentId,
          toolName,
          reason: text('reason'),
          displayReason: text('displayReason'),
          callId: text('callId'),
        },
      ],
    })
  }

  private onEmit(frame: Extract<EventFrame, { type: 'emit' }>): void {
    if (frame.event !== 'api-session/error') return
    const message = frame.args
      .map((arg) => {
        if (typeof arg === 'string') return arg
        if (typeof arg === 'object' && arg !== null) {
          const record = arg as Record<string, unknown>
          if (typeof record.message === 'string') return record.message
        }
        return ''
      })
      .filter((part) => part.length > 0)
      .join(' · ')
    if (!message) return
    const text = humanizeError(message)
    // Captured before any failover: this error belongs to the route that was
    // running when it arrived, not to whichever route the failover moves to.
    const route = this.state.model
    const show = (poolExhausted = false): void => {
      const line =
        `${route === undefined ? '' : `${route.provider}: `}${text}` +
        (poolExhausted
          ? ' Every free route for this model is rate-limited right now — wait for the retry hint, or pick another model in Settings → Routing.'
          : '')
      // Keep the failure in the transcript, not only in the short-lived notice.
      this.set({
        notice: line,
        items: [
          ...this.state.items,
          { kind: 'notice', key: `session-error-${Date.now()}`, text: line, level: 'error', origin: 'client' },
        ],
      })
    }
    if (this.state.poolFreeProviders && isQuotaOrRateLimitError(message)) {
      void this.tryFailoverRoute(message).then((switched) => {
        if (!switched) show(true)
      })
      return
    }
    show()
  }

  private async answerEvent(
    eventId: string,
    outcome: { kind: 'result'; value?: unknown } | { kind: 'next' },
  ): Promise<void> {
    if (this.clientId === undefined) return
    try {
      await rpc('$events/result', { clientId: this.clientId, eventId, outcome })
    } catch (error) {
      this.set({ notice: errorText(error) })
    }
  }

  async answerApproval(eventId: string, decision: 'allowed-once' | 'rejected'): Promise<void> {
    if (this.clientId === undefined) {
      this.set({ notice: 'Approvals need the live event connection. Reload the page.' })
      return
    }
    this.set({
      approvals: this.state.approvals.map((row) =>
        row.eventId === eventId ? { ...row, answered: decision, error: undefined } : row,
      ),
    })
    try {
      await this.answerEvent(eventId, { kind: 'result', value: decision })
    } catch (error) {
      this.set({
        approvals: this.state.approvals.map((row) =>
          row.eventId === eventId ? { ...row, answered: undefined, error: errorText(error) } : row,
        ),
      })
    }
  }

  /**
   * Stop asking about one tool for the rest of this session. The rule lives in
   * this page only: closing the session forgets it, and the transcript records
   * every call it auto-approved so the decision stays visible.
   */
  allowToolForSession(toolName: string): void {
    if (this.state.autoAllow.includes(toolName)) return
    this.set({ autoAllow: [...this.state.autoAllow, toolName] })
    this.note(`Auto-approving ${toolName} for the rest of this session.`)
  }

  disallowTool(toolName: string): void {
    if (!this.state.autoAllow.includes(toolName)) return
    this.set({ autoAllow: this.state.autoAllow.filter((name) => name !== toolName) })
    this.note(`${toolName} asks again before it runs.`)
  }

  setProjectsRoot(path: string): void {
    const clean = path.trim()
    window.localStorage.setItem(PROJECTS_ROOT_KEY, clean)
    this.set({ projectsRoot: clean })
  }

  async createProjectFromRoot(name: string, customRoot?: string): Promise<void> {
    const cleanName = name.trim()
    const root = (customRoot ?? this.state.projectsRoot).trim()
    if (cleanName.length === 0) return
    if (root.length === 0) {
      this.set({ notice: 'Set a project location or configure the default projects folder in Settings.' })
      return
    }
    const sep = root.includes('/') && !root.includes('\\') ? '/' : '\\'
    const fullPath = `${root.replace(/[\\/]+$/, '')}${sep}${cleanName}`
    this.set({ busy: 'workspace', notice: undefined })
    try {
      try {
        await rpc('directoryPicker/createDirectory', { path: fullPath })
      } catch {
        // Folder may already exist; workspace/create still registers it.
      }
      await this.addWorkspace(fullPath, false)
    } catch (error) {
      this.set({ busy: undefined, notice: `Could not create project: ${errorText(error)}` })
    }
  }

  setManagerModel(provider: string, model: string): void {
    void this.assignModel('manager', provider, model)
  }

  setStaffModel(provider: string, model: string): void {
    void this.assignModel('staff', provider, model)
  }

  /** Store a routing pick, moved to a free connected provider when one exists. */
  private async assignModel(role: 'manager' | 'staff', provider: string, model: string): Promise<void> {
    // The free route is only found with the model list, so read it first.
    if (this.state.publicModels === undefined) await this.loadPublicModels()
    // A key stored before routes were declared still needs its route, or the
    // Host quietly keeps the session's previous model.
    let routeNote = ''
    let picked = model
    if (!this.hasCatalogRoute(provider) && isProviderConnected(provider, this.state)) {
      try {
        const declared = await this.declareRouteIfMissing(provider, providerRef(provider, this.state))
        if (declared) {
          await this.loadCatalog()
          await this.loadProviderDirectory()
          // The pick came from the public directory. Once the Host routes the
          // provider, prefer the model id its own catalog advertises.
          picked = resolveModelForProvider(provider, model, this.state).model
        }
      } catch (error) {
        routeNote = `; route not declared: ${errorText(error)}`
      }
    }
    const next = preferFreeRoute({ provider, model: picked }, this.state)
    const label = role === 'manager' ? 'Manager' : 'Staff'
    window.localStorage.setItem(
      role === 'manager' ? MANAGER_MODEL_KEY : STAFF_MODEL_KEY,
      JSON.stringify(next),
    )
    this.set({
      [role === 'manager' ? 'managerModel' : 'staffModel']: next,
      notice:
        next.provider === provider
          ? `${label} model set to ${next.model} (${next.provider})${routeNote}`
          : `${label} model set to ${next.model} on ${next.provider}, which runs it free.${routeNote}`,
    } as Partial<WorkbenchState>)
    // A setting that only applies to the next session is the bug this fixes:
    // the open Session adopts the new model for its own mode now.
    const activeId = this.state.activeId
    const activeRole: 'manager' | 'staff' = this.state.agentMode === 'plan' ? 'manager' : 'staff'
    if (activeId !== undefined && role === activeRole) {
      await this.switchModel(activeId, next.provider, next.model)
    }
  }

  setPoolFreeProviders(enabled: boolean): void {
    window.localStorage.setItem(POOL_FREE_KEY, String(enabled))
    this.set({ poolFreeProviders: enabled })
  }

  private isRouteExhausted(provider: string, model: string): boolean {
    const key = `${provider.toLowerCase()}|${model}`
    const until = this.exhaustedUntil.get(key)
    if (until === undefined) return false
    if (Date.now() >= until) {
      this.exhaustedUntil.delete(key)
      const timer = this.resetTimers.get(key)
      if (timer !== undefined) {
        window.clearTimeout(timer)
        this.resetTimers.delete(key)
      }
      this.syncExhaustedList()
      return false
    }
    return true
  }

  private markRouteExhausted(provider: string, model: string, reason: string): void {
    const key = `${provider.toLowerCase()}|${model}`
    const resetAt = parseProviderResetAt(reason)
    this.exhaustedUntil.set(key, resetAt)
    const prevTimer = this.resetTimers.get(key)
    if (prevTimer !== undefined) window.clearTimeout(prevTimer)
    const delay = Math.max(1000, Math.min(resetAt - Date.now(), 2_147_483_647))
    const timer = window.setTimeout(() => {
      this.resetTimers.delete(key)
      this.exhaustedUntil.delete(key)
      this.syncExhaustedList()
    }, delay)
    this.resetTimers.set(key, timer)
    this.syncExhaustedList()
  }

  private syncExhaustedList(): void {
    const now = Date.now()
    const active: string[] = []
    for (const [key, until] of this.exhaustedUntil.entries()) {
      if (now < until) active.push(key)
      else this.exhaustedUntil.delete(key)
    }
    this.set({ exhaustedRoutes: active })
  }

  private async tryFailoverRoute(reason: string): Promise<boolean> {
    if (this.failoverBusy) return false
    const sessionId = this.state.activeId
    const current = this.state.model
    if (sessionId === undefined || current === undefined) return false

    this.failoverBusy = true
    try {
      this.markRouteExhausted(current.provider, current.model, reason)
      const pool = findFreePoolForTarget(current.provider, current.model, this.state)
      if (pool.length <= 1 || this.failoverAttempts >= pool.length - 1) {
        return false
      }
      const curIdx = pool.findIndex(
        (c) => c.provider.toLowerCase() === current.provider.toLowerCase(),
      )
      const ordered = (
        curIdx >= 0 ? [...pool.slice(curIdx + 1), ...pool.slice(0, curIdx)] : pool
      ).filter((c) => c.provider.toLowerCase() !== current.provider.toLowerCase())
      const next =
        ordered.find((candidate) => !this.isRouteExhausted(candidate.provider, candidate.model)) ??
        ordered[0]
      if (next === undefined) {
        return false
      }
      this.failoverAttempts += 1
      // Name the reason, not just the move: a silent failover reads as "the
      // other provider never ran", when in fact it refused and said why.
      const switchMsg = `Model quota reached from ${current.provider} (${briefProviderError(reason)}). Switching to ${next.provider}...`
      this.set({
        live: switchMsg,
        items: [
          ...this.state.items,
          { kind: 'notice', key: `route-switch-${Date.now()}`, text: switchMsg, level: 'info', origin: 'client' },
        ],
      })
      const switched = await this.selectModel(next.provider, next.model)
      if (!switched) {
        this.set({ live: null })
        return false
      }
      this.set({ live: null })
      await rpc('session/prompt', {
        request: {
          requestId: crypto.randomUUID(),
          sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: 'Continue' }],
        },
      })
      return true
    } catch {
      this.set({ live: null })
      return false
    } finally {
      this.failoverBusy = false
    }
  }

  /**
   * Automatic Manager vs Staff routing:
   * - Manager: ONLY for the main agent when planning (`agentMode === 'plan'`).
   * - Staff: all agent teams/subagents and hotfixes/execution run by the main agent.
   * When `poolFreeProviders` is enabled, exhausted providers fall back to another
   * connected free provider offering the same model within the same session.
   */
  pickRouteForPrompt(text: string): { role: 'manager' | 'staff'; target?: { provider: string; model: string } } {
    const { agentMode, managerModel, staffModel, poolFreeProviders } = this.state
    const isPlanning = agentMode === 'plan' || /^\s*\/plan\b/i.test(text)
    const role: 'manager' | 'staff' = isPlanning && managerModel !== undefined ? 'manager' : staffModel !== undefined ? 'staff' : 'manager'
    const baseTarget = role === 'manager' ? managerModel : staffModel

    if (baseTarget !== undefined && poolFreeProviders) {
      const pool = findFreePoolForTarget(baseTarget.provider, baseTarget.model, this.state)
      if (pool.length > 1) {
        const active = this.state.model
        if (
          active !== undefined &&
          !this.isRouteExhausted(active.provider, active.model) &&
          pool.some((p) => p.provider.toLowerCase() === active.provider.toLowerCase() && p.model === active.model)
        ) {
          return { role, target: active }
        }
        if (this.isRouteExhausted(baseTarget.provider, baseTarget.model)) {
          const fallback = pool.find((p) => !this.isRouteExhausted(p.provider, p.model))
          if (fallback !== undefined) {
            return { role, target: { provider: fallback.provider, model: fallback.model } }
          }
        }
      }
    }
    return { role, target: baseTarget }
  }

  private startSubagentPolling(parentSessionId: string): void {
    if (this.subagentPollTimer !== undefined) return
    this.subagentPollTimer = window.setInterval(() => {
      void this.pollSubagents(parentSessionId)
    }, 1500)
  }

  private stopSubagentPolling(): void {
    if (this.subagentPollTimer !== undefined) {
      window.clearInterval(this.subagentPollTimer)
      this.subagentPollTimer = undefined
    }
  }

  private async pollSubagents(parentSessionId: string): Promise<void> {
    try {
      const list = await rpc<SessionListValue>('session/list', { _request: {} })
      const subs = list.items.filter(
        (row) => row.origin === 'subagent' && (row.parentSessionId === parentSessionId || row.parentSessionId === undefined),
      )
      if (this.state.activeId === parentSessionId) {
        const prev = this.state.subagents ?? []
        const same =
          prev.length === subs.length &&
          prev.every((row, i) => row.sessionId === subs[i]?.sessionId && row.running === subs[i]?.running && row.updatedAt === subs[i]?.updatedAt)
        if (!same) this.set({ subagents: subs })
      }
      const active = this.state.activeSubagent
      if (active !== undefined) {
        const match = subs.find((row) => row.sessionId === active.sessionId)
        if (match !== undefined && !match.running) {
          this.closeSubagent()
          return
        }
      }
      const runningSub = subs.find((row) => row.running)
      if (runningSub !== undefined && this.state.activeSubagent?.sessionId !== runningSub.sessionId) {
        await this.openSubagentPane(runningSub)
      }
    } catch {
      // Ignore transient poll errors
    }
  }

  async openSubagentPane(summary: SessionSummary): Promise<void> {
    this.subagentAbort?.abort()
    const control = new AbortController()
    this.subagentAbort = control
    const title = `Subagent ${summary.sessionId.replace(/^session-/, '').slice(0, 6)}`
    this.set({
      activeSubagent: {
        sessionId: summary.sessionId,
        title,
        running: summary.running,
        items: [],
        live: null,
      },
    })
    if (this.state.staffModel !== undefined) {
      void rpc('session/selectModel', {
        request: { sessionId: summary.sessionId, ...this.state.staffModel },
      }).catch(() => {})
    }
    void (async () => {
      try {
        const frames = openStream<FollowFrame>(
          'session/follow',
          { request: { address: { kind: 'subagent', sessionId: summary.sessionId }, assistantStream: true } },
          control.signal,
        )
        for await (const frame of frames) {
          if (control.signal.aborted) return
          const cur = this.state.activeSubagent
          if (cur === undefined || cur.sessionId !== summary.sessionId) return
          if (frame.type === 'snapshot') {
            const items: Item[] = []
            for (const entry of frame.records) this.applyEvent(entry, items)
            this.set({ activeSubagent: { ...cur, items } })
          } else if (frame.type === 'event') {
            const items = [...cur.items]
            this.applyEvent(frame, items)
            this.set({ activeSubagent: { ...cur, items } })
          } else if (frame.type === 'assistant-stream') {
            if (frame.frame.type === 'chunk') {
              const chunk = asRecord(frame.frame.chunk)
              const delta = typeof chunk?.delta === 'string' ? chunk.delta : typeof chunk?.text === 'string' ? chunk.text : ''
              if (delta.length > 0) this.set({ activeSubagent: { ...cur, live: (cur.live ?? '') + delta } })
            } else if (frame.frame.type === 'end') {
              this.set({ activeSubagent: { ...cur, live: null } })
            }
          }
        }
      } catch {
        // Fallback: if subagent address fails, close cleanly when done
      }
    })()
  }

  closeSubagent(): void {
    this.subagentAbort?.abort()
    this.subagentAbort = undefined
    this.stopSubagentPolling()
    if (this.state.activeSubagent !== undefined) {
      this.set({ activeSubagent: undefined })
    }
  }

  /** Open the subagent pane for one team member row. */
  async openAgent(sessionId: string): Promise<void> {
    const row = (this.state.subagents ?? []).find((item) => item.sessionId === sessionId)
    if (row !== undefined) await this.openSubagentPane(row)
  }

  async sendToSubagent(text: string): Promise<void> {
    const sub = this.state.activeSubagent
    const body = text.trim()
    if (sub === undefined || body.length === 0) return
    try {
      await rpc('session/prompt', {
        request: {
          requestId: crypto.randomUUID(),
          sessionId: sub.sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: body }],
        },
      })
    } catch (error) {
      this.set({ notice: `Subagent prompt failed: ${errorText(error)}` })
    }
  }

  async cancelSubagent(): Promise<void> {
    const sub = this.state.activeSubagent
    if (sub === undefined) return
    try {
      await rpc('session/cancel', { request: { sessionId: sub.sessionId } })
    } catch (error) {
      this.set({ notice: `Subagent cancel failed: ${errorText(error)}` })
    }
  }

  /** Admit one prompt on the open Session. Queued while a turn is running. */
  async send(text: string, images: ImageAttachment[] = []): Promise<void> {
    const sessionId = this.state.activeId
    const body = text.trim()
    if (sessionId === undefined || (body.length === 0 && images.length === 0)) return
    try {
      this.failoverAttempts = 0
      // A new message supersedes any recovery bar left by the previous one.
      if (this.state.routeFix !== undefined) this.set({ routeFix: undefined })
      // The Session runs what Settings names, every prompt. The Host's answer
      // decides; a refused switch stops the send instead of running a stale model.
      const route = this.pickRouteForPrompt(body)
      if (route.target !== undefined) {
        const applied = await this.switchModel(sessionId, route.target.provider, route.target.model)
        if (!applied) {
          // The refusal is already in the transcript. Keep the text so the bar
          // above the composer can send it on a route the Host accepts.
          this.set({
            routeFix: {
              text: body,
              message: `Message not sent: ${route.target.provider} refused ${route.target.model}.`,
            },
          })
          return
        }
      }
      this.startSubagentPolling(sessionId)
      const content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }> = []
      if (body.length > 0) content.push({ type: 'text', text: body })
      for (const img of images) content.push({ type: 'image', data: img.data, mimeType: img.mimeType })
      await rpc('session/prompt', {
        request: {
          requestId: crypto.randomUUID(),
          sessionId,
          mode: 'queue',
          content,
        },
      })
    } catch (error) {
      const msg = errorText(error)
      if (this.state.poolFreeProviders && isQuotaOrRateLimitError(msg)) {
        const switched = await this.tryFailoverRoute(msg)
        if (switched) return
      }
      // Keep the failure in the transcript as well as the notice bar, so it is
      // still there after the next message and can be copied.
      const message = `Could not send: ${msg}`
      this.set({
        notice: message,
        items: [
          ...this.state.items,
          { kind: 'notice', key: `send-error-${Date.now()}`, text: message, level: 'error', origin: 'client' },
        ],
      })
    }
  }

  async cancel(): Promise<void> {
    const sessionId = this.state.activeId
    if (sessionId === undefined) return
    try {
      await rpc('session/cancel', { request: { sessionId } })
    } catch (error) {
      this.set({ notice: `Could not cancel: ${errorText(error)}` })
    }
  }

  async selectModel(provider: string, model: string): Promise<boolean> {
    const sessionId = this.state.activeId
    if (sessionId === undefined) {
      this.set({ model: { provider, model } })
      return true
    }
    return this.switchModel(sessionId, provider, model)
  }

  // ------------------------------------------------------------ session actions

  /** Rename a Session; the Host resumes it to append the rename event. */
  async rename(title: string, target?: string): Promise<void> {
    const sessionId = target ?? this.state.activeId
    const text = title.trim()
    if (sessionId === undefined || text.length === 0) return
    try {
      await rpc('session/rename', { request: { sessionId, title: text } })
      if (sessionId === this.state.activeId) this.set({ title: text })
      await this.refreshSessions()
    } catch (error) {
      this.set({ notice: `Rename failed: ${errorText(error)}` })
    }
  }

  /** Fork a Session at its latest completed turn and open the copy. */
  async fork(target?: string): Promise<void> {
    const sessionId = target ?? this.state.activeId
    if (sessionId === undefined) return
    try {
      const value = await rpc<{ sessionId: string }>('session/fork', { request: { sessionId } })
      await this.refreshSessions()
      await this.openSession(value.sessionId)
    } catch (error) {
      this.set({ notice: `Fork failed: ${errorText(error)}` })
    }
  }

  async setPinned(pinned: boolean, target?: string): Promise<void> {
    const sessionId = target ?? this.state.activeId
    if (sessionId === undefined) return
    try {
      const value = await rpc<{ pinnedSessionIds: string[] }>(
        pinned ? 'workspace/pinSession' : 'workspace/unpinSession',
        { request: { sessionId } },
      )
      this.set({ pinned: value.pinnedSessionIds })
    } catch (error) {
      this.set({ notice: `Pin failed: ${errorText(error)}` })
    }
  }

  async setArchived(archived: boolean, target?: string): Promise<void> {
    const sessionId = target ?? this.state.activeId
    if (sessionId === undefined) return
    try {
      await rpc(archived ? 'workspace/archiveSession' : 'workspace/unarchiveSession', {
        request: archived ? { sessionId, stopActivity: true } : { sessionId },
      })
      this.set({
        archived: archived
          ? [...this.state.archived, sessionId]
          : this.state.archived.filter((id) => id !== sessionId),
      })
      if (archived && sessionId === this.state.activeId) this.closeSession()
    } catch (error) {
      this.set({ notice: `Archive failed: ${errorText(error)}` })
    }
  }

  /** Read the page before the loaded window and put it in front of the transcript. */
  async loadOlder(): Promise<void> {
    const sessionId = this.state.activeId
    const beforeSeq = this.state.firstSeq
    if (sessionId === undefined || beforeSeq === undefined || beforeSeq <= 1 || this.state.loadingOlder) return
    this.set({ loadingOlder: true })
    try {
      const page = await rpc<SessionPageValue>('session/page', {
        request: { address: { kind: 'session', sessionId }, beforeSeq, maxMessages: 40 },
      })
      const older: Item[] = []
      for (const record of page.records) this.applyEvent(record, older)
      this.set({
        items: [...older, ...this.state.items],
        firstSeq: page.records[0]?.event.seq ?? beforeSeq,
        hasOlder: page.hasMore,
        loadingOlder: false,
      })
    } catch (error) {
      this.set({ loadingOlder: false, notice: `Could not read older history: ${errorText(error)}` })
    }
  }

  // ------------------------------------------------------------------ inspector

  async setTab(tab: InspectorTab): Promise<void> {
    this.set({ tab })
    await this.loadTab(tab)
  }

  /** Read one inspector tab, unless its value is already loaded. */
  async loadTab(tab: InspectorTab, force = false): Promise<void> {
    const sessionId = this.state.activeId
    if (sessionId === undefined || (tab !== 'session' && force === false && this.tabLoaded(tab))) return
    try {
      if (tab === 'session') {
        // The Session tab summarizes live changes and jobs, so both streams run
        // while it is open, not only after their own tab was visited.
        if (this.state.changes === undefined) await this.watchChanges(sessionId)
        if (this.state.jobs === undefined) await this.watchJobs(sessionId)
      }
      if (tab === 'files') {
        const listing = await rpc<WorkspaceListing>('workspaceFiles/list', {
          workspaceFileScopeId: sessionId,
          path: '.',
        })
        this.set({ files: listing, file: undefined })
      }
      if (tab === 'changes') await this.watchChanges(sessionId, force)
      if (tab === 'jobs') await this.watchJobs(sessionId, force)
    } catch (error) {
      this.set({ notice: `${tab} failed: ${errorText(error)}` })
    }
  }

  private tabLoaded(tab: InspectorTab): boolean {
    if (tab === 'files') return this.state.files !== undefined
    if (tab === 'changes') return this.state.changes !== undefined
    if (tab === 'jobs') return this.state.jobs !== undefined
    return true
  }

  /**
   * Follow the workspace watch. The Host sends `ready`, then one `change` per
   * invalidation with an absolute path, so the list shows real file paths.
   */
  private async watchChanges(sessionId: string, force = false): Promise<void> {
    if (!force && this.state.changes !== undefined) return
    this.changesAbort?.abort()
    const control = new AbortController()
    this.changesAbort = control
    this.set({ changes: [] })
    const root = this.state.cwd
    try {
      for await (const frame of openStream<{
        kind?: string
        change?: { absolutePath?: string; absent?: boolean }
      }>('workspaceFiles/changes', { workspaceFileScopeId: sessionId, path: '.' }, control.signal)) {
        if (control.signal.aborted) return
        if (frame?.kind !== 'change' || frame.change === undefined) continue
        const absolute = frame.change.absolutePath ?? ''
        // The Host reports the watched entry itself. For a directory watch that
        // is the folder, so it becomes the row '.', not a child file name.
        const short =
          root !== undefined && root.length > 0 && absolute.startsWith(root)
            ? absolute.slice(root.length).replace(/^[\\/]+/, '')
            : absolute
        const path = short.length === 0 ? '.' : short
        const rows = (this.state.changes ?? []).filter((row) => row.path !== path)
        this.set({ changes: [{ path, absent: frame.change.absent === true }, ...rows].slice(0, 50) })
      }
    } catch (error) {
      if (!control.signal.aborted) this.set({ notice: `Change stream stopped: ${errorText(error)}` })
    }
  }

  /** Follow the job roster of this Session. */
  private async watchJobs(sessionId: string, force = false): Promise<void> {
    if (!force && this.state.jobs !== undefined) return
    this.jobsAbort?.abort()
    const control = new AbortController()
    this.jobsAbort = control
    this.set({ jobs: [] })
    try {
      for await (const frame of openStream<{ type?: string; jobs?: JobRow[] }>(
        'job/list',
        { request: { sessionId } },
        control.signal,
      )) {
        if (control.signal.aborted) return
        if (frame?.type === 'rows') this.set({ jobs: frame.jobs ?? [] })
      }
    } catch (error) {
      if (!control.signal.aborted) this.set({ notice: `Job stream stopped: ${errorText(error)}` })
    }
  }

  async readFolder(path: string): Promise<void> {
    const sessionId = this.state.activeId
    if (sessionId === undefined) return
    try {
      const listing = await rpc<WorkspaceListing>('workspaceFiles/list', {
        workspaceFileScopeId: sessionId,
        path: path.length === 0 ? '.' : path,
      })
      this.set({ files: listing, file: undefined })
    } catch (error) {
      this.set({ notice: `Folder failed: ${errorText(error)}` })
    }
  }

  async openFile(path: string): Promise<void> {
    const sessionId = this.state.activeId
    if (sessionId === undefined) return
    try {
      const value = await rpc<WorkspaceFileText>('workspaceFiles/read', {
        workspaceFileScopeId: sessionId,
        path,
        range: { offset: 1, limit: 400 },
      })
      this.set({ file: { path, text: value.text, lines: value.lines, eof: value.eof } })
    } catch (error) {
      this.set({ notice: `Open failed: ${errorText(error)}` })
    }
  }

  async killJob(jobId: string): Promise<void> {
    const sessionId = this.state.activeId
    if (sessionId === undefined) return
    try {
      await rpc('job/kill', { sessionId, jobId })
    } catch (error) {
      this.set({ notice: `Kill failed: ${errorText(error)}` })
    }
  }

  // ------------------------------------------------------------------ terminal

  /** Open or close the bottom terminal dock. Opening attaches the first running shell. */
  async toggleTerminal(): Promise<void> {
    if (this.state.terminalOpen) {
      this.set({ terminalOpen: false })
      this.detachTerminal()
      return
    }
    if (this.state.activeId === undefined) {
      this.set({ notice: 'Open a session first; terminals belong to a session.' })
      return
    }
    this.set({ terminalOpen: true, terminalWritable: false })
    await this.loadTerminals()
    const running = (this.state.terminals ?? []).find((row) => row.state === 'running')
    if (running === undefined) await this.newTerminal()
    else await this.attachTerminal(running.id)
  }

  /** Read the Session's retained terminals. `terminal/list` needs no live Agent. */
  async loadTerminals(): Promise<void> {
    const sessionId = this.state.activeId
    if (sessionId === undefined) return
    try {
      const rows = await rpc<WebTerminalInfo[]>('terminal/list', { sessionId })
      this.set({ terminals: rows })
    } catch (error) {
      this.set({ notice: `Could not list terminals: ${errorText(error)}` })
    }
  }

  /** Start one user shell in the Session's folder and attach to it. */
  async newTerminal(): Promise<void> {
    const agentId = this.state.activeId
    if (agentId === undefined) return
    this.set({ terminalBusy: true })
    try {
      const shells = await rpc<TerminalShell[]>('terminal/shells', { agentId })
      const shell = shells[0]
      const created = await rpc<WebTerminalInfo>('terminal/create', {
        agentId,
        request: {
          id: crypto.randomUUID(),
          cols: 100,
          rows: 24,
          ...(shell === undefined ? {} : { shellPath: shell.path }),
        },
      })
      this.set({ terminalBusy: false })
      await this.loadTerminals()
      await this.attachTerminal(created.id)
    } catch (error) {
      this.set({ terminalBusy: false, notice: `Could not start a terminal: ${errorText(error)}` })
    }
  }

  /** Follow one terminal: a full screen first, then ordered output. */
  async attachTerminal(id: string): Promise<void> {
    const agentId = this.state.activeId
    if (agentId === undefined) return
    this.detachTerminal()
    const control = new AbortController()
    this.terminalAbort = control
    const uplink: StreamUplink = { send: () => {} }
    this.terminalUplink = uplink
    this.terminalSeq = 0
    this.terminalSnapshot = undefined
    this.set({ terminalId: id, terminalWritable: false })
    void (async () => {
      try {
        for await (const frame of openStream<TerminalFrame>(
          'terminal/attach',
          { agentId, id },
          control.signal,
          uplink,
        )) {
          if (control.signal.aborted) return
          if (frame.type === 'snapshot') {
            this.terminalSnapshot = frame
            this.terminalSink?.(frame)
            this.set({ terminalWritable: frame.writable, terminals: this.mergeTerminal(frame.info) })
            continue
          }
          if (frame.type === 'output') {
            this.terminalSink?.(frame)
            continue
          }
          if (frame.type === 'state') {
            this.set({ terminalWritable: frame.writable, terminals: this.mergeTerminal(frame.info) })
            continue
          }
          if (frame.type === 'ack') {
            this.terminalAcked = Math.max(this.terminalAcked, frame.sequence)
            if (frame.refusal !== undefined) this.terminalAcked = this.terminalSent
            this.flushTerminal()
          }
        }
      } catch (error) {
        if (!control.signal.aborted) this.set({ notice: `Terminal stream stopped: ${errorText(error)}` })
      }
    })()
  }

  private mergeTerminal(info: WebTerminalInfo): WebTerminalInfo[] {
    const rows = this.state.terminals ?? []
    return rows.some((row) => row.id === info.id)
      ? rows.map((row) => (row.id === info.id ? info : row))
      : [...rows, info]
  }

  /**
   * Give the view its xterm instance. A snapshot that arrived before the view
   * mounted is replayed, so the screen is never blank after a re-attach.
   */
  setTerminalSink(sink: ((frame: TerminalFrame) => void) | undefined): void {
    this.terminalSink = sink
    if (sink !== undefined && this.terminalSnapshot !== undefined) sink(this.terminalSnapshot)
  }

  private detachTerminal(): void {
    this.terminalAbort?.abort()
    this.terminalAbort = undefined
    this.terminalUplink = undefined
    this.terminalSeq = 0
    this.terminalPending = []
    this.terminalSent = 0
    this.terminalAcked = 0
    if (this.terminalFlush !== undefined) window.clearTimeout(this.terminalFlush)
    if (this.terminalWait !== undefined) window.clearTimeout(this.terminalWait)
    this.terminalFlush = undefined
    this.terminalWait = undefined
  }

  /**
   * Send typing to the attached terminal. Keys are batched for a few
   * milliseconds, then sent one write at a time: the Host bounds how much
   * unacknowledged input it holds, so a burst must wait for its ack.
   */
  sendTerminal(data: string): void {
    if (this.terminalUplink === undefined || !this.state.terminalWritable || data.length === 0) return
    this.terminalPending.push(data)
    if (this.terminalFlush !== undefined) return
    this.terminalFlush = window.setTimeout(() => {
      this.terminalFlush = undefined
      this.flushTerminal()
    }, 8)
  }

  private flushTerminal(): void {
    const uplink = this.terminalUplink
    if (uplink === undefined) return
    if (this.terminalSent > this.terminalAcked) {
      // Wait for the ack, but never longer than this: a lost ack must not
      // freeze the keyboard.
      if (this.terminalWait === undefined) {
        this.terminalWait = window.setTimeout(() => {
          this.terminalWait = undefined
          this.terminalAcked = this.terminalSent
          this.flushTerminal()
        }, 400)
      }
      return
    }
    const data = this.terminalPending.splice(0, 64).join('')
    if (data.length === 0) return
    this.terminalSeq += 1
    this.terminalSent = this.terminalSeq
    uplink.send({ type: 'write', sequence: this.terminalSeq, data, typed: true })
  }

  /** Tell the shell the new size after the dock is resized. */
  resizeTerminal(cols: number, rows: number): void {
    const uplink = this.terminalUplink
    if (uplink === undefined || cols < 2 || rows < 2) return
    this.terminalSeq += 1
    uplink.send({ type: 'resize', sequence: this.terminalSeq, cols, rows })
  }

  /** Close one terminal and attach the next running one. */
  async closeTerminal(id: string): Promise<void> {
    const agentId = this.state.activeId
    if (agentId === undefined) return
    try {
      await rpc('terminal/close', { agentId, id })
      if (this.state.terminalId === id) {
        this.detachTerminal()
        this.set({ terminalId: undefined })
      }
      await this.loadTerminals()
      const next = (this.state.terminals ?? []).find((row) => row.state === 'running')
      if (next !== undefined) await this.attachTerminal(next.id)
    } catch (error) {
      this.set({ notice: `Could not close the terminal: ${errorText(error)}` })
    }
  }

  // ---------------------------------------------------------------- file view

  toggleEditor(): void {
    const open = !this.state.editorOpen
    this.set({ editorOpen: open })
    if (open && this.state.editorRoot === undefined) void this.loadEditorRoot()
  }

  /** Read the project root for the file view's tree. */
  async loadEditorRoot(): Promise<void> {
    const sessionId = this.state.activeId
    if (sessionId === undefined) return
    try {
      const listing = await rpc<WorkspaceListing>('workspaceFiles/list', {
        workspaceFileScopeId: sessionId,
        path: '.',
      })
      this.set({ editorRoot: listing.entries })
    } catch (error) {
      this.set({ notice: `Could not read the project folder: ${errorText(error)}` })
    }
  }

  /** Read one file into the file view, or show its tab if it is already open. */
  async openInEditor(path: string): Promise<void> {
    const sessionId = this.state.activeId
    if (sessionId === undefined) return
    if (this.state.editorTabs.some((tab) => tab.path === path)) {
      this.set({ editorOpen: true, editorActive: path })
      return
    }
    try {
      const value = await rpc<WorkspaceFileText>('workspaceFiles/read', {
        workspaceFileScopeId: sessionId,
        path,
        range: { offset: 1, limit: 5000 },
      })
      const tab: EditorTab = { path, text: value.text, language: languageFor(path) }
      this.set({ editorOpen: true, editorTabs: [...this.state.editorTabs, tab], editorActive: path })
    } catch (error) {
      this.set({ notice: `Could not open ${path}: ${errorText(error)}` })
    }
  }

  /**
   * Save one open file. The Harness has no file write call, so the workbench dev
   * server writes it, and it refuses any path outside the project folder.
   */
  async saveEditorFile(path: string, text: string): Promise<boolean> {
    const project = this.state.cwd
    if (project === undefined) return false
    this.set({ busy: 'save', notice: undefined })
    try {
      const response = await fetch('/local/file', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path, project, text }),
      })
      const body = (await response.json()) as { ok?: boolean; error?: string; bytes?: number }
      if (body.ok !== true) throw new Error(body.error ?? `helper answered ${response.status}`)
      this.set({
        busy: undefined,
        notice: `Saved ${path} (${body.bytes ?? 0} bytes).`,
        editorTabs: this.state.editorTabs.map((tab) => (tab.path === path ? { ...tab, text } : tab)),
      })
      return true
    } catch (error) {
      this.set({ busy: undefined, notice: `Not saved: ${errorText(error)}` })
      return false
    }
  }

  closeEditorTab(path: string): void {
    const tabs = this.state.editorTabs.filter((tab) => tab.path !== path)
    const active = this.state.editorActive === path ? tabs[tabs.length - 1]?.path : this.state.editorActive
    this.set({ editorTabs: tabs, editorActive: active })
  }

  // ------------------------------------------------------------------- commands

  /** Read the slash commands of the open Session's agent. */
  async loadCommands(): Promise<void> {
    const sessionId = this.state.activeId
    if (sessionId === undefined) return
    try {
      const rows = await rpc<CommandRow[]>('commands/list', { agentId: sessionId })
      this.set({ commands: rows })
    } catch (error) {
      this.set({ notice: `Commands failed: ${errorText(error)}` })
    }
  }

  /** Run one slash command. The Host parses the line itself. */
  async runCommand(line: string): Promise<void> {
    const sessionId = this.state.activeId
    const text = line.trim()
    if (sessionId === undefined || text.length === 0) return
    try {
      // The Host needs the agent identity as well as the line it parses.
      await rpc('commands/execute', { agentId: sessionId, line: text, submittedAttachments: [] })
      await this.refreshSessions()
    } catch (error) {
      this.set({ notice: `Command failed: ${errorText(error)}` })
    }
  }

  /** Rebuild one MCP server from its saved entry. */
  async restartMcp(name: string): Promise<void> {
    try {
      await rpc('mcpManager/restart', { name })
      await this.reloadPanel('mcp')
    } catch (error) {
      this.set({ notice: `MCP restart failed: ${errorText(error)}` })
    }
  }

  /**
   * Add or replace one configured MCP server. The manager keeps its entries in
   * the `mcp-manager` settings namespace, so the one real write is a settings
   * mutation at `servers.<name>`.
   */
  async saveMcpServer(name: string, entry: Record<string, unknown>): Promise<boolean> {
    const key = name.trim()
    if (key.length === 0) return false
    this.set({ busy: 'mcp', notice: undefined })
    try {
      await this.mutateSettings('mcp-manager', [{ op: 'set', path: ['servers', key], value: entry }])
      this.set({ busy: undefined, notice: `MCP server ${key} saved.` })
      await this.reloadMcp()
      return true
    } catch (error) {
      this.set({ busy: undefined, notice: `MCP server not saved: ${errorText(error)}` })
      return false
    }
  }

  /** Delete one configured MCP server entry; its plugin-registered peers stay. */
  async removeMcpServer(name: string): Promise<void> {
    this.set({ busy: 'mcp', notice: undefined })
    try {
      await this.mutateSettings('mcp-manager', [{ op: 'unset', path: ['servers', name] }])
      this.set({ busy: undefined, notice: `MCP server ${name} removed.` })
      await this.reloadMcp()
    } catch (error) {
      this.set({ busy: undefined, notice: `MCP server not removed: ${errorText(error)}` })
    }
  }

  private async reloadMcp(): Promise<void> {
    this.set({ mcpServers: undefined, settings: undefined })
    if (this.state.view === 'mcp') await this.reloadPanel('mcp')
  }

  /**
   * Read the roots the local skill-copy helper reports. The Harness reads skills
   * from disk and has no skill write API, so the workbench dev server does the
   * copy and names its root; nothing here pretends the Host did it.
   */
  async loadSkillRoots(): Promise<void> {
    try {
      const response = await fetch('/local/skills', { headers: { accept: 'application/json' } })
      if (!response.ok) throw new Error(`helper answered ${response.status}`)
      const value = (await response.json()) as SkillRoots
      this.set({ skillRoots: value })
    } catch {
      this.set({ skillRoots: undefined })
    }
  }

  /** Copy one skill folder or .md file into the global root or the open project. */
  async importSkill(source: string, target: 'global' | 'project', replace = false): Promise<void> {
    const text = source.trim()
    if (text.length === 0) return
    const project = this.state.cwd ?? ''
    if (target === 'project' && project.length === 0) {
      this.set({ notice: 'Open a session first: a project skill goes into that project folder.' })
      return
    }
    this.set({ busy: 'skill', notice: undefined })
    try {
      const response = await fetch('/local/skills', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ source: text, target, project, replace }),
      })
      const body = (await response.json()) as SkillImportValue
      if (body.ok !== true) throw new Error(body.error ?? `helper answered ${response.status}`)
      this.set({ busy: undefined, notice: `Skill copied to ${body.path ?? body.root ?? target}.` })
      await this.reloadPanel('skills')
    } catch (error) {
      this.set({ busy: undefined, notice: `Skill not copied: ${errorText(error)}` })
    }
  }

  /** Enable or disable one plugin bundle layer in the profile. */
  async setBundleEnabled(name: string, enabled: boolean): Promise<void> {
    try {
      await rpc('pluginManager/setBundleEnabled', { name, enabled })
      await this.reloadPanel('plugins')
    } catch (error) {
      this.set({ notice: `Bundle change failed: ${errorText(error)}` })
    }
  }

  /**
   * Declare one hand-typed provider route. The Host keys profiles by route, so
   * a profile carries `api`, `baseURL` and `models` and never its own id: an
   * id inside the value is refused as a removed field. A route the installed
   * catalog does not describe must also list its models and name a protocol,
   * which is why both are required here instead of defaulted.
   */
  async saveCustomProvider(input: {
    id: string
    displayName: string
    baseUrl: string
    protocol: string
    apiKey: string
    models: string[]
  }): Promise<void> {
    const id = input.id.trim().toLowerCase()
    const key = input.apiKey.trim()
    if (id.length === 0) return
    const models = [...new Set(input.models.map((model) => model.trim()).filter((model) => model.length > 0))]
    const baseURL = input.baseUrl.trim()
    const protocol = PI_AI_PROTOCOLS.find((entry) => entry.id === input.protocol)
    const refuse = (notice: string): void => this.set({ busy: undefined, notice })
    if (this.hasCatalogRoute(id)) {
      refuse(`The Host already serves “${id}”. Pick a different id for a custom endpoint.`)
      return
    }
    if (models.length === 0) {
      refuse(`Add at least one model id: the Host resolves a new route from the models it lists.`)
      return
    }
    if (protocol === undefined) {
      const known = PI_AI_PROTOCOLS.map((entry) => entry.id).join(', ')
      refuse(`“${input.protocol}” is not a protocol the Host speaks. Use ${known}.`)
      return
    }
    try {
      const url = new URL(baseURL)
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('not http')
    } catch {
      refuse(`“${baseURL}” is not an http(s) URL the Host can call.`)
      return
    }
    this.set({ busy: 'provider', notice: undefined })
    // A profile added here reads the reference named below, so the Providers tab
    // and this form agree on where the key lives.
    const ref = providerKeyRef(id)
    const profile = {
      displayName: input.displayName.trim() || id,
      api: protocol.id,
      baseURL,
      apiKeyEnv: ref,
      models: models.map((model) => ({ id: model })),
    }
    const existed = (await this.declaredPiAiRoutes())?.has(id) === true
    try {
      if (key.length > 0) await rpc('credentials/set', { ref, value: key })
      try {
        await this.mutateSettings('llm-pi-ai', [{ op: 'set', path: ['providers', id], value: profile }])
      } catch (error) {
        this.set({
          busy: undefined,
          notice: `Provider ${id} was not saved: ${errorText(error)}${
            key.length > 0 ? ' Its key is stored but nothing routes to it.' : ''
          }`,
        })
        await this.loadProviderDirectory()
        return
      }
      await this.loadProviderDirectory()
      await this.loadCatalog()
      if (this.state.view === 'settings') await this.reloadPanel('settings')
      // The write is only useful if the Host now routes the route it accepted.
      this.set({
        busy: undefined,
        notice: this.hasCatalogRoute(id)
          ? `Custom provider ${id} ${existed ? 'replaced its previous route' : 'is ready'}.`
          : `Custom provider ${id} was written, but the Host does not route it yet. Check Settings → Models for the failing field.`,
      })
    } catch (error) {
      this.set({ busy: undefined, notice: `Custom provider failed: ${errorText(error)}` })
    }
  }

  dismissNotice(): void {
    this.set({ notice: undefined })
  }

  dismissRouteFix(): void {
    this.set({ routeFix: undefined })
  }

  /** Forget the local view; the Host keeps running. */
  closeSession(): void {
    this.stopStreams()
    this.set({ activeId: undefined, title: undefined, items: [], live: null, running: false, approvals: [], autoAllow: [], routeFix: undefined })
  }

  private stopStreams(): void {
    this.followAbort?.abort()
    this.stateAbort?.abort()
    this.changesAbort?.abort()
    this.jobsAbort?.abort()
    this.followAbort = undefined
    this.stateAbort = undefined
    this.changesAbort = undefined
    this.jobsAbort = undefined
  }

  // ---------------------------------------------------------------- transcript

  private applyFollowFrame(frame: FollowFrame): void {
    if (frame.type === 'snapshot') {
      const items: Item[] = []
      for (const record of frame.records) this.applyEvent(record, items, true)
      // A client-written line can land while this opening snapshot is in
      // flight. It happened after the history, so keep it at the end.
      const localNotes = this.state.items.filter((item) => item.kind === 'notice' && item.origin === 'client')
      const active = frame.assistantStream?.activeAttempt
      const live = active === undefined ? null : active.stream.map(liveChunkText).join('')
      this.set({
        items: localNotes.length > 0 ? [...items, ...localNotes] : items,
        cwd: frame.header.cwd ?? this.state.cwd,
        live: live !== null && live.length > 0 ? live : null,
        firstSeq: frame.records[0]?.event.seq,
        hasOlder: frame.hasMore,
      })
      return
    }
    if (frame.type === 'event') {
      const items = [...this.state.items]
      this.applyEvent(frame, items, true)
      const patch: Partial<WorkbenchState> = { items }
      if (this.awaitingSeq !== undefined && frame.event.seq >= this.awaitingSeq) {
        patch.live = null
        this.awaitingSeq = undefined
      }
      this.set(patch)
      return
    }
    this.applyAssistantFrame(frame.frame)
  }

  private applyAssistantFrame(frame: AssistantFrame): void {
    if (frame.type === 'start') {
      this.awaitingSeq = undefined
      this.set({ live: '' })
      return
    }
    if (frame.type === 'chunk') {
      this.set({ live: (this.state.live ?? '') + liveChunkText(frame.chunk) })
      return
    }
    if (frame.outcome.kind === 'abandoned') {
      this.set({ live: null })
      return
    }
    this.awaitingSeq = frame.outcome.seq
  }

  private applyEvent(entry: SessionEventEntry, items: Item[], syncMode = false): void {
    const event: SessionEvent = entry.event
    const data = asRecord(event.data)

    switch (event.type) {
      case 'plan/mode': {
        // The Host logs every mode change; the chip follows it when this is the
        // open session's live stream, so the UI never disagrees with the policy.
        if (syncMode) this.set({ agentMode: data?.active === true ? 'plan' : 'build' })
        return
      }
      case 'user/message': {
        // Only a real prompt becomes a bubble. The Host injects runtime context,
        // time stamps, skill catalogs and instruction files as user/message too;
        // their `source.kind` names them, so everything else stays in the log.
        const source = asRecord(data?.source)
        const kind = typeof source?.kind === 'string' ? source.kind : ''
        if (kind !== 'user' && kind !== 'user-rpc') return
        const text = contentText(data?.content)
        if (text.length > 0) items.push({ kind: 'user', key: `e${event.seq}`, text })
        return
      }
      case 'assistant/message': {
        const message = asRecord(data?.message)
        const blocks = Array.isArray(message?.content) ? message.content : []
        const text = contentText(blocks)
        const calls: ToolCall[] = []
        for (const block of blocks) {
          const call = asRecord(block)
          if (call?.type !== 'tool-call') continue
          const callId = String(call.id ?? '')
          const toolName = String(call.name ?? 'tool')
          const rawArgs = typeof call.arguments === 'string' ? call.arguments : ''
          calls.push({
            callId,
            name: toolName,
            args: rawArgs,
            status: 'running',
          })
          if (syncMode && callId.length > 0 && !this.state.questions.some((q) => q.id === callId)) {
            if (toolName === 'exit_plan_mode') {
              this.set({
                questions: [
                  ...this.state.questions,
                  {
                    id: callId,
                    itemId: 'plan-review',
                    prompt: 'Approve this plan and leave plan mode?',
                    options: ['Approve', 'Keep planning'],
                  },
                ],
              })
            } else if (toolName === 'ask_user_question') {
              try {
                const parsed = JSON.parse(rawArgs) as { questions?: Array<{ id?: string; question?: string; options?: Array<{ label?: string }> }> }
                const first = parsed.questions?.[0]
                if (first?.question) {
                  this.set({
                    questions: [
                      ...this.state.questions,
                      {
                        id: callId,
                        itemId: first.id ?? callId,
                        prompt: first.question,
                        options: first.options?.map((o) => o.label ?? '').filter(Boolean),
                      },
                    ],
                  })
                }
              } catch {
                // Ignore malformed partial arguments.
              }
            }
          }
        }
        // The Host stamps every assistant message with the route that produced
        // it, so a turn keeps its attribution after a failover or a model change.
        const source = asRecord(message?.source)
        const provider = typeof source?.provider === 'string' ? source.provider : undefined
        const modelId = typeof source?.model === 'string' ? source.model : undefined
        if (text.length > 0 || calls.length > 0) {
          items.push({
            kind: 'assistant',
            key: `e${event.seq}`,
            text,
            calls,
            ...(provider === undefined || modelId === undefined
              ? {}
              : { model: { provider, model: modelId } }),
          })
        }
        return
      }
      case 'tool/result': {
        const message = asRecord(data?.message)
        const source = asRecord(message?.source)
        const callId = String(source?.callId ?? '')
        const failed = message?.isError === true || data?.error !== undefined
        const result = clip(contentText(message?.content), 500)
        if (syncMode && this.state.questions.some((q) => q.id === callId && q.answered === undefined)) {
          this.set({
            questions: this.state.questions.map((q) =>
              q.id === callId ? { ...q, answered: failed ? 'Dismissed' : 'Answered' } : q,
            ),
          })
        }
        for (let index = items.length - 1; index >= 0; index -= 1) {
          const item = items[index]
          if (item.kind !== 'assistant') continue
          const call = item.calls.find((row) => row.callId === callId && row.status === 'running')
          if (call === undefined) continue
          call.status = failed ? 'error' : 'ok'
          call.result = result
          return
        }
        return
      }
      case 'session/title': {
        const title = data?.title
        if (typeof title === 'string') {
          this.set({ title })
          if (syncMode) void this.refreshSessions()
        }
        return
      }
      case 'compaction/summary': {
        // Compaction silently replaces earlier turns with a summary. Saying so
        // is the difference between "the agent forgot" and a visible decision.
        const tokens = typeof data?.shadowedTokenCount === 'number' ? data.shadowedTokenCount : undefined
        const turns = Array.isArray(data?.shadowedSeqs) ? data.shadowedSeqs.length : undefined
        const parts = [
          tokens === undefined ? '' : `${tokens.toLocaleString()} tokens`,
          turns === undefined ? '' : `${turns} earlier ${turns === 1 ? 'event' : 'events'}`,
        ].filter((part) => part.length > 0)
        items.push({
          kind: 'notice',
          key: `e${event.seq}`,
          text: `Context compacted: ${parts.join(' across ') || 'earlier turns'} folded into a summary. The log still holds the full history.`,
          level: 'info',
        })
        return
      }
      case 'compaction/end': {
        const error = typeof data?.error === 'string' ? data.error : undefined
        if (error === undefined) return
        items.push({
          kind: 'notice',
          key: `e${event.seq}`,
          text: `Context compaction failed: ${error}`,
          level: 'error',
        })
        return
      }
      default:
        return
    }
  }
}

function visible(rows: readonly SessionSummary[]): SessionSummary[] {
  return rows.filter((row) => row.origin !== 'subagent')
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

function contentText(content: unknown): string {
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    const record = asRecord(block)
    if (record?.type === 'text' && typeof record.text === 'string') parts.push(record.text)
    if (record?.type === 'image') parts.push('[image]')
  }
  return parts.join('\n').trim()
}

/** Read the visible text out of one live assistant chunk, if it carries any. */
function liveChunkText(chunk: unknown): string {
  const record = asRecord(chunk)
  if (record === undefined) return ''
  if (record.type === 'text-chunks' && Array.isArray(record.texts)) {
    return record.texts.filter((part): part is string => typeof part === 'string').join('')
  }
  if (typeof record.text === 'string') return record.text
  if (typeof record.delta === 'string') return record.delta
  if (record.chunk !== undefined) return liveChunkText(record.chunk)
  return ''
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/**
 * The credential reference a provider page writes. The shipped Models page
 * derives `<ROUTE>_API_KEY` the same way and nothing else may own it.
 */
export function providerKeyRef(route: string): string {
  return `${route.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`
}

/**
 * Wire protocols a configured route may name, mirroring `supportedProtocols()`
 * in `llm-pi-ai`. A hand-declared route has no installed catalog to answer for
 * it, so it must name one of these; anything else is refused by the Host.
 */
export const PI_AI_PROTOCOLS = [
  { id: 'openai-completions', name: 'OpenAI Chat Completions' },
  { id: 'openai-responses', name: 'OpenAI Responses' },
  { id: 'anthropic-messages', name: 'Anthropic Messages' },
] as const

/** The reference a route reads: its declared `apiKeyEnv`, else the convention. */
export function providerRefOf(route: string, refs: Record<string, string> | undefined): string {
  return refs?.[route.toLowerCase()] ?? providerKeyRef(route)
}

export function providerRef(route: string, state: Pick<WorkbenchState, 'providerRefs'>): string {
  return providerRefOf(route, state.providerRefs)
}

export function isProviderConnected(
  providerId: string,
  state: Pick<WorkbenchState, 'providers' | 'credentials' | 'providerRefs'>,
): boolean {
  const route = resolveRoute(providerId, state)
  if (state.credentials?.[providerRef(route, state)]?.configured === true) return true
  const directCred = state.credentials?.[providerKeyRef(providerId.toLowerCase())]
  return directCred?.configured === true
}

/** The Harness route for a catalog provider id: an exact route wins over a prefix. */
export function resolveRoute(providerId: string, state: Pick<WorkbenchState, 'providers'>): string {
  const norm = providerId.toLowerCase()
  const all = state.providers ?? []
  const exact = all.find((p) => p.provider.toLowerCase() === norm)
  if (exact !== undefined) return exact.provider
  const prefixed = all.find((p) => p.provider.toLowerCase().startsWith(`${norm}-`))
  return prefixed?.provider ?? norm
}

function stripModelDecorators(id: string): string {
  return id.replace(/:free$/i, '').toLowerCase()
}

export function resolveModelForProvider(
  providerId: string,
  publicModelId: string,
  state: Pick<WorkbenchState, 'providers' | 'catalog'>,
): { provider: string; model: string } {
  const provider = resolveRoute(providerId, state)
  const shortId = publicModelId.includes('/') ? publicModelId.slice(publicModelId.indexOf('/') + 1) : publicModelId
  // A `:free` id must not resolve to the paid model of the same name: that is
  // the free label pointing at a route that bills credits.
  const wantsFree = /:free$/i.test(publicModelId)
  const group = (state.catalog?.groups ?? []).find((g) => g.id.toLowerCase() === provider.toLowerCase())
  if (group !== undefined) {
    const exact = group.models.find(
      (m) =>
        m.id === publicModelId ||
        m.id === shortId ||
        (!wantsFree && stripModelDecorators(m.id) === stripModelDecorators(publicModelId)),
    )
    if (exact !== undefined) return { provider: group.id, model: exact.id }
  }
  const prefix = `${providerId.toLowerCase()}/`
  const resolvedModel =
    provider.toLowerCase() !== 'openrouter' && publicModelId.toLowerCase().startsWith(prefix)
      ? publicModelId.slice(prefix.length)
      : publicModelId
  return { provider, model: resolvedModel }
}

/** One model a provider can run, as the routing dropdowns offer it. */
export interface RoutingModelOption {
  id: string
  name: string
}

/** One provider in the routing dropdowns, with the models it can run. */
export interface RoutingProviderGroup {
  id: string
  name: string
  models: RoutingModelOption[]
}

/**
 * The providers the Manager/Staff dropdowns offer: every connected provider,
 * with the models it runs. The Models page and the Providers tab read the public
 * directory and `llm/listConfigurableProviders`, while `session/modelCatalog`
 * only carries providers the Host registered as routes. Merging all three keeps
 * a connected provider from going missing, and leaves unconnected ones out.
 */
export function routingProviderGroups(
  state: Pick<WorkbenchState, 'providers' | 'credentials' | 'providerRefs' | 'catalog' | 'publicModels'>,
): RoutingProviderGroup[] {
  interface Draft {
    id: string
    name: string
    routable: boolean
    models: Map<string, string>
  }
  const groups = new Map<string, Draft>()
  const ensure = (route: string, name: string): Draft => {
    const key = route.toLowerCase()
    let group = groups.get(key)
    if (group === undefined) {
      group = { id: route, name, routable: false, models: new Map() }
      groups.set(key, group)
    }
    return group
  }

  // The Host catalog is authoritative for the routes it answers: its model ids
  // are the ones `session/selectModel` accepts.
  for (const group of state.catalog?.groups ?? []) {
    const draft = ensure(group.id, group.name)
    draft.routable = true
    for (const model of group.models) {
      if (!draft.models.has(model.id)) draft.models.set(model.id, model.name)
    }
  }

  // The public directory carries providers the Host lists but gives no catalog
  // group for. Their ids still resolve to a `provider|model` pair through the
  // same helper the Models page uses to assign a route.
  for (const model of state.publicModels ?? []) {
    for (const provider of model.providers) {
      const route = resolveRoute(provider.id, state)
      const draft = ensure(route, provider.name)
      if (draft.routable) continue
      const resolved = resolveModelForProvider(provider.id, provider.modelId ?? model.id, state)
      if (!draft.models.has(resolved.model)) draft.models.set(resolved.model, model.name)
    }
  }

  // The configurable directory has the display names and the key state that
  // neither list can answer on its own.
  const directory = new Set<string>()
  for (const row of state.providers ?? []) {
    directory.add(row.provider.toLowerCase())
    const draft = ensure(row.provider, row.displayName)
    if (row.displayName.length > 0) draft.name = row.displayName
  }

  return [...groups.values()]
    .filter(
      // A stored key is the connection test for a directory provider. A route
      // the directory does not list (the account adapter, for one) keeps no
      // key this page can read, so the Host routing it is the only signal.
      (group) =>
        group.models.size > 0 &&
        (isProviderConnected(group.id, state) ||
          (group.routable && !directory.has(group.id.toLowerCase()))),
    )
    .map((group) => ({
      id: group.id,
      name: group.name,
      models: [...group.models].map(([id, name]) => ({ id, name })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** The phrase a model change prints, e.g. "Gemini 2.5 Pro (Google)". */
function modelLabel(provider: string, model: string, state: WorkbenchState): string {
  const key = provider.toLowerCase()
  const group = (state.catalog?.groups ?? []).find((entry) => entry.id.toLowerCase() === key)
  const name = group?.models.find((entry) => entry.id === model)?.name ?? model
  const directoryName = (state.providers ?? []).find((row) => row.provider.toLowerCase() === key)?.displayName
  const settingsName = state.settings?.providers.find((row) => row.id.toLowerCase() === key)?.name
  return `${name} (${directoryName ?? settingsName ?? provider})`
}

export { modelLabel }

/**
 * The arguments of one tool call, looked up by its call id. The Host's approval
 * request names the call but carries no arguments, so the transcript is the only
 * place they exist; joining on `callId` is what puts them next to the question.
 */
export function toolArgsForCall(items: Item[], callId: string | undefined): string | undefined {
  if (callId === undefined || callId.length === 0) return undefined
  for (const item of items) {
    if (item.kind !== 'assistant') continue
    for (const call of item.calls) {
      if (call.callId === callId) return call.args
    }
  }
  return undefined
}

/**
 * The route a selected model should run on. When a connected provider offers
 * the same model at no charge, that route wins over the one the user picked, so
 * a run never bills a paid provider for a model that is free elsewhere.
 */
export function preferFreeRoute(
  target: { provider: string; model: string },
  state: Pick<WorkbenchState, 'publicModels' | 'providers' | 'credentials' | 'providerRefs' | 'catalog'>,
): { provider: string; model: string } {
  const norm = stripModelDecorators(target.model)
  const bare = norm.includes('/') ? norm.slice(norm.indexOf('/') + 1) : norm
  const sameModel = (id: string): boolean => {
    const n = stripModelDecorators(id)
    const b = n.includes('/') ? n.slice(n.indexOf('/') + 1) : n
    return n === norm || b === bare
  }
  const onTarget = (provider: string): boolean =>
    provider.toLowerCase() === target.provider.toLowerCase()

  for (const pm of state.publicModels ?? []) {
    if (!sameModel(pm.id)) continue
    // The chosen route is already a free one: leave it alone.
    for (const prov of pm.providers) {
      if (!prov.isFree || !isProviderConnected(prov.id, state)) continue
      const resolved = resolveModelForProvider(prov.id, prov.modelId ?? pm.id, state)
      if (onTarget(resolved.provider)) return target
    }
    for (const prov of pm.providers) {
      if (!prov.isFree || !isProviderConnected(prov.id, state)) continue
      const resolved = resolveModelForProvider(prov.id, prov.modelId ?? pm.id, state)
      if (onTarget(resolved.provider)) continue
      return resolved
    }
  }
  return target
}

export function findFreePoolForTarget(
  provider: string,
  model: string,
  state: Pick<WorkbenchState, 'publicModels' | 'providers' | 'credentials' | 'catalog'>,
): Array<{ provider: string; model: string; label: string }> {
  const normModel = stripModelDecorators(model)
  const bareNorm = normModel.includes('/') ? normModel.slice(normModel.indexOf('/') + 1) : normModel
  const seen = new Set<string>()
  const pool: Array<{ provider: string; model: string; label: string }> = []

  const pushRoute = (prov: string, mod: string, label: string): void => {
    const key = `${prov.toLowerCase()}|${mod}`
    if (seen.has(key)) return
    seen.add(key)
    pool.push({ provider: prov, model: mod, label })
  }

  for (const pm of state.publicModels ?? []) {
    const pmNorm = stripModelDecorators(pm.id)
    const pmBare = pmNorm.includes('/') ? pmNorm.slice(pmNorm.indexOf('/') + 1) : pmNorm
    if (pmNorm !== normModel && pmBare !== bareNorm) continue
    for (const prov of pm.providers) {
      if (!prov.isFree || !isProviderConnected(prov.id, state)) continue
      const resolved = resolveModelForProvider(prov.id, prov.modelId ?? pm.id, state)
      pushRoute(resolved.provider, resolved.model, prov.name)
    }
  }

  // Also include any connected catalog group offering the same model (e.g., custom relays).
  for (const group of state.catalog?.groups ?? []) {
    if (!isProviderConnected(group.id, state)) continue
    const match = group.models.find((m) => {
      const mNorm = stripModelDecorators(m.id)
      const mBare = mNorm.includes('/') ? mNorm.slice(mNorm.indexOf('/') + 1) : mNorm
      return mNorm === normModel || mBare === bareNorm
    })
    if (match !== undefined) {
      pushRoute(group.id, match.id, group.name)
    }
  }

  // Put the requested provider first if present in the pool.
  pool.sort((a, b) => {
    const aCur = a.provider.toLowerCase() === provider.toLowerCase() ? 0 : 1
    const bCur = b.provider.toLowerCase() === provider.toLowerCase() ? 0 : 1
    return aCur - bCur
  })
  return pool
}

/**
 * A provider failure, read out of whatever the Host sent. Providers answer with
 * JSON, and the Host often wraps that JSON in another JSON string, so the fields
 * live two levels down. Nothing here throws: an unreadable error just yields an
 * empty record and the caller falls back to the original text.
 */
interface ProviderError {
  code?: number
  status?: string
  message?: string
  quotaMetric?: string
  quotaValue?: string
  retryAfterMs?: number
}

/** Decode the first JSON object in a string, tolerating prose around it. */
function decodeJsonObject(text: string): Record<string, unknown> | undefined {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return undefined
  try {
    return asRecord(JSON.parse(text.slice(start, end + 1)))
  } catch {
    return undefined
  }
}

/** Read `code`, `status`, quota and retry fields out of a provider error body. */
function parseProviderError(raw: string): ProviderError {
  const out: ProviderError = {}

  const readDetails = (details: unknown[]): void => {
    for (const entry of details) {
      const detail = asRecord(entry)
      if (detail === undefined) continue
      if (typeof detail.quotaMetric === 'string') out.quotaMetric ??= detail.quotaMetric
      if (typeof detail.quotaValue === 'string') out.quotaValue ??= detail.quotaValue
      if (typeof detail.retryDelay === 'string') {
        const seconds = Number(detail.retryDelay.replace(/s$/i, ''))
        if (Number.isFinite(seconds) && seconds > 0) out.retryAfterMs ??= seconds * 1000
      }
      if (Array.isArray(detail.violations)) readDetails(detail.violations)
    }
  }

  const visit = (text: string, depth: number): void => {
    if (depth > 3) return
    const body = decodeJsonObject(text)
    if (body === undefined) return
    const inner = asRecord(body.error)
    const error = inner ?? body
    if (typeof error.code === 'number') out.code ??= error.code
    if (typeof error.status === 'string') out.status ??= error.status
    if (Array.isArray(error.details)) readDetails(error.details)
    if (typeof error.message === 'string') {
      // A nested JSON message means the real fields are one level further down.
      if (decodeJsonObject(error.message) !== undefined) visit(error.message, depth + 1)
      else out.message ??= error.message
    }
  }
  visit(raw, 0)
  return out
}

/** One line, no markup: collapse whitespace and drop the documentation links. */
function tidyErrorText(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:)])/g, '$1')
    .trim()
}

/** `23.4s` → `23s`; `90_000` → `1m 30s`. Used in notices and retry hints. */
function formatDelay(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`
}

/** The quota metric's own name, without its `generativelanguage.googleapis.com/` prefix. */
function quotaName(metric: string): string {
  const parts = metric.split('/')
  return parts[parts.length - 1] ?? metric
}

/**
 * A provider failure as one readable line, e.g.
 * `429 RESOURCE_EXHAUSTED · input tokens per minute limit exceeded on Free Tier ·
 * generate_content_free_tier_input_token_count (limit 16000) · retry in 23s`.
 * Returns undefined when the text holds no structured error at all.
 */
function summarizeProviderError(raw: string, brief: boolean): string | undefined {
  const info = parseProviderError(raw)
  if (info.code === undefined && info.status === undefined && info.message === undefined) {
    return undefined
  }
  const parts: string[] = []
  const head = [info.code, info.status].filter((part) => part !== undefined).join(' ')
  if (head.length > 0) parts.push(head)
  if (info.message !== undefined) {
    // The first sentence carries the cause; the rest is documentation.
    const sentence = tidyErrorText(info.message).split(/(?<=\.)\s+/)[0] ?? ''
    if (sentence.length > 0) parts.push(brief ? sentence.slice(0, 80) : sentence)
  }
  if (info.quotaMetric !== undefined) {
    parts.push(
      `${quotaName(info.quotaMetric)}${info.quotaValue === undefined ? '' : ` (limit ${info.quotaValue})`}`,
    )
  }
  const retry = info.retryAfterMs ?? retryDelayFromText(raw)
  if (retry !== undefined) parts.push(`retry in ${formatDelay(retry)}`)
  return parts.join(' · ')
}

/** `Please retry in 23.27s` → 23270, wherever in the message it appears. */
function retryDelayFromText(message: string): number | undefined {
  const match = message.match(/retry\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(ms|s|m|h)\b/i)
  if (match === null) return undefined
  const value = Number(match[1])
  if (!Number.isFinite(value) || value <= 0) return undefined
  const unit = (match[2] ?? 's').toLowerCase()
  if (unit === 'ms') return value
  if (unit === 's') return value * 1000
  if (unit === 'm') return value * 60_000
  return value * 3_600_000
}

/** Turn a provider failure into one readable line plus the action the user can take. */
export function humanizeError(message: string): string {
  if (/openrouter_credits|requires more credits/i.test(message)) {
    return 'OpenRouter has no credits left for this model. Add credits at openrouter.ai/settings/credits, or pick a free model in Settings → Routing.'
  }
  if (/MISSING_CREDENTIAL/i.test(message)) {
    return 'The provider key is missing. Add it in Settings → Providers.'
  }
  const summary = summarizeProviderError(message, false)
  if (summary !== undefined) return summary
  // Never dump a raw error body into the transcript: an unreadable failure is
  // still reported, but as text the user can read, not as a wall of JSON.
  const tidy = tidyErrorText(message)
  return tidy.length > 600 ? `${tidy.slice(0, 600)}…` : tidy
}

/** The short form used inside a failover notice, where space is tight. */
function briefProviderError(message: string): string {
  const info = parseProviderError(message)
  const parts: string[] = []
  const head = [info.code, info.status].filter((part) => part !== undefined).join(' ')
  if (head.length > 0) parts.push(head)
  const retry = info.retryAfterMs ?? retryDelayFromText(message)
  if (retry !== undefined) parts.push(`retry in ${formatDelay(retry)}`)
  if (parts.length > 0) return parts.join(', ')
  const tidy = tidyErrorText(message)
  return tidy.length > 120 ? `${tidy.slice(0, 120)}…` : tidy
}

function isQuotaOrRateLimitError(message: string): boolean {
  return /\b(429|rate[_ -]?limit|quota|insufficient|exceeded|out of tokens|token limit|credit|exhausted|too many requests|resource_exhausted|limit reached)\b/i.test(
    message,
  )
}

/** When a rate-limited route becomes usable again, from the provider's own hint. */
export function parseProviderResetAt(message: string): number {
  const now = Date.now()
  // A structured retry delay (e.g. Google's RetryInfo) is exact; prefer it.
  const structured = parseProviderError(message).retryAfterMs
  if (structured !== undefined) return now + structured
  const rel = message.match(
    /(?:try again in|retry\s+(?:in|after)\s+|retry[- ]after[:\s]+|resets?\s+(?:in|after)\s+)(\d+(?:\.\d+)?)\s*(ms|s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours)\b/i,
  )
  if (rel !== null) {
    const val = Number(rel[1])
    const unit = rel[2].toLowerCase()
    if (Number.isFinite(val) && val > 0) {
      if (unit === 'ms') return now + val
      if (unit.startsWith('s')) return now + val * 1000
      if (unit.startsWith('m')) return now + val * 60_000
      if (unit.startsWith('h')) return now + val * 3_600_000
    }
  }
  const iso = message.match(/\b(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\b/)
  if (iso !== null) {
    const ts = Date.parse(iso[1])
    if (Number.isFinite(ts) && ts > now) return ts
  }
  if (/\b(daily|per day|today|midnight)\b/i.test(message)) {
    const d = new Date(now)
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 5)
  }
  return now + DEFAULT_RESET_MS
}

export function workspaceFolder(): string {
  return window.localStorage.getItem(CWD_KEY) ?? ''
}

export function rememberWorkspace(path: string): void {
  window.localStorage.setItem(CWD_KEY, path)
}

export const workbench = new Workbench()
if (typeof window !== 'undefined') {
  ;(window as unknown as { __agentOsWorkbench?: Workbench }).__agentOsWorkbench = workbench
}

// ---------------------------------------------------------------- file view

const LANGUAGES: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  jsonc: 'json',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'html',
  htm: 'html',
  vue: 'html',
  svelte: 'html',
  md: 'markdown',
  markdown: 'markdown',
  py: 'python',
  rb: 'ruby',
  go: 'go',
  rs: 'rust',
  java: 'java',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  php: 'php',
  swift: 'swift',
  kt: 'kotlin',
  scala: 'scala',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ps1: 'powershell',
  psm1: 'powershell',
  bat: 'bat',
  cmd: 'bat',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'ini',
  ini: 'ini',
  cfg: 'ini',
  conf: 'ini',
  env: 'ini',
  sql: 'sql',
  xml: 'xml',
  svg: 'xml',
}

/** The Monaco language id for a path, from its last extension. */
function languageFor(path: string): string {
  const parts = path.split(String.fromCharCode(92)).join('/').split('/')
  const name = (parts.pop() ?? path).toLowerCase()
  if (name === 'dockerfile') return 'dockerfile'
  if (name === 'makefile') return 'makefile'
  const dot = name.lastIndexOf('.')
  if (dot < 0) return 'plaintext'
  return LANGUAGES[name.slice(dot + 1)] ?? 'plaintext'
}
