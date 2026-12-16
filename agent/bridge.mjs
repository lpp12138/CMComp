import { randomUUID } from 'node:crypto'
import { tools, valid } from './tools.js'

const prefix = '/api/agent/bridge/'
const unavailable = '请在 CMComp 客户端开启 MCP 连接，核对连接密钥并保持页面打开。'

// Each browser session owns one SSE stream. Only outstanding calls live in
// memory. A disconnected stream never replays writes after it reconnects.
export function createBridge() {
  const clients = new Map()
  function disconnect(client) {
    if (!clients.delete(client.key)) return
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
      const heartbeat = setInterval(() => res.write(': keepalive\n\n'), 15000)
      const client = { key, stream: res, heartbeat, pending: new Map() }
      clients.set(key, client)
      res.once('close', () => disconnect(client))
      res.write(': ready\n\n')
      return
    }
    if (req.method !== 'POST' || !['call', 'reply'].includes(action))
      return json(404, { error: '未知的连接操作' })
    const body = await readBody(req)
    if (res.destroyed || req.aborted) return
    const client = clients.get(key)
    if (!client) return json(503, { error: unavailable })
    if (action === 'reply') {
      const finish = client.pending.get(body.id)
      if (finish) finish(200, { result: body.result, error: body.error })
      return json(200, { accepted: Boolean(finish) })
    }

    const tool = tools.find((t) => t.name === body.name)
    if (!tool) return json(400, { error: '未知工具' })
    if (!valid(body.args ?? {}, tool.inputSchema)) return json(400, { error: '工具参数不正确' })
    const id = randomUUID()
    const send = (message) => client.stream.write('data: ' + JSON.stringify(message) + '\n\n')
    const timer = setTimeout(
      () => {
        finish(504, { error: '操作超时，请在客户端核对进度。' })
        send({ cancel: id })
      },
      body.name === 'scan_menus' ? 300000 : 60000,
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
