// A provider's 429 must reach the user as one readable line — not as a wall of
// nested JSON — and a failover must say why the route it left refused.
//
// The payload below is the one captured from a real session: Google free tier,
// wrapped by the Host in a second JSON object whose `message` is a string.

import './stubs.ts'
import { includes, ok, suite, test } from './harness.ts'
import { installFakeHost } from './fake-host.ts'
import { Workbench, humanizeError, parseProviderResetAt } from '../src/workbench.ts'
import type { WorkbenchState } from '../src/workbench.ts'

suite('errors: readable quota failures and honest failover')

// ---------------------------------------------------------------- the payload

const googleBody = {
  error: {
    code: 429,
    message:
      'You exceeded your current quota, please check your plan and billing details. ' +
      'For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. ' +
      'To monitor your current usage, head to: https://aistudio.google.com/rate-limit. \n' +
      '* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_input_token_count, ' +
      'limit: 16000, model: gemma-4-31b, description: Generate content input tokens per minute limit exceeded on Free Tier. ' +
      'See https://aistudio.google.com/docs/rate-limits.\nPlease retry in 23.27231174s.',
    status: 'RESOURCE_EXHAUSTED',
    details: [
      {
        '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
        violations: [
          {
            description: 'Generate content input tokens per minute limit exceeded on Free Tier.',
            quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_input_token_count',
            quotaId: 'GenerateContentInputTokensPerModelPerMinute-FreeTier',
            quotaDimensions: { location: 'global', model: 'gemma-4-31b' },
            quotaValue: '16000',
          },
        ],
      },
      {
        '@type': 'type.googleapis.com/google.rpc.Help',
        links: [{ description: 'Learn more about Gemini API quotas', url: 'https://aistudio.google.com/docs/rate-limits' }],
      },
      { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '23s' },
    ],
  },
}

/** What the Host actually emitted: the provider's JSON, stringified inside another error. */
const wire = JSON.stringify({
  error: { message: JSON.stringify(googleBody), code: 429, status: 'Too Many Requests' },
})

// ------------------------------------------------------------- readable lines

test('a nested provider error becomes one readable line', () => {
  const line = humanizeError(wire)
  includes(line, '429', 'the HTTP code is named')
  includes(line, 'RESOURCE_EXHAUSTED', 'the provider status is named')
  includes(line, 'You exceeded your current quota', 'the cause is quoted')
})

test('the quota metric and its limit are named', () => {
  const line = humanizeError(wire)
  includes(line, 'generate_content_free_tier_input_token_count', 'the metric keeps its name')
  includes(line, '(limit 16000)', 'the limit is shown')
})

test('the retry delay is shown in seconds', () => {
  includes(humanizeError(wire), 'retry in 23s', 'the user is told when to try again')
})

test('no raw JSON and no documentation links survive', () => {
  const line = humanizeError(wire)
  ok(!line.includes('{'), 'no JSON braces')
  ok(!line.includes('http'), 'no links')
  ok(line.length < 400, `the line stays short (${line.length} chars)`)
})

test('a flat provider error is read too', () => {
  const line = humanizeError(
    JSON.stringify({ error: { message: 'Rate limit exceeded: free-models-per-day.', code: 429 } }),
  )
  includes(line, '429', 'the code is named')
  includes(line, 'Rate limit exceeded: free-models-per-day.', 'the message survives')
  ok(!line.includes('{'), 'no JSON braces')
})

test('an ordinary error message passes through unchanged', () => {
  ok(humanizeError('Insufficient Balance') === 'Insufficient Balance', 'plain text is untouched')
})

test('a missing key still names the fix', () => {
  includes(humanizeError('MISSING_CREDENTIAL: no key'), 'Settings → Providers', 'the action is named')
})

// ---------------------------------------------------------------- retry hints

test('a structured RetryInfo sets the reset time', () => {
  const now = Date.now()
  const at = parseProviderResetAt(wire)
  ok(at >= now + 22_000 && at <= now + 24_000, `reset is ~23s away, got ${at - now}ms`)
})

test('"Please retry in 23.27s" is understood even without JSON', () => {
  const now = Date.now()
  const at = parseProviderResetAt('Please retry in 23.27231174s.')
  ok(at >= now + 23_000 && at <= now + 24_000, `reset honours the hint, got ${at - now}ms`)
})

