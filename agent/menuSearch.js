import { searchXMenus } from "./xMenus.js";
import { assessMenus } from "./assess.js";

// A model citation can locate the post, but only the original can confirm
// who posted it, what was said and which images actually belong to it.
export async function verifyPosts(posts, signal) {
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
      data = result.data;
    } catch {
      signal?.throwIfAborted();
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

export async function menuSearch(input, signal) {
  const posts = await searchXMenus(input, signal, true);
  const checked = await verifyPosts(posts, signal);
  return input.handles?.length
    ? checked.filter((p) => input.handles.includes(p.handle))
    : checked;
}

export function assessXBatch(booths, event, posts) {
  const results = booths.map(({ id, handle }) => ({
    id,
    candidates: posts.filter((p) => p.handle === handle),
  }));
  const rows = assessMenus(
    { booths: booths.map((b) => ({ ...b, socialUrl: b.handle })), event },
    results,
    (h) => ["x", h],
  );
  for (const row of rows)
    for (const post of row.candidates) {
      if (!post.verified) {
        post.confident = false;
        post.reason = "Grok 引用，未能读取原帖，请手动核对";
      }
    }
  return rows;
}
