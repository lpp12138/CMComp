import { agentRequest } from "./agent.js";
import { isTextQuery } from "./discovery.js";

export function canExpand(options, query) {
  return !!(
    options?.base &&
    options.model &&
    options.expandSearch !== false &&
    query?.trim() &&
    query.length <= 100 &&
    isTextQuery(query)
  );
}

export async function findWords(
  options,
  query,
  signal,
  request = agentRequest,
) {
  if (!canExpand(options, query)) return [];
  const { base, key, model } = options;
  try {
    const { text } = await request(
      "chat",
      {
        base,
        key,
        model,
        messages: [
          {
            role: "system",
            content:
              '把 Comic Market 目录搜索词转换为同一作品、社团、题材或商品的日文原名和常用别称，按相关度排列，最多六个。不要重复原词，不确定时输出 []。只输出 JSON 字符串数组，例如 ["ブルーアーカイブ","ブルアカ"]。',
          },
          { role: "user", content: query.trim() },
        ],
      },
      AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    );
    signal.throwIfAborted();
    const list = JSON.parse(
      text.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, ""),
    );
    if (!Array.isArray(list)) return [];
    const norm = (value) => value.normalize("NFKC").toLowerCase().trim();
    const seen = new Set([norm(query)]);
    const words = [];
    for (const item of list) {
      if (
        typeof item !== "string" ||
        item.length > 64 ||
        /[\r\n]/.test(item) ||
        !isTextQuery(item) ||
        seen.has(norm(item))
      )
        continue;
      seen.add(norm(item));
      words.push(item.trim());
      if (words.length === 6) break;
    }
    return words;
  } catch {
    // The original search works independently of the model.
    return [];
  }
}
