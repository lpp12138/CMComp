import { runMenuAgent } from "./menuAgent.js";
import { pixivLink } from "../agent/socialMenus.js";
import {
  menuProfiles,
  menuProfileLinks,
  xHandle,
  foldName,
} from "./menuProfiles.js";
import { exactMenu, conflictingMenu, menuRank } from "../agent/assess.js";
import { statusLink, incompleteSearch } from "../agent/xMenus.js";
import { socialLinks } from "./social.js";
import { profile } from "./browserScan.js";
import { assessXBatch } from "../agent/menuSearch.js";
import { searchProvider, supportsWebSearch } from "../agent/webSearch.js";
import { judgeMenus } from "./menuJudge.js";

export function menuScope(booths, { marked, missing, circleId }) {
  const targets = booths.filter(
    (b) => (!marked || b.marked) && (!missing || !b.imageUrl),
  );
  // An explicit selection that no longer matches must never expand to all.
  const scope = circleId
    ? targets.filter((b) => String(b.id) === circleId)
    : targets;
  return { targets, scope };
}

export function menuProvider(options) {
  if (!options?.model?.trim() || !URL.parse(options.base)) return null;
  const provider = supportsWebSearch(options) && searchProvider(options);
  // Grounded Google replies are display-only. Use independent original posts.
  return provider && provider !== "gemini" ? provider : "reader";
}
const cache = new Map();
// Failures affect scheduling only. They never satisfy a lookup.
const retries = new Map();
let retryOrder = 0;
const judgments = new Map();
const prune = (map) => {
  for (const [k, v] of map) if (v.until <= Date.now()) map.delete(k);
};

// Read only the accounts missed by this search batch. The reader returns
// original profile posts, not search snippets. Recheck the author before
// putting them into the same assessment path as verified web hits.
async function profileMisses(
  handles,
  rows,
  event,
  signal,
  read,
  progress,
  incomplete,
) {
  if (!read || !handles.length) return [];
  const byId = new Map(
    handles.map((handle) => [
      rows.find((row) => row.handle === handle).id,
      handle,
    ]),
  );
  const targets = Array.from(byId, ([id, handle]) => ({
    id,
    socialUrl: "https://x.com/" + handle,
  }));
  progress("正在读取社交主页…");
  try {
    const profiles = await read(targets, event, signal);
    signal?.throwIfAborted();
    for (const [id, handle] of byId) {
      const row = profiles.find((r) => r.id === id);
      if (!row || (row.status && !["ready", "empty"].includes(row.status)))
        incomplete.add(handle);
    }
    return profiles.flatMap(({ id, candidates = [] }) => {
      const handle = byId.get(id);
      if (!handle) return [];
      return candidates
        .filter(
          (post) =>
            post.verified !== false &&
            statusLink(post.menuUrl)?.handle === handle &&
            (!post.handle || post.handle === handle),
        )
        .map((post) => ({ ...post, handle, verified: true }));
    });
  } catch {
    signal?.throwIfAborted();
    for (const handle of handles) incomplete.add(handle);
    return [];
  }
}

function mentionsTitle(text, title, titles) {
  const key = foldName(title);
  let body = foldName(text);
  for (const other of titles.map(foldName))
    if (other !== key && other.includes(key)) body = body.replaceAll(other, "");
  return !!key && body.includes(key);
}

function titleCacheKey(booths, byName) {
  return booths.length === 1
    ? JSON.stringify(["single", booths[0].day, booths[0].space])
    : byName
      ? "single"
      : "name";
}

function searchToken(options, event) {
  const origin = new URL(options.base).origin;
  const provider = menuProvider(options);
  return (type, h) =>
    JSON.stringify([origin, provider, options.model, event, type, h]);
}

