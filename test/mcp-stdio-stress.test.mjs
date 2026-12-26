import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const limits = { timeout: 15000 }
const modern = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' }
const frame = (id, method = 'ping', params) =>
  JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'
const call = (id, name = 'get_context', args = {}) =>
  frame(id, 'tools/call', { name, arguments: args, _meta: modern })

async function client(t, reply = () => assert.fail('unexpected HTTP request')) {
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req.setEncoding('utf8')) body += chunk
    reply(JSON.parse(body), res)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const proc = spawn(process.execPath, [fileURLToPath(new URL('../agent/mcp.mjs', import.meta.url))], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...process.env,
      CMCOMP_BRIDGE_KEY: 'synthetic-stress-session',
      CMCOMP_URL: 'http://127.0.0.1:' + server.address().port,
    },
  })
  t.after(() => {
    proc.kill()
    server.close()
    server.closeAllConnections()
  })
  let lines
  // Deliberately attach the stdout reader only when the client is ready.
  const read = async () => {
    lines ??= createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
    const { value, done } = await lines.next()
    assert.equal(done, false, 'unexpected end of MCP stdout')
    return JSON.parse(value)
  }
  return { proc, read, send: data => proc.stdin.write(data) }
}

test('stdio caps in-flight calls, still serves controls and cancels without replay', limits, async t => {
  const held = []
  const full = Promise.withResolvers()
  const cancelled = Promise.withResolvers()
  const { send, read } = await client(t, ({ name, args }, res) => {
    assert.equal(name, 'get_circle')
    held.push({ id: +args.id, res })
    if (args.id === '0') res.once('close', cancelled.resolve)
    if (held.length === 32) full.resolve()
  })
  send(Array.from({ length: 32 }, (_, id) => call(id, 'get_circle', { id: String(id) })).join(''))
  await full.promise
  send(call(32, 'set_mark', { id: '0', marked: false }) + frame(0) + frame(33))
  const busy = await read()
  assert.equal(busy.id, 32)
  assert.equal(busy.result.resultType, 'complete')
  assert.equal(busy.result.isError, true)
  assert.match(busy.result.content[0].text, /未发送/)
  assert.equal((await read()).error.code, -32600)
  assert.equal((await read()).id, 33)
  send(frame(undefined, 'notifications/cancelled', { requestId: 0 }))
  await cancelled.promise
  for (const { id, res } of held.reverse()) if (id) res.end(JSON.stringify({ result: { id } }))
  const ids = new Set()
  while (ids.size < 31) {
    const { id, result } = await read()
    assert.equal(result.structuredContent.id, id)
    assert.notEqual(id, 0)
    ids.add(id)
  }
  send(frame('done'))
  assert.equal((await read()).id, 'done')
  assert.equal(held.length, 32)
})

test('stdio pauses dispatch behind a slow consumer and preserves escaped IDs and metadata versions', limits, async t => {
  let draining = false
  const { proc, send, read } = await client(t, (_, res) => {
    assert.equal(draining, true, 'server dispatched past the blocked output pipe')
    res.end('{"result":{"ok":true}}')
  })
  const count = 384
  const idAt = i => '第"\\\n' + i
  const ready = once(proc.stdout, 'readable')
  send(Array.from({ length: count }, (_, i) =>
    frame(idAt(i), 'tools/list', i % 2 ? { _meta: modern } : {})).join('') + call('last'))
  await ready
  await new Promise(resolve => setTimeout(resolve, 100))
  draining = true
  for (let i = 0; i < count; i++) {
    const { id, result } = await read()
    assert.equal(id, idAt(i))
    assert.ok(result.tools.some(tool => tool.name === 'find_group_menus'))
    assert.equal(result.resultType, i % 2 ? 'complete' : undefined)
  }
  assert.equal((await read()).id, 'last')
})

test('stdio drops oversized frames, malformed UTF-8 and deeply nested invalid versions then resynchronizes', limits, async t => {
  const { send, read } = await client(t)
  send('{"jsonrpc":"2.0","id":1,"method":"ping","extra":"')
  for (let i = 0; i < 65; i++) send('x'.repeat(32768))
  send('"}\n')
  send(Buffer.concat([Buffer.from('{"id":"'), Buffer.of(0xff), Buffer.from('","jsonrpc":"2.0","method":"ping"}\n')]))
  send('{"jsonrpc":"2.0","id":2,"method":"ping","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":' +
    '['.repeat(15000) + '0' + ']'.repeat(15000) + '}}}\n')
  assert.equal((await read()).error.code, -32600)
  assert.equal((await read()).error.code, -32700)
  assert.equal((await read()).error.code, -32602)
  const bytes = Buffer.from(frame('星📖').replace('\n', '\r\n'))
  for (const byte of bytes) send(Buffer.of(byte))
  assert.equal((await read()).id, '星📖')
})

test('stdio bounds streamed replies in bytes, protects long writes and preserves a near-limit UTF-8 response', limits, async t => {
  let requests = 0
  const value = '日'.repeat(87000)
  const { send, read } = await client(t, (_, res) => {
    requests++
    res.write('{"result":{"value":"')
    if (requests === 1) res.write('文'.repeat(10000))
    res.write(value)
    res.end('"}}')
  })
  send(call('write', 'set_mark', { id: 'x', marked: true }))
  const failed = await read()
  assert.equal(failed.result.isError, true)
  assert.match(failed.result.content[0].text, /256 KiB.*回读/)
  send(call('read'))
  const { result } = await read()
  assert.equal(result.structuredContent.value, value)
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  assert.equal(requests, 2)
})

test('stdio exits cleanly when the client closes its reader during a burst', limits, async t => {
  const { proc, send } = await client(t)
  const exit = once(proc, 'exit')
  const ready = once(proc.stdout, 'readable')
  send(Array.from({ length: 250 }, (_, i) => frame(i, 'tools/list')).join(''))
  await ready
  proc.stdout.destroy()
  assert.equal((await exit)[0], 0)
})
