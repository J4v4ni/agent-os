// Wire types for the dsh gateway, limited to what this UI uses.
// Source of truth: the generated Typert descriptors of the pinned bundle
// (see docs/dsh-api-inventory.md). Field names are the Host's, not ours.

export interface SessionSummary {
  sessionId: string
  updatedAt: number
  running: boolean
  blank: boolean
  agentAvailable: boolean
  cwd?: string
  parentSessionId?: string
  origin?: 'subagent'
  projections?: Record<string, unknown>
}

export interface SessionListValue {
  items: SessionSummary[]
}

export interface SessionCreateValue {
  sessionId: string
}

export interface SessionPromptValue {
  accepted: true
}

export interface SessionState {
  cursor: number
  active: boolean
  running: boolean
  queue: readonly unknown[] | null
  pendingInput: readonly string[]
}

/** One durable Session event, as the controller puts it on the wire. */
export interface SessionEvent {
  type: string
  seq: number
  time: number
  data: unknown
}

export interface SessionEventEntry {
  type: 'event'
  event: SessionEvent
}

export interface SessionWireHeader {
  version: number
  id: string
  createdAt: number
  cwd?: string
  agentPreset?: string
}

export type FollowFrame =
  | {
      type: 'snapshot'
      header: SessionWireHeader
      cursor: number
      records: SessionEventEntry[]
      hasMore: boolean
      assistantStream?: { revision: number; activeAttempt?: { startedAfterSeq: number; stream: unknown[] } }
    }
  | SessionEventEntry
  | { type: 'assistant-stream'; frame: AssistantFrame }

export type AssistantFrame =
  | { type: 'start'; attemptId: string; startedAfterSeq: number }
  | { type: 'chunk'; attemptId: string; index: number; chunk: unknown }
  | { type: 'end'; attemptId: string; outcome: { kind: 'committed'; seq: number } | { kind: 'abandoned' } }

export interface ModelCatalog {
  default: { provider: string; model: string; reasoningEffort?: string }
  routableProviders: string[]
  groups: { id: string; name: string; models: { id: string; name: string }[] }[]
  failures: { id: string; name: string; message: string }[]
}

export interface WorkspaceRow {
  workspaceId: string
  path: string
  title?: string
  sessionIds: readonly string[]
  updatedAt?: string
}

/** Opening value of `workspace/follow`: grouping plus the archive and pin sets. */
export interface WorkspaceCreateValue {
  workspace: WorkspaceRow
  created: boolean
}

/** One provider route the Models settings page can configure. */
export interface ConfigurableProvider {
  provider: string
  displayName: string
  settingsNs: string
  settingsPath?: readonly string[]
  declared?: boolean
}

/** Answer of `credentials/describe` for one reference. Never carries the value. */
export interface CredentialInfo {
  configured: boolean
  source?: string
  writable: boolean
  masked?: string
}

/** Answer of `pluginManager/inspect`: what a spec names before it is installed. */
export interface PluginInspect {
  status: string
  kind?: string
  name?: string
  version?: string
  description?: string
  bundle?: boolean | null
  registry?: string | null
  reason?: string
  message?: string
}

export interface WorkspaceBaseline {
  items: WorkspaceRow[]
  archivedSessionIds: string[]
  pinnedSessionIds: string[]
}

/** One `workspace/follow` frame: one opening value, then ordered increments. */
export type WorkspaceFrame =
  | { type: 'baseline'; value: WorkspaceBaseline }
  | { type: 'replace'; value: WorkspaceBaseline }
  | { type: 'upsert'; workspace: WorkspaceRow }
  | { type: 'remove'; workspaceId: string }
  | { type: 'order'; workspaceIds: string[] }
  | { type: 'archived'; archivedSessionIds: string[] }
  | { type: 'pinned'; pinnedSessionIds: string[] }

export interface SkillRow {
  /** Absolute SKILL.md path when the Host's provider supplies it. */
  path?: string
  name: string
  description: string
  modelInvocable: boolean
}

export interface McpServerRow {
  transport?: string
  command?: string
  args?: readonly string[]
  env?: Record<string, string>
  cwd?: string
  url?: string
  headers?: Record<string, string>
  enabled?: boolean
  startupTimeoutMs?: number
  reconnect?: Record<string, unknown>
}

/** Roots the local skill-copy helper reports. */
export interface SkillRoots {
  global: string
}

/** Answer of the local skill-copy helper after a copy. */
export interface SkillImportValue {
  ok: boolean
  name?: string
  root?: string
  path?: string
  error?: string
}

export interface BundleRow {
  name: string
  version?: string
  enabled?: boolean
  installed?: boolean
  official?: boolean
  availability?: string
}

export interface SettingsNamespace {
  ns: string
  value: unknown
  applies?: string
  secrets?: readonly string[]
  /** Optimistic-concurrency token; a write may carry it back. */
  revision?: number
}

export interface SettingsDescribe {
  writable: boolean
  hasDocument: boolean
  namespaces: SettingsNamespace[]
}

export interface SessionPageValue {
  cursor: number
  records: SessionEventEntry[]
  hasMore: boolean
}

export interface WorkspaceEntry {
  name: string
  type: 'file' | 'directory' | 'other'
  size?: number
}

export interface WorkspaceListing {
  path: string
  entries: WorkspaceEntry[]
  truncated?: boolean
}

export interface WorkspaceFileText {
  offset: number
  text: string
  lines: number
  eof: boolean
  absolutePath: string
}

export interface JobRow {
  id: string
  kind: string
  label: string
  owner?: string
  status?: string
  startedAt?: number
  endedAt?: number
}

export interface ScheduleRow {
  id: string
  kind: string
  title: string
  prompt?: string
  scheduledAt?: string
  active?: boolean
  endedAt?: string
}

export interface SessionProjections {
  kind?: string
  asOfSeq?: number
  values?: {
    sessionStats?: { turns?: number; steps?: number; llmMs?: number; toolMs?: number; decodeTokens?: number }
    turnOutline?: { turn: number; seq: number; prompt?: string; response?: string }[]
    [key: string]: unknown
  }
}

export interface CommandRow {
  definitionId: string
  name: string
  description?: string
  /** Present when the command expects free text after its name. */
  input?: { hint?: string; attachments?: boolean }
}

/** One shell the Host found for a new terminal. */
export interface TerminalShell {
  path: string
  name: string
  args?: readonly string[]
}

/** One retained terminal of a Session. */
export interface WebTerminalInfo {
  id: string
  title: string
  shell: TerminalShell
  cwd: string
  cols: number
  rows: number
  state: 'running' | 'exited' | 'failed'
  exitCode: number | null
  error?: string
  origin?: string
  control?: string
}

/** Frames of `terminal/attach`: a full screen, then ordered output. */
export type TerminalFrame =
  | { type: 'snapshot'; sequence: number; screen: string; info: WebTerminalInfo; writable: boolean }
  | { type: 'output'; sequence: number; data: string }
  | { type: 'state'; info: WebTerminalInfo; writable: boolean }
  | { type: 'ack'; sequence: number; refusal?: 'read-only' | 'not-running' }

/** Forwarded-event frames carried by the internal `$events` stream. */
export type EventFrame =
  | { type: 'ready'; clientId: string; host: { home: string } }
  | { type: 'emit'; event: string; args: unknown[] }
  | { type: 'waterfall'; event: string; eventId: string; agentId: string; request: Record<string, unknown> }
  | { type: 'cancel'; eventId: string }
