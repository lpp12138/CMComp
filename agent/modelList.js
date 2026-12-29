import { modelFetch } from "./modelFetch.js";
import { modelBase } from "./model.js";

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalize(payload, gemini) {
  const rows = Array.isArray(payload)
    ? payload
    : (payload?.data ?? payload?.models);
  if (!Array.isArray(rows)) throw Error("模型列表格式不受支持");
  const models = new Map();
  for (const row of rows) {
    if (
      gemini &&
      Array.isArray(row?.supportedGenerationMethods) &&
      !row.supportedGenerationMethods.includes("generateContent")
    )
      continue;
    const name = clean(row?.name);
    let id = clean(row) || clean(row?.id) || name;
    if (gemini) id = id.replace(/^models\//, "");
    if (!id || models.has(id)) continue;
    const label =
      clean(row?.displayName) ||
      clean(row?.display_name) ||
      (gemini ? "" : name);
    models.set(id, { id, name: label || id });
  }
  return { models: [...models.values()] };
}

export async function listModels({ base, key }, signal) {
  const url = modelBase(base);
  url.pathname += "models";
  const headers = { Accept: "application/json" };
  const token = clean(key);
  const gemini =
    url.hostname === "generativelanguage.googleapis.com" &&
    !url.pathname.endsWith("/openai/models");
  if (url.hostname === "api.anthropic.com") {
    headers["anthropic-dangerous-direct-browser-access"] = "true";
    headers["anthropic-version"] = "2023-06-01";
    if (token) headers["x-api-key"] = token;
  } else if (gemini) {
    if (token) headers["x-goog-api-key"] = token;
  } else if (token) {
    headers.Authorization = "Bearer " + token;
  }

  const timeout = AbortSignal.timeout(15000);
  const request = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const all = new Map(),
    cursors = new Set();
  while (true) {
    let response, payload;
    try {
      request.throwIfAborted();
      response = await modelFetch(new URL(url), {
        redirect: "error",
        method: "GET",
        headers,
        signal: request,
      });
      if (response.ok) payload = await response.json();
    } catch {
      if (request.aborted) throw request.reason;
      throw Error(response ? "模型列表格式不受支持" : "无法连接模型列表接口");
    }
    if (!response.ok) throw Error("模型列表 HTTP " + response.status);
    for (const model of normalize(payload, gemini).models)
      if (!all.has(model.id)) all.set(model.id, model);
    const cursor = gemini
      ? payload.nextPageToken
      : url.hostname === "api.anthropic.com" &&
        payload.has_more &&
        payload.last_id;
    if (!cursor || cursors.has(cursor)) break;
    cursors.add(cursor);
    url.searchParams.set(gemini ? "pageToken" : "after_id", cursor);
  }
  return { models: [...all.values()] };
}