async function discover(
  booths,
  event,
  options,
  signal,
  request,
  byName,
  read,
  progress,
) {
  const { base, model, key, searchMode } = options;
  const provider = menuProvider(options);
  const nameKey = titleCacheKey(booths, byName);
  const token = searchToken(options, event);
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
  const names = [
    ...new Set(rows.filter((r) => !r.handle && r.name).map((r) => r.name)),
  ];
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
  // Give untouched accounts and names a turn before retrying failures.
  // Keep one provider batch per click, including when only retries remain.
  const pending = [];
  function enqueue(type, value) {
    const key = token(type, value);
    if (!cache.has(key))
      pending.push({ type, value, order: retries.get(key)?.order ?? 0 });
  }
  const handles = new Set();
  for (const row of rows)
    if (row.handle && !cache.has(linkKeys.get(row.id))) handles.add(row.handle);
  for (const handle of handles) enqueue("x", handle);
  for (const name of names) enqueue(nameKey, name);
  pending.sort((a, b) => a.order - b.order);
  const first = pending[0];
  const batch = pending
    .filter(
      (item) => item.type === first.type && !!item.order === !!first.order,
    )
    .map((item) => item.value);
  const next =
    first?.type === "x" ? batch.slice(0, provider === "xai" ? 5 : 2) : [];
  const titles = next.length
    ? []
    : batch.slice(0, provider === "xai" && !byName ? 5 : 1);
  const partial = new Map();
  const incomplete = new Set();
  if (next.length || titles.length) {
    // A failed profile read does not invalidate the paid provider response.
    const cachedPosts = [];
    const unpaid = next.filter((handle) => {
      const previous = retries.get(token("x", handle))?.posts;
      if (!previous) return true;
      cachedPosts.push(...previous);
      return false;
    });
    let posts = [];
    try {
      if (titles.length || unpaid.length)
        posts = await request(
          "menus",
          {
            base,
            model,
            key,
            event,
            searchMode,
            useWeb: provider !== "xai",
            ...(titles.length > 1
              ? { circles: titles }
              : titles.length
                ? {
                    circle: titles[0],
                    ...(provider === "xai" && booths.length === 1
                      ? { space: booths[0].space }
                      : {}),
                  }
                : { handles: unpaid }),
          },
          signal,
        );
    } catch (error) {
      signal?.throwIfAborted();
      if (error.message !== incompleteSearch || byName || booths.length === 1)
        throw error;
      // Failed tool calls do not establish a negative match. Keep earlier
      // results and allow a targeted retry without caching the failure.
      for (const item of [...titles, ...unpaid]) incomplete.add(item);
      posts = [];
    }
    signal?.throwIfAborted();
    posts = posts.concat(cachedPosts);
    const providerFailed = new Set(incomplete);
    const misses = next.filter(
      (handle) =>
        !posts.some(
          (post) =>
            post.handle === handle &&
            post.verified &&
            post.images?.length &&
            menuRank(post, {}, event) >= 2,
        ),
    );
    const recovered = await profileMisses(
      misses,
      rows,
      event,
      signal,
      read,
      progress,
      incomplete,
    );
    const merged = new Map();
    for (const post of [...posts, ...recovered]) {
      const id = statusLink(post.menuUrl)?.id;
      if (!id) continue;
      const key = post.handle + "/" + id;
      const previous = merged.get(key);
      if (!previous?.verified) merged.set(key, post);
      else if (post.verified && post.images?.length)
        merged.set(key, {
          ...previous,
          images: [...new Set([...previous.images, ...post.images])],
        });
    }
    for (const handle of titles.length ? titles : next) {
      const hits = titles.length
        ? titles.length === 1
          ? posts
          : posts.filter((p) => mentionsTitle(p.text, handle, titles))
        : [...merged.values()].filter((p) => p.handle === handle);
      const key = token(first.type, handle);
      if (incomplete.has(handle)) {
        retries.set(key, {
          posts: providerFailed.has(handle)
            ? undefined
            : posts.filter((post) => post.handle === handle),
          order: ++retryOrder,
          until: Date.now() + 15 * 60000,
        });
        if (hits.length) partial.set(handle, { posts: hits });
        continue;
      }
      retries.delete(key);
      cache.set(key, {
        posts: hits,
        until:
          Date.now() +
          (hits.some((p) => p.images.length) ? 360 : hits.length ? 1 : 15) *
            60000,
      });
    }
  }
  const entryFor = (b) =>
    cache.get(linkKeys.get(b.id)) ||
    cache.get(token("x", b.handle)) ||
    partial.get(b.handle);
  const ready = rows.filter((b) => b.handle && entryFor(b));
  const results = assessXBatch(
    ready,
    event,
    [...new Set(ready.map(entryFor))].flatMap((entry) => entry.posts),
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
    const entry = !handle && name && cache.get(token(nameKey, name));
    if (!entry)
      return {
        id,
        status: retries.has(token(handle ? "x" : nameKey, handle || name))
          ? "incomplete"
          : handle || name
            ? "deferred"
            : "missing",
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
  if (mode === "explore" || mode === "tools") {
    if ((mode === "explore" && provider !== "xai") || booths.length !== 1)
      throw Error("请选择一个社团");
    signal?.throwIfAborted();
    const [b] = booths;
    const handle = xHandle(b);
    const profiles = menuProfileLinks(b);
    const target = {
      name: b.name?.slice(0, 120),
      author: b.author?.slice(0, 100),
      day: b.day,
      hall: b.hall,
      space: b.space,
      x: handle ? "https://x.com/" + handle : undefined,
      pixiv: profiles.map((l) => pixivLink(l.href)).find(Boolean),
    };
    if (mode === "tools") {
      const accounts = [
        ...new Set(
          profiles
            .map((l) => profile(l.href))
            .filter((v) => v?.[0] === "x")
            .map((v) => "https://x.com/" + v[1]),
        ),
      ];
      if (accounts.length > 1) target.otherX = accounts.slice(1);
      const post = statusLink(b.menuUrl);
      if (post)
        target.post = "https://x.com/" + post.handle + "/status/" + post.id;
      if (b.genre) target.genre = String(b.genre).slice(0, 100);
    }
    const { base, model, key } = options;
    progress("正在查找 X、Pixiv 账号和品书…");
    const {
      accounts,
      unread,
      posts,
      errors = [],
      reason,
      coverage,
      counts,
    } = mode === "tools"
      ? await runMenuAgent(
          { event, ...target },
          options,
          request,
          signal,
          progress,
          event === "C109" &&
            !handle &&
            (b.webId || String(b.sourceId).startsWith("C109:"))
            ? async () => {
                const [resolved] = await menuProfiles(
                  [b],
                  request,
                  signal,
                  progress,
                  () => true,
                  1,
                );
                return xHandle(resolved);
              }
            : undefined,
        )
      : await request("menus", { base, model, key, event, target }, signal);
    signal?.throwIfAborted();
    const candidates = posts.map((p) => ({
      ...p,
      confident: false,
      reason: conflictingMenu(p, b)
        ? "参展日期或摊位不符，请手动核对"
        : "按社团名匹配，请核对账号和摊位",
    }));
    return [
      {
        id: b.id,
        accounts,
        candidates,
        ...(counts && { counts, errors, reason, coverage, unread }),
        status: candidates.length
          ? "ready"
          : errors.some((e) => e.error === "x-login")
            ? "x-login"
            : errors.length || (counts && !accounts.length)
              ? "incomplete"
              : "empty",
      },
    ];
  }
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
  // The page reader also follows links displayed in descriptions. Keep
  // those posts for review, even if the reader recognized a menu.
  async function readProfiles() {
    const results = await read(booths, event, signal);
    const review = new Set();
    for (const booth of booths) {
      if (!booth.description && !booth.profileUrls) continue;
      const first = socialLinks(booth).find(
        ({ label }) => label === "X" || label === "Bluesky",
      );
      if (
        first &&
        !menuProfileLinks(booth).some(({ href }) => href === first.href)
      )
        review.add(booth.id);
    }
    return results.map((row) =>
      review.has(row.id)
        ? {
            ...row,
            candidates: row.candidates.map((post) => ({
              ...post,
              confident: false,
              reason: "简介中的账号，请手动核对",
            })),
          }
        : row,
    );
  }
  let rows;
  if (mode === "reader" || provider === "reader") {
    progress("正在读取社交主页…");
    rows = await readProfiles();
  } else {
    prune(cache);
    prune(retries);
    if (mode === "auto" && event === "C109") {
      const token = searchToken(options, event);
      booths = await menuProfiles(
        booths,
        request,
        signal,
        progress,
        (type, value) => {
          const key = token(
            type === "name" ? titleCacheKey(booths, false) : type,
            value,
          );
          return !cache.has(key) && (type === "name" || !retries.has(key));
        },
        provider === "xai" ? 5 : 2,
      );
    }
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
        read,
        progress,
      );
    } catch (err) {
      signal?.throwIfAborted();
      if (
        mode === "name" ||
        !read ||
        !booths.some((b) => socialLinks(b).some((l) => profile(l.href)))
      )
        throw err;
      progress("联网查找失败，已改用社交主页");
      rows = (await readProfiles()).map((row) => ({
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
  const handles = new Map();
  const shared = new Set();
  const seen = new Set();
  if (mode !== "name") {
    for (const booth of booths) {
      const handle = xHandle(booth);
      if (!handle) continue;
      handles.set(booth.id, handle);
      if (seen.has(handle)) shared.add(handle);
      seen.add(handle);
    }
  }
  const direct = new Set();
  if (mode !== "name")
    rows = rows.map((row) => {
      const b = roster.get(row.id);
      const handle = handles.get(row.id);
      if (!handle) return row;
      // A reader may have assessed only a subset of the selected booths.
      // Reject automatic writes before the judge or its cache sees the row.
      if (shared.has(handle))
        return {
          ...row,
          candidates: row.candidates.map((post) =>
            post.confident && statusLink(post.menuUrl)?.handle === handle
              ? { ...post, confident: false, reason: "同一账号关联多个摊位" }
              : post,
          ),
        };
      if (row.candidates.length !== 1) return row;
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
  // The judge cannot upgrade a lone unreadable excerpt or a name-only match.
  for (const row of rows)
    if (
      row.candidates.length === 1 &&
      row.candidates[0].confident === false &&
      (row.candidates[0].verified === false ||
        mode === "name" ||
        !handles.has(row.id))
    )
      direct.add(row.id);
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
