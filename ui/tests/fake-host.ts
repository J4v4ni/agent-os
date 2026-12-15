// A fake Host: the page's `rpc` posts to `/api/<endpoint>`, and this answers
// those posts from a table the test controls. Every call is recorded, so a test
// can assert what the page asked the Host to do.

export interface Call {
  method: string
  args: Record<string, unknown>
}

export type Answer = { kind: 'value'; value: unknown } | { kind: 'error'; code: string; message: string }

export interface FakeHost {
  /** Every call the page made, oldest first. */
  calls: Call[]
  /** The calls for one endpoint. */
  callsTo(method: string): Call[]
  /** Answer one endpoint with a value. */
  answer(method: string, value: unknown): void
  /** Refuse one endpoint with a Host error code and message. */
  refuse(method: string, code: string, message: string): void
  /** Answer one endpoint with a value, once. */
  answerOnce(method: string, value: unknown): void
  /** Answer one endpoint from its arguments, for a state the test owns. */
  handle(method: string, responder: (args: Record<string, unknown>) => Answer): void
  /** Forget every recorded call and queued answer. */
  reset(): void
}

/** The `request` object of one call, typed for a check. */
export function requestOf(call: Call | undefined): Record<string, unknown> {
  return (call?.args.request ?? {}) as Record<string, unknown>
}

/** The installed Host. One per process: the page has one gateway. */
let installed: FakeHost | undefined

export function installFakeHost(): FakeHost {
  if (installed !== undefined) return installed
  const calls: Call[] = []
  const answers = new Map<string, Answer[]>()
  const defaults = new Map<string, Answer>()
  const responders = new Map<string, (args: Record<string, unknown>) => Answer>()

  const take = (method: string, args: Record<string, unknown>): Answer | undefined => {
    const responder = responders.get(method)
    if (responder !== undefined) return responder(args)
    const queued = answers.get(method)
    if (queued !== undefined && queued.length > 0) return queued.shift()
    return defaults.get(method)
  }

  const envelope = (rpcId: string, result: unknown): Response =>
    new Response(JSON.stringify({ type: 'server-response', rpcId, result }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })

  ;(globalThis as unknown as { fetch: unknown }).fetch = async (
    url: string,
    init?: { body?: string },
  ): Promise<Response> => {
    const body = JSON.parse(init?.body ?? '{}') as {
      rpcId: string
      method: string
      payload?: { args?: Record<string, unknown> }
    }
    const method = body.method ?? String(url).replace(/^.*\/api\//, '')
    const args = (body.payload?.args ?? {}) as Record<string, unknown>
    calls.push({ method, args })

    const answer = take(method, args)
    if (answer === undefined) return envelope(body.rpcId, { ok: true, value: {} })
    if (answer.kind === 'error') {
      return envelope(body.rpcId, { ok: false, error: { code: answer.code, message: answer.message } })
    }
    return envelope(body.rpcId, { ok: true, value: answer.value })
  }

  const host: FakeHost = {
    calls,
    callsTo: (method: string): Call[] => calls.filter((call) => call.method === method),
    answer: (method: string, value: unknown): void => {
      responders.delete(method)
      defaults.set(method, { kind: 'value', value })
    },
    refuse: (method: string, code: string, message: string): void => {
      responders.delete(method)
      defaults.set(method, { kind: 'error', code, message })
    },
    answerOnce: (method: string, value: unknown): void => {
      responders.delete(method)
      const queued = answers.get(method) ?? []
      queued.push({ kind: 'value', value })
      answers.set(method, queued)
    },
    handle: (method: string, responder: (args: Record<string, unknown>) => Answer): void => {
      responders.set(method, responder)
    },
    reset: (): void => {
      calls.length = 0
      answers.clear()
      defaults.clear()
      responders.clear()
    },
  }
  installed = host
  return host
}
