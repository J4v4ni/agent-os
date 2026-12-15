// Transport for the dsh gateway: unary RPC over POST /api and logical streams
// over the /api/remote.mux WebSocket. Both are proxied by Vite in dev, so the
// page stays same-origin and the signed cookie binds to this origin.
//
// Wire contract (verified against the pinned bundle's own client code):
//   request   POST /api/<endpoint>  { type: 'client-request', rpcId, method, payload: { args } }
//   response  { type: 'server-response', rpcId, result }
//   stream    open/item/end/cancel frames, see api-gateway/src/stream-protocol.ts
// The path segment and the envelope `method` must be the same endpoint string,
// e.g. 'session/list'; the Host rejects a mismatch and 404s a bare POST /api.

export class ApiError extends Error {
  readonly status: number | undefined
  readonly code: string | undefined

  constructor(message: string, status?: number, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

interface RpcResult {
  ok: boolean
  value?: unknown
  error?: { code: string; message: string }
}

/** One unary Remote call. Throws ApiError on transport, auth, or Host failure. */
export async function rpc<T>(endpoint: string, args: unknown, signal?: AbortSignal): Promise<T> {
  const rpcId = crypto.randomUUID()
  const response = await fetch(`/api/${endpoint}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ type: 'client-request', rpcId, method: endpoint, payload: { args } }),
    signal,
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new ApiError(body.trim() || `HTTP ${response.status}`, response.status)
  }
  const envelope = (await response.json()) as { type?: string; rpcId?: string; result?: RpcResult }
  if (envelope.type !== 'server-response' || envelope.rpcId !== rpcId || envelope.result === undefined) {
    throw new ApiError(`malformed response for ${endpoint}`)
  }
  const result = envelope.result
  if (!result.ok) throw new ApiError(result.error?.message ?? 'call failed', undefined, result.error?.code)
  return result.value as T
}

function muxUrl(): string {
  const url = new URL('/api/remote.mux', window.location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.href
}

/**
 * A stream's uplink: the caller passes this object in, and the stream fills in
 * `send` once its socket is open. Each value becomes one `item` frame, which is
 * how a stream with an input channel (the terminal) receives typing.
 */
export interface StreamUplink {
  send: (value: unknown) => void
}

/**
 * Open one logical Remote stream and yield its items until the Host ends it,
 * the socket closes, or `signal` aborts. Throws ApiError on a Host error frame.
 */
export async function* openStream<T>(
  endpoint: string,
  args: unknown,
  signal: AbortSignal,
  uplink?: StreamUplink,
): AsyncGenerator<T> {
  const socket = new WebSocket(muxUrl())
  const streamId = crypto.randomUUID()
  const inbox: unknown[] = []
  let wake: (() => void) | undefined
  let failure: unknown
  let ended = false

  const nudge = (): void => {
    const fn = wake
    wake = undefined
    fn?.()
  }

  socket.addEventListener('open', () => {
    socket.send(JSON.stringify({ type: 'open', streamId, endpoint, payload: { args } }))
    if (uplink !== undefined) {
      uplink.send = (value: unknown) => {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'item', streamId, value }))
        }
      }
    }
  })
  socket.addEventListener('message', (event: MessageEvent) => {
    if (typeof event.data !== 'string') return
    let frame: { type?: string; streamId?: string; value?: unknown; error?: { code: string; message: string } }
    try {
      frame = JSON.parse(event.data)
    } catch {
      failure = new ApiError(`invalid stream frame on ${endpoint}`)
      nudge()
      return
    }
    if (frame.streamId !== streamId) return
    if (frame.type === 'item') {
      inbox.push(frame.value)
      nudge()
      return
    }
    if (frame.type === 'error') {
      failure = new ApiError(frame.error?.message ?? `stream failed: ${endpoint}`, undefined, frame.error?.code)
      nudge()
      return
    }
    if (frame.type === 'end') {
      ended = true
      nudge()
    }
  })
  socket.addEventListener('error', () => {
    failure = failure ?? new ApiError(`stream socket failed: ${endpoint}`)
    nudge()
  })
  socket.addEventListener('close', () => {
    ended = true
    nudge()
  })

  const abort = (): void => {
    ended = true
    nudge()
  }
  signal.addEventListener('abort', abort, { once: true })

  try {
    while (true) {
      if (inbox.length > 0) {
        yield inbox.shift() as T
        continue
      }
      if (failure !== undefined) throw failure
      if (ended || signal.aborted) return
      await new Promise<void>((resolve) => {
        wake = resolve
      })
    }
  } finally {
    signal.removeEventListener('abort', abort)
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'cancel', streamId }))
    }
    socket.close(1000, 'client closed')
  }
}

/** True when the call was refused because this page has no valid cookie yet. */
export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401
}

export function errorText(error: unknown): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error) return error.message
  return String(error)
}
