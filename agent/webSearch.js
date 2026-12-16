import { chinaProvider, chinaSearch } from "./chinaSearch.js";
import { responsesSearch } from "./responsesSearch.js";
import { nativeSearch } from "./nativeSearch.js";
import { chatURL, interactiveGrok } from "./model.js";

const providers = {
  "https://ollama.com": "ollama",
  "https://api.deepseek.com": "deepseek",
  "https://api.openai.com": "openai",
  "https://api.x.ai": "xai",
  "https://us.api.x.ai": "xai",
  "https://api.anthropic.com": "anthropic",
  "https://generativelanguage.googleapis.com": "gemini",
  "https://openrouter.ai": "openrouter",
  "https://api.moonshot.ai": "kimi",
  "https://api.moonshot.cn": "kimi",
  "https://api.perplexity.ai": "perplexity",
};
export const searchNames = {
  ollama: "Ollama",
  deepseek: "DeepSeek",
  openai: "OpenAI Responses",
  xai: "Grok Web + X",
  anthropic: "Claude",
  gemini: "Google Search",
  openrouter: "OpenRouter",
  kimi: "Kimi",
  perplexity: "Perplexity",
  glm: "GLM",
  qwen: "Qwen",
};
export function searchProvider({ base, searchMode = "auto" } = {}) {
  let origin;
  try {
    origin = chatURL(base).origin;
  } catch {
    return;
  }
  if (["openai", "xai"].includes(searchMode)) return searchMode;
  if (searchMode === "auto") return providers[origin] || chinaProvider(origin);
}
export function supportsWebSearch(config = {}) {
  const provider = searchProvider(config);
  if (!provider) return false;
  if (
    !config.key?.trim() &&
    !(
      ["openai", "xai"].includes(provider) &&
      ["localhost", "127.0.0.1", "[::1]"].includes(
        new URL(config.base).hostname,
      )
    )
  )
    return false;
  return (
    ["ollama", "deepseek", "perplexity", "kimi", "glm"].includes(provider) ||
    !!config.model?.trim()
  );
}
async function directSearch(provider, { base, model, key, query }, signal) {
  const [path, body] = {
    ollama: ["/api/web_search", { query, max_results: 6 }],
    deepseek: ["/v1/tools/search", { query, count: 6 }],
    perplexity: ["/search", { query, max_results: 6 }],
    kimi: [
      "/v1/tools/search_pro",
      { text_query: query, limit: 6, timeout_seconds: 30 },
    ],
    openrouter: [
      "/api/v1/chat/completions",
      {
        model,
        messages: [
          {
            role: "user",
            content:
              "Search the web and cite the original sources for: " + query,
          },
        ],
        tools: [
          {
            type: "openrouter:web_search",
            parameters: {
              max_uses: 1,
              max_results: 6,
              max_total_results: 6,
              search_context_size: "low",
            },
          },
        ],
      },
    ],
  }[provider];
  const response = await fetch(new URL(base).origin + path, {
    redirect: "error",
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + key.trim(),
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw Error("Web Search HTTP " + response.status);
  const data = await response.json();
  if (provider === "openrouter") {
    const hits = data.choices?.[0]?.message?.annotations
      ?.map((a) => a.url_citation)
      .filter((a) => a?.url);
    if (!hits?.length) throw Error("本次联网搜索不可用");
    return hits;
  }
  return provider === "kimi" ? data.search_results : data.results;
}
export async function searchWeb(config, signal) {
  if (!supportsWebSearch(config)) throw Error("当前接口未启用联网搜索");
  const query = config.query?.trim();
  if (!query) throw Error("请输入搜索词");
  const timeout = AbortSignal.timeout(
    interactiveGrok(new URL(config.base), config.model) ? 90000 : 60000,
  );
  const abort = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const provider = searchProvider(config);
  const input = { ...config, query };
  let hits;
  if (["openai", "xai"].includes(provider))
    hits = await responsesSearch(provider, input, abort);
  else if (["glm", "qwen"].includes(provider))
    hits = await chinaSearch(provider, input, abort);
  else if (["anthropic", "gemini"].includes(provider)) {
    hits = await nativeSearch(provider, input, abort);
    if (provider === "gemini") return { query, results: [], grounding: hits };
  } else hits = await directSearch(provider, input, abort);
  if (!Array.isArray(hits)) throw Error("本次联网搜索不可用");
  const seen = new Set(),
    results = [];
  for (const hit of hits) {
    if (!hit || (hit.url && seen.has(hit.url))) continue;
    const { title, url, snippet, summary, content, chunks } = hit;
    if (url && !/^https?:$/.test(URL.parse(url)?.protocol)) continue;
    if (url) seen.add(url);
    results.push({
      title,
      url,
      snippet: String(
        snippet || summary || content || chunks?.[0]?.text || "",
      ).slice(0, 450),
    });
    if (results.length === 6) break;
  }
  return { query, results };
}
