// The Session runs whatever Settings names, adopts a change mid-session, and
// says so in the transcript every time the route moves.

import './stubs.ts'
import { equal, includes, ok, suite, test } from './harness.ts'
import { installFakeHost, requestOf } from './fake-host.ts'
import { Workbench } from '../src/workbench.ts'
import type { WorkbenchState } from '../src/workbench.ts'
import type { FollowFrame } from '../src/api/types.ts'

suite('model: the session follows Settings')

const host = installFakeHost()

/** The parts of the store a test needs to read or drive. */
interface Internals {
  state: WorkbenchState
  clientId?: string
  applyConfiguredModel(sessionId: string): Promise<boolean>
  applyFollowFrame(frame: FollowFrame): void
  loadCatalog(): Promise<void>
}

const store = new Workbench()
const internal = store as unknown as Internals

const base: WorkbenchState = { ...internal.state }

const routingState: Partial<WorkbenchState> = {
  providers: [
    { provider: 'openrouter', displayName: 'OpenRouter', settingsNs: 'llm-pi-ai' },
    { provider: 'google', displayName: 'Google', settingsNs: 'llm-pi-ai' },
    { provider: 'anthropic', displayName: 'Anthropic', settingsNs: 'llm-pi-ai' },
  ],
  credentials: {
    OPENROUTER_API_KEY: { configured: true, writable: true },
    GEMINI_API_KEY: { configured: true, writable: true },
    ANTHROPIC_API_KEY: { configured: true, writable: true },
  },
  providerRefs: {
    openrouter: 'OPENROUTER_API_KEY',
    google: 'GEMINI_API_KEY',
    anthropic: 'ANTHROPIC_API_KEY',
  },
  catalog: {
    default: { provider: 'openrouter', model: 'auto' },
    routableProviders: ['openrouter', 'google'],
    groups: [
      { id: 'openrouter', name: 'OpenRouter', models: [{ id: 'auto', name: 'Auto' }] },
      { id: 'google', name: 'Google', models: [{ id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' }] },
    ],
    failures: [],
  },
  publicModels: [
    {
      id: 'gemini-2.5-pro',
      name: 'Gemini 2.5 Pro',
      categories: ['coding'],
      hasFree: false,
      providers: [{ id: 'google', name: 'Google', modelId: 'gemini-2.5-pro', isFree: false }],
    },
    {
      id: 'claude-sonnet-4',
      name: 'Claude Sonnet 4',
      categories: ['coding'],
      hasFree: false,
      providers: [{ id: 'anthropic', name: 'Anthropic', modelId: 'claude-sonnet-4', isFree: false }],
    },
  ],
}

const reset = (patch: Partial<WorkbenchState> = {}): void => {
  internal.state = {
    ...base,
    ...routingState,
    activeId: 'ses_test',
    title: 'A session',
    agentMode: 'plan',
    managerModel: { provider: 'google', model: 'gemini-2.5-pro' },
    staffModel: { provider: 'openrouter', model: 'auto' },
    poolFreeProviders: false,
    model: undefined,
    items: [],
    notice: undefined,
    routeFix: undefined,
    diagnostics: [],
    ...patch,
  }
  host.reset()
}

type Notice = Extract<WorkbenchState['items'][number], { kind: 'notice' }>

const notices = (): Notice[] => itemsOfKind('notice')
const itemsOfKind = (kind: 'notice'): Notice[] =>
  internal.state.items.filter((item): item is Notice => item.kind === kind)
const lastNotice = (): Notice | undefined => notices()[notices().length - 1]
const selectCalls = () => host.callsTo('session/selectModel')

const accept = (): void => {
  host.answer('session/selectModel', { selected: { provider: 'x', model: 'y' } })
}
const refuse = (): void => {
  host.refuse(
    'session/selectModel',
    'session/model-unavailable',
    'Select an available model before sending a message.',
  )
}

test('an opening session adopts the Manager route from Settings', async () => {
  reset()
  accept()
  const opened = await internal.applyConfiguredModel('ses_test')
  ok(opened === true, 'the Host accepted the route')
  ok(
    internal.state.model?.provider === 'google' && internal.state.model?.model === 'gemini-2.5-pro',
    'the session runs the configured Manager route',
  )
  ok(lastNotice()?.text === 'Model changed to Gemini 2.5 Pro (Google).', 'the change is printed')
  ok(lastNotice()?.origin === 'client', 'the printed line is marked as this page\'s own')
})

test('changing the model in Settings mid-session moves the session', async () => {
  reset()
  accept()
  await internal.applyConfiguredModel('ses_test')
  internal.state = {
    ...internal.state,
    agentMode: 'build',
    staffModel: { provider: 'anthropic', model: 'claude-sonnet-4' },
  }
  const changed = await internal.applyConfiguredModel('ses_test')
  ok(changed === true, 'the Host accepted the route')
  ok(
    internal.state.model?.provider === 'anthropic' && internal.state.model?.model === 'claude-sonnet-4',
    'the session follows Settings',
  )
  ok(lastNotice()?.text === 'Model changed to claude-sonnet-4 (Anthropic).', 'the new notice is printed')
})

test('a refused switch leaves the session on its previous model and says so', async () => {
  reset({ model: { provider: 'openrouter', model: 'auto' } })
  refuse()
  const refused = await internal.applyConfiguredModel('ses_test')
  ok(refused === false, 'the refusal is reported')
  ok(
    internal.state.model?.provider === 'openrouter' && internal.state.model?.model === 'auto',
    'the local model is unchanged',
  )
  ok(
    String(lastNotice()?.text).startsWith('Model not changed:') && lastNotice()?.level === 'error',
    'the refusal is printed in the transcript',
  )
})

test('re-applying the same route prints nothing twice', async () => {
  reset()
  accept()
  await internal.applyConfiguredModel('ses_test')
  const afterFirst = internal.state.items.length
  await internal.applyConfiguredModel('ses_test')
  equal(internal.state.items.length, afterFirst, 'no duplicate notice')
  ok(selectCalls().length === 1, 'the Host is not asked to switch to the route it already runs')
})

test('a send on a refused route never reaches the Host', async () => {
  reset()
  refuse()
  await store.send('hello')
  ok(host.callsTo('session/prompt').length === 0, 'no prompt was sent')
  ok(selectCalls().length === 1, 'the configured route was attempted once')
  ok(
    requestOf(selectCalls()[0]).provider === 'google' && requestOf(selectCalls()[0]).model === 'gemini-2.5-pro',
    'the attempted route was the Manager one',
  )
})

test('a refused send keeps the text for a one-click retry', async () => {
  reset()
  refuse()
  await store.send('hello')
  ok(internal.state.routeFix !== undefined, 'the recovery bar is armed')
  equal(internal.state.routeFix?.text, 'hello', 'the typed text is kept')
  includes(String(internal.state.routeFix?.message), 'refused', 'the bar says what happened')
})

test('the recovery bar re-sends the text once the route is accepted', async () => {
  reset()
  refuse()
  await store.send('hello')
  accept()
  await store.applyRouteFix()
  equal(host.callsTo('session/prompt').length, 1, 'the message was sent')
  equal(
    requestOf(host.callsTo('session/prompt')[0]).content,
    [{ type: 'text', text: 'hello' }],
    'the kept text was sent',
  )
  ok(internal.state.routeFix === undefined, 'the bar is gone')
})

test('loading the catalog does not reset an open session\'s model', async () => {
  reset({ model: { provider: 'google', model: 'gemini-2.5-pro' } })
  host.answer('session/modelCatalog', routingState.catalog)
  await internal.loadCatalog()
  ok(
    internal.state.model?.provider === 'google' && internal.state.model?.model === 'gemini-2.5-pro',
    'the session model survives a catalog read',
  )
  ok(internal.state.catalog?.default?.provider === 'openrouter', 'the deployment default is still stored')
})

test('an opening snapshot keeps the lines this page wrote', async () => {
  reset()
  accept()
  await internal.applyConfiguredModel('ses_test')
  const before = notices().filter((item) => item.origin === 'client').length
  internal.applyFollowFrame({
    type: 'snapshot',
    cursor: 0,
    records: [],
    header: { version: 1, id: 'ses_test', createdAt: 0, cwd: '/work' },
    hasMore: false,
  })
  const after = notices().filter((item) => item.origin === 'client').length
  equal(after, before, 'the client-written line survived the snapshot')
})

test('with nothing saved for the mode, the deployment default is shown quietly', async () => {
  reset({ managerModel: undefined })
  host.answer('session/modelCatalog', routingState.catalog)
  const defaulted = await internal.applyConfiguredModel('ses_test')
  ok(defaulted === true, 'nothing had to be switched')
  ok(
    internal.state.model?.provider === 'openrouter' && internal.state.model?.model === 'auto',
    'the deployment default is shown',
  )
  ok(selectCalls().length === 0, 'no switch was attempted')
  equal(internal.state.items.length, 0, 'no change is claimed')
})
