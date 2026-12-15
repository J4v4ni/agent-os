import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

// Dev only: proxy API traffic to the dsh web backend (127.0.0.1:3080) so the
// browser stays same-origin with the Vite dev server. The backend must be
// started with --trusted-host for this origin (scripts/start-ui.ps1 does that).
//
// changeOrigin must stay OFF (verified empirically 2026-12-09): the trust
// fence requires Origin to name the Host authority. The proxy therefore
// forwards Host: localhost:5173 (a --trusted-host entry, so Origin matches),
// and the auth cookie binds that same authority.
//
// /auth is the one-time token exchange: the backend accepts a token only on
// GET /, so the prefix is rewritten away. DSH_TOKEN, handed to this process by
// scripts/start-ui.ps1, is added to that request, so the page signs itself in
// and nothing is typed. Nothing here changes what the backend accepts: an
// unset DSH_TOKEN still means 401.
const target = process.env.DSH_URL ?? 'http://127.0.0.1:3080';
const launchToken = process.env.DSH_TOKEN;

const proxy = {
  '/api': {
    target,
    ws: true,
  },
  '/auth': {
    target,
    rewrite: (path: string) => {
      // Strip the prefix first: the backend serves the exchange on '/'. Then add
      // the launch token, unless the caller already supplied one.
      const url = new URL(path.replace(/^\/auth/, '/'), 'http://proxy.invalid');
      if (launchToken !== undefined && !url.searchParams.has('token')) {
        url.searchParams.set('token', launchToken);
      }
      return url.pathname + url.search;
    },
  },
};

// The Harness reads skills from disk and has no skill write API. So a skill is
// imported by copying its folder (or its .md file) into one of the roots the
// filesystem skill provider scans. That copy is work this dev server does on
// this machine, and the Skills page says so. It is not a Host call and it is
// not available from a static build.
const skillsRoot = () => join(homedir(), '.agents', 'skills');

