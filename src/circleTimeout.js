export const connectionSeconds = [5, 10, 15, 30, 45, 60, 90, 120];
export const loginMinutes = [1, 3, 5, 10, 15, 30];
const key = "cmcomp.circleTimeout";

export function snapshot() {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function circleTimeouts(raw = snapshot()) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    // Invalid preferences fall back to the connector defaults.
  }
  return {
    seconds: connectionSeconds.includes(data?.seconds) ? data.seconds : 0,
    minutes: loginMinutes.includes(data?.minutes) ? data.minutes : 5,
  };
}

const subscribers = new Set();
export function subscribe(notify) {
  subscribers.add(notify);
  window.addEventListener("storage", notify);
  return () => {
    subscribers.delete(notify);
    window.removeEventListener("storage", notify);
  };
}

export function saveTimeouts(patch) {
  localStorage.setItem(key, JSON.stringify({ ...circleTimeouts(), ...patch }));
  for (const notify of subscribers) notify();
}

// The native queue can take longer to drain than the UI should wait.
// Never interrupt a favorite write or its verification read.
export async function circleRequest(send, body, signal) {
  const seconds = circleTimeouts().seconds;
  if (
    !seconds ||
    body.chat ||
    ![
      "resume",
      "open",
      "watch",
      "read",
      "search",
      "next",
      "companies",
      "refreshFavorites",
    ].includes(body.action)
  )
    return send("webcatalog", body, signal);
  signal?.throwIfAborted();
  const timeout = new AbortController();
  const limit = signal
    ? AbortSignal.any([signal, timeout.signal])
    : timeout.signal;
  const timer = setTimeout(
    () =>
      timeout.abort(
        new DOMException(
          "Circle.ms 连接超时，请重试或延长连接超时。",
          "TimeoutError",
        ),
      ),
    seconds * 1000,
  );
  let stop;
  const cancelled = new Promise((_, reject) => {
    stop = () => reject(limit.reason);
    limit.addEventListener("abort", stop, { once: true });
  });
  try {
    return await Promise.race([
      cancelled,
      send("webcatalog", { ...body, connectionSeconds: seconds }, limit),
    ]);
  } finally {
    clearTimeout(timer);
    limit.removeEventListener("abort", stop);
  }
}
