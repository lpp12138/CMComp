import { searchWeb } from "./webSearch.js";
import { searchXMenus, statusLink } from "./xMenus.js";
import { assessMenus } from "./assess.js";

// A model citation can locate the post, but only the original can confirm
// who posted it, what was said and which images actually belong to it.
export async function verifyPosts(posts, signal, readPost) {
  let remaining = readPost ? 3 : 0;
  const checked = [];
  const deadline = AbortSignal.timeout(16000);
  for (const lead of posts) {
    signal?.throwIfAborted();
    const id = lead.menuUrl.split("/").at(-1);
    let data;
    try {
      const { fetchTweet } = await import("react-tweet/api");
      const timeout = AbortSignal.timeout(5000);
      const result = await fetchTweet(id, {
        signal: AbortSignal.any([
          deadline,
          timeout,
          ...(signal ? [signal] : []),
        ]),
      });
      data =
        result.data?.__typename === "TweetTombstone" ? undefined : result.data;
    } catch {
      signal?.throwIfAborted();
    }
    if (
      remaining &&
      !deadline.aborted &&
      (!data ||
        (data.id_str === id &&
          (!lead.handle ||
            data.user?.screen_name?.toLowerCase() === lead.handle) &&
          !data.mediaDetails?.some(
            (m) => m.type === "photo" && m.media_url_https,
          ) &&
          !data.photos?.some((m) => m.url)))
    ) {
      remaining--;
      const budget = AbortSignal.any([
        deadline,
        AbortSignal.timeout(7000),
        ...(signal ? [signal] : []),
      ]);
      try {
        const post = await readPost(id, budget);
        budget.throwIfAborted();
        if (
          post?.menuUrl === "https://x.com/" + post?.handle + "/status/" + id &&
          post.images?.length
        )
          data = {
            id_str: id,
            user: { screen_name: post.handle },
            text: post.text,
            created_at: post.date,
            photos: post.images.map((url) => ({ url })),
          };
      } catch (err) {
        signal?.throwIfAborted();
        if (["blocked", "x-login"].includes(err.code)) remaining = 0;
      }
    }
    if (!data) {
      if (lead.handle) checked.push({ ...lead, images: [], verified: false });
      continue;
    }
    const author = data.user?.screen_name?.toLowerCase();
    if (
      data.id_str !== id ||
      !author ||
      (lead.handle && author !== lead.handle) ||
      typeof data.text !== "string" ||
      /^RT @/i.test(data.text)
    )
      continue;
    if (
      !/品書|しながき|品がき|menu|頒布物|価格表|お品かき|ラインナップ/i.test(
        data.text.normalize("NFKC"),
      )
    )
      continue;
    const photos =
      data.mediaDetails
        ?.filter((m) => m.type === "photo")
        .map((m) => m.media_url_https) ??
      data.photos?.map((m) => m.url) ??
      [];
    checked.push({
      ...lead,
      handle: author,
      menuUrl: "https://x.com/" + author + "/status/" + id,
      text: data.text,
      date: data.created_at,
      images: photos.filter((url) =>
        /^https:\/\/pbs\.twimg\.com\/media\//.test(url),
      ),
      verified: true,
    });
  }
  return checked;
}

// A normal web provider may cite X or another public announcement. Do
// not treat a search excerpt as an authenticated post or a verified image.
export async function findMenuSources(input, signal, readPost) {
  const { event, circle } = input;
  const handles = (input.handles ?? []).map(normalizeHandle);
  const target = circle || handles.map((h) => "@" + h).join(" OR ");
  const query = [
    event,
    target,
    "お品書き OR おしながき OR 価格表",
    circle ? "" : "site:x.com",
  ]
    .join(" ")
    .trim();
  const { results } = await searchWeb({ ...input, query }, signal);
  const leads = [],
    links = [],
    seen = new Set();
  for (const { url, title, snippet } of results) {
    const source = URL.parse(url);
    if (!/^https?:$/.test(source?.protocol)) continue;
    const ref = statusLink(url);
    const text = [title, snippet].filter(Boolean).join(" ").slice(0, 450);
    if (ref) {
      if (seen.has(ref.id)) continue;
      seen.add(ref.id);
      const handle = ref.handle === "i" ? undefined : ref.handle;
      if (handle && handles.length && !handles.includes(handle)) continue;
      leads.push({
        handle,
        menuUrl: "https://x.com/" + ref.handle + "/status/" + ref.id,
        text,
        date: "",
        images: [],
      });
    } else if (
      circle &&
      source.pathname !== "/" &&
      /品書|しながき|品がき|価格表|menu/i.test(text.normalize("NFKC"))
    ) {
      links.push({
        menuUrl: source.href,
        text,
        date: "",
        images: [],
        verified: false,
      });
    }
  }
  const posts = await verifyPosts(leads, signal, readPost);
  return circle
    ? [...posts, ...links].slice(0, 6)
    : posts.filter((p) => handles.includes(p.handle));
}

function normalizeHandle(handle) {
  return handle.trim().replace(/^@/, "").toLowerCase();
}

export async function menuSearch(input, signal, readPost) {
  if (input.handles)
    input = { ...input, handles: input.handles.map(normalizeHandle) };
  // Refresh already linked posts without repeating a paid discovery call.
  if (Array.isArray(input.links)) {
    const leads = input.links.slice(0, 5).flatMap((link) => {
      const ref = statusLink(link);
      if (!ref) return [];
      return [
        {
          menuUrl: "https://x.com/" + ref.handle + "/status/" + ref.id,
          handle: ref.handle === "i" ? undefined : ref.handle,
          text: "",
          images: [],
        },
      ];
    });
    return (await verifyPosts(leads, signal, readPost)).filter(
      (p) => p.verified,
    );
  }
  if (input.useWeb) return findMenuSources(input, signal, readPost);
  const posts = await searchXMenus(input, signal, true);
  const checked = await verifyPosts(posts, signal, readPost);
  return input.handles?.length
    ? checked.filter((p) => input.handles.includes(p.handle))
    : checked;
}

export function assessXBatch(booths, event, posts) {
  const results = booths.map(({ id, handle }) => ({
    id,
    candidates: posts.filter((p) => p.handle === normalizeHandle(handle)),
  }));
  const rows = assessMenus(
    {
      booths: booths.map((b) => ({
        ...b,
        socialUrl: normalizeHandle(b.handle),
      })),
      event,
    },
    results,
    (h) => ["x", h],
  );
  for (const row of rows)
    for (const post of row.candidates) {
      if (!post.verified) {
        post.confident = false;
        post.reason = "未能读取原帖，请手动核对";
      }
    }
  return rows;
}
