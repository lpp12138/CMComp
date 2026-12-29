import { modelFetch } from "./modelFetch.js";
// Native search is a separate, query-only request. No chat history, user
// preferences, or Circle credentials are forwarded to the search tool.
async function post(url, headers, body, signal) {
  const response = await modelFetch(url, {
    redirect: "error",
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw Error("Web Search HTTP " + response.status);
  return response.json();
}

// https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool
function claudeResults({ content }) {
  const sources = new Map();
  let searched = false;
  for (const block of content ?? []) {
    if (block.type === "web_search_tool_result") {
      if (!Array.isArray(block.content)) {
        throw Error(
          "Claude Web Search: " + (block.content?.error_code || "unavailable"),
        );
      }
      searched = true;
      for (const { type, title, url } of block.content) {
        if (type === "web_search_result" && url && !sources.has(url))
          sources.set(url, { title, url, snippet: "" });
      }
    }
    if (block.type !== "text") continue;
    for (const citation of block.citations ?? []) {
      if (citation.type !== "web_search_result_location" || !citation.url)
        continue;
      const { title, url, cited_text } = citation;
      const source = sources.get(url) ?? { title, url, snippet: "" };
      if (cited_text && !source.snippet.includes(cited_text))
        source.snippet = (source.snippet + " " + cited_text)
          .trim()
          .slice(0, 450);
      sources.set(url, source);
    }
  }
  if (!searched && !sources.size) throw Error("Claude Web Search unavailable");
  // Cited snippets have priority over title-only search hits.
  return [...sources.values()]
    .filter(({ url }) => /^https?:$/.test(URL.parse(url)?.protocol))
    .sort((a, b) => Number(!!b.snippet) - Number(!!a.snippet))
    .slice(0, 6);
}

// Google grounded output and its suggestions are for display together.
// https://ai.google.dev/gemini-api/docs/google-search
function googleOutput({ status, steps }) {
  if (status !== "completed") throw Error("Google Search unavailable");
  let text = "",
    renderedContent = "";
  const annotations = [];
  for (const step of steps ?? []) {
    if (step.type === "google_search_result") {
      for (const item of step.result ?? []) {
        if (typeof item.search_suggestions === "string")
          renderedContent += item.search_suggestions;
      }
    }
    if (step.type !== "model_output") continue;
    for (const part of step.content ?? []) {
      if (part.type !== "text" || !part.text) continue;
      const offset = text.length;
      text += part.text;
      const chars = Array.from(part.text);
      for (const {
        type,
        url,
        title,
        start_index,
        end_index,
      } of part.annotations ?? []) {
        if (
          type !== "url_citation" ||
          !/^https?:$/.test(URL.parse(url)?.protocol) ||
          !Number.isInteger(start_index) ||
          !Number.isInteger(end_index) ||
          start_index < 0 ||
          end_index <= start_index ||
          end_index > chars.length
        )
          continue;
        // Translate character positions to UTF-16 offsets for JS slice().
        annotations.push({
          type,
          url,
          title: title || url,
          start_index: offset + chars.slice(0, start_index).join("").length,
          end_index: offset + chars.slice(0, end_index).join("").length,
        });
      }
    }
  }
  if (!text.trim() || !renderedContent.trim())
    throw Error("Google Search unavailable");
  return { text, renderedContent, annotations };
}

export async function nativeSearch(provider, { model, key, query }, signal) {
  if (!model?.trim()) throw Error("请填写模型名称");
  if (provider === "gemini") {
    const data = await post(
      "https://generativelanguage.googleapis.com/v1beta/interactions",
      { "x-goog-api-key": key.trim(), "Api-Revision": "2026-05-20" },
      {
        model: model.trim(),
        store: false,
        input:
          "Use Google Search once to answer succinctly in the language of the query. Preserve original names, dates and booth numbers. Query: " +
          query,
        tools: [{ type: "google_search" }],
      },
      signal,
    );
    return googleOutput(data);
  }
  const input =
    "Search the web once. Return up to six matching sources with short, individually cited facts. Preserve original names, dates and booth numbers. Query: " +
    query;
  if (provider === "anthropic") {
    const data = await post(
      "https://api.anthropic.com/v1/messages",
      {
        "x-api-key": key.trim(),
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      {
        model: model.trim(),
        max_tokens: 1200,
        messages: [{ role: "user", content: input }],
        tools: [
          { type: "web_search_20250305", name: "web_search", max_uses: 1 },
        ],
      },
      signal,
    );
    return claudeResults(data);
  }
  throw Error("当前接口未启用联网搜索");
}
