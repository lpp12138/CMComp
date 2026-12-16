import { expansionTimeout } from "../agent/expansion.js";
import { agentRequest } from "./agent.js";
import { boothQuery, isTextQuery } from "./discovery.js";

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
  if (!canExpand(options, query)) return { words: [], status: "" };
  const { base, key, model } = options;
  const timeout = AbortSignal.timeout(
    expansionTimeout(options.expandTimeout) * 1000,
  );
  const combined = AbortSignal.any([signal, timeout]);
  try {
    combined.throwIfAborted();
    const { text } = await request(
      "chat",
      {
        base,
        key,
        model,
        expandEffort: options.expandEffort ?? "auto",
        messages: [
          {
            role: "system",
            content:
              '把 Comic Market 目录搜索词转换为同一作品、社团、题材或商品的日文原名和常用别称，按相关度排列，最多六个。不要重复原词，不确定时输出 []。只输出 JSON 字符串数组，例如 ["ブルーアーカイブ","ブルアカ"]。',
          },
          { role: "user", content: query.trim() },
        ],
      },
      combined,
    );
    combined.throwIfAborted();
    const answer = text
      .replace(/^[\s\S]*<\/(?:think|thinking|reasoning)>/i, "")
      .trim();
    const list = JSON.parse(
      answer.slice(answer.indexOf("["), answer.lastIndexOf("]") + 1),
    );
    if (!Array.isArray(list)) throw Error();
    const norm = (value) => value.normalize("NFKC").toLowerCase().trim();
    const seen = new Set([norm(query)]);
    const words = [];
    for (const item of list) {
      if (
        typeof item !== "string" ||
        item.length > 64 ||
        /[\r\n]/.test(item) ||
        boothQuery(item) ||
        !isTextQuery(item) ||
        seen.has(norm(item))
      )
        continue;
      seen.add(norm(item));
      words.push(item.trim());
      if (words.length === 6) break;
    }
    return { words, status: words.length ? "" : "没有找到其他别名" };
  } catch (err) {
    if (signal.aborted) return { words: [], status: "" };
    return {
      words: [],
      status:
        timeout.aborted || err.name === "TimeoutError"
          ? "扩词超时，保留原词结果"
          : "扩词失败，保留原词结果",
    };
  }
}
