import { modelFetch } from "./modelFetch.js";
// Provider selection follows the configured host, including regional workspaces.
export function chinaProvider(origin) {
  if (origin === "https://open.bigmodel.cn" || origin === "https://api.z.ai")
    return "glm";
  if (
    /^https:\/\/(?:dashscope(?:-intl|-us)?|[a-z0-9-]+\.(?:cn-beijing|ap-southeast-1|us-east-1)\.maas)\.aliyuncs\.com$/.test(
      origin,
    )
  )
    return "qwen";
}

function dashScope(origin, model, query) {
  if (!model?.trim()) throw Error("DashScope 需要指定搜索模型");
  const domestic =
    origin === "https://dashscope.aliyuncs.com" ||
    origin.endsWith(".cn-beijing.maas.aliyuncs.com");
  const multimodal = /^qwen(?:3\.[5-9]|[4-9]|.*-vl|.*-omni)/i.test(model);
  const strategy =
    domestic && !/omni/i.test(model)
      ? { search_strategy: "turbo", forced_search: true }
      : { search_strategy: "agent" };
  const content = multimodal ? [{ text: query }] : query;
  return {
    path:
      "/api/v1/services/aigc/" +
      (multimodal ? "multimodal-generation" : "text-generation") +
      "/generation",
    body: {
      model,
      input: { messages: [{ role: "user", content }] },
      parameters: {
        result_format: "message",
        incremental_output: true,
        enable_search: true,
        search_options: { ...strategy, enable_source: true },
        max_tokens: 512,
      },
    },
  };
}

function sources(data) {
  if (data?.code || data?.error) throw Error("Web Search API error");
  return data?.output?.search_info?.search_results;
}

// Multimodal DashScope requires SSE. Stop generation once we have the sources.
async function dashResults(response) {
  if (response.headers.get("content-type")?.includes("application/json"))
    return sources(await response.json());
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      const lines = (pending + (value ?? "")).split("\n");
      pending = done ? "" : lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        const results = sources(JSON.parse(payload));
        if (results !== undefined) return results;
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function chinaSearch(
  provider,
  { base, model, key, query },
  signal,
) {
  const { origin } = new URL(base);
  if (!provider || provider !== chinaProvider(origin))
    throw Error("当前接口未启用联网搜索");
  const { path, body } =
    provider === "glm"
      ? {
          path: "/api/paas/v4/web_search",
          body: {
            search_engine:
              origin === "https://api.z.ai" ? "search-prime" : "search_pro",
            search_query: query,
            ...(origin === "https://open.bigmodel.cn" && { count: 6 }),
          },
        }
      : dashScope(origin, model, query);
  const response = await modelFetch(origin + path, {
    method: "POST",
    redirect: "error",
    signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + key.trim(),
      ...(provider === "qwen" && { "X-DashScope-SSE": "enable" }),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error("Web Search HTTP " + response.status);
  const results =
    provider === "glm"
      ? (await response.json())?.search_result
      : await dashResults(response);
  if (!Array.isArray(results)) throw Error("当前接口未返回联网搜索来源");
  return results.flatMap((row) => {
    const url = provider === "glm" ? row?.link : row?.url;
    if (!/^https?:$/.test(URL.parse(url)?.protocol)) return [];
    const snippet = row.snippet || row.content || row.summary;
    return [
      {
        title: typeof row.title === "string" ? row.title : "",
        url,
        snippet: typeof snippet === "string" ? snippet : "",
      },
    ];
  });
}
