import test from 'node:test'
import assert from 'node:assert/strict'
import { connectBridge } from '../src/bridge.js'

async function runBridge(t, listen) {
  const events = []
  const timers = new Set()
  t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
    const timer = { callback, delay }
    timers.add(timer)
    return timer
  })
  t.mock.method(globalThis, 'clearTimeout', timer => timers.delete(timer))
  const fetch = t.mock.method(globalThis, 'fetch', listen)
  const stop = connectBridge('test', () => {}, (ok, detail) => events.push({ ok, detail }), 'https://example.test')
  t.after(stop)
  await new Promise(resolve => setImmediate(resolve))
  return { events, timers, fetch, stop }
}

for (const [reason, body] of [
  ['missing body', null],
  ['missing getReader', {}],
  ['missing read', { getReader: () => ({}) }],
  ['unsupported reader', { getReader() { throw new DOMException('unsupported', 'NotSupportedError') } }],
]) {
  test('MCP stops on unavailable stream support: ' + reason, async t => {
    const { events, timers, fetch } = await runBridge(t, async () => ({ ok: true, body }))
    assert.deepEqual(events.map(event => event.ok), [false])
    assert.match(events[0].detail, /不支持/)
    assert.equal(timers.size, 0)
    assert.ok(fetch.mock.calls[0].arguments[1].signal.aborted)
  })
}

test('a locked reader retries and only a usable stream reports connected', async t => {
  let stream
  const body = new ReadableStream({ start(controller) { stream = controller } })
  const lock = body.getReader()
  const { events, timers, stop } = await runBridge(t, async () => ({ ok: true, body }))
  assert.deepEqual(events.map(event => event.ok), [false])
  assert.deepEqual([...timers].map(timer => timer.delay), [3000])
  lock.releaseLock()
  const [retry] = timers
  timers.delete(retry)
  const connected = retry.callback()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(events.map(event => event.ok), [false, true])
  assert.equal(body.locked, true)
  stop()
  stream.close()
  await connected
  assert.equal(timers.size, 0)
})

test('disconnecting before a delayed response prevents stale status updates', async t => {
  let resolve
  const response = new Promise(done => { resolve = done })
  const { events, timers, stop } = await runBridge(t, () => response)
  stop()
  resolve({ ok: true, body: {} })
  await new Promise(done => setImmediate(done))
  assert.deepEqual(events, [])
  assert.equal(timers.size, 0)
})

for (const [target, method] of [[AbortSignal, 'any'], [AbortSignal.prototype, 'throwIfAborted']]) {
  test('MCP requires reply transport support for ' + method, async t => {
    const descriptor = Object.getOwnPropertyDescriptor(target, method)
    Object.defineProperty(target, method, { value: undefined })
    t.after(() => Object.defineProperty(target, method, descriptor))
    const { events, timers } = await runBridge(t, async () => ({ ok: true, body: new ReadableStream() }))
    assert.deepEqual(events.map(event => event.ok), [false])
    assert.match(events[0].detail, /不支持/)
    assert.equal(timers.size, 0)
  })
}