function reply(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(text);
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  const text = Buffer.concat(parts).toString('utf8');
  if (text.length === 0) return {};
  const value: unknown = JSON.parse(text);
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

async function handleSkills(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === 'GET') {
    reply(res, 200, { ok: true, global: skillsRoot() });
    return;
  }
  if (req.method !== 'POST') {
    reply(res, 405, { ok: false, error: 'Use GET or POST.' });
    return;
  }
  let body: Record<string, unknown>;
  try {
    body = await readBody(req);
  } catch {
    reply(res, 400, { ok: false, error: 'The body is not JSON.' });
    return;
  }
  const source = String(body.source ?? '').trim();
  const project = String(body.project ?? '').trim();
  const toProject = body.target === 'project';
  const replace = body.replace === true;
  if (source.length === 0) {
    reply(res, 400, { ok: false, error: 'Give the folder or .md file to import.' });
    return;
  }
  if (!existsSync(source)) {
    reply(res, 404, { ok: false, error: `Nothing at ${source}.` });
    return;
  }
  const info = statSync(source);
  const isFolder = info.isDirectory();
  if (!isFolder && !source.toLowerCase().endsWith('.md')) {
    reply(res, 400, { ok: false, error: 'A skill file must be a .md file, or a folder with SKILL.md.' });
    return;
  }
  if (isFolder && !existsSync(join(source, 'SKILL.md'))) {
    reply(res, 400, { ok: false, error: 'That folder has no SKILL.md.' });
    return;
  }
  if (toProject && project.length === 0) {
    reply(res, 400, { ok: false, error: 'A project skill needs an open project.' });
    return;
  }
  const root = toProject ? join(project, '.agents', 'skills') : skillsRoot();
  const name = isFolder ? basename(source) : basename(source).replace(/\.md$/i, '');
  const dest = isFolder ? join(root, name) : join(root, `${name}.md`);
  if (existsSync(dest) && !replace) {
    reply(res, 409, { ok: false, error: `${name} is already in ${root}.`, path: dest });
    return;
  }
  try {
    mkdirSync(root, { recursive: true });
    cpSync(source, dest, { recursive: true, force: true });
  } catch (error) {
    reply(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
    return;
  }
  reply(res, 200, { ok: true, name, root, path: dest });
}

// The Harness has no file write call either, so saving from the file view is
// this dev server's work too. A write is refused unless the path is inside the
// project folder the page names, so the helper cannot touch anything else.
async function handleFile(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    reply(res, 405, { ok: false, error: 'Use POST.' });
    return;
  }
  let body: Record<string, unknown>;
  try {
    body = await readBody(req);
  } catch {
    reply(res, 400, { ok: false, error: 'The body is not JSON.' });
    return;
  }
  const path = String(body.path ?? '').trim();
  const project = String(body.project ?? '').trim();
  const text = typeof body.text === 'string' ? body.text : undefined;
  if (path.length === 0 || project.length === 0 || text === undefined) {
    reply(res, 400, { ok: false, error: 'Give a path, a project folder and the text.' });
    return;
  }
  const root = resolve(project);
  const target = resolve(root, path);
  const inside = target.toLowerCase().startsWith(root.toLowerCase() + '\\') || target.toLowerCase().startsWith(root.toLowerCase() + '/');
  if (!inside) {
    reply(res, 403, { ok: false, error: `Refused: ${target} is outside ${root}.` });
    return;
  }
  if (!existsSync(target)) {
    reply(res, 404, { ok: false, error: `No file at ${target}.` });
    return;
  }
  try {
    writeFileSync(target, text, 'utf8');
  } catch (error) {
    reply(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
    return;
  }
  reply(res, 200, { ok: true, path: target, bytes: Buffer.byteLength(text, 'utf8') });
}

// A price per token is not a free tier. Nothing in the model catalogs says
// whether a provider hands out free credits or a free allowance, so that fact
// lives in config/free-tiers.json. A provider that is not listed gets no claim.
type FreeTierInfo = { kind: 'free' | 'credits' | 'plan' | 'none'; label: string; source?: string };

function loadFreeTiers(): Record<string, FreeTierInfo> {
  try {
    const path = new URL('../config/free-tiers.json', import.meta.url);
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { providers?: Record<string, FreeTierInfo> };
    return parsed.providers ?? {};
  } catch {
    return {};
  }
}

const FALLBACK_MODELS = [
  {
    id: 'deepseek/deepseek-chat',
    name: 'DeepSeek V3 / Chat',
    categories: ['coding', 'writing', 'assistant'],
    hasFree: true,
    providers: [
      { id: 'deepseek', name: 'DeepSeek', isFree: false, inputCost: 0.27, outputCost: 1.1, contextLimit: 64000 },
      { id: 'openrouter', name: 'OpenRouter', isFree: true, inputCost: 0, outputCost: 0, contextLimit: 64000 },
    ],
  },
  {
    id: 'deepseek/deepseek-reasoner',
    name: 'DeepSeek R1',
    categories: ['coding', 'assistant'],
    hasFree: true,
    providers: [
      { id: 'deepseek', name: 'DeepSeek', isFree: false, inputCost: 0.55, outputCost: 2.19, contextLimit: 64000 },
      { id: 'openrouter', name: 'OpenRouter', isFree: true, inputCost: 0, outputCost: 0, contextLimit: 64000 },
      { id: 'groq', name: 'Groq', isFree: true, inputCost: 0, outputCost: 0, contextLimit: 128000 },
    ],
  },
  {
    id: 'anthropic/claude-sonnet-4',
    name: 'Claude Sonnet 4',
    categories: ['coding', 'writing', 'assistant'],
    hasFree: false,
    providers: [
      { id: 'anthropic', name: 'Anthropic', isFree: false, inputCost: 3, outputCost: 15, contextLimit: 200000 },
      { id: 'openrouter', name: 'OpenRouter', isFree: false, inputCost: 3, outputCost: 15, contextLimit: 200000 },
    ],
  },
  {
    id: 'google/gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    categories: ['coding', 'writing', 'assistant'],
    hasFree: true,
    providers: [
      { id: 'google', name: 'Google AI Studio', isFree: true, inputCost: 0, outputCost: 0, contextLimit: 1000000 },
      { id: 'openrouter', name: 'OpenRouter', isFree: false, inputCost: 0.15, outputCost: 0.6, contextLimit: 1000000 },
    ],
  },
  {
    id: 'qwen/qwen3-coder',
    name: 'Qwen3 Coder',
    categories: ['coding'],
    hasFree: true,
    providers: [
      { id: 'openrouter', name: 'OpenRouter', isFree: true, inputCost: 0, outputCost: 0, contextLimit: 128000 },
      { id: 'groq', name: 'Groq', isFree: true, inputCost: 0, outputCost: 0, contextLimit: 128000 },
    ],
  },
];

let modelCache: { at: number; data: unknown[] } | null = null;

/** A negative or missing catalog price means variable or unlisted, not zero. */
function price(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return n;
}

function classifyModel(id: string, name: string, desc = '', toolCall = false): ('coding' | 'writing' | 'assistant')[] {
  const hay = `${id} ${name} ${desc}`.toLowerCase();
  const cats = new Set<'coding' | 'writing' | 'assistant'>();
  if (/code|coder|codestral|devstral|swe|starcoder|deepseek|claude|gpt-4|gpt-5|o1|o3|o4|gemini|qwen/.test(hay)) {
    cats.add('coding');
  }
  if (/write|writing|prose|creative|claude|gpt-4|gpt-5|gemini|mistral|command|llama|hermes|deepseek/.test(hay)) {
    cats.add('writing');
  }
  if (toolCall || /assistant|chat|instruct|sonnet|haiku|opus|flash|pro|reasoner|r1|v3|llama|qwen|gpt|claude|gemini/.test(hay)) {
    cats.add('assistant');
  }
  if (cats.size === 0) cats.add('assistant');
  return [...cats];
}

async function fetchPublicModels(): Promise<{ ok: boolean; source: string; models: unknown[] }> {
  if (modelCache && Date.now() - modelCache.at < 15 * 60 * 1000) {
    return { ok: true, source: 'cache', models: modelCache.data };
  }
  // Offer as a catalog reports it. The stored offer adds the exact id to run
  // and the free-tier note, so the page can say what a click will do.
  type OfferInput = {
    id: string
    name: string
    isFree: boolean
    inputCost?: number
    outputCost?: number
    contextLimit?: number
    /** Endpoint and protocol the Harness needs to add a route it does not ship. */
    baseUrl?: string
    protocol?: string
    /** Credential reference the catalog names for this provider. */
    apiKeyEnv?: string
  };
  type ProviderOffer = OfferInput & {
    /** Exact id to run on this provider. A `:free` suffix stays on. */
    modelId: string;
    paidInputCost?: number;
    paidOutputCost?: number;
    /** The paid id of the same model, kept when a free variant took the slot. */
    paidModelId?: string;
    freeTier?: FreeTierInfo;
  };
  const freeTiers = loadFreeTiers();
  // pi-ai speaks four wire protocols; models.dev names the SDK package instead.
  const protocolFor = (npm: string | undefined): string => {
    if (npm === '@ai-sdk/anthropic') return 'anthropic-messages';
    if (npm === '@ai-sdk/google' || npm === '@ai-sdk/google-vertex') return 'google-generative-ai';
    return 'openai-completions';
  };
  const byKey = new Map<string, { id: string; name: string; categories: Set<'coding' | 'writing' | 'assistant'>; hasFree: boolean; providers: Map<string, ProviderOffer> }>();

  const addOffer = (rawId: string, name: string, providerId: string, _providerName: string, offer: OfferInput, desc = '', toolCall = false) => {
    const normKey = rawId.replace(/:free$/i, '').split('/').pop()?.toLowerCase() ?? rawId.toLowerCase();
    const stored: ProviderOffer = {
      ...offer,
      modelId: rawId,
      freeTier: freeTiers[providerId.toLowerCase()],
    };
    let entry = byKey.get(normKey);
    if (!entry) {
      entry = {
        id: rawId.replace(/:free$/i, ''),
        name: name || rawId,
        categories: new Set(classifyModel(rawId, name, desc, toolCall)),
        hasFree: false,
        providers: new Map(),
      };
      byKey.set(normKey, entry);
    }
    if (stored.isFree) entry.hasFree = true;
    const prev = entry.providers.get(providerId);
    if (prev === undefined) {
      entry.providers.set(providerId, stored);
      return;
    }
    // Keep the free route: it is the one that runs at no cost, and its id
    // carries `:free`. Never let a paid id sit behind a free price, and never
    // let a free variant overwrite the paid price with no trace of it.
    if (stored.isFree && !prev.isFree) {
      entry.providers.set(providerId, {
        ...stored,
        paidInputCost: prev.inputCost,
        paidOutputCost: prev.outputCost,
        paidModelId: prev.modelId,
      });
      return;
    }
    if (!stored.isFree && prev.isFree) {
      entry.providers.set(providerId, {
        ...prev,
        paidInputCost: stored.inputCost,
        paidOutputCost: stored.outputCost,
        paidModelId: stored.modelId,
      });
      return;
    }
    if (!stored.isFree && !prev.isFree) {
      const prevTotal = (prev.inputCost ?? Number.POSITIVE_INFINITY) + (prev.outputCost ?? Number.POSITIVE_INFINITY);
      const nextTotal = (stored.inputCost ?? Number.POSITIVE_INFINITY) + (stored.outputCost ?? Number.POSITIVE_INFINITY);
      if (nextTotal < prevTotal) entry.providers.set(providerId, stored);
    }
  };

  let fetchedAny = false;
  try {
    const res = await fetch('https://models.dev/api.json', { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const json = (await res.json()) as Record<string, { name?: string; api?: string; npm?: string; env?: string[]; models?: Record<string, { id?: string; name?: string; tool_call?: boolean; cost?: { input?: number; output?: number }; limit?: { context?: number } }> }>;
      for (const [provId, prov] of Object.entries(json)) {
        const provName = prov.name ?? provId;
        const baseUrl = typeof prov.api === 'string' && prov.api.length > 0 ? prov.api : undefined;
        const apiKeyEnv = Array.isArray(prov.env) ? prov.env[0] : undefined;
        for (const [mId, m] of Object.entries(prov.models ?? {})) {
          const inCost = price(m.cost?.input);
          const outCost = price(m.cost?.output);
          const isFree = inCost === 0 && outCost === 0;
          addOffer(m.id ?? mId, m.name ?? mId, provId, provName, {
            id: provId,
            name: provName,
            isFree,
            inputCost: inCost,
            outputCost: outCost,
            contextLimit: m.limit?.context,
            baseUrl,
            protocol: baseUrl === undefined ? undefined : protocolFor(prov.npm),
            apiKeyEnv,
          }, '', Boolean(m.tool_call));
        }
      }
      fetchedAny = true;
    }
  } catch {
    // Offline or timeout — continue to OpenRouter / fallback
  }

  try {
    const res = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const json = (await res.json()) as { data?: Array<{ id: string; name?: string; description?: string; context_length?: number; pricing?: { prompt?: string; completion?: string } }> };
      for (const m of json.data ?? []) {
        const inCost = price(Number(m.pricing?.prompt) * 1_000_000);
        const outCost = price(Number(m.pricing?.completion) * 1_000_000);
        const isFree = m.id.endsWith(':free') || (inCost === 0 && outCost === 0);
        addOffer(m.id, m.name ?? m.id, 'openrouter', 'OpenRouter', {
          id: 'openrouter',
          name: 'OpenRouter',
          isFree,
          inputCost: inCost,
          outputCost: outCost,
          contextLimit: m.context_length,
          baseUrl: 'https://openrouter.ai/api/v1',
          protocol: 'openai-completions',
          apiKeyEnv: 'OPENROUTER_API_KEY',
        }, m.description ?? '', true);
      }
      fetchedAny = true;
    }
  } catch {
    // Offline or timeout
  }

  if (!fetchedAny || byKey.size === 0) {
    return { ok: true, source: 'fallback', models: FALLBACK_MODELS };
  }

  const models = [...byKey.values()].map((m) => ({
    id: m.id,
    name: m.name,
    categories: [...m.categories],
    hasFree: m.hasFree,
    providers: [...m.providers.values()],
  }));
  modelCache = { at: Date.now(), data: models };
  return { ok: true, source: 'live', models };
}

const skillImport = (): Plugin => ({
  name: 'agent-os-skill-import',
  configureServer(server) {
    server.middlewares.use('/local/skills', (req, res) => {
      void handleSkills(req, res);
    });
    server.middlewares.use('/local/file', (req, res) => {
      void handleFile(req, res);
    });
    server.middlewares.use('/local/models', (_req, res) => {
      void fetchPublicModels().then((data) => reply(res, 200, data));
    });
  },
  configurePreviewServer(server) {
    server.middlewares.use('/local/skills', (req, res) => {
      void handleSkills(req, res);
    });
    server.middlewares.use('/local/file', (req, res) => {
      void handleFile(req, res);
    });
    server.middlewares.use('/local/models', (_req, res) => {
      void fetchPublicModels().then((data) => reply(res, 200, data));
    });
  },
});

export default defineConfig({
  plugins: [react(), skillImport()],
  server: { proxy },
  preview: { proxy },
});
