import { modelFetch } from "./modelFetch.js";
import { chatURL, interactiveGrok } from "./model.js";

function endpoint(base) {
  const url = chatURL(base);
  // Keep the configured gateway, API version, custom prefix and query string.
  url.pathname = url.pathname.replace(
    /(?:\/responses)?\/chat\/completions$/,
    "/responses",
  );
  return url;
}

// Both providers place inline URL annotations on output_text blocks. An
// annotation typically spans a link *after* the fact, not the fact itself.
function citedLines(part, hits) {
  const chars = Array.from(part.text || "");
  let previousEnd = 0;
  const citations = (part.annotations || [])
    .filter((a) => a.type === "url_citation")
    .sort((a, b) => a.start_index - b.start_index);
  for (const { url, title, start_index: start, end_index: end } of citations) {
    const source = URL.parse(url);
    if (!["http:", "https:"].includes(source?.protocol)) continue;
    let snippet = "";
    if (
      Number.isInteger(start) &&
      Number.isInteger(end) &&
      start >= previousEnd &&
      end > start &&
      end <= chars.length
    ) {
      const span = chars.slice(start, end).join("");
      const lead = chars
        .slice(previousEnd, start)
        .join("")
        .split("\n")
        .at(-1)
        .trim();
      // Some compatible gateways annotate the actual cited passage.
      const passage =
        span.includes("http") ||
        span.includes("\n") ||
        /^\s*\[+\d+\]+\s*$/.test(span)
          ? ""
          : span.trim();
      snippet = (passage || lead).slice(0, 450);
      previousEnd = end;
    }
    const existing = hits.get(source.href);
    if (!existing || (!existing.snippet && snippet))
      hits.set(source.href, {
        url: source.href,
        title: title || existing?.title || source.hostname,
        snippet,
      });
  }
}

export async function responsesSearch(
  provider,
  { base, model, key, query },
  signal,
) {
  const grok = provider === "xai";
  const url = endpoint(base);
  const response = await modelFetch(url, {
    redirect: "error",
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(key?.trim() ? { Authorization: "Bearer " + key.trim() } : {}),
    },
    body: JSON.stringify({
      model,
      ...(grok && interactiveGrok(url, model)
        ? { reasoning: { effort: "low" } }
        : {}),
      store: false,
      input: query,
      instructions:
        "Search public sources for this query. Return up to six short facts, one source per line, each followed by its inline citation. Retain original names, dates, event editions and full booth codes. No introduction, speculation or unsourced claims.",
      tools: grok
        ? [{ type: "web_search" }, { type: "x_search" }]
        : [{ type: "web_search" }],
      // Grok limits assistant turns, which may include parallel calls.
      ...(grok ? { max_turns: 2 } : { max_tool_calls: 2 }),
    }),
    signal,
  });
  if (!response.ok) throw Error("Web Search HTTP " + response.status);
  const data = await response.json();
  if (data.error || data.status === "failed" || !Array.isArray(data.output))
    throw Error("本次联网搜索不可用");
  const hits = new Map();
  for (const item of data.output) {
    if (item.type !== "message") continue;
    for (const part of item.content || [])
      if (part.type === "output_text") citedLines(part, hits);
  }
  // Some xAI responses contain only a URL list, with no inline excerpts.
  if (grok && !hits.size && Array.isArray(data.citations)) {
    for (const link of data.citations) {
      const source = URL.parse(link);
      if (["http:", "https:"].includes(source?.protocol))
        hits.set(source.href, {
          title: source.hostname,
          url: source.href,
          snippet: "",
        });
    }
  }
  if (
    !hits.size &&
    !data.output.some(
      (item) =>
        ["web_search_call", "x_search_call"].includes(item.type) &&
        item.status === "completed",
    )
  )
    throw Error("本次联网搜索不可用");
  return [...hits.values()].slice(0, 6);
}
