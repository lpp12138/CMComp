import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { setImmediate as settle } from 'node:timers/promises'
import { createApp } from '../server.mjs'
import { createBridge } from '../agent/bridge.mjs'
import { connectBridge } from '../src/bridge.js'

const path = '/api/agent/bridge/'
const key = 'Bearer stress-fixture'
const list = { name: 'list_items' }
const encoder = new TextEncoder()
const frame = (body) => 'data: ' + JSON.stringify(body) + '\n\n'

// Simulate uploads arriving faster than the current browser can drain them.
// Check admission before parse, not just the final number of dispatched calls.
test('32 slots include partial uploads; overload avoids reading bodies and never blocks replies', async (t) => {
  const server = createBridge()
  t.after(() => server.close())
  const messages = []
  let parsed = 0
  async function request(action, body, token = key) {
    const req = {
      method: action === 'listen' ? 'GET' : 'POST',
      headers: { authorization: token },
      resume() {},
    }
    const res = Object.assign(new EventEmitter(), {
      writeHead() {}, end() {},
      write(line) {
        if (line.startsWith('data: ')) messages.push(JSON.parse(line.slice(6)))
      },
    })
    await server.handle(req, res, path + action, (status, data) => {
      Object.assign(res, { status, data })
    }, () => {
      if (action === 'call') parsed++
      return body
    })
    return res
  }
  const stream = await request('listen')
  const slow = Promise.withResolvers()
  const first = request('call', slow.promise)
  const wave = await Promise.all(Array.from({ length: 511 }, () => request('call', list)))
  const accepted = wave.filter(r => !r.status)
  assert.equal(parsed, 32)
  assert.equal(accepted.length, 31)
  assert.equal(wave.filter(r => r.status === 429).length, 480)
  assert.equal(messages.length, 31)
  const other = 'Bearer isolated'
  await request('listen', null, other)
  assert.equal((await request('call', list, other)).status, undefined)
  assert.equal((await request('reply', { id: messages[0].id, result: 1 }, other)).data.accepted, false)
  assert.equal((await request('reply', { id: messages[0].id, result: 1 })).data.accepted, true)
  stream.writableNeedDrain = true
  assert.equal((await request('call', list)).status, 429)
  assert.equal(parsed, 33)
  slow.resolve(list)
  assert.equal((await first).status, 429)
  stream.writableNeedDrain = false
  await assert.rejects(request('call', Promise.reject(Error('body closed'))), /body closed/)
  const rest = await Promise.all([request('call', list), request('call', list)])
  assert.ok(rest.every(r => !r.status))
  assert.equal((await request('call', list)).status, 429)
  stream.emit('close')
  assert.equal(accepted[0].status, 200)
  assert.ok(accepted.slice(1).every(r => r.status === 503))
})

async function browser(t, dispatch, deliver) {
  let send
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.pathname.endsWith('/reply')) return deliver(options)
    return new Response(new ReadableStream({
      start(controller) {
        send = data => controller.enqueue(data)
        options.signal.addEventListener('abort', () => controller.error(options.signal.reason))
      },
    }))
  })
  t.after(connectBridge('test', dispatch, () => {}, 'http://localhost'))
  await settle()
  return send
}

test('coalesced cancellation bypasses dispatch, and split UTF-8 frames preserve IDs and data', async t => {
  const writes = []
  const results = []
  const send = await browser(t, (name, args) => {
    writes.push(name)
    return args
  }, ({ body }) => {
    results.push(JSON.parse(body))
    return new Response('{}')
  })
  const cancel = Array.from({ length: 32 }, (_, i) =>
    frame({ id: 'c' + i, name: 'set_mark', args: { id: 'b', marked: false } }) + frame({ cancel: 'c' + i }),
  ).join('')
  send(encoder.encode(cancel))
  const value = 'お品書き🎴'.repeat(12000)
  const data = encoder.encode(frame({ id: 'kept', name: 'get_circle', args: { id: value } }))
  for (let i = 0; i < data.length; i += 127) send(data.subarray(i, i + 127))
  await settle()
  assert.deepEqual(writes, ['get_circle'])
  assert.deepEqual(results, [{ id: 'kept', result: { id: value } }])
})

test('reply size limit accounts for multibyte text without blocking unrelated tools', async t => {
  const replies = []
  const send = await browser(t, (_, { size }) => '単'.repeat(size), ({ body }) => {
    replies.push(JSON.parse(body))
    return new Response('{}')
  })
  const size = Math.floor((256 * 1024 - JSON.stringify({ id: 'a', result: '' }).length) / 3)
  send(encoder.encode(['a','b','c'].map((id, i) => frame({
    id, name: 'discover_circles', args: { size: [size, size + 1, 400000][i] },
  })).join('')))
  await settle()
  assert.equal(replies[0].result.length, size)
  for (const reply of replies.slice(1)) assert.match(reply.error, /limit.*offset/)
  assert.equal(replies.length, 3)
})

