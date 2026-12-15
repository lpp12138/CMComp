// Search follows the configured service, never the model name.
const endpoints = {
  "https://ollama.com": "/api/web_search",
  "https://api.deepseek.com": "/v1/tools/search",
};
export function supportsWebSearch({ base, key } = {}) {
  return !!key?.trim() && Object.hasOwn(endpoints, URL.parse(base)?.origin);
}

export async function searchWeb({ base, key, query }, signal) {
  if (!supportsWebSearch({ base, key })) throw Error("当前接口未启用联网搜索");
  const origin = new URL(base).origin;
  const term = query?.trim();
  if (!term) throw Error("请输入搜索词");
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(origin + endpoints[origin], {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + key.trim(),
    },
    body: JSON.stringify(
      origin === "https://ollama.com"
        ? { query: term, max_results: 6 }
        : { query: term, count: 6 },
    ),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw Error("Web Search HTTP " + response.status);
  const { results } = await response.json();
  return {
    query: term,
    results: results
      .slice(0, 6)
      .map(({ title, url, content, snippet, summary }) => ({
        title,
        url,
        snippet: (snippet || summary || content || "").slice(0, 450),
      })),
  };
}
