import { officialAccount, menuConflict, menuText } from "./menuFinding.js";
import { sharedAccounts } from "./mcpScan.js";
import { publicImageURL } from "../agent/publicImage.js";
import { desktop } from "./runtime.js";
import { verifyPosts } from "../agent/menuSearch.js";
import { agentRequest } from "./agent.js";
import { menuProfileLinks } from "./menuProfiles.js";
import { profile } from "./browserScan.js";
import { statusLink } from "../agent/xMenus.js";
import { assessMenus, evidence } from "../agent/assess.js";

function cleanUrl(value) {
  const url = URL.parse(value);
  if (
    url &&
    /^https?:$/.test(url.protocol) &&
    !url.username &&
    !url.password &&
    !url.port
  )
    return url;
}

function source(value) {
  const url = cleanUrl(value);
  if (!url) return;
  const x = statusLink(url.href);
  if (x && /^[1-9]\d{0,19}$/.test(x.id)) return { site: "x", ...x };
  if (url.hostname !== "bsky.app") return;
  const match =
    /^\/profile\/([\w.:-]{1,253})\/post\/([a-zA-Z0-9._:~-]{1,512})\/?$/.exec(
      url.pathname,
    );
  if (
    match &&
    /^(?:did:(?:plc|web):[\w.:-]+|(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*)$/i.test(
      match[1],
    )
  )
    return { site: "bsky", handle: match[1].toLowerCase(), id: match[2] };
}

// Only numeric post IDs go to the existing reader. Use the neutral link
// so a mismatched account in a citation is reported as a conflict.
async function readX({ id }, signal, anonymous) {
  const menuUrl = "https://x.com/i/status/" + id;
  let post;
  if (!anonymous) {
    [post] = await agentRequest("menus", { links: [menuUrl] }, signal);
  } else if (desktop && typeof window !== "undefined") {
    [post] = await agentRequest("public-x-post", { id }, signal);
  } else {
    [post] = await verifyPosts([{ menuUrl }], signal, undefined, {
      requireLabel: false,
    });
  }
  const actual = source(post?.menuUrl);
  if (
    !post?.verified ||
    actual?.site !== "x" ||
    actual.id !== id ||
    actual.handle === "i" ||
    actual.handle !== post.handle
  )
    return;
  return {
    author: actual.handle,
    menuUrl: "https://x.com/" + actual.handle + "/status/" + id,
    date: post.date,
    text: post.text,
    images: post.images,
  };
}

async function bluesky(method, params, signal) {
  const url = new URL("https://public.api.bsky.app/xrpc/" + method);
  url.search = new URLSearchParams(params);
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    redirect: "error",
  });
  if (!response.ok) throw Error("Bluesky");
  return response.json();
}

async function readBluesky({ handle, id }, signal, cache) {
  const did = handle.startsWith("did:")
    ? handle
    : (await bluesky("com.atproto.identity.resolveHandle", { handle }, signal))
        .did;
  if (!/^did:(?:plc|web):[\w.:-]+$/.test(did)) return;
  // A prior DID-only read may have no handle key. Invalidate before getPosts
  // so even a deleted post or failed request cannot leave its old images.
  if (handle !== did && !signal.aborted)
    forget(cache, publicKey({ site: "bsky", handle: did, id }));
  const uri = "at://" + did + "/app.bsky.feed.post/" + id;
  const { posts } = await bluesky(
    "app.bsky.feed.getPosts",
    { uris: uri },
    signal,
  );
  const post = posts.find((p) => p.uri === uri && p.author?.did === did);
  if (!post || (handle !== did && handle !== post.author.handle)) return;
  return {
    author: post.author.handle || did,
    did,
    menuUrl: "https://bsky.app/profile/" + did + "/post/" + id,
    date: post.record.createdAt,
    text: post.record.text,
    images: (post.embed?.images ?? post.embed?.media?.images ?? []).map(
      (img) => img.fullsize,
    ),
  };
}

// Keep only public post metadata for a short follow-up image read. Verification
// always refreshes it. Never store a booth, assessment, image bytes or login result.
const workspaces = new WeakMap();
const imageWindow = 30_000;
const publicKey = ({ site, id, handle }) =>
  site === "x" ? "x/" + id : "bsky/" + handle + "/" + id;

function forget(cache, key) {
  const previous = cache.get(key);
  if (!previous) return;
  for (const [alias, entry] of cache)
    if (entry === previous) cache.delete(alias);
}

function remember(cache, key, ref, post) {
  if (
    typeof post?.text !== "string" ||
    post.text.length > 30_000 ||
    !Array.isArray(post.images) ||
    !post.images.length ||
    post.images.length > 4 ||
    !post.images.every(publicImageURL)
  )
    return;
  const entry = { post, until: Date.now() + imageWindow };
  cache.set(key, entry);
  // Bluesky returns a canonical DID link even when the caller used a handle.
  if (post.did) cache.set(publicKey({ ...ref, handle: post.did }), entry);
  while (cache.size > 32) cache.delete(cache.keys().next().value);
}

function pump(state) {
  while (state.active < 4 && state.queue.size) {
    const job = state.queue.values().next().value;
    state.queue.delete(job);
    state.active++;
    const { ref, key, controller } = job;
    const request =
      ref.site === "x"
        ? readX(ref, controller.signal, true)
        : readBluesky(ref, controller.signal, state.cache);
    request
      // A transport error must not trigger a second wave of login reads.
      // Only a completed public read with no post (undefined) may fall back.
      .catch(() => null)
      .then((post) => {
        if (state.pending.get(key) !== job) return;
        state.pending.delete(key);
        remember(state.cache, key, ref, post);
        for (const finish of job.listeners) finish(post);
      })
      .finally(() => {
        state.active--;
        pump(state);
      });
  }
}

