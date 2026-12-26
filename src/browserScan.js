import { assessMenus } from "../agent/assess.js";

const sixHours = 6 * 3600_000;
const prefix = "cmcomp.scan.";
const memory = new Map();
let nextPrune = 0;
function schedulePrune() {
  if (Date.now() < nextPrune) return;
  nextPrune = Infinity;
  if (typeof requestIdleCallback === "function")
    requestIdleCallback(prune, { timeout: 10000 });
  else setTimeout(prune, 1000);
}
function prune() {
  const now = Date.now();
  nextPrune = now + 3600_000;
  for (const [key, value] of memory)
    if (value.until <= now) memory.delete(key);
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      try {
        if (JSON.parse(localStorage.getItem(key))?.until > now) continue;
      } catch {}
      localStorage.removeItem(key);
    }
  } catch {}
}
function cached(key) {
  let value = memory.get(key);
  try {
    const stored = JSON.parse(localStorage.getItem(prefix + key));
    if (stored && (!value || stored.until > value.until)) value = stored;
  } catch {}
  if (value?.until > Date.now()) return value;
}
function store(key, value) {
  try {
    localStorage.setItem(prefix + key, JSON.stringify(value));
    memory.delete(key);
  } catch {
    // Private windows and browsers at quota can still reuse the current batch.
    memory.set(key, value);
  }
}
export function profile(value) {
  const url = URL.parse(value);
  if (!url) return;
  const [, user, actor] = url.pathname.split("/");
  if (url.hostname === "bsky.app" && user === "profile" && actor)
    return ["bsky", actor.toLowerCase()];
  if (
    /^(www\.|mobile\.)?(twitter|x)\.com$/.test(url.hostname) &&
    /^\w{1,15}$/.test(user) &&
    !/^(i|intent|search|home|explore|hashtag|share)$/i.test(user)
  )
    return ["x", user.toLowerCase()];
}
function wait(delay, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, delay);
    signal?.addEventListener("abort", abort, { once: true });
  });
}
async function bluesky(handle, signal) {
  const actor = encodeURIComponent(handle);
  const url =
    "https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?filter=posts_no_replies&limit=30&actor=" +
    actor;
  for (let limit = cached("bsky"); limit; limit = cached("bsky")) {
    const ms = limit.until - Date.now();
    if (ms > 15000) throw Error("Bluesky 已限流");
    await wait(ms, signal);
  }
  store("bsky", { until: Date.now() + 10000 });
  const response = await fetch(url, {
    signal: AbortSignal.any([
      AbortSignal.timeout(20000),
      ...(signal ? [signal] : []),
    ]),
  });
  if (!response.ok) {
    if (response.status !== 429) throw Error("HTTP " + response.status);
    const after = response.headers.get("retry-after");
    const retryAt = Number.isFinite(Number(after))
      ? Date.now() + Number(after) * 1000
      : Date.parse(after);
    const resetAt = Number(response.headers.get("x-rate-limit-reset")) * 1000;
    store("bsky", {
      until: Math.max(Date.now() + 900000, retryAt || 0, resetAt || 0),
    });
    throw Error("HTTP " + response.status);
  }
  const { feed } = await response.json();
  return feed
    .filter(
      ({ post, reason }) =>
        !reason &&
        [post.author.handle.toLowerCase(), post.author.did].includes(handle),
    )
    .map(({ post }) => ({
      menuUrl:
        "https://bsky.app/profile/" +
        actor +
        "/post/" +
        post.uri.split("/").at(-1),
      text: post.record.text,
      date: post.record.createdAt,
      images: (post.embed?.images || post.embed?.media?.images || []).map(
        (img) => img.fullsize,
      ),
    }));
}

export async function browserScan({ booths, event }, readX, signal) {
  signal?.throwIfAborted();
  schedulePrune();
  const blocked = new Set();
  const results = [];
  let left = 10;
  for (const { id, socialUrl } of booths) {
    signal?.throwIfAborted();
    const ref = profile(socialUrl);
    if (!ref) {
      results.push({ id, status: "browser" });
      continue;
    }
    const [site, handle] = ref;
    const key = ref.join("/");
    let entry = cached(key);
    if (!entry) {
      if (site === "x" && !readX) {
        results.push({ id, status: "browser" });
        continue;
      }
      if (!left || blocked.has(site)) {
        results.push({ id, status: "deferred" });
        continue;
      }
      left--;
      try {
        if (site === "x" && cached("x")) throw Error("X 已限流");
        const feed =
          site === "x"
            ? await readX(handle, signal)
            : await bluesky(handle, signal);
        signal?.throwIfAborted();
        const candidates = feed.filter((p) =>
          /品書|しながき|品がき|menu|頒布物|価格表|お品かき|ラインナップ/i.test(
            (p.text ?? "").normalize("NFKC"),
          ),
        );
        entry = { until: Date.now() + sixHours, candidates };
        store(key, entry);
      } catch (err) {
        signal?.throwIfAborted();
        const status = ["x-login", "x-unavailable"].includes(err.code)
          ? err.code
          : "blocked";
        if (status !== "x-unavailable") blocked.add(site);
        if (site === "x" && err.until) store("x", { until: err.until });
        results.push({ id, status });
        continue;
      }
    }
    results.push({ id, candidates: entry.candidates });
  }
  return assessMenus({ booths, event }, results, profile);
}
