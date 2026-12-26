// One conversation, one event. No persistent cache or shared login data.
export function chatMenuReader(request, now = Date.now) {
  const archive = new Map();
  let failures = 0,
    resumeAt = 0;
  function clear() {
    archive.clear();
    failures = resumeAt = 0;
  }
  async function read(route, body, signal) {
    if (route !== "timeline" && route !== "menu-post")
      return request(route, body, signal);
    signal?.throwIfAborted();
    const key =
      route === "timeline" ? "profile:" + body.handle : "post:" + body.status;
    const previous = archive.get(key);
    const fresh = previous && now() - previous.time < 15 * 60 * 1000;
    if (fresh && previous.signal === signal && signal) return previous.value;
    try {
      if (now() < resumeAt)
        throw Object.assign(Error("blocked"), { code: "blocked" });
      const value = await request(route, body, signal);
      signal?.throwIfAborted();
      failures = 0;
      if (route === "timeline" ? value?.length : value?.menuUrl) {
        archive.delete(key);
        archive.set(key, { value, time: now(), signal });
        if (archive.size > 300) archive.delete(archive.keys().next().value);
      }
      return value;
    } catch (e) {
      signal?.throwIfAborted();
      const code = e.code || e.message;
      if (code === "x-login") clear();
      if (code !== "blocked") throw e;
      if (now() >= resumeAt && ++failures >= 3) {
        resumeAt = now() + 60_000;
        failures = 0;
      }
      if (!fresh || archive.get(key) !== previous) throw e;
      return {
        cachedAt: new Date(previous.time).toISOString(),
        value: previous.value,
      };
    }
  }
  return { read, clear };
}
