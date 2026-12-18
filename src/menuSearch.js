import { exactMenu, conflictingMenu } from "../agent/assess.js";
import { statusLink } from "../agent/xMenus.js";
import { socialLinks } from "./social.js";
import { profile } from "./browserScan.js";
import { assessXBatch } from "../agent/menuSearch.js";
import { searchProvider, supportsWebSearch } from "../agent/webSearch.js";
import { judgeMenus } from "./menuJudge.js";

export function menuProvider(options) {
  if (!options?.model?.trim() || !URL.parse(options.base)) return null;
  const provider = supportsWebSearch(options) && searchProvider(options);
  // Grounded Google replies are display-only. Use independent original posts.
  return provider && provider !== "gemini" ? provider : "reader";
}
function xHandle(b) {
  for (const { href } of socialLinks(b)) {
    const ref = profile(href);
    if (ref?.[0] === "x") return ref[1];
  }
}
const cache = new Map();
const judgments = new Map();
const prune = (map) => {
  for (const [k, v] of map) if (v.until <= Date.now()) map.delete(k);
};

async function discover(booths, event, options, signal, request, byName) {
  const { base, model, key, searchMode } = options;
  const provider = menuProvider(options);
  const linked = byName
    ? []
    : booths.filter(
        (b) =>
          !b.imageUrl &&
          statusLink(b.menuUrl) &&
          xHandle(b) === statusLink(b.menuUrl).handle,
      );
  const rows = booths.map((b) => ({
    id: b.id,
    handle: byName ? undefined : xHandle(b),
    name: b.name?.trim(),
  }));
  const handles = [...new Set(rows.map((b) => b.handle).filter(Boolean))];
  const names = [
    ...new Set(rows.filter((r) => !r.handle && r.name).map((r) => r.name)),
  ];
  const token = (type, h) =>
    JSON.stringify([new URL(base).origin, provider, model, event, type, h]);
  prune(cache);
  const linkKeys = new Map(
    linked.map((b) => [b.id, token("post", statusLink(b.menuUrl).id)]),
  );
  const refresh = linked
    .filter((b) => !cache.has(linkKeys.get(b.id)))
    .slice(0, 5);
  if (refresh.length) {
    const posts = await request(
      "menus",
      { links: refresh.map((b) => b.menuUrl) },
      signal,
    );
    signal?.throwIfAborted();
    for (const b of refresh) {
      const handle = xHandle(b);
      const post = posts.find(
        (p) =>
          p.handle === handle &&
          statusLink(p.menuUrl)?.id === statusLink(b.menuUrl).id,
      );
      if (post?.images.length)
        cache.set(linkKeys.get(b.id), {
          posts: [post],
          until: Date.now() + 360 * 60000,
        });
    }
  }
  const next = handles
    .filter(
      (h) =>
        !cache.has(token("x", h)) &&
        rows.some((r) => r.handle === h && !cache.has(linkKeys.get(r.id))),
    )
    .slice(0, provider === "xai" ? 5 : 2);
  const circle = next.length
    ? undefined
    : names.find((name) => !cache.has(token("name", name)));
  if (next.length || circle) {
    const posts = await request(
      "menus",
      {
        base,
        model,
        key,
        event,
        searchMode,
        useWeb: provider !== "xai",
        ...(circle ? { circle } : { handles: next }),
      },
      signal,
    );
    signal?.throwIfAborted();
    for (const handle of circle ? [circle] : next) {
      const hits = circle ? posts : posts.filter((p) => p.handle === handle);
      cache.set(token(circle ? "name" : "x", handle), {
        posts: hits,
        until:
          Date.now() +
          (hits.some((p) => p.images.length) ? 360 : hits.length ? 1 : 15) *
            60000,
      });
    }
  }
  const ready = rows.filter(
    (b) =>
      b.handle &&
      (cache.has(linkKeys.get(b.id)) || cache.has(token("x", b.handle))),
  );
  const results = assessXBatch(
    ready,
    event,
    [
      ...new Set(
        ready.map(
          (b) =>
            cache.get(linkKeys.get(b.id)) || cache.get(token("x", b.handle)),
        ),
      ),
    ].flatMap((entry) => entry.posts),
  );
  const byId = new Map(results.map((r) => [r.id, r]));
  return rows.map(({ id, handle, name }) => {
    if (byId.has(id)) {
      const result = byId.get(id);
      const linkedPost = cache.get(linkKeys.get(id))?.posts[0];
      if (linkedPost)
        result.candidates = result.candidates.filter(
          (p) => p.menuUrl === linkedPost.menuUrl,
        );
      return result;
    }
    const entry = !handle && name && cache.get(token("name", name));
    if (!entry)
      return {
        id,
        status: handle || name ? "deferred" : "missing",
        candidates: [],
      };
    return {
      id,
      status: entry.posts.length ? "ready" : "empty",
      candidates: entry.posts.map((post) => ({
        ...post,
        confident: false,
        reason: "按社团名匹配，请核对账号和摊位",
      })),
    };
  });
}

