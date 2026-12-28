// The local API accepts up to 256 KiB of UTF-8 JSON per reply. Keep the
// stream alive even when a large scan cannot fit into one response.
const maxBytes = 256 * 1024
const encoder = new TextEncoder()
function encodeReply(response, name, args) {
  let body
  try {
    body = JSON.stringify(response)
  } catch {
    return JSON.stringify({ id: response.id, error: '结果无法转换为 JSON。若涉及写入，请先核对现有记录。' })
  }
  // One UTF-16 code unit costs 1–3 UTF-8 bytes. Only ambiguous lengths
  // need a second, encoded copy of the JSON.
  if (body.length * 3 <= maxBytes ||
      (body.length <= maxBytes && encoder.encode(body).byteLength <= maxBytes)) return body
  let hint = '请缩小范围后再查询。'
  if (name === 'scan_menus') {
    const updated = response.result?.updated
    const outcome = Number.isInteger(updated) ? '已更新 ' + updated + ' 个摊位。' : '请先核对已有品书。'
    hint = (args.apply ? outcome : '') + '请按 ids 分批预览，设置 apply 为 false。'
  } else if (name === 'list_items') {
    hint = '请用 boothId 分摊位查询，或指定 limit 和 offset 分页查询。'
  } else if (name === 'preview_menus') {
    hint = '请减少每批 ids 数量。'
  } else if (['search_circles', 'recommend_circles', 'find_group_menus', 'discover_circles', 'list_saved_menus'].includes(name)) {
    hint = '请减小 limit，并使用 offset 分页查询。'
  }
  return JSON.stringify({ id: response.id, error: '本次结果超过 256 KiB。' + hint })
}

// The bearer key stays out of URLs. Use fetch instead of EventSource so we
// can attach Authorization, including from the desktop WKWebView.
export function connectBridge(token, dispatch, onStatus = () => {}, base = location.origin) {
  const url = new URL('/api/agent/bridge/', base)
  const replyURL = new URL('reply', url)
  const headers = { Authorization: 'Bearer ' + token }
  let active = true,
    controller,
    retry
  async function connect() {
    const session = new AbortController()
    controller = session
    const { signal } = session
    const calls = new Map()
    signal.addEventListener('abort', () => {
      for (const call of calls.values()) call.abort()
      calls.clear()
    }, { once: true })
    // The server sends keepalives every 15 s. A half-open stream after
    // sleep or a server restart may never deliver an EOF.
    let watchdog
    function expectHeartbeat() {
      clearTimeout(watchdog)
      watchdog = setTimeout(() => session.abort(), 60000)
    }
    async function invoke({ id, name, args }) {
      if (signal.aborted || calls.has(id)) return
      const call = new AbortController()
      calls.set(id, call)
      const response = { id }
      try {
        try {
          response.result = await dispatch(name, args, call.signal)
        } catch (error) {
          response.error = error?.message || String(error)
        }
        if (signal.aborted || call.signal.aborted) return
        const options = {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: encodeReply(response, name, args),
          redirect: 'error',
        }
        // Retry only delivery. The server consumes each id once, even
        // when its acknowledgement was lost after a successful write.
        const post = async () => {
          // The SSE heartbeat can stay healthy while an individual ACK
          // hangs. Bound each delivery attempt independently.
          const ack = new AbortController()
          const timer = setTimeout(() => ack.abort(), 15000)
          try {
            const reply = await fetch(replyURL, {
              ...options, signal: AbortSignal.any([call.signal, ack.signal]),
            })
            await reply.arrayBuffer()
            return reply
          } finally {
            clearTimeout(timer)
          }
        }
        let reply = await post().catch(() => null)
        if (!reply || [500, 502, 503, 504].includes(reply.status)) {
          call.signal.throwIfAborted()
          reply = await post()
        }
        if (!reply.ok && !call.signal.aborted) session.abort()
      } catch {
        if (!call.signal.aborted) session.abort()
      } finally {
        if (calls.get(id) === call) calls.delete(id)
      }
    }
    try {
      expectHeartbeat()
      const stream = await fetch(new URL('listen', url), { headers, signal, redirect: 'error' })
      if (!stream.ok) {
        const data = await stream.json().catch(() => null)
        throw Error(data?.error || '请在本机服务打开 CMComp')
      }
      if (signal.aborted) return
      // A static host may serve its HTML shell with HTTP 200 for API paths.
      const type = stream.headers?.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
      if (type && type !== 'text/event-stream') throw Error('请在本机服务打开 CMComp')
      let reader
      try {
        if (typeof stream.body?.getReader === 'function') reader = stream.body.getReader()
      } catch (error) {
        // Locked streams can recover on a fresh request.
        if (error?.name !== 'NotSupportedError') throw error
      }
      if (typeof reader?.read !== 'function' || typeof TextDecoder !== 'function' ||
          typeof AbortSignal.any !== 'function' || typeof signal.throwIfAborted !== 'function') {
        active = false
        onStatus(false, '当前环境不支持 MCP 连接，请更新浏览器或应用。')
        return
      }
      const decoder = new TextDecoder()
      onStatus(true, 'MCP 已连接')
      let buffer = ''
      while (!signal.aborted) {
        const { done, value } = await reader.read()
        if (done) break
        const chunk = decoder.decode(value, { stream: true })
        // Don't repeatedly scan or flatten the entire unfinished line
        // when the transport splits one large argument into many chunks.
        if (!chunk.includes('\n')) {
          buffer += chunk
          if (buffer.length > maxBytes + 256) throw Error('MCP 请求过大')
          continue
        }
        expectHeartbeat()
        const lines = (buffer + chunk).split('\n')
        buffer = lines.pop()
        const batch = []
        const cancelled = new Set()
        for (const line of lines) {
          if (signal.aborted || !line.startsWith('data: ')) continue
          const message = JSON.parse(line.slice(6))
          if (message.cancel != null) {
            cancelled.add(message.cancel)
            calls.get(message.cancel)?.abort()
            calls.delete(message.cancel)
          } else batch.push(message)
        }
        // A suspended tab can wake to both a write and its cancellation.
        // Process the whole chunk before starting any side effects.
        for (const message of batch) if (!cancelled.has(message.id)) void invoke(message)
      }
      if (active) onStatus(false, '连接中断，正在重连')
    } catch (error) {
      if (active) onStatus(false, (!signal.aborted && error.message) || '连接中断，正在重连')
    } finally {
      clearTimeout(watchdog)
      session.abort()
      if (active) retry = setTimeout(connect, 3000)
    }
  }
  void connect()
  return () => {
    active = false
    clearTimeout(retry)
    controller.abort()
  }
}
