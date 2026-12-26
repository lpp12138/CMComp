import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createApp } from '../server.mjs'

// Use the built browser client, including its IndexedDB writes, SSE connection
// and workspace guard. Only the external post reader is held behind a gate.
test('MCP mixed load keeps independent reads and writes moving while one lookup is cancelled', {
  timeout: 30000,
}, async (t) => {
  if (!existsSync(new URL('../dist/index.html', import.meta.url))) return t.skip('Build the client first')
  const { chromium } = await import('playwright-core').catch(() => ({}))
  if (!chromium || !existsSync(chromium.executablePath())) return t.skip('Install Chromium first')
  const browser = await chromium.launch()
  const server = createApp(undefined, { CMCOMP_MODE: 'web' }).listen(0, '127.0.0.1')
  t.after(async () => {
    await browser.close()
    server.close()
    server.closeAllConnections()
  })
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  const key = crypto.randomUUID()
  const page = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block' })
  const errors = []
  page.setDefaultTimeout(12000)
  page.on('pageerror', e => errors.push(e.message))
  await page.route('https://**/*', route => route.abort())
  await page.goto(base)
  await page.locator('.cv-find').waitFor()
  await page.evaluate(async bridgeKey => {
    localStorage['cmcomp.agent'] = JSON.stringify({ enabled: true, writable: true, bridgeKey })
    localStorage['cmcomp.preference'] = JSON.stringify({ colors: [4] })
    const booths = Array.from({ length: 360 }, (_, n) => ({
      id: 'b' + n,
      hall: '东1', imageUrl: '', socialUrl: '',
      name: '月見社 ' + n,
      space: 'ア' + String(n % 40 + 1).padStart(2, '0') + 'a',
      day: n % 3 + 1,
      marked: true,
      color: n % 2 ? 4 : 2,
      menuUrl: n % 2 ? 'https://x.com/test/status/' + (1000 + n) : '',
    }))
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('cmcomp-personal', 1)
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const tx = open.result.transaction('workspace', 'readwrite')
        tx.objectStore('workspace').put({ event: 'C109', items: [], maps: {}, booths }, 'C109')
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error)
        open.result.close()
      }
    })
  }, key)
  const connected = page.waitForResponse(r => r.url() === base + '/api/agent/bridge/listen' && r.ok())
  await page.reload()
  await connected
  await page.locator('.cv-find').waitFor()
  await page.evaluate(() => {
    const upstream = window.fetch
    window.posts = {}
    window.fetch = (url, opts) => {
      if (String(url) !== '/api/agent/public-x-post') return upstream(url, opts)
      const { id } = JSON.parse(opts.body)
      const { signal } = opts
      return new Promise((resolve, reject) => {
        window.posts[id] = {
          signal,
          release: () => resolve(Response.json([{
            menuUrl: 'https://x.com/test/status/' + id,
            verified: true, handle: 'test', text: 'C109 お品書き', images: [],
          }])),
        }
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    }
  })

  const child = spawn(process.execPath, [fileURLToPath(new URL('../agent/mcp.mjs', import.meta.url))], {
    env: { ...process.env, CMCOMP_BRIDGE_KEY: key, CMCOMP_URL: base },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  t.after(() => child.kill())
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  function send(id, method, params) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  }
  const call = (id, name, args) => send(id, 'tools/call', { name, arguments: args })
  async function receive() {
    const { value, done } = await lines.next()
    assert.ok(!done, 'MCP exited before replying')
    const reply = JSON.parse(value)
    assert.equal(reply.jsonrpc, '2.0')
    assert.equal(reply.error, undefined)
    return reply
  }
  send(0, 'initialize', { protocolVersion: '2025-11-25' })
  assert.equal((await receive()).result.protocolVersion, '2025-11-25')
  send(undefined, 'notifications/initialized')
  // Similar-looking JSON-RPC IDs must not collide or cancel each other.
  call(42, 'verify_menu_post', { url: 'https://x.com/test/status/701' })
  call('42', 'verify_menu_post', { url: 'https://x.com/test/status/702' })
  await page.waitForFunction(() => window.posts[701] && window.posts[702])
  const started = performance.now()
  const rounds = 6
  const seen = { s: new Set(), r: new Set(), m: new Set() }
  for (let round = 0; round < rounds; round++) {
    const target = 'b' + round
    const ids = new Set()
    function enqueue(tag, name, args) {
      const id = tag + round
      ids.add(id)
      call(id, name, args)
    }
    enqueue('w', 'add_items', { boothId: target, rows: [{ name: '新刊 ' + round, quantity: 1, price: 500 }] })
    enqueue('x', 'add_items', { boothId: 'deleted', rows: [{ name: '拒绝', quantity: 1, price: 500 }] })
    enqueue('s', 'search_circles', { marked: true, day: 2, offset: round * 20, limit: 20 })
    enqueue('r', 'recommend_circles', { marked: true, day: 3, matchedOnly: true, offset: round * 10, limit: 10 })
    enqueue('m', 'list_saved_menus', { day: 1, marked: true, offset: round * 10, limit: 10 })
    enqueue('g', 'get_circle', { id: target })
    if (!round) send(undefined, 'notifications/cancelled', { requestId: 42 })
    while (ids.size) {
      const { id, result } = await receive()
      assert.ok(ids.delete(id), 'unexpected, duplicate or cancelled reply ' + id)
      if (id === 'x' + round) {
        assert.equal(result.isError, true)
        assert.match(result.content[0].text, /摊位/)
        continue
      }
      assert.equal(result.isError, false, result.content[0].text)
      const data = result.structuredContent
      assert.deepEqual(data, JSON.parse(result.content[0].text))
      if (id === 'w' + round || id === 'g' + round) {
        assert.equal(data.id, target)
        if (id[0] === 'w') assert.equal(data.ok, true)
        else assert.equal(data.name, '月見社 ' + round)
        continue
      }
      const [day, size, total] = { s: [2, 20, 120], r: [3, 10, 60], m: [1, 10, 60] }[id[0]]
      assert.equal(data.total, total)
      assert.equal(data.nextOffset, round === rounds - 1 ? null : (round + 1) * size)
      assert.equal(data.results.length, size)
      assert.ok(data.results.every(row => row.day === day && row.marked))
      const pageIds = seen[id[0]]
      for (const row of data.results) pageIds.add(row.id)
      assert.equal(pageIds.size, (round + 1) * size, 'duplicate or missing rows across pages')
      if (id[0] === 'r') assert.ok(data.results.every(row => row.color === 4 && row.reasons.length))
      if (id[0] === 'm') assert.ok(data.results.every(row => row.menuUrl))
    }
  }
  // Acceptance depends on completion order, not a machine-dependent latency threshold.
  t.diagnostic(`${rounds * 6} mixed calls with a blocked lookup: ${Math.round(performance.now() - started)} ms`)
  await page.waitForFunction(() => window.posts[701].signal.aborted)
  assert.equal(await page.evaluate(() => window.posts[702].signal.aborted), false)
  await page.evaluate(() => window.posts[702].release())
  const peer = await receive()
  assert.equal(peer.id, '42')
  assert.equal(peer.result.structuredContent.menuUrl, 'https://x.com/test/status/702')
  call('check', 'list_items', {})
  const check = await receive()
  assert.equal(check.id, 'check')
  const rows = JSON.parse(check.result.content[0].text)
  assert.deepEqual(rows.map(row => [row.boothId, row.name]).sort(),
    Array.from({ length: rounds }, (_, i) => ['b' + i, '新刊 ' + i]))
  child.stdin.end()
  assert.equal((await lines.next()).done, true, 'late or duplicate response')
  assert.deepEqual(errors, [])
})
