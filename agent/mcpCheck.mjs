// Probe the same Node executable and entry point exported in local settings.
// Never accept a command, URL, tool name or tool arguments from the browser.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { tools } from './mcpTools.js'

export async function checkLocalMcp(key, socket, signal) {
  const host = socket.localAddress === '::1' ? '[::1]' : '127.0.0.1'
  const child = spawn(process.execPath, [fileURLToPath(new URL('./mcp.mjs', import.meta.url))], {
    env: { CMCOMP_URL: 'http://' + host + ':' + socket.localPort, CMCOMP_BRIDGE_KEY: key },
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  })
  const stop = () => child.kill()
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(10000)])
  timeout.addEventListener('abort', stop, { once: true })
  const lines = createInterface({ input: child.stdout })
  child.on('error', () => lines.close())
  child.stdin.on('error', () => lines.close())
  const reader = lines[Symbol.asyncIterator]()
  const send = (id, method, params) =>
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  async function request(id, method, params = {}) {
    timeout.throwIfAborted()
    send(id, method, params)
    const { value, done } = await reader.next()
    if (done) throw Error('stdio')
    const reply = JSON.parse(value)
    if (reply.id !== id || !reply.result || reply.result.isError) throw Error('rpc')
    return reply.result
  }
  let stage = 'start'
  try {
    const { protocolVersion } = await request(1, 'initialize', {
      protocolVersion: '2025-11-25', capabilities: {},
      clientInfo: { name: 'cmcomp-local-check', version: '1.0' },
    })
    if (protocolVersion !== '2025-11-25') throw Error('version')
    send(undefined, 'notifications/initialized', {})
    stage = 'tools'
    const listed = (await request(2, 'tools/list')).tools
    if (listed.length !== tools.length || !tools.every(t => listed.some(x => x.name === t.name)))
      throw Error('tools')
    stage = 'workspace'
    const { structuredContent: ctx } = await request(3, 'tools/call', { name: 'get_context', arguments: {} })
    if (!['personal', 'team', 'merged'].includes(ctx?.workspace) ||
        typeof ctx.writable !== 'boolean' || typeof ctx.event !== 'string') throw Error('context')
    return { ok: true, tools: listed.length, workspace: ctx.workspace, event: ctx.event, writable: ctx.writable }
  } catch {
    return { ok: false, stage: timeout.aborted ? 'timeout' : stage }
  } finally {
    timeout.removeEventListener('abort', stop)
    lines.close()
    child.stdin.end()
    stop()
  }
}
