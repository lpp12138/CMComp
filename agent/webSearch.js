import { modelFetch } from "./modelFetch.js";
import { exaSearch } from "./exaSearch.js";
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
  exa: "Exa MCP",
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
  if (searchMode === "exa") return "exa";
  let origin;
  try {
    origin = chatURL(base).origin;
  } catch {
    return;
  }
  // Earlier versions stored the relay protocol even after moving to Ollama.
  if (origin === "https://ollama.com" && searchMode === "openai")
    return "ollama";
  if (["openai", "xai"].includes(searchMode)) return searchMode;
  if (searchMode === "auto") return providers[origin] || chinaProvider(origin);
}
export function missingSearchSetting(config = {}) {
  const provider = searchProvider(config);
  if (provider === "exa") return null;
  if (!provider) return "provider";
  if (
    !config.key?.trim() &&
    !(
      ["openai", "xai"].includes(provider) &&
      ["localhost", "127.0.0.1", "[::1]"].includes(
        new URL(config.base).hostname,
      )
    )
  )
    return "key";
  return ["ollama", "deepseek", "perplexity", "kimi", "glm"].includes(
    provider,
  ) || config.model?.trim()
    ? null
    : "model";
}
export function supportsWebSearch(config) {
  return missingSearchSetting(config) === null;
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
  const response = await modelFetch(new URL(base).origin + path, {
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
// Keep the original link for citation. Ignore tracking only for equality,
// preserving item IDs, fragments, signatures and distinct event pages.
function sourceURL(value) {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value)) return;
  const url = URL.parse(value);
  if (!url || url.username || url.password || /[\s\\]/.test(value)) return;
  return url;
}

function sourceKey(url) {
  for (const key of [...url.searchParams.keys()])
    if (/^(?:utm_.*|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
  if (
    /^(?:www\.|mobile\.)?(?:x|twitter)\.com$/.test(url.hostname) &&
    /^\/\w{1,15}\/status\/\d+\/?$/.test(url.pathname)
  )
    return "x.com" + url.pathname.replace(/\/$/, "").toLowerCase();
  return url.href;
}

// Search providers sometimes return an entire page. Prefer a contiguous
// excerpt around the requested menu over navigation and footer boilerplate.
const menuTerm = /品書|品がき|しながき|価格表|頒布物一覧|品书/;
const menuEnglish = /\bmenu\b/;
// Fold full-width alphanumerics without shifting offsets in the source.
function fold(text) {
  return text
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => c.normalize("NFKC"))
    .toLowerCase();
}

function excerpt(fields, terms, menu, limit) {
  let best = "";
  let score = -1;
  for (const field of fields) {
    if (typeof field !== "string") continue;
    const text = field.trim();
    if (!text) continue;
    const folded = fold(text);
    const starts = new Set([0]);
    if (text.length > limit) {
      const positions = terms.map((term) => folded.indexOf(term));
      if (menu)
        positions.push(folded.search(menuTerm), folded.search(menuEnglish));
      const before = Math.floor(limit / 3);
      for (const pos of positions)
        if (pos >= 0)
          starts.add(Math.max(0, Math.min(text.length - limit, pos - before)));
    }
    for (const start of starts) {
      const part = folded.slice(start, start + limit);
      let matches = terms.filter((term) => part.includes(term)).length;
      // A generic navigation "Menu" is weaker than an explicit 品書き.
      if (menu && menuTerm.test(part)) matches += 2 * (terms.length + 1);
      else if (menu && menuEnglish.test(part)) matches += terms.length + 1;
      if (matches > score) {
        score = matches;
        best = text.slice(start, start + limit).toWellFormed();
      }
    }
  }
  return best;
}

function searchResults(hits, query) {
  const folded = fold(query);
  const menu = menuTerm.test(folded) || menuEnglish.test(folded);
  const words = folded
    .replace(/\bsite:\S+|\bor\b/g, " ")
    .match(/[\p{L}\p{N}_]+/gu);
  const terms = [...new Set(words)].slice(0, 24);
  const sources = new Map();
  const leads = [];
  for (const hit of hits) {
    if (!hit || typeof hit !== "object") continue;
    const url = typeof hit.url === "string" ? hit.url.trim() : hit.url;
    const parsed = sourceURL(url);
    if (!parsed && url != null && url !== "") continue;
    const title = excerpt([hit.title], terms, menu, 250);
    const fields = [hit.snippet, hit.summary, hit.content];
    if (Array.isArray(hit.chunks))
      for (const chunk of hit.chunks) fields.push(chunk?.text);
    const text = excerpt(fields, terms, menu, 450);
    if (!parsed && !text && !title) continue;
    const row = { title, url, snippet: text };
    if (!parsed) {
      if (leads.length < 6) leads.push({ ...row, unlinked: true });
      continue;
    }
    if (
      typeof hit.publishedAt === "string" &&
      /^\d{4}-\d\d-\d\d(?:T[\d:.+-]+Z?)?$/.test(hit.publishedAt) &&
      Number.isFinite(Date.parse(hit.publishedAt))
    )
      row.publishedAt = hit.publishedAt;
    const key = sourceKey(parsed);
    const prior = sources.get(key);
    if (!prior) {
      if (sources.size < 6) sources.set(key, row);
    } else {
      prior.title ||= row.title;
      prior.snippet ||= row.snippet;
      if (!prior.publishedAt && row.publishedAt)
        prior.publishedAt = row.publishedAt;
    }
  }
  return [...sources.values(), ...leads].slice(0, 6);
}

export async function searchWeb(config, signal) {
  if (!supportsWebSearch(config)) throw Error("当前接口未启用联网搜索");
  const query = config.query?.trim();
  if (!query) throw Error("请输入搜索词");
  const timeout = AbortSignal.timeout(
    config.searchMode === "exa"
      ? 25000
      : interactiveGrok(new URL(config.base), config.model)
        ? 90000
        : 60000,
  );
  const abort = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const provider = searchProvider(config);
  const input = { ...config, query };
  let hits;
  if (provider === "exa") hits = await exaSearch(query, abort);
  else if (["openai", "xai"].includes(provider))
    hits = await responsesSearch(provider, input, abort);
  else if (["glm", "qwen"].includes(provider))
    hits = await chinaSearch(provider, input, abort);
  else if (["anthropic", "gemini"].includes(provider)) {
    hits = await nativeSearch(provider, input, abort);
    if (provider === "gemini") {
      // Grounded output and suggestions stay together in the display path.
      hits.annotations = hits.annotations.filter(({ url }) => sourceURL(url));
      return { query, results: [], grounding: hits };
    }
  } else hits = await directSearch(provider, input, abort);
  if (!Array.isArray(hits)) throw Error("本次联网搜索不可用");
  return { query, results: searchResults(hits, query) };
}

// Public pages only. The provider fetches them, never the local browser or
// the signed-in X session. Keep provider credentials on the fixed API origin.
export function menuPageURL(value) {
  const u = URL.parse(value);
  if (
    !u ||
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    !/^(?:[a-z0-9-]+\.)*(?:pixiv\.net|fanbox\.cc|booth\.pm|misskey\.io|bsky\.app|potofu\.me|comicmarket-labo\.com|melonbooks\.co\.jp|lit\.link|linktr\.ee|skeb\.jp)$/i.test(
      u.hostname,
    )
  )
    return;
  u.hash = "";
  return u.href;
}
export async function fetchMenuPage({ base, key, url }, signal) {
  const page = menuPageURL(url);
  if (!page || searchProvider({ base }) !== "ollama" || !key?.trim())
    throw Error("无法读取此网页");
  const timeout = AbortSignal.timeout(20000);
  const response = await modelFetch("https://ollama.com/api/web_fetch", {
    method: "POST",
    redirect: "error",
    credentials: "omit",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + key,
    },
    body: JSON.stringify({ url: page }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw Error("网页读取失败 HTTP " + response.status);
  const data = await response.json();
  const links = (Array.isArray(data.links) ? data.links : [])
    .filter(
      (link) =>
        typeof link === "string" &&
        /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/\w{1,15}(?:\/status\/\d+)?\/?(?:\?.*)?$/i.test(
          link,
        ),
    )
    .slice(0, 20);
  return {
    url: page,
    title: String(data.title || "").slice(0, 200),
    content: String(data.content || "").slice(0, 3500),
    links,
  };
}
