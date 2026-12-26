const maxSource = 10 * 1024 * 1024;

// Only canonical post attachments. Reject credentials, ports, unsigned
// query extensions, redirects and even paths normalized by the URL parser.
export function publicImageURL(url) {
  return (
    typeof url === "string" &&
    url.length <= 2048 &&
    (/^https:\/\/pbs\.twimg\.com\/media\/[\w-]+(?:\.(?:jpg|jpeg|png|gif|webp))?(?:\?format=(?:jpg|jpeg|png|webp)&name=(?:orig|large|medium|small|\d+x\d+))?$/.test(
      url,
    ) ||
      /^https:\/\/cdn\.bsky\.app\/img\/feed_fullsize\/plain\/did:(?:plc|web):[a-zA-Z0-9.:-]+\/[a-zA-Z0-9]+(?:@(?:jpeg|png|webp))?$/.test(
        url,
      ))
  );
}

export async function publicImage(url, signal, relay = false) {
  if (!publicImageURL(url)) throw Error("不支持的公开原帖配图");
  signal.throwIfAborted();
  const response = await fetch(relay ? "/api/agent/public-image" : url, {
    ...(relay && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    }),
    signal,
    credentials: "omit",
    redirect: "error",
    referrerPolicy: relay ? "origin" : "no-referrer",
    cache: "no-store",
  });
  const type = response.headers.get("content-type")?.split(";")[0].trim();
  if (
    !response.ok ||
    !/^image\/(jpeg|png|webp|gif)$/i.test(type) ||
    Number(response.headers.get("content-length")) > maxSource
  ) {
    // A stalled transport must not retain a preview slot during cleanup.
    response.body?.cancel().catch(() => {});
    throw Error("image");
  }
  if (!response.body) throw Error("empty image");
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  // Stop consuming a stalled body even if the fetch implementation has
  // already fulfilled the response and no longer observes the signal.
  const stop = () => reader.cancel().catch(() => {});
  signal.addEventListener("abort", stop, { once: true });
  try {
    if (signal.aborted) stop();
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > maxSource) {
        stop();
        throw Error("size");
      }
      if (value.byteLength) chunks.push(value);
    }
    if (!size) throw Error("empty image");
    return new Blob(chunks, { type });
  } finally {
    signal.removeEventListener("abort", stop);
    reader.releaseLock();
  }
}
