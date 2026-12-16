import { chinaProvider } from "./chinaSearch.js";

export const expansionTimes = [15, 30, 45, 60];
export const expansionTimeout = (seconds) =>
  expansionTimes.includes(seconds) ? seconds : 30;

// Keep chat/search and keyword generation independent. A relay may only
// implement the standard chat parameters, so leave unknown models untouched.
export function expansionPolicy({ base, model = "", expandEffort = "auto" }) {
  const origin = URL.parse(base)?.origin;
  const defaults = { label: "模型默认", params: {} };
  if (!origin || expandEffort === "default") return defaults;
  const off = expandEffort !== "low";
  const grok = model.match(/(?:^|\/)grok-4\.([3567])(?:-latest)?$/i);
  if (grok && ["https://api.x.ai", "https://openrouter.ai"].includes(origin)) {
    const effort = off && grok[1] === "3" ? "none" : "low";
    return {
      label: effort === "none" ? "关闭思考" : "低强度",
      params:
        origin === "https://openrouter.ai"
          ? { reasoning: { effort } }
          : { reasoning_effort: effort },
    };
  }
  const provider = chinaProvider(origin);
  if (
    provider === "qwen" &&
    /^qwen(?:3|4|-(?:plus|turbo|flash))/i.test(model) &&
    !/thinking|instruct/i.test(model)
  )
    return off
      ? { label: "关闭思考", params: { enable_thinking: false } }
      : defaults;
  if (
    (provider === "glm" && /^glm-(?:4\.[567]|5)/i.test(model)) ||
    (origin === "https://api.deepseek.com" && /^deepseek-v4/i.test(model))
  )
    return off
      ? { label: "关闭思考", params: { thinking: { type: "disabled" } } }
      : defaults;
  return defaults;
}
