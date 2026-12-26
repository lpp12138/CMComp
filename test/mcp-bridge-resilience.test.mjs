import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { setImmediate as settle } from 'node:timers/promises'
import { createBridge } from '../agent/bridge.mjs'
import { connectBridge } from '../src/bridge.js'

function server(t) {
  const bridge = createBridge()
  t.after(() => bridge.close())
  return async (action, body) => {
    const res = Object.assign(new EventEmitter(), {
      messages: [],
      writeHead() {},
      write(line) {
        if (line.startsWith('data: ')) this.messages.push(JSON.parse(line.slice(6)))
      },
      end() {},
    })
    const req = {
      headers: { authorization: 'Bearer test' },
      method: action === 'listen' ? 'GET' : 'POST',
    }
    await bridge.handle(req, res, '/api/agent/bridge/' + action, (status, data) => {
      res.status = status
      res.data = data
    }, () => body)
    return res
  }
}

test('menu scans outlive normal reads and timeout cancels only the expired call', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const request = server(t)
  const stream = await request('listen')
  const group = await request('call', { name: 'find_group_menus' })
  const read = await request('call', { name: 'list_items' })
  const web = await request('call', { name: 'web_search', args: { query: 'C109' } })
  const discovery = await request('call', { name: 'discover_circles', args: { query: 'C109' } })
  const [first, second, third, fourth] = stream.messages
  t.mock.timers.tick(60000)
  assert.equal(read.status, 504)
  assert.equal(group.status, undefined)
  assert.equal(web.status, undefined)
  assert.deepEqual(stream.messages.at(-1), { cancel: second.id })
  assert.equal((await request('reply', { id: second.id })).data.accepted, false)
  assert.equal((await request('reply', { id: third.id, result: 5 })).data.accepted, true)
  assert.equal(web.data.result, 5)
  t.mock.timers.tick(239999)
  assert.equal(group.status, undefined)
  assert.equal(discovery.status, undefined)
  t.mock.timers.tick(1)
  assert.equal(group.status, 504)
  assert.equal(discovery.status, 504)
  assert.deepEqual(stream.messages.slice(-2), [{ cancel: first.id }, { cancel: fourth.id }])
})

test('backpressure rejects work before delivery and still accepts replies and cancellations', async (t) => {
  const request = server(t)
  const stream = await request('listen')
  const read = () => request('call', { name: 'list_items' })
  const pending = await Promise.all(Array.from({ length: 32 }, read))
  assert.equal((await read()).status, 429)
  assert.equal(stream.messages.length, 32)
  stream.writableNeedDrain = true
  pending[0].emit('close')
  assert.deepEqual(stream.messages.at(-1), { cancel: stream.messages[0].id })
  const reply = { id: stream.messages[1].id, result: 7 }
  assert.equal((await request('reply', reply)).data.accepted, true)
  assert.equal((await request('reply', reply)).data.accepted, false)
  assert.equal((await read()).status, 429)
  stream.writableNeedDrain = false
  const next = await read()
  stream.emit('close')
  assert.equal(next.status, 503)
  assert.equal(pending[1].data.result, 7)
})

test('a write in transit cannot land on a reconnected window', async (t) => {
  const request = server(t)
  const stream = await request('listen')
  const body = Promise.withResolvers()
  const write = request('call', body.promise)
  stream.emit('close')
  const replacement = await request('listen')
  body.resolve({ name: 'set_mark', args: { id: 'old', marked: false } })
  assert.equal((await write).status, 503)
  assert.deepEqual(replacement.messages, [])
})

async function browser(t, dispatch, reply) {
  const streams = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.pathname.endsWith('/reply')) return reply(JSON.parse(options.body), options.signal)
    const body = new ReadableStream({
      start(controller) {
        streams.push((message) => {
          const line = message ? 'data: ' + JSON.stringify(message) : ': keepalive'
          controller.enqueue(new TextEncoder().encode(line + '\n\n'))
        })
        options.signal.addEventListener('abort', () => controller.error(options.signal.reason))
      },
    })
    return new Response(body)
  })
  const stop = connectBridge('test', dispatch, () => {}, 'http://localhost')
  t.after(stop)
  await settle()
  return streams
}

test('a missed heartbeat cancels stuck calls and reconnects without replay', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const signals = []
  const streams = await browser(t, (_, __, signal) => {
    signals.push(signal)
    return new Promise(() => {})
  })
  streams[0]({ id: 'hold', name: 'scan_menus' })
  await settle()
  t.mock.timers.tick(45000)
  streams[0]()
  await settle()
  t.mock.timers.tick(45000)
  assert.equal(signals[0].aborted, false)
  t.mock.timers.tick(15000)
  await settle()
  assert.equal(signals[0].aborted, true)
  t.mock.timers.tick(3000)
  await settle()
  assert.equal(streams.length, 2)
  assert.equal(signals.length, 1)
})

test('a cancelled reply, lost ACK, or invalid result does not re-run writes or abort peers', async (t) => {
  const calls = []
  const replies = []
  let inFlight
  const [send] = await browser(t, (name) => {
    calls.push(name)
    return name === 'bad' ? 1n : { ok: true }
  }, async (body, signal) => {
    replies.push(body)
    if (body.id === 1) {
      inFlight = signal
      return new Promise((_, reject) => signal.addEventListener('abort', reject))
    }
    if (body.id === 2 && replies.length === 2) throw Error('lost ACK')
    return new Response('{}')
  })
  send({ id: 1, name: 'get_circle' })
  await settle()
  send({ cancel: 1 })
  await settle()
  assert.equal(inFlight.aborted, true)
  send({ id: 2, name: 'set_mark' })
  await settle()
  send({ id: 3, name: 'bad' })
  await settle()
  assert.deepEqual(calls, ['get_circle', 'set_mark', 'bad'])
  assert.deepEqual(replies.map((r) => r.id), [1, 2, 2, 3])
  assert.deepEqual(replies[1], replies[2])
  assert.match(replies[3].error, /JSON/)
})