test('"retry after 2 minutes" is understood', () => {
  const now = Date.now()
  const at = parseProviderResetAt('Rate limited, retry after 2 minutes')
  ok(at >= now + 119_000 && at <= now + 121_000, `reset is ~2m away, got ${at - now}ms`)
})

// --------------------------------------------------------- failover in the UI

const host = installFakeHost()
const store = new Workbench()

interface Internals {
  state: WorkbenchState
  onEmit(frame: { type: 'emit'; event: string; args: unknown[] }): void
}
const internal = store as unknown as Internals

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
}

const notices = (): string[] =>
  internal.state.items.filter((item) => item.kind === 'notice').map((item) => item.text)

/** Free-provider pooling is on; `both` controls whether OpenRouter is connected. */
const reset = (connected: boolean): void => {
  internal.state = {
    ...internal.state,
    activeId: 'ses_test',
    items: [],
    notice: undefined,
    diagnostics: [],
    model: { provider: 'google', model: 'gemma-4-31b' },
    poolFreeProviders: true,
    providers: [
      { provider: 'google', displayName: 'Google', settingsNs: 'llm-pi-ai' },
      { provider: 'openrouter', displayName: 'OpenRouter', settingsNs: 'llm-pi-ai' },
    ],
    credentials: {
      GEMINI_API_KEY: { configured: true, writable: true },
      OPENROUTER_API_KEY: { configured: connected, writable: true },
    },
    providerRefs: { google: 'GEMINI_API_KEY', openrouter: 'OPENROUTER_API_KEY' },
    catalog: {
      default: { provider: 'google', model: 'gemma-4-31b' },
      routableProviders: ['google', 'openrouter'],
      groups: [
        { id: 'google', name: 'Google', models: [{ id: 'gemma-4-31b', name: 'Gemma 4 31B IT' }] },
        {
          id: 'openrouter',
          name: 'OpenRouter',
          models: [{ id: 'google/gemma-4-31b-it:free', name: 'Google: Gemma 4 31B (free)' }],
        },
      ],
      failures: [],
    },
    publicModels: [
      {
        id: 'gemma-4-31b',
        name: 'Gemma 4 31B',
        categories: ['coding'],
        hasFree: true,
        providers: [
          { id: 'google', name: 'Google', modelId: 'gemma-4-31b', isFree: true },
          { id: 'openrouter', name: 'OpenRouter', modelId: 'google/gemma-4-31b-it:free', isFree: true },
        ],
      },
    ],
  }
  host.reset()
  host.answer('session/selectModel', { selected: { provider: 'openrouter', model: 'google/gemma-4-31b-it:free' } })
  host.answer('session/prompt', {})
}

test('a failover notice names the reason the old route refused', async () => {
  reset(true)
  internal.onEmit({ type: 'emit', event: 'api-session/error', args: [wire] })
  await flush()
  const line = notices().find((text) => text.startsWith('Model quota reached from google'))
  ok(line !== undefined, 'the failover was announced')
  includes(String(line), '429', 'the refusal code travels with the notice')
  includes(String(line), 'retry in 23s', 'the retry hint travels with the notice')
  includes(String(line), 'Switching to openrouter', 'the next route is named')
})

test('the session really did move to the other provider', async () => {
  reset(true)
  internal.onEmit({ type: 'emit', event: 'api-session/error', args: [wire] })
  await flush()
  ok(internal.state.model?.provider === 'openrouter', 'the route moved')
  ok(host.callsTo('session/prompt').length === 1, 'the turn was retried once')
})

test('with nowhere to fail over to, the error names the route and says the pool is exhausted', async () => {
  reset(false)
  internal.onEmit({ type: 'emit', event: 'api-session/error', args: [wire] })
  await flush()
  const line = notices().find((text) => text.startsWith('google: '))
  ok(line !== undefined, 'the error names the provider that produced it')
  includes(String(line), '429 RESOURCE_EXHAUSTED', 'the line is the readable summary')
  includes(String(line), 'Every free route for this model is rate-limited', 'the dead end is explained')
  ok(!String(line).includes('{'), 'still no raw JSON')
})
