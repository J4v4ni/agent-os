// What the transcript shows: the route each turn ran on, what compaction did,
// and how an approval is answered.

import './stubs.ts'
import { equal, includes, ok, suite, test } from './harness.ts'
import { installFakeHost } from './fake-host.ts'
import { Workbench, toolArgsForCall } from '../src/workbench.ts'
import type { WorkbenchState } from '../src/workbench.ts'
import type { FollowFrame, SessionEvent } from '../src/api/types.ts'

suite('transcript: what the page shows and how it answers')

const host = installFakeHost()
const store = new Workbench()

interface Internals {
  state: WorkbenchState
  clientId?: string
  applyFollowFrame(frame: FollowFrame): void
  onWaterfall(frame: {
    type: 'waterfall'
    event: string
    eventId: string
    agentId: string
    request: Record<string, unknown>
  }): void
}

const internal = store as unknown as Internals

const reset = (): void => {
  internal.state = {
    ...internal.state,
    activeId: 'ses_test',
    items: [],
    approvals: [],
    autoAllow: [],
    diagnostics: [],
    notice: undefined,
  }
  host.reset()
}

const event = (type: string, seq: number, data: unknown): SessionEvent => ({
  type,
  seq,
  time: seq,
  data,
})

const notices = () =>
  internal.state.items.filter((item) => item.kind === 'notice') as Extract<
    WorkbenchState['items'][number],
    { kind: 'notice' }
  >[]

test('an assistant message carries the route that produced it', () => {
  reset()
  internal.applyFollowFrame({
    type: 'event',
    event: event('assistant/message', 1, {
      message: {
        content: [{ type: 'text', text: 'done' }],
        source: { provider: 'google', model: 'gemini-2.5-pro' },
      },
    }),
  })
  const assistant = internal.state.items.find((item) => item.kind === 'assistant')
  ok(assistant?.kind === 'assistant', 'the message is an assistant item')
  if (assistant?.kind !== 'assistant') return
  equal(assistant.model, { provider: 'google', model: 'gemini-2.5-pro' }, 'the route is recorded')
})

test('an assistant message without a route carries none', () => {
  reset()
  internal.applyFollowFrame({
    type: 'event',
    event: event('assistant/message', 1, { message: { content: [{ type: 'text', text: 'done' }] } }),
  })
  const assistant = internal.state.items.find((item) => item.kind === 'assistant')
  ok(assistant?.kind === 'assistant', 'the message is an assistant item')
  if (assistant?.kind !== 'assistant') return
  ok(assistant.model === undefined, 'no route is claimed')
})

test('a compaction is printed instead of passing for a memory', () => {
  reset()
  internal.applyFollowFrame({
    type: 'event',
    event: event('compaction/summary', 7, { shadowedTokenCount: 12345, shadowedSeqs: [1, 2, 3] }),
  })
  const notice = notices()[0]
  ok(notice !== undefined, 'a line was printed')
  includes(String(notice?.text), '12,345 tokens', 'the size is named')
  includes(String(notice?.text), '3 earlier events', 'the count is named')
})

test('a failed compaction is printed as an error', () => {
  reset()
  internal.applyFollowFrame({
    type: 'event',
    event: event('compaction/end', 8, { error: 'the summary model refused' }),
  })
  const notice = notices()[0]
  ok(notice?.level === 'error', 'the line is an error')
  includes(String(notice?.text), 'the summary model refused', 'the reason is quoted')
})

test('an approval lists the tool and waits for a decision', () => {
  reset()
  internal.onWaterfall({
    type: 'waterfall',
    event: 'approval/request',
    eventId: 'ev1',
    agentId: 'ses_test',
    request: { toolName: 'write_file', reason: 'The agent wants to write a file.', callId: 'call-7' },
  })
  equal(internal.state.approvals.length, 1, 'one approval is pending')
  equal(internal.state.approvals[0]?.toolName, 'write_file', 'the tool is named')
  equal(internal.state.approvals[0]?.callId, 'call-7', 'the call is named')
  ok(internal.state.approvals[0]?.answered === undefined, 'nothing was decided yet')
})

test('a session rule answers the call and says so', async () => {
  reset()
  internal.clientId = 'client-1'
  store.allowToolForSession('write_file')
  host.answer('$events/result', {})
  internal.onWaterfall({
    type: 'waterfall',
    event: 'approval/request',
    eventId: 'ev2',
    agentId: 'ses_test',
    request: { toolName: 'write_file', callId: 'call-8' },
  })
  await Promise.resolve()
  equal(internal.state.approvals.length, 0, 'the approval never reached the list')
  const answered = host.callsTo('$events/result')[0]
  equal(answered?.args.outcome, { kind: 'result', value: 'allowed-once' }, 'the Host was told to allow it')
  ok(
    notices().some((notice) => String(notice.text).includes('Auto-approved write_file')),
    'the automatic approval is printed',
  )
})

test('revoking the rule makes the next call ask again', () => {
  reset()
  store.allowToolForSession('write_file')
  store.disallowTool('write_file')
  internal.onWaterfall({
    type: 'waterfall',
    event: 'approval/request',
    eventId: 'ev3',
    agentId: 'ses_test',
    request: { toolName: 'write_file', callId: 'call-9' },
  })
  equal(internal.state.approvals.length, 1, 'the approval reached the list')
})

test('the arguments of a call are found by its call id', () => {
  reset()
  internal.applyFollowFrame({
    type: 'event',
    event: event('assistant/message', 1, {
      message: {
        content: [
          { type: 'tool-call', id: 'call-7', name: 'write_file', arguments: '{"path":"a.txt"}' },
        ],
      },
    }),
  })
  equal(
    toolArgsForCall(internal.state.items, 'call-7'),
    '{"path":"a.txt"}',
    'the arguments are joined on the call id',
  )
  ok(toolArgsForCall(internal.state.items, 'call-none') === undefined, 'an unknown call has no arguments')
  ok(toolArgsForCall(internal.state.items, undefined) === undefined, 'a request without a call id has none')
})

test('host session/title event updates the open session title', () => {
  reset()
  internal.applyFollowFrame({
    type: 'event',
    event: event('session/title', 1, { title: 'Fix login bug in auth' }),
  })
  equal(internal.state.title, 'Fix login bug in auth', 'host LLM title is applied to state')
})
