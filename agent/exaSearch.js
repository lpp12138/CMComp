// An MCP server can leave the event stream open after replying. Stop at
// our request ID rather than waiting for EOF or a subsequent heartbeat.
async function readReply(response) {
  const type = response.headers.get("content-type") || "";
  if (/application\/json/i.test(type)) return response.json();
  const reader = response.body
    ?.pipeThrough(new TextDecoderStream())
    .getReader();
  if (!reader) return;
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      const events = (buffer + (value ?? "")).split(/\r?\n\r?\n/);
      buffer = done ? "" : events.pop();
      for (const event of events) {
        const data = event
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        const payload =
          data || (event.trimStart().startsWith("{") ? event : "");
        if (!payload || payload === "[DONE]") continue;
        const message = JSON.parse(payload);
        if (message?.id === 1) return message;
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

// Fixed, keyless Exa MCP endpoint. No access to other tools, chat context,
// browser cookies or model credentials.
export async function exaSearch(query, signal) {
  const response = await fetch("https://mcp.exa.ai/mcp", {
    method: "POST",
    redirect: "error",
    credentials: "omit",
    signal,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "web_search_exa",
        arguments: { query, numResults: 6 },
      },
    }),
  });
  if (!response.ok) throw Error("Exa HTTP " + response.status);
  const reply = await readReply(response);
  if (reply?.id !== 1 || !reply.result || reply.error || reply.result.isError)
    throw Error("Exa 搜索失败");
  const { content } = reply.result;
  if (!Array.isArray(content) || !content.length)
    throw Error("无法解析 Exa 搜索结果");
  const hits = [];
  for (const block of content) {
    if (block?.type !== "text" || typeof block.text !== "string") continue;
    for (const section of block.text.split(/^Title: /m).slice(1)) {
      const match = /^([^\n]+)\r?\nURL: (https?:\/\/\S+)\s*([\s\S]*)/.exec(
        section,
      );
      if (!match) continue;
      const [, title, url, body] = match;
      const u = URL.parse(url);
      if (!u || u.username || u.password || url.includes("\\")) continue;
      const publishedAt = /^Published: ([^\r\n]+)/.exec(body)?.[1].trim();
      hits.push({
        ...(publishedAt && publishedAt !== "N/A" ? { publishedAt } : {}),
        title: title.trim().slice(0, 250),
        url,
        snippet: body
          .replace(/^(?:(?:Published|Author):[^\n]*\n)+/, "")
          .replace(/^(?:Highlights|Text):\s*/, "")
          .trim(),
      });
    }
  }
  if (
    !hits.length &&
    !content.every(
      (block) =>
        block?.type === "text" &&
        typeof block.text === "string" &&
        /^no (?:search )?results(?: found)?[.!]?$/i.test(block.text.trim()),
    )
  )
    throw Error("无法解析 Exa 搜索结果");
  return hits;
}
