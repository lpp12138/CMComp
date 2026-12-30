import { tr } from "./i18n.js";

const labels = {
  pending: "待加载",
  loading: "加载中",
  retry: "稍后重试",
  limited: "已限流",
  login: "需登录 Circle.ms",
  paused: "读图已暂停",
  wrongEvent: "届次不符",
  unavailable: "加载失败",
};

// The viewport observer owns this empty label. A scroll should not require
// a React render of the list for each change of request state.
export function setCutState(element, state) {
  if (element.dataset.cutState !== state) {
    if (state) element.dataset.cutState = state;
    else delete element.dataset.cutState;
  }
  const label = element.querySelector?.(".directory-cut-status");
  if (!label) return;
  const text = state ? tr(labels[state]) : "";
  if (label.textContent !== text) label.textContent = text;
}

// The repair queue may be unmounted while the user signs in. Clear only
// session-related stops, never a rate limit or a genuine image failure.
export const cutAttempts = new Map();
let waiting = false;
export function catalogResult(status) {
  if (["login", "paused", "wrongEvent"].includes(status)) waiting = true;
  if (!waiting || status !== "ready") return;
  waiting = false;
  for (const [key, attempt] of cutAttempts)
    if (attempt.reason) cutAttempts.delete(key);
  globalThis.document?.dispatchEvent?.(new Event("cmcomp-catalog-resumed"));
}