function publicPost(t, ref, signal, image) {
  let state = workspaces.get(t);
  if (!state) {
    state = {
      cache: new Map(),
      pending: new Map(),
      queue: new Set(),
      active: 0,
    };
    workspaces.set(t, state);
  }
  const key = publicKey(ref);
  const previous = state.cache.get(key);
  if (previous) {
    if (image && previous.until > Date.now()) return previous.post;
    forget(state.cache, key);
  }
  let job = state.pending.get(key);
  if (!job) {
    job = { ref, key, controller: new AbortController(), listeners: new Set() };
    state.pending.set(key, job);
    state.queue.add(job);
  }
  return new Promise((resolve) => {
    function finish(post) {
      signal.removeEventListener("abort", cancel);
      job.listeners.delete(finish);
      resolve(post);
    }
    function cancel() {
      finish();
      if (job.listeners.size) return;
      state.queue.delete(job);
      state.pending.delete(key);
      job.controller.abort();
    }
    job.listeners.add(finish);
    signal.addEventListener("abort", cancel, { once: true });
    pump(state);
  });
}

export async function verifyMenuPost(
  { url, id },
  { t },
  signal,
  { publicOnly = false } = {},
) {
  signal?.throwIfAborted();
  const ref = source(url);
  if (!ref) throw Error("请提供有效的 X 或 Bluesky 原帖链接");
  const booth = id == null ? null : t.booths.find((b) => b.id === id);
  if (id != null && !booth) throw Error("找不到当前清单中的摊位");
  const timeout = AbortSignal.timeout(24000);
  const budget = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let post;
  try {
    if (
      ref.site === "bsky" ||
      publicOnly ||
      (desktop && typeof window !== "undefined")
    )
      post = await publicPost(t, ref, budget, publicOnly);
    // The normal reader may use a signed-in account. Do not share its
    // result, even with another verification waiting for this public ID.
    if (
      ref.site === "x" &&
      !publicOnly &&
      post === undefined &&
      !budget.aborted
    ) {
      workspaces.get(t)?.cache.delete(publicKey(ref));
      post = await readX(ref, budget, false);
    }
  } catch {
    // Do not relay upstream errors or infer that the post does not exist.
  }
  signal?.throwIfAborted();
  const base = { event: t.event, id, menuVerified: false };
  if (
    timeout.aborted ||
    typeof post?.text !== "string" ||
    !Array.isArray(post.images)
  )
    return {
      ...base,
      status: "unavailable",
      postVerified: false,
      reason: "未读到可核对的原帖，可能受访问限制。不能据此判断是否已发布。",
    };

  const images = post.images.filter((value) => {
    const link = cleanUrl(value);
    return (
      link?.protocol === "https:" &&
      (ref.site === "x"
        ? link.hostname === "pbs.twimg.com" &&
          link.pathname.startsWith("/media/")
        : link.hostname === "cdn.bsky.app" && link.pathname.startsWith("/img/"))
    );
  });
  post = { ...post, images: images.slice(0, 4) };
  const conflicts = [];
  if (ref.site === "x" && ref.handle !== "i" && post.author !== ref.handle)
    conflicts.push("链接账号与原帖作者不符");
  const handles = booth
    ? menuProfileLinks(booth).flatMap(({ href }) => {
        const link = cleanUrl(href);
        const account = link && profile(href);
        const home = ref.site === "x" ? /^\/\w+\/?$/ : /^\/profile\/[^/]+\/?$/;
        return account?.[0] === ref.site && home.test(link.pathname)
          ? [account[1]]
          : [];
      })
    : [];
  const authorMatch = handles.length
    ? handles.some((h) => h === post.author || h === post.did)
    : null;
  if (authorMatch === false) conflicts.push("原帖作者与已知账号不符");
  if (booth && menuConflict(post, booth, t.event, false))
    conflicts.push("参展日期或摊位不符");
  const caption = { ...post, text: menuText(post.text, t.event) };
  const editions = [...new Set(evidence(caption).labels.map((n) => "C" + n))];
  if (t.event && editions.some((event) => event !== t.event))
    conflicts.push("涉及其他届次");
  const [row] = assessMenus(
    { booths: [booth || {}], event: t.event },
    // Publication is independent of the choice of attachment to save.
    [{ candidates: [{ ...caption, images: caption.images.slice(0, 1) }] }],
    () => [ref.site, post.author],
  );
  const candidate = row.candidates[0];
  const shared = authorMatch && sharedAccounts(t.booths);
  const published =
    !conflicts.length &&
    authorMatch === true &&
    candidate.confident &&
    officialAccount(booth, ref.site, post.author, post.did) &&
    !shared.has(ref.site + "/" + post.author) &&
    !(post.did && shared.has(ref.site + "/" + post.did));
  return {
    ...base,
    status: conflicts.length ? "conflict" : published ? "hit" : "review",
    ...(published && { finding: "post" }),
    postVerified: true,
    ...post,
    text: post.text.slice(0, 1500),
    truncated: post.text.length > 1500 || images.length > 4,
    authorMatch,
    editions,
    conflicts,
    reason:
      conflicts.join("、") ||
      (published && "已关联账号明确发布本届品书，未识别图中商品") ||
      (!candidate.confident
        ? candidate.reason
        : authorMatch !== true
          ? "请核对作者与摊位的关联及品书图片"
          : "仍需核对品书图片和最新版本"),
  };
}