test('loopback bridge handles 32 blocked calls, cancellations, overload recovery and disconnect', { timeout: 15000 }, async t => {
  const server = createApp(undefined, { CMCOMP_MODE: 'web' }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  const online = Promise.withResolvers()
  const full = Promise.withResolvers()
  const cancelled = Promise.withResolvers()
  const seen = new Set()
  let aborts = 0
  const stop = connectBridge('stress-fixture', (_, args, signal) => {
    if (args.id.startsWith('fast')) return args
    seen.add(args.id)
    if (seen.size === 32) full.resolve()
    return new Promise(resolve => signal.addEventListener('abort', () => {
      if (++aborts === 16) cancelled.resolve()
      resolve()
    }))
  }, connected => connected && online.resolve(), base)
  t.after(() => {
    stop()
    server.close()
    server.closeAllConnections()
  })
  await online.promise
  async function call(id, signal) {
    const response = await fetch(base + path + 'call', {
      headers: { Authorization: key, 'Content-Type': 'application/json' },
      method: 'POST', body: JSON.stringify({ name: 'get_circle', args: { id } }), signal,
    })
    return { status: response.status, body: await response.json() }
  }
  const controllers = Array.from({ length: 32 }, () => new AbortController())
  const batch = controllers.map((controller, index) => call(String(index), controller.signal))
  const completed = Promise.allSettled(batch)
  await full.promise
  assert.equal((await call('overload')).status, 429)
  for (const ctrl of controllers.slice(0, 16)) ctrl.abort()
  await cancelled.promise
  const wave = await Promise.all(Array.from({ length: 16 }, (_, i) => call('fast' + i)))
  assert.deepEqual(wave.map(r => r.body.result.id), wave.map((_, i) => 'fast' + i))
  stop()
  const results = await completed
  assert.ok(results.slice(0, 16).every(r => r.reason?.name === 'AbortError'))
  assert.ok(results.slice(16).every(r => r.value?.status === 503))
  assert.equal(aborts, 32)
  assert.equal(seen.size, 32)
})

test('stalled ACK retries only delivery while another dispatch stays alive', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sent = []
  const invoked = []
  let peer, ack, release
  const send = await browser(t, (name, args, signal) => {
    invoked.push(name)
    if (name === 'web_search') {
      peer = signal
      return new Promise(resolve => { release = resolve })
    }
    return { updated: 1 }
  }, ({ body, signal }) => {
    sent.push(body)
    if (sent.length === 1) {
      ack = signal
      return new Promise((_, reject) => signal.addEventListener('abort', reject))
    }
    return new Response('{}')
  })
  send(encoder.encode(frame({ id: 'apply', name: 'update_menu' }) +
    frame({ id: 'peer', name: 'web_search' })))
  await settle()
  t.mock.timers.tick(15000)
  await settle()
  assert.ok(ack.aborted)
  assert.equal(peer.aborted, false)
  assert.equal(sent.length, 2)
  assert.equal(sent[0], sent[1])
  release({ results: [] })
  await settle()
  assert.equal(sent.length, 3)
  assert.deepEqual(invoked, ['update_menu', 'web_search'])
})

test('HTTP receipt failures retry only transient responses once, without replaying writes', async t => {
  for (const statuses of [[500, 200], [502, 200], [503, 200], [504, 200], [502, 503], [400], [501]]) {
    await t.test(statuses.join(' then '), async t => {
      const sent = []
      let peer, writes = 0
      const send = await browser(t, (name, args, signal) => {
        if (name === 'web_search') {
          peer = signal
          return new Promise(resolve => signal.addEventListener('abort', () => resolve()))
        }
        writes++
        return { updated: 1 }
      }, ({ body }) => {
        sent.push(body)
        return new Response('{}', { status: statuses[sent.length - 1] })
      })
      send(encoder.encode(frame({ id: 'apply', name: 'update_menu' }) +
        frame({ id: 'peer', name: 'web_search' })))
      await settle()
      assert.equal(writes, 1)
      assert.equal(sent.length, statuses.length)
      assert.equal(new Set(sent).size, 1)
      assert.equal(JSON.parse(sent[0]).id, 'apply')
      assert.equal(peer.aborted, statuses.at(-1) !== 200)
    })
  }
})
