// The provider dropdown must offer connected providers only, and must keep the
// catalog routes this page cannot read the credential for.

import './stubs.ts'
import { ok, suite, test } from './harness.ts'
import { routingProviderGroups } from '../src/workbench.ts'
import type { WorkbenchState } from '../src/workbench.ts'

suite('routing: connected providers only')

const state = {
  providers: [
    { provider: 'openrouter', displayName: 'OpenRouter', settingsNs: 'llm-pi-ai' },
    { provider: 'groq', displayName: 'Groq', settingsNs: 'llm-pi-ai' },
    { provider: 'google', displayName: 'Google', settingsNs: 'llm-pi-ai' },
    { provider: 'anthropic', displayName: 'Anthropic', settingsNs: 'llm-pi-ai' },
  ],
  credentials: {
    OPENROUTER_API_KEY: { configured: true, writable: true },
    ANTHROPIC_API_KEY: { configured: true, writable: true },
    GROQ_API_KEY: { configured: false, writable: true },
    GEMINI_API_KEY: { configured: false, writable: true },
  },
  providerRefs: {
    openrouter: 'OPENROUTER_API_KEY',
    anthropic: 'ANTHROPIC_API_KEY',
    groq: 'GROQ_API_KEY',
    google: 'GEMINI_API_KEY',
  },
  catalog: {
    default: { provider: 'openrouter', model: 'auto' },
    routableProviders: ['openrouter', 'google'],
    groups: [
      { id: 'openrouter', name: 'OpenRouter', models: [{ id: 'auto', name: 'Auto' }] },
      { id: 'google', name: 'Google', models: [{ id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' }] },
      { id: 'deepseek-account', name: 'DeepSeek account', models: [{ id: 'deepseek-flash', name: 'DeepSeek Flash' }] },
    ],
    failures: [],
  },
  publicModels: [
    {
      id: 'auto',
      name: 'Auto',
      categories: ['coding'],
      hasFree: false,
      providers: [
        { id: 'openrouter', name: 'OpenRouter', modelId: 'auto', isFree: false },
        { id: 'not-connected', name: 'Unconnected Relay', modelId: 'auto', isFree: false },
      ],
    },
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
    {
      id: 'llama-3.3-70b',
      name: 'Llama 3.3 70B',
      categories: ['coding'],
      hasFree: true,
      providers: [{ id: 'groq', name: 'Groq', modelId: 'llama-3.3-70b', isFree: true }],
    },
  ],
} as unknown as WorkbenchState

const groups = routingProviderGroups(state)
const byId = new Map(groups.map((group) => [group.id, group]))

test('a connected provider is listed with its catalog ids', () => {
  ok(byId.get('openrouter')?.models.map((model) => model.id).join(',') === 'auto', 'openrouter keeps its catalog ids')
})

test('a connected provider outside the catalog is listed from the public directory', () => {
  ok(byId.has('anthropic'), 'anthropic is listed')
})

test('a provider outside the catalog resolves its model id', () => {
  ok(byId.get('anthropic')?.models[0]?.id === 'claude-sonnet-4', 'anthropic uses the resolved id')
})

test('an unconnected catalog route is hidden', () => {
  ok(!byId.has('google'), 'google is hidden')
})

test('an unconnected directory provider is hidden', () => {
  ok(!byId.has('groq'), 'groq is hidden')
})

test('an unconnected public provider is hidden', () => {
  ok(!byId.has('not-connected'), 'not-connected is hidden')
})

test('a catalog route outside the directory is kept', () => {
  ok(byId.has('deepseek-account'), 'deepseek-account is kept')
})

test('only connected providers remain', () => {
  ok(groups.length === 3, `expected 3 groups, got ${groups.length}`)
})

test('the groups are alphabetical', () => {
  ok(
    groups.map((group) => group.name).join(',') === 'Anthropic,DeepSeek account,OpenRouter',
    'groups are sorted by name',
  )
})
