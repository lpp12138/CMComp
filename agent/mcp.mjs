import { createInterface } from 'node:readline'
import { tools, valid } from './tools.js'

// https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio
const modern = '2026-07-28'
const legacy = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const serverInfo = { name: 'cmcomp', version: '1.0.0' }
const capabilities = { tools: {}, prompts: {} }
const instructions = '工具操作当前连接的 CMComp 客户端。先搜索以获取摊位 ID，按用户指定范围写入。每轮使用用户当前提问的语言回答，保留社团名、作品名和摊位号原文。'
const prompts = [
  {
    name: 'find_menus',
    description: '查找已标记摊位的品书并核对来源',
    arguments: [{ name: 'query', description: '社团名或摊位号', required: false }],
    text: '用 search_circles 查找符合条件的星标摊位。若有匹配，用 scan_menus 对对应 IDs 预览候选，apply 设为 false。核对届次、摊位和作者，附上原帖链接，标出缺失或待核实之处。仅在用户要求更新时用 update_menu 写入核实的原帖和图片，随后用 get_circle 回读确认。',
  },
  {
    name: 'filter_preferences',
    description: '按个人偏好筛选摊位并说明推荐理由',
    arguments: [{ name: 'query', description: '感兴趣的题材、作品或社团', required: false }],
    text: '推荐新社团时先用 web_search 搜索公开资料，从网页作品和作者判断题材，用社团原名、作者在 web_catalog 交叉核对当届日期与摊位，标明来源及冲突。目录不可用时用 search_circles 并说明范围。找社团时按创作方向推荐。找本子时优先核对对应作品，未找到时推荐曾出过相关作品的社团，说明旧作依据和本届未知信息。用户要求仅查本地时用 recommend_circles。按日期、展馆和桌号列出推荐理由与购买进度。没有匹配时说明缺少哪些资料，不改动收藏。',
  },
]
const rpcError = (code, message, data) => Object.assign(Error(message), { code, data })
const text = (value, isError = false) => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value ?? null) }],
  isError,
})

async function call(params, signal) {
  const { name, arguments: args = {} } = params
  const tool = tools.find((t) => t.name === name)
  if (!tool) throw rpcError(-32602, '未知工具')
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw rpcError(-32602, '需要参数对象')
  for (const key of tool.inputSchema.required) {
    if (args[key] == null) return text('缺少参数 ' + key, true)
  }
  if (!valid(args, tool.inputSchema)) return text('请按工具参数定义检查字段、类型和取值范围。', true)
  if (name === 'edit_favorite' && args.color === undefined && args.circleNote === undefined)
    return text('请至少指定颜色或备注。', true)
  const key = process.env.CMCOMP_BRIDGE_KEY
  if (!key) return text('请设置 CMCOMP_BRIDGE_KEY 并重新启动 MCP。', true)
  try {
    const url = new URL('/api/agent/bridge/call', process.env.CMCOMP_URL || 'http://127.0.0.1:4317')
    const body = JSON.stringify({ name, args })
    if (Buffer.byteLength(body) > 256 * 1024) return text('请求超过 256 KiB，请分批提交。', true)
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body,
      signal: AbortSignal.any([signal, AbortSignal.timeout(310000)]),
    })
    const result = await response.json()
    if (!response.ok || result.error) return text(result.error || 'CMComp HTTP ' + response.status, true)
    return text(result.result)
  } catch (error) {
    return text('无法连接 CMComp，请检查本机服务及 CMCOMP_URL。' + error.message, true)
  }
}

async function route(method, params, signal) {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: legacy.includes(params.protocolVersion) ? params.protocolVersion : legacy[0],
        capabilities,
        serverInfo,
        instructions,
      }
    case 'server/discover':
      return {
        supportedVersions: [modern, ...legacy],
        capabilities,
        instructions,
        _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo },
      }
    case 'ping':
      return {}
    case 'tools/list':
      return { tools }
    case 'tools/call':
      return call(params, signal)
    case 'prompts/list':
      return { prompts: prompts.map(({ text, ...prompt }) => prompt) }
    case 'prompts/get': {
      const prompt = prompts.find((p) => p.name === params.name)
      if (!prompt) throw rpcError(-32602, '未知提示词')
      const query = params.arguments?.query
      if (query !== undefined && typeof query !== 'string') throw rpcError(-32602, 'query 必须是字符串')
      const message = prompt.text + (query ? '\n筛选条件为「' + query + '」。' : '')
      return {
        description: prompt.description,
        messages: [{ role: 'user', content: { type: 'text', text: message } }],
      }
    }
    default:
      throw rpcError(-32601, '未知方法')
  }
}

const pending = new Map()
const send = (id, response) =>
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...response }) + '\n')
async function handle(line) {
  let request
  try {
    request = JSON.parse(line)
  } catch {
    return send(null, { error: { code: -32700, message: '无效 JSON' } })
  }
  if (request?.jsonrpc !== '2.0' || typeof request.method !== 'string')
    return send(null, { error: { code: -32600, message: '请求格式错误' } })
  const { id, method, params } = request
  if (id === undefined) {
    if (method === 'notifications/cancelled') pending.get(params?.requestId)?.abort()
    return
  }
  const controller = new AbortController()
  if (pending.has(id)) return send(id, { error: { code: -32600, message: '请求编号重复' } })
  pending.set(id, controller)
  try {
    const version = params?._meta?.['io.modelcontextprotocol/protocolVersion']
    if (version && version !== modern)
      throw rpcError(-32022, 'Unsupported protocol version', {
        supported: [modern],
        requested: version,
      })
    const result = await route(method, params || {}, controller.signal)
    if (version === modern || method === 'server/discover') result.resultType = 'complete'
    if (!controller.signal.aborted) send(id, { result })
  } catch (error) {
    if (!controller.signal.aborted)
      send(id, {
        error: { code: error.code ?? -32603, message: error.message, data: error.data },
      })
  } finally {
    pending.delete(id)
  }
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
input.on('line', (line) => void handle(line))
input.on('close', () => {
  for (const controller of pending.values()) controller.abort()
})
