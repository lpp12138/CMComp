import { randomUUID } from 'node:crypto'
import { tools, valid } from './mcpTools.js'
import { checkLocalMcp } from './mcpCheck.mjs'

const prefix = '/api/agent/bridge/'
const unavailable = '请在 CMComp 客户端开启 MCP 连接，核对连接密钥并保持页面打开。'
const busy = '客户端忙，本次请求未发送。请等待在途操作完成后分批调用。'
const maxCalls = 32
// Allow the client's own search timeout (up to 90 s) to report its cause.
const deadlines = new Map([
  ['scan_menus', 300000],
  ['preview_menus', 300000],
  ['search_catalog', 90000],
  ['find_group_menus', 300000],
  ['discover_circles', 300000],
  ['web_search', 100000],
  ['web_catalog', 90000],
])

// Each browser session owns one SSE stream. Only outstanding calls live in
// memory. A disconnected stream never replays writes after it reconnects.
export function createBridge() {
  const clients = new Map()
  let checking = false
  function disconnect(client) {
    if (clients.get(client.key) !== client) return
    clients.delete(client.key)
    clearInterval(client.heartbeat)
    for (const finish of client.pending.values())
      finish(503, { error: '客户端连接已中断，请核对操作结果。' })
    client.stream.end()
  }

  async function handle(req, res, path, json, readBody) {
    const key = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1]
    if (!key) return json(401, { error: '缺少 MCP 连接密钥' })
    const action = path.slice(prefix.length)
    if (action === 'listen' && req.method === 'GET') {
      if (clients.has(key)) return json(409, { error: '此密钥已连接其他窗口' })
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
      })
      const heartbeat = setInterval(() => {
        if (!res.writableNeedDrain) res.write(': keepalive\n\n')
      }, 15000)
      const client = { key, stream: res, heartbeat, pending: new Map(), receiving: 0 }
      clients.set(key, client)
      res.once('close', () => disconnect(client))
      res.write(': ready\n\n')
      return
    }
    if (req.method !== 'POST' || !['call', 'reply', 'check'].includes(action))
      return json(404, { error: '未知的连接操作' })
    const client = clients.get(key)
    // Reserve capacity before buffering/parsing request bodies. Replies
    // must still drain pending calls even when all slots are occupied.
    if (!client || client.stream.destroyed) {
      req.resume?.()
      return json(503, { error: unavailable })
    }
    if (action === 'check') {
      req.resume()
      if (checking) return json(429, { error: busy })
      checking = true
      const probe = new AbortController()
      const cancel = () => probe.abort()
      client.stream.once('close', cancel)
      res.once('close', cancel)
      try {
        const result = await checkLocalMcp(key, req.socket, probe.signal)
        if (res.destroyed) return
        if (clients.get(key) !== client) return json(503, { error: unavailable })
        return json(200, result)
      } finally {
        checking = false
        client.stream.off('close', cancel)
        res.off('close', cancel)
      }
    }
    let body
    if (action === 'call') {
      if (client.stream.writableNeedDrain || client.pending.size + client.receiving >= maxCalls) {
        req.resume?.()
        return json(429, { error: busy })
      }
      client.receiving++
      try {
        body = await readBody(req)
      } finally {
        client.receiving--
      }
    } else body = await readBody(req)
    if (res.destroyed || req.aborted) return
    // The open page may have changed while reading a large write. Never
    // forward a command to a replacement session with the same bearer key.
    if (client !== clients.get(key) || client.stream.destroyed)
      return json(503, { error: unavailable })
    if (action === 'reply') {
      const finish = client.pending.get(body.id)
      if (finish) finish(200, { result: body.result, error: body.error })
      return json(200, { accepted: Boolean(finish) })
    }

    const tool = tools.find((t) => t.name === body.name)
    if (!tool) return json(400, { error: '未知工具' })
    if (!valid(body.args ?? {}, tool.inputSchema)) return json(400, { error: '工具参数不正确' })
    // The stream may have stalled while the body was in flight.
    if (client.stream.writableNeedDrain) return json(429, { error: busy })
    const id = randomUUID()
    const send = (message) => client.stream.write('data: ' + JSON.stringify(message) + '\n\n')
    const timer = setTimeout(
      () => {
        finish(504, { error: '操作超时，请在客户端核对进度。' })
        send({ cancel: id })
      },
      deadlines.get(body.name) ?? 60000,
    )
    function finish(status, result) {
      if (!client.pending.delete(id)) return
      clearTimeout(timer)
      if (!res.destroyed) json(status, result)
    }
    client.pending.set(id, finish)
    res.once('close', () => {
      if (client.pending.delete(id)) {
        clearTimeout(timer)
        send({ cancel: id })
      }
    })
    send({ id, name: body.name, args: body.args ?? {} })
  }

  return {
    handle,
    close() {
      for (const client of clients.values()) disconnect(client)
    },
  }
}
