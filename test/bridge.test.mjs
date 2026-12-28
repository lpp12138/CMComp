import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { createApp } from '../server.mjs'
import { connectBridge } from '../src/bridge.js'

test('MCP rejects fallback pages before reporting connected and retries the local service', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const responses = [
    new Response('<html></html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
    new Response('Not found', { status: 404 }),
    Response.json({ error: '此密钥已连接其他窗口' }, { status: 409 }),
    new Response(new ReadableStream(), { headers: { 'Content-Type': 'Text/Event-Stream; charset=utf-8' } }),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  const events = []
  t.after(connectBridge('test', assert.fail, (...args) => events.push(args), 'http://localhost'))
  for (let i = 0; i < 4; i++) {
    if (i) t.mock.timers.tick(3000)
    await new Promise(resolve => setImmediate(resolve))
  }
  assert.deepEqual(events, [
    [false, '请在本机服务打开 CMComp'],
    [false, '请在本机服务打开 CMComp'],
    [false, '此密钥已连接其他窗口'],
    [true, 'MCP 已连接'],
  ])
})

async function setup(t, dispatch) {
  const server = createApp(undefined, { CMCOMP_MODE: 'web' }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  const key = 'cmcomp-test-bridge'
  const online = Promise.withResolvers()
  const stop = connectBridge(
    key,
    dispatch,
    (connected) => {
      if (connected) online.resolve()
    },
    base,
  )
  t.after(() => {
    stop()
    server.close()
  })
  await online.promise
  return { ...stdio(t, base, key), stop }
}

function stdio(t, base, key) {
  const app = spawn(process.execPath, [fileURLToPath(new URL('../agent/mcp.mjs', import.meta.url))], {
    env: { ...process.env, CMCOMP_BRIDGE_KEY: key, CMCOMP_URL: base },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  t.after(() => app.kill())
  const output = createInterface({ input: app.stdout })[Symbol.asyncIterator]()
  const receive = async () => JSON.parse((await output.next()).value)
  const send = (id, method, params) => {
    app.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  }
  const rpc = async (id, method, params) => {
    send(id, method, params)
    const response = await receive()
    assert.equal(response.id, id)
    assert.equal(response.jsonrpc, '2.0')
    return response.result
  }
  return { rpc, send, receive, app }
}

test(
  'MCP stdio initializes, discovers tools and prompts, and invokes the active client',
  { timeout: 8000 },
  async (t) => {
    const { rpc, send, app } = await setup(t, async (name, args) => {
      if (name === 'get_circle') throw Error('已删除')
      return { name, args }
    })
    const init = await rpc(1, 'initialize', { protocolVersion: '2025-11-25' })
    assert.deepEqual(init.capabilities, { tools: {}, prompts: {} })
    assert.equal(init.protocolVersion, '2025-11-25')
    assert.match(init.instructions, /禁止用浏览缓存/)
    send(undefined, 'notifications/initialized')
    const { tools } = await rpc(2, 'tools/list')
    assert.equal(new Set(tools.map(tool => tool.name)).size, tools.length)
    for (const name of ['get_context', 'discover_circles', 'find_group_menus', 'verify_menu_post'])
      assert.equal(tools.find(tool => tool.name === name).annotations.readOnlyHint, true)
    for (const name of ['search_circles', 'recommend_circles'])
      assert.match(tools.find((tool) => tool.name === name).description, /不用于发现新社团/)
    assert.ok(tools.some((t) => t.name === 'web_search'))
    assert.deepEqual(tools.find((t) => t.name === 'set_progress').inputSchema.required, [
      'id',
      'progress',
    ])
    assert.deepEqual(tools.find((t) => t.name === 'add_items').inputSchema.required, ['boothId', 'rows'])
    const { prompts } = await rpc(3, 'prompts/list')
    assert.equal(prompts.length, 2)
    for (const { name } of prompts) {
      const { messages } = await rpc(name, 'prompts/get', { name, arguments: { query: '和风' } })
      assert.match(messages[0].content.text, /和风/)
      if (name === 'filter_preferences') {
        assert.match(messages[0].content.text, /目录不可用时仅列网页候选/)
        assert.match(messages[0].content.text, /两者均不可用时说明限制并停止推荐/)
        assert.doesNotMatch(messages[0].content.text, /不可用时用 search_circles/)
      }
    }
    const data = { query: '日本語\n测试', day: 2, marked: false }
    const result = await rpc(4, 'tools/call', { name: 'search_circles', arguments: data })
    assert.deepEqual(JSON.parse(result.content[0].text), { name: 'search_circles', args: data })
    const error = await rpc(5, 'tools/call', { name: 'get_circle', arguments: { id: 'z' } })
    assert.equal(error.isError, true)
    assert.equal(error.content[0].text, '已删除')
    const invalid = await rpc(6, 'tools/call', { name: 'scan_menus', arguments: { apply: 'false' } })
    assert.equal(invalid.isError, true)
    const exit = once(app, 'exit')
    app.stdin.end()
    assert.equal((await exit)[0], 0)
  },
)

test(
  'modern discovery, cancellation and client disconnect release pending calls',
  { timeout: 8000 },
  async (t) => {
    const started = Promise.withResolvers()
    const cancelled = Promise.withResolvers()
    const { rpc, send, receive, stop } = await setup(t, (_name, _args, signal) => {
      started.resolve()
      signal.addEventListener('abort', cancelled.resolve)
      return cancelled.promise.then(() => 'should not be sent')
    })
    const _meta = {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {},
      'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
    }
    const discovery = await rpc(1, 'server/discover', { _meta })
    assert.equal(discovery.resultType, 'complete')
    assert.ok(discovery.supportedVersions.includes('2026-07-28'))
    send(2, 'tools/call', { name: 'list_items', _meta })
    await started.promise
    send(undefined, 'notifications/cancelled', { requestId: 2 })
    await cancelled.promise
    assert.equal((await rpc(3, 'tools/list', { _meta })).resultType, 'complete')
    send(4, 'tools/call', { name: 'nonexistent', _meta })
    assert.equal((await receive()).error.code, -32602)
    stop()
    const error = await rpc(5, 'tools/call', { name: 'list_items', _meta })
    assert.equal(error.isError, true)
  },
)

test(
  'oversized UTF-8 tool responses return actionable errors without losing the connection',
  { timeout: 8000 },
  async (t) => {
    const calls = []
    const { rpc } = await setup(t, async (name, args) => {
      calls.push(name)
      if (name === 'scan_menus') return { updated: 2, results: ['品'.repeat(90000)] }
      return { offset: args.offset, limit: args.limit }
    })
    await rpc(1, 'initialize', { protocolVersion: '2025-11-25' })
    const scan = await rpc(2, 'tools/call', { name: 'scan_menus', arguments: { apply: true } })
    assert.equal(scan.isError, true)
    assert.match(scan.content[0].text, /256 KiB.*已更新 2 个摊位.*ids.*false/)
    const oversized = await rpc(3, 'tools/call', {
      name: 'search_circles',
      arguments: { query: '字'.repeat(90000) },
    })
    assert.equal(oversized.isError, true)
    assert.match(oversized.content[0].text, /请求超过 256 KiB/)
    const invalid = await rpc(4, 'tools/call', { name: 'search_circles', arguments: { offset: -1 } })
    assert.equal(invalid.isError, true)
    const page = await rpc(5, 'tools/call', {
      name: 'search_circles',
      arguments: { offset: 20, limit: 10 },
    })
    assert.deepEqual(JSON.parse(page.content[0].text), { offset: 20, limit: 10 })
    assert.deepEqual(calls, ['scan_menus', 'search_circles'])
  },
)

test(
  'MCP reads a star and updates the open personal library without a paste dialog',
  { timeout: 30000 },
  async (t) => {
    if (!existsSync(new URL('../dist/index.html', import.meta.url))) return t.skip('build first')
    const { chromium } = await import('playwright-core').catch(() => ({}))
    let browser
    if (chromium)
      for (const channel of [undefined, 'chrome', 'msedge']) {
        try {
          browser = await chromium.launch({ channel })
          break
        } catch {}
      }
    if (!browser) return t.skip('Chromium unavailable')
    const server = createApp(undefined, { CMCOMP_MODE: 'web' }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(async () => {
      await browser.close()
      server.close()
      server.closeAllConnections()
    })
    const base = 'http://127.0.0.1:' + server.address().port
    const key = 'cmcomp-browser-integration'
    const page = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block' })
    page.setDefaultTimeout(6000)
    await page.addInitScript((bridgeKey) => {
      localStorage['cmcomp.agent'] = JSON.stringify({ enabled: true, writable: true, bridgeKey })
    }, key)
    await page.route('https://**/*', (route) => route.abort())
    await page.goto(base)
    const button = (name) => page.getByRole('button', { name, exact: true }).first()
    await button('品书库').click()
    assert.equal(await page.getByText(/手动同步|同步品书/).count(), 0)
    await button('添加摊位').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('社团名', { exact: true }).fill('MCP Test')
    await dialog.getByLabel('摊位号', { exact: true }).fill('ア16a')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    const { rpc } = stdio(t, base, key)
    let seq = 0
    await rpc(++seq, 'initialize', { protocolVersion: '2025-11-25' })
    async function call(name, args) {
      const result = await rpc(++seq, 'tools/call', { name, arguments: args })
      assert.ok(!result.isError, result.content[0].text)
      return JSON.parse(result.content[0].text)
    }
    const { results } = await call('search_circles', { marked: true, query: 'MCP Test' })
    assert.equal(results.length, 1)
    const { id } = results[0]
    const info = await call('get_context', {})
    assert.equal(info.workspace, 'personal')
    assert.equal(info.favorites.total, 1)
    const preview = await call('preview_menus', { ids: [id], mode: 'reader' })
    assert.equal(preview.updated, 0)
    assert.equal(preview.results[0].id, id)
    const grouped = await call('find_group_menus', { missing: true, mode: 'reader' })
    assert.equal(grouped.total, 1)
    assert.equal(grouped.results[0].state, 'incomplete')
    const socialUrl = 'https://x.com/test'
    const menuUrl = 'https://x.com/test/status/123'
    assert.equal((await call('update_menu', { id, socialUrl })).updated, 1)
    assert.equal((await call('update_menu', { id, menuUrl })).updated, 1)
    const saved = await call('get_circle', { id })
    assert.equal(saved.menuUrl, menuUrl)
    assert.equal(saved.socialUrl, socialUrl)
    const menus = await call('list_saved_menus', { marked: true, missing: true })
    assert.equal(menus.results[0].menuUrl, menuUrl)
    assert.equal(menus.nextOffset, null)
    // Full public-image path with only the two upstream hosts simulated.
    // An image-only announcement need not contain the menu keyword.
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, 300, 150)
      ctx.fillStyle = 'black'
      ctx.font = '28px sans-serif'
      ctx.fillText('C109 Book 500 JPY', 12, 48)
      return canvas.toDataURL().split(',')[1]
    })
    const requests = []
    t.mock.method(globalThis, 'fetch', async (url) => {
      const target = new URL(url)
      requests.push(target.hostname)
      if (target.hostname === 'cdn.syndication.twimg.com' && target.searchParams.get('id') === '123')
        return Response.json({ id_str: '123', user: { screen_name: 'test' }, text: 'C109', photos: [{ url: 'https://pbs.twimg.com/media/demo.png' }] })
      if (target.href === 'https://pbs.twimg.com/media/demo.png')
        return new Response(Buffer.from(png, 'base64'), { headers: { 'Content-Type': 'image/png' } })
      throw Error('unexpected network request')
    })
    const picture = await rpc(++seq, 'tools/call', { name: 'read_menu_image', arguments: { url: menuUrl } })
    assert.deepEqual(requests, ['cdn.syndication.twimg.com', 'pbs.twimg.com'])
    assert.equal(picture.structuredContent.menuVerified, false)
    assert.equal(picture.structuredContent.width, 300)
    assert.equal(picture.content[1].mimeType, 'image/jpeg')
    assert.match(picture.content[1].data, /^\/9j\//)
    globalThis.fetch.mock.restore()

    assert.equal((await call('update_menu', { id, menuUrl })).updated, 0)
    await page
      .locator('a[href="' + menuUrl + '"]')
      .first()
      .waitFor()
    await page.reload()
    await button('品书库').click()
    await page
      .locator('a[href="' + socialUrl + '"]')
      .first()
      .waitFor()
  },
)
