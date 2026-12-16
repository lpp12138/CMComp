import { expansionPolicy } from "./expansion.js";
const local = new Set(["127.0.0.1", "localhost", "[::1]"]);
export function modelBase(base) {
  let url;
  try {
    url = new URL(base);
  } catch {
    throw Error("请填写完整的模型接口地址");
  }
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && local.has(url.hostname))
  )
    throw Error("请使用 HTTPS 或本机 HTTP 模型接口");
  let path = url.pathname
    .replace(/\/+$/, "")
    .replace(/\/(models|chat\/completions)$/, "");
  if (!path && url.hostname === "generativelanguage.googleapis.com")
    path = "/v1beta";
  if (!path && url.hostname === "openrouter.ai") path = "/api/v1";
  if (
    !path &&
    [
      "api.anthropic.com",
      "api.x.ai",
      "us.api.x.ai",
      "api.openai.com",
      "api.moonshot.cn",
      "api.moonshot.ai",
    ].includes(url.hostname)
  )
    path = "/v1";
  url.pathname = path + "/";
  return url;
}
export function chatURL(base) {
  const url = modelBase(base);
  if (
    url.hostname === "generativelanguage.googleapis.com" &&
    /^\/v1(?:beta)?\/$/.test(url.pathname)
  )
    url.pathname += "openai/";
  url.pathname += "chat/completions";
  return url;
}
// Keep optional xAI parameters off third-party Chat Completions gateways.
export function interactiveGrok(url, model) {
  return (
    ["https://api.x.ai", "https://us.api.x.ai"].includes(url.origin) &&
    /^grok-4\.[567](?:-latest)?$/i.test(model)
  );
}
export async function complete(
  { base, key, model, messages, tools, expandEffort },
  signal,
) {
  if (!model?.trim()) throw Error("请填写模型名称");
  const url = chatURL(base);
  const grok = interactiveGrok(url, model);
  const timeout = AbortSignal.timeout(grok ? 90000 : 60000);
  const response = await fetch(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(url.hostname === "api.anthropic.com"
        ? { "anthropic-dangerous-direct-browser-access": "true" }
        : {}),
      ...(key ? { Authorization: "Bearer " + key } : {}),
    },
    body: JSON.stringify({
      model,
      ...(expandEffort !== undefined
        ? expansionPolicy({ base, model, expandEffort }).params
        : grok
          ? { reasoning_effort: "low" }
          : {}),
      messages,
      ...(tools?.length ? { tools } : {}),
      stream: false,
    }),
  }).catch((err) => {
    throw Error(
      signal?.aborted
        ? "已取消"
        : err.name === "TimeoutError"
          ? "模型请求超时"
          : "无法连接模型，请核对接口和服务状态",
    );
  });
  if (!response.ok)
    throw Error(
      "模型接口 HTTP " +
        response.status +
        ([401, 403].includes(response.status)
          ? "，请检查 API Key 和模型权限"
          : response.status === 404
            ? "，请检查接口路径及模型名称"
            : ""),
    );
  const data = await response.json().catch(() => {
    if (signal?.aborted) throw Error("已取消");
    if (timeout.aborted) throw Error("模型请求超时");
    return null;
  });
  const message = data?.choices?.[0]?.message;
  const text = typeof message?.content === "string" ? message.content : "";
  if (!text.trim() && !message?.tool_calls?.length)
    throw Error(
      "未收到有效回复，请检查模型是否支持 Chat Completions 和工具调用",
    );
  return {
    text,
    message: {
      role: "assistant",
      content: text || null,
      ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {}),
    },
  };
}
