import { modelFetch } from "./modelFetch.js";
import { chinaProvider } from "./chinaSearch.js";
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
    .replace(/\/(models|chat\/completions|responses)$/, "");
  // Only Ollama Cloud's native endpoints imply its OpenAI-compatible prefix.
  if (
    url.origin === "https://ollama.com" &&
    ["", "/api", "/api/chat", "/api/tags"].includes(path)
  )
    path = "/v1";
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
const labels = {
  default: "模型默认",
  none: "关闭思考",
  low: "低强度",
  medium: "中强度",
  high: "高强度",
  max: "最高强度",
};

// Report only levels representable by this provider's Chat Completions API.
// Never transfer a previous model's unsupported effort to the next model.
export function reasoningPolicy({
  base,
  model = "",
  reasoningEffort = "auto",
} = {}) {
  const url = URL.parse(base);
  const host = url?.origin;
  const router = host === "https://openrouter.ai";
  const provider = chinaProvider(host);
  const name = model.trim().replace(/^(?:openai|x-ai|deepseek|google)\//i, "");
  const graded = ["low", "medium", "high"];
  const full = ["none", ...graded];
  let levels = [];
  let encode = (effort) =>
    router ? { reasoning: { effort } } : { reasoning_effort: effort };
  if (url && /^grok-4\.[567](?:-latest)?$/i.test(name)) levels = graded;
  else if (url && /^grok-4\.3(?:-latest)?$/i.test(name))
    levels = ["none", "low", "medium"];
  else if (
    url &&
    /^gpt-5\.[1245](?:-mini|-nano)?(?:-\d{4}-\d{2}-\d{2})?$/i.test(name)
  )
    levels = full;
  else if (
    url &&
    /^(?:gpt-5(?:-mini|-nano)?|o[13](?:-mini)?|o4-mini)(?:-\d{4}-\d{2}-\d{2})?$/i.test(
      name,
    )
  )
    levels = graded;
  else if (
    (router || host === "https://generativelanguage.googleapis.com") &&
    /^gemini-3(?:\.\d+)?-(?:flash|pro)/i.test(name)
  )
    levels = ["low", "high"];
  else if (
    (router || host === "https://api.deepseek.com") &&
    /^deepseek-(?:v4|flash|pro)/i.test(name)
  ) {
    levels = ["none", "low", "high"];
    if (!router) {
      levels.push("max");
      encode = (effort) =>
        effort === "none"
          ? { thinking: { type: "disabled" } }
          : { thinking: { type: "enabled" }, reasoning_effort: effort };
    }
  } else if (provider === "glm" && /^glm-(?:4\.[567]|5)/i.test(name)) {
    levels = ["none"];
    encode = () => ({ thinking: { type: "disabled" } });
  } else if (
    provider === "qwen" &&
    /^qwen(?:3|4|-(?:plus|turbo|flash))/i.test(name) &&
    !/thinking|instruct/i.test(name)
  ) {
    levels = ["none"];
    encode = () => ({ enable_thinking: false });
  }
  const supported = ["auto", "default", ...levels];
  const effort =
    reasoningEffort === "auto"
      ? url && interactiveGrok(url, model)
        ? "low"
        : "default"
      : reasoningEffort;
  if (!supported.includes(effort))
    return { supported, label: "当前模型不支持此强度", params: {} };
  return {
    supported,
    label: labels[effort],
    params: effort === "default" ? {} : encode(effort),
  };
}

// Validate the entire turn before handing any of its calls to a tool loop.
// A truncated second call must not leave an executable first write.
function validCalls(calls) {
  if (!Array.isArray(calls)) return false;
  const ids = new Set();
  return calls.every((call) => {
    const fn = call?.function;
    if (
      typeof call?.id !== "string" ||
      !call.id.trim() ||
      ids.has(call.id) ||
      (call.type != null && call.type !== "function") ||
      typeof fn?.name !== "string" ||
      !fn.name.trim() ||
      typeof fn.arguments !== "string"
    )
      return false;
    ids.add(call.id);
    try {
      const args = JSON.parse(fn.arguments);
      return args !== null && typeof args === "object" && !Array.isArray(args);
    } catch {
      return false;
    }
  });
}

export async function complete(
  { base, key, model, messages, tools, expandEffort, reasoningEffort },
  signal,
) {
  if (signal?.aborted) throw Error("已取消");
  if (!model?.trim()) throw Error("请填写模型名称");
  const url = chatURL(base);
  const grok = interactiveGrok(url, model);
  const policy =
    expandEffort !== undefined
      ? expansionPolicy({ base, model, expandEffort })
      : reasoningPolicy({ base, model, reasoningEffort });
  const timeout = AbortSignal.timeout(
    expandEffort === undefined && ["high", "max"].includes(reasoningEffort)
      ? 120000
      : grok
        ? 90000
        : 60000,
  );
  function checkAbort(err) {
    if (signal?.aborted) throw Error("已取消");
    if (timeout.aborted || err?.name === "TimeoutError")
      throw Error("模型请求超时");
  }
  const response = await modelFetch(url, {
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(url.hostname === "api.anthropic.com"
        ? { "anthropic-dangerous-direct-browser-access": "true" }
        : {}),
      ...(key?.trim() ? { Authorization: "Bearer " + key.trim() } : {}),
    },
    body: JSON.stringify({
      model,
      ...policy.params,
      messages,
      ...(tools?.length ? { tools } : {}),
      stream: false,
    }),
  }).catch((err) => {
    checkAbort(err);
    throw Error("无法连接模型，请核对接口和服务状态");
  });
  checkAbort();
  async function readBody() {
    const data = await response.json().catch((err) => {
      checkAbort(err);
      if (!response.ok) return null;
      if (err?.name === "SyntaxError")
        throw Error("未收到有效回复，模型接口返回的 JSON 格式有误");
      throw Error("模型回复传输中断，请重试");
    });
    checkAbort();
    return data;
  }
  if (
    [400, 422].includes(response.status) &&
    expandEffort === undefined &&
    Object.keys(policy.params).length
  ) {
    const error = await readBody();
    if (
      /reasoning|thinking/i.test(
        [error?.error?.param, error?.error?.message, error?.message].join(" "),
      )
    )
      throw Error("当前接口不支持此思考强度，请改用模型默认");
  }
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
  const data = await readBody();
  const choice = data?.choices?.[0];
  const message = choice?.message;
  const reason = choice?.finish_reason;
  if (["length", "max_tokens"].includes(reason))
    throw Error("模型回复不完整，请缩小范围后重试");
  if (
    data?.error ||
    choice?.error ||
    (message?.role != null && message.role !== "assistant") ||
    ["error", "content_filter", "network_error", "sensitive"].includes(reason)
  )
    throw Error("模型未能完成回复，请核对接口和服务状态");
  if (
    (message?.tool_calls != null && !validCalls(message.tool_calls)) ||
    (reason === "tool_calls" && !message?.tool_calls?.length)
  )
    throw Error("模型返回了无效的工具调用，请核对模型和接口");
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
      ...(url.hostname === "api.deepseek.com" &&
      message.tool_calls?.length &&
      typeof message.reasoning_content === "string"
        ? { reasoning_content: message.reasoning_content }
        : {}),
    },
  };
}
