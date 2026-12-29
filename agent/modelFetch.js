// Only model traffic uses the native bridge. Keep catalog sessions, browser
// builds and Node on their original fetch implementation.
export const nativeModelTransport =
  import.meta.env?.MODE === "mobile" &&
  globalThis.Capacitor?.isNativePlatform?.();

export async function modelFetch(url, init) {
  if (!nativeModelTransport) return fetch(url, init);
  return nativeRequest(globalThis.Capacitor.Plugins.CapacitorHttp, url, init);
}

export async function nativeRequest(
  http,
  url,
  { method, headers, body, signal },
) {
  signal?.throwIfAborted();
  // CapacitorHttp has no AbortSignal. Stop waiting immediately and discard
  // late replies, without retrying a potentially billable POST.
  let abort;
  const cancelled = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal?.addEventListener("abort", abort, { once: true });
  });
  try {
    const result = await Promise.race([
      http.request({
        url: String(url),
        method,
        // Ollama Cloud rejects Android’s default Dalvik user agent (403).
        headers: { ...headers, "User-Agent": "CMComp/1.0" },
        data: body,
        disableRedirects: true,
        connectTimeout: 15000,
        readTimeout: 120000,
        responseType: "text",
      }),
      cancelled,
    ]);
    signal?.throwIfAborted();
    const { status, data } = result;
    if (status >= 300 && status < 400) throw Error("Unexpected redirect");
    const content = typeof data === "string" ? data : JSON.stringify(data);
    return new Response([204, 205].includes(status) ? null : content, {
      status,
      headers: result.headers,
    });
  } finally {
    signal?.removeEventListener("abort", abort);
  }
}
