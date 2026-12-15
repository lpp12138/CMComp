// The local API accepts up to 256 KiB of UTF-8 JSON per reply. Keep the
// stream alive even when a large scan cannot fit into one response.
function encodeReply(response, name, args) {
  const body = JSON.stringify(response)
  if (new TextEncoder().encode(body).byteLength <= 256 * 1024) return body
  let hint = '请缩小范围后再查询。'
  if (name === 'scan_menus') {
    const updated = response.result?.updated
    const outcome = Number.isInteger(updated) ? '已更新 ' + updated + ' 个摊位。' : '请先核对已有品书。'
    hint = (args.apply ? outcome : '') + '请按 ids 分批预览，设置 apply 为 false。'
  } else if (name === 'list_items') {
    hint = '请用 boothId 分摊位查询。'
  } else if (name === 'search_circles' || name === 'recommend_circles') {
    hint = '请减小 limit，并使用 offset 分页查询。'
  }
  return JSON.stringify({ id: response.id, error: '本次结果超过 256 KiB。' + hint })
}

// The bearer key stays out of URLs. Use fetch instead of EventSource so we
// can attach Authorization, including from the desktop WKWebView.
export function connectBridge(token, dispatch, onStatus = () => {}, base = location.origin) {
  const url = new URL('/api/agent/bridge/', base)
  const headers = { Authorization: 'Bearer ' + token }
  let active = true,
    controller,
    retry
  async function connect() {
    controller = new AbortController()
    const { signal } = controller
    const calls = new Map()
    async function invoke({ id, name, args }) {
      const call = new AbortController()
      calls.set(id, call)
      const response = { id }
      try {
        try {
          response.result = await dispatch(name, args, call.signal)
        } catch (error) {
          response.error = error.message || String(error)
        }
        if (signal.aborted || call.signal.aborted) return
        const reply = await fetch(new URL('reply', url), {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: encodeReply(response, name, args),
          signal,
        })
        if (!reply.ok) controller.abort()
      } catch {
        if (!signal.aborted) controller.abort()
      } finally {
        calls.delete(id)
      }
    }
    try {
      const stream = await fetch(new URL('listen', url), { headers, signal })
      if (!stream.ok) throw Error((await stream.json()).error || '未能连接服务')
      onStatus(true, 'MCP 已连接')
      const reader = stream.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (active) {
        const { done, value } = await reader.read()
        if (done) break
        const lines = (buffer + decoder.decode(value, { stream: true })).split('\n')
        buffer = lines.pop()
        for (const line of lines) {
          if (!active || !line.startsWith('data: ')) continue
          const message = JSON.parse(line.slice(6))
          if (message.cancel) calls.get(message.cancel)?.abort()
          else void invoke(message)
        }
      }
      if (active) onStatus(false, '连接中断，正在重连')
    } catch (error) {
      if (active) onStatus(false, error.message || '连接中断，正在重连')
    } finally {
      controller.abort()
      for (const call of calls.values()) call.abort()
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
