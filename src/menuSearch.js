import { socialLinks } from "./social.js";
import { profile } from "./browserScan.js";
import { assessXBatch } from "../agent/menuSearch.js";
import { searchProvider, supportsWebSearch } from "../agent/webSearch.js";

export function hasXSearch(options) {
  return searchProvider(options) === "xai" && supportsWebSearch(options);
}
export function xHandle(b) {
  for (const { href } of socialLinks(b)) {
    const ref = profile(href);
    if (ref?.[0] === "x") return ref[1];
  }
}

// Cache only public leads in this client session. Reassess shared handles
// against the current list on every preview, including cached results.
const cache = new Map();
export async function scanWithGrok(booths, event, options, signal, request) {
  const { base, model, key } = options;
  const rows = booths.map((b) => ({ id: b.id, handle: xHandle(b) }));
  const handles = [...new Set(rows.map((b) => b.handle).filter(Boolean))];
  const token = (h) => JSON.stringify([new URL(base).origin, model, event, h]);
  for (const [k, v] of cache) if (v.until <= Date.now()) cache.delete(k);
  const next = handles.filter((h) => !cache.has(token(h))).slice(0, 5);
  if (next.length) {
    const posts = await request(
      "xmenus",
      { base, model, key, event, handles: next },
      signal,
    );
    signal?.throwIfAborted();
    for (const handle of next) {
      const hits = posts.filter((p) => p.handle === handle);
      cache.set(token(handle), {
        posts: hits,
        until: Date.now() + (hits.length ? 360 : 15) * 60000,
      });
    }
  }
  const ready = rows.filter((b) => b.handle && cache.has(token(b.handle)));
  const results = assessXBatch(
    ready,
    event,
    handles.flatMap((h) => cache.get(token(h))?.posts || []),
  );
  const byId = new Map(results.map((r) => [r.id, r]));
  return rows.map(
    ({ id, handle }) =>
      byId.get(id) ?? {
        id,
        status: handle ? "deferred" : "no-x",
        candidates: [],
      },
  );
}

export async function previewByName(
  booth,
  event,
  { base, key, model },
  signal,
  request,
) {
  const posts = await request(
    "xmenus",
    { base, key, model, event, circle: booth.name },
    signal,
  );
  signal.throwIfAborted();
  return [
    {
      id: booth.id,
      status: posts.length ? "ready" : "empty",
      candidates: posts.map((post) => ({
        ...post,
        confident: false,
        reason: "按社团名匹配，请核对账号和摊位",
      })),
    },
  ];
}