export async function scanMenusAI(
  booths,
  event,
  options,
  signal,
  request,
  read,
  mode = "auto",
  progress = () => {},
) {
  const provider = menuProvider(options);
  if (!provider) {
    const candidates = await read(booths, event, signal);
    return candidates.map((row) => ({
      ...row,
      candidates: row.candidates.map((post) =>
        post.confident
          ? { ...post, confident: false, reason: "请先配置模型以自动补齐" }
          : post,
      ),
    }));
  }
  let rows;
  if (mode === "reader" || provider === "reader") {
    progress("正在读取社交主页…");
    rows = await read(booths, event, signal);
  } else {
    progress(
      provider === "xai" ? "正在搜索 X 并核对原帖…" : "正在搜索公开品书…",
    );
    try {
      rows = await discover(
        booths,
        event,
        options,
        signal,
        request,
        mode === "name",
      );
    } catch (err) {
      signal?.throwIfAborted();
      if (
        !read ||
        !booths.some((b) => socialLinks(b).some((l) => profile(l.href)))
      )
        throw err;
      progress("联网查找失败，已改用社交主页");
      rows = (await read(booths, event, signal)).map((row) => ({
        ...row,
        fallback: true,
      }));
    }
  }
  signal?.throwIfAborted();
  if (!rows.some((r) => r.candidates.length)) return rows;
  progress("AI 正在核对品书…");
  prune(judgments);
  const roster = new Map(booths.map((b) => [b.id, b]));
  // An explicit event, menu, author, circle and desk outrank a second
  // language-model guess. Never infer an image URL from an excerpt.
  rows = rows.map((row) => ({
    ...row,
    candidates: row.candidates.map((post) =>
      conflictingMenu(post, roster.get(row.id) || {})
        ? {
            ...post,
            confident: false,
            reason: "参展日期或摊位不符，请手动核对",
          }
        : post,
    ),
  }));
  const handles = booths.map(xHandle);
  const direct = new Set();
  if (mode !== "name")
    rows = rows.map((row) => {
      const b = roster.get(row.id);
      const handle = b && xHandle(b);
      if (
        !handle ||
        handles.indexOf(handle) !== handles.lastIndexOf(handle) ||
        row.candidates.length !== 1
      )
        return row;
      const [post] = row.candidates;
      if (
        post.verified === false ||
        statusLink(post.menuUrl)?.handle !== handle ||
        !exactMenu(post, b, event)
      )
        return row;
      direct.add(row.id);
      return {
        ...row,
        candidates: [
          { ...post, confident: true, reason: "届次、账号、社团和摊位一致" },
        ],
      };
    });
  const keys = rows.map((row) => {
    const b = roster.get(row.id);
    return JSON.stringify([
      new URL(options.base).origin,
      provider,
      options.model,
      event,
      b?.name,
      b?.space,
      b?.day,
      b?.hall,
      b?.author,
      row.id,
      row.candidates.map((c) => [
        c.menuUrl,
        c.text,
        c.date,
        c.handle,
        c.verified,
        c.confident,
        c.reason,
        c.images,
      ]),
    ]);
  });
  const cached = keys.map((k) => judgments.get(k)?.row);
  const fresh = rows.filter(
    (r, i) => r.candidates.length && !direct.has(r.id) && !cached[i],
  );
  const reviewed = await judgeMenus(
    fresh,
    booths,
    event,
    options,
    signal,
    request,
  );
  const index = new Map(reviewed.map((row) => [row.id, row]));
  return rows.map((row, i) => {
    if (!row.candidates.length || direct.has(row.id)) return row;
    const result = index.get(row.id);
    if (!result) return { ...row, candidates: cached[i].candidates };
    if (
      !result.candidates.some((c) => c.reason === "AI 未完成核对，请手动确认")
    )
      judgments.set(keys[i], { row: result, until: Date.now() + 900000 });
    return result;
  });
}
