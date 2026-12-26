import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const key = 'synthetic-bridge-secret'
const meta = (version) => ({ 'io.modelcontextprotocol/protocolVersion': version })
const modern = meta('2026-07-28')

// Exercise the real stdio process with an independently controlled HTTP peer.
async function setup(t, handle) {
  const server = createServer(async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer ' + key)
    let body = ''
    for await (const chunk of req.setEncoding('utf8')) body += chunk
    const response = handle(JSON.parse(body), res)
    if (!res.writableEnded) res.end(JSON.stringify(response))
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const child = spawn(process.execPath, [fileURLToPath(new URL('../agent/mcp.mjs', import.meta.url))], {
    env: {
      ...process.env,
      CMCOMP_BRIDGE_KEY: key,
      CMCOMP_URL: 'http://127.0.0.1:' + server.address().port,
    },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  t.after(() => {
    child.kill()
    server.close()
    server.closeAllConnections()
  })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const receive = async () => JSON.parse((await lines.next()).value)
  const rpc = (id, method, params) => {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    return receive()
  }
  let id = 0
  const call = async (name, args, _meta) => {
    const response = await rpc(++id, 'tools/call', { name, arguments: args, _meta })
    assert.equal(response.id, id)
    assert.equal(response.error, undefined)
    return response.result
  }
  return { rpc, receive, call }
}

test(
  'MCP structured results match text and respect negotiated object and array support',
  { timeout: 8000 },
  async (t) => {
    const page = { total: 1, results: [{ id: 'c-1', name: 'お品書き\n测试' }] }
    const { rpc, call } = await setup(t, ({ name }) => ({
      result: name === 'list_items' ? page.results : page,
    }))
    await rpc('a', 'initialize', { protocolVersion: '2025-03-26' })
    const old = await call('search_circles', {})
    assert.deepEqual(JSON.parse(old.content[0].text), page)
    assert.ok(!('structuredContent' in old))
    await rpc('b', 'initialize', { protocolVersion: '2025-11-25' })
    const recent = await call('search_circles', {})
    assert.deepEqual(recent.structuredContent, page)
    assert.deepEqual(JSON.parse(recent.content[0].text), page)
    const array = await call('list_items', {}, meta('2025-06-18'))
    assert.ok(!('structuredContent' in array))
    assert.deepEqual(JSON.parse(array.content[0].text), page.results)
    const latest = await call('list_items', {}, modern)
    assert.deepEqual(latest.structuredContent, page.results)
    assert.equal(latest.resultType, 'complete')
    assert.ok(!('cacheScope' in latest))
    assert.ok(!('ttlMs' in latest))
    assert.deepEqual(JSON.parse(latest.content[0].text), page.results)
  },
)

test(
  'MCP 2026 clients can cache static discovery and list results only',
  { timeout: 8000 },
  async (t) => {
    const { rpc } = await setup(t, () => assert.fail('unexpected dispatch'))
    for (const method of ['server/discover', 'tools/list', 'prompts/list']) {
      const { result } = await rpc(method, method, { _meta: modern })
      assert.equal(result.resultType, 'complete')
      assert.ok(Number.isInteger(result.ttlMs) && result.ttlMs > 0)
      assert.equal(result.cacheScope, 'public')
    }
    const legacy = (await rpc('legacy', 'tools/list')).result
    assert.ok(!('ttlMs' in legacy))
    assert.ok(!('cacheScope' in legacy))
    assert.ok(!('resultType' in legacy))
  },
)

test(
  'MCP reports actionable field paths and rejects malformed envelopes before dispatch',
  { timeout: 8000 },
  async (t) => {
    const { rpc, call } = await setup(t, () => assert.fail('invalid call dispatched'))
    const rows = [
      { name: 'book', price: 1200, quantity: 2 },
      { name: 'name', price: -1, quantity: 1 },
    ]
    for (const [name, args, pattern] of [
      ['add_items', { boothId: 'private', rows }, /rows\[1\]\.price.*minimum/],
      ['scan_menus', { apply: 'false' }, /apply.*boolean/],
      ['search_circles', { private: 'private' }, /未知字段.*query/],
      ['get_circle', {}, /缺少参数.*id/],
    ]) {
      const result = await call(name, args)
      assert.equal(result.isError, true)
      assert.match(result.content[0].text, pattern)
      assert.doesNotMatch(result.content[0].text, /private/)
      assert.ok(!('structuredContent' in result))
    }
    assert.equal((await rpc({}, 'tools/call', {})).error.code, -32600)
    assert.equal((await rpc('bad-params', 'tools/call', [])).error.code, -32602)
    const unsupported = await rpc('bad-version', 'tools/list', { _meta: meta('unknown') })
    assert.equal(unsupported.error.code, -32022)
    const discovery = await rpc('discovery', 'server/discover', { _meta: modern })
    assert.deepEqual(unsupported.error.data.supported, discovery.result.supportedVersions)
  },
)

test(
  'MCP reports elapsed time only with a progress token and separates progress from the response',
  { timeout: 8000 },
  async (t) => {
    const { rpc, receive, call } = await setup(t, () => ({ result: { results: [] } }))
    const progress = await rpc('search', 'tools/call', {
      name: 'web_search',
      arguments: { query: 'private' },
      _meta: { progressToken: 0 },
    })
    assert.equal(progress.method, 'notifications/progress')
    assert.equal(progress.id, undefined)
    assert.equal(progress.params.progressToken, 0)
    assert.equal(progress.params.progress, 0)
    assert.doesNotMatch(progress.params.message, /private/)
    const answer = await receive()
    assert.equal(answer.id, 'search')
    assert.equal(answer.result.isError, false)
    assert.equal((await call('web_search', { query: 'other' })).isError, false)
  },
)

test(
  'MCP handles redirects, HTML errors, malformed replies and lost write acknowledgments without retrying',
  { timeout: 8000 },
  async (t) => {
    let count = 0
    const { call } = await setup(t, (_body, res) => {
      switch (++count) {
        case 1:
          res.writeHead(307, { Location: '/unexpected' }).end()
          break
        case 2:
          res.writeHead(502).end('<html>' + key)
          break
        case 3:
          return {}
        case 4:
          return { error: '密钥错误 ' + key }
        default:
          return { result: { total: 0 } }
      }
    })
    for (const [index, expected] of [/HTTP 307/, /HTTP 502.*回读/, /响应无效/, /密钥错误/].entries()) {
      const result =
        index === 1
          ? await call('set_mark', { id: 'id', marked: true })
          : await call('search_circles', {})
      assert.equal(count, index + 1)
      assert.equal(result.isError, true)
      assert.match(result.content[0].text, expected)
      assert.ok(!JSON.stringify(result).includes(key))
    }
    assert.equal((await call('search_circles', {})).isError, false)
  },
)

test('MCP sends a public preview as an image block without duplicating bytes in text', async t => {
  const image = { type: 'image', mimeType: 'image/jpeg', data: '/9j/2Q==' }
  const { call } = await setup(t, ({args}) => ({
    result: {menuVerified:false, image: args.index === 2 ? {...image, type:'resource'} : image},
  }))
  const args = {url:'https://x.com/demo/status/123'}
  const result = await call('read_menu_image', args, modern)
  assert.deepEqual(result.structuredContent, {menuVerified:false})
  assert.deepEqual(result.content[1], image)
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  assert.equal((await call('read_menu_image', {...args,index:2}, modern)).isError, true)
})
