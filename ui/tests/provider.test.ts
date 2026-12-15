// A custom provider must be written in the shape the Host's `llm-pi-ai`
// settings section really accepts, and success is only claimed once the Host
// routes it.

import './stubs.ts'
import { equal, includes, ok, suite, test } from './harness.ts'
import { installFakeHost } from './fake-host.ts'
import { Workbench } from '../src/workbench.ts'
import type { WorkbenchState } from '../src/workbench.ts'

suite('custom provider: the real settings shape')

const host = installFakeHost()
const store = new Workbench()
const internal = store as unknown as { state: WorkbenchState }

/** The provider ids the Host's settings document declares. */
const routed = new Set<string>(['openrouter'])

host.answer('llm/listConfigurableProviders', [])
host.answer('credentials/describe', {})

const reset = (patch: Partial<WorkbenchState> = {}): void => {
  internal.state = {
    ...internal.state,
    activeId: undefined,
    view: 'sessions',
    items: [],
    notice: undefined,
    busy: undefined,
    providers: [],
    credentials: {},
    providerRefs: {},
    publicModels: [],
    catalog: { default: { provider: 'openrouter', model: 'auto' }, routableProviders: [], groups: [], failures: [] },
    ...patch,
  }
  host.reset()
  host.answer('llm/listConfigurableProviders', [])
  host.answer('credentials/describe', {})
  routed.clear()
  routed.add('openrouter')
  // The declared routes and the catalog both follow what was written.
  host.handle('settings/describe', () => ({
    kind: 'value',
    value: {
      writable: true,
      hasDocument: true,
      namespaces: [
        {
          ns: 'llm-pi-ai',
          value: { providers: Object.fromEntries([...routed].map((id) => [id, {}])) },
          revision: 1,
        },
      ],
    },
  }))
  host.handle('session/modelCatalog', () => ({
    kind: 'value',
    value: {
      default: { provider: 'openrouter', model: 'auto' },
      routableProviders: [...routed],
      groups: [...routed].map((id) => ({ id, name: id, models: [{ id: 'm', name: 'M' }] })),
      failures: [],
    },
  }))
  host.handle('settings/mutate', (args) => {
    const ops = (args.ops ?? []) as { path?: string[] }[]
    const id = ops[0]?.path?.[1]
    if (id !== undefined) routed.add(id)
    return { kind: 'value', value: {} }
  })
}

const form = {
  id: 'acme',
  displayName: 'Acme',
  baseUrl: 'https://acme.example/v1',
  protocol: 'openai-completions',
  apiKey: 'sk-test',
  models: ['acme-large'],
}

const mutate = () => host.callsTo('settings/mutate')[0]
const mutateOp = (): Record<string, unknown> =>
  ((mutate()?.args.ops as Record<string, unknown>[] | undefined)?.[0] ?? {}) as Record<string, unknown>
const notice = (): string => String(internal.state.notice ?? '')

test('a saved custom provider writes the schema\'s field names', async () => {
  reset()
  await store.saveCustomProvider(form)
  const op = mutateOp()
  const path = op.path as string[] | undefined
  equal(path?.join('.'), 'providers.acme', 'the write targets the route key')
  const value = (op.value ?? {}) as Record<string, unknown>
  ok(!('provider' in value), 'the profile carries no id of its own')
  ok(value.api === 'openai-completions', 'the profile uses api, not protocol')
  ok(value.baseURL === 'https://acme.example/v1', 'the profile uses baseURL, not baseUrl')
  ok(value.apiKeyEnv === 'ACME_API_KEY', 'the profile names the credential reference')
  equal(value.models, [{ id: 'acme-large' }], 'the profile lists its models as objects')
  equal(
    Object.keys(value).sort(),
    ['api', 'apiKeyEnv', 'baseURL', 'displayName', 'models'],
    'the profile holds exactly the schema fields',
  )
})

test('the key is stored under the reference the route reads', async () => {
  reset()
  await store.saveCustomProvider(form)
  ok(
    host.callsTo('credentials/set').some((call) => call.args.ref === 'ACME_API_KEY'),
    'the key was stored under ACME_API_KEY',
  )
})

test('success is only claimed once the Host routes the provider', async () => {
  reset()
  await store.saveCustomProvider(form)
  equal(notice(), 'Custom provider acme is ready.', 'the success names the provider')
})

test('a refused write is reported, never reported as saved', async () => {
  reset()
  host.refuse('settings/mutate', 'settings/rejected', 'Config field "providers.acme.provider" is not volatile')
  await store.saveCustomProvider(form)
  includes(notice(), 'Provider acme was not saved: Config field', 'the refusal is reported')
  includes(notice(), 'Its key is stored but nothing routes to it.', 'the orphaned key is named')
  ok(!notice().includes('is ready'), 'no success is claimed')
})

test('a route the installed catalog does not describe needs models', async () => {
  reset()
  await store.saveCustomProvider({ ...form, models: [] })
  ok(mutate() === undefined, 'nothing was written')
  includes(notice(), 'at least one model id', 'the reason is explained')
})

test('a protocol the Host cannot speak never reaches it', async () => {
  reset()
  await store.saveCustomProvider({ ...form, protocol: 'gemini' })
  ok(mutate() === undefined, 'nothing was written')
  includes(notice(), 'openai-completions, openai-responses, anthropic-messages', 'the alternatives are named')
})

test('a route the Host already serves is not overwritten', async () => {
  reset({
    catalog: {
      default: { provider: 'openrouter', model: 'auto' },
      routableProviders: ['openrouter'],
      groups: [{ id: 'openrouter', name: 'OpenRouter', models: [{ id: 'auto', name: 'Auto' }] }],
      failures: [],
    },
  })
  await store.saveCustomProvider({ ...form, id: 'openrouter' })
  ok(mutate() === undefined, 'nothing was written')
  includes(notice(), 'already serves', 'the collision is explained')
})

test('a malformed endpoint is refused with the reason', async () => {
  reset()
  await store.saveCustomProvider({ ...form, baseUrl: 'acme.example' })
  ok(mutate() === undefined, 'nothing was written')
  includes(notice(), 'acme.example', 'the bad endpoint is quoted back')
})

test('model ids are trimmed and de-duplicated before they reach the Host', async () => {
  reset()
  await store.saveCustomProvider({ ...form, models: [' acme-large ', 'acme-large', ''] })
  const value = (mutateOp().value ?? {}) as Record<string, unknown>
  equal(value.models, [{ id: 'acme-large' }], 'the model list is clean')
})
