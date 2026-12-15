// Keep all distinct, explicitly supplied profile links, including CSV metadata.
const sources = [
  ["x.com", "X"],
  ["twitter.com", "X"],
  ["pixiv.net", "Pixiv"],
  ["booth.pm", "BOOTH"],
  ["bsky.app", "Bluesky"],
  ["fanbox.cc", "FANBOX"],
  ["fantia.jp", "Fantia"],
  ["instagram.com", "Instagram"],
  ["youtube.com", "YouTube"],
  ["skeb.jp", "Skeb"],
  ["misskey.io", "Misskey"],
  ["patreon.com", "Patreon"],
  ["melonbooks.co.jp", "Melonbooks"],
];
export function socialLinks(b) {
  const result = new Map();
  const links = [
    b.socialUrl,
    ...(Array.isArray(b.socialUrls) ? b.socialUrls : []),
    b.rawRow?.[14],
    ...(b.rawRow?.slice(22) || []),
    ...((b.description || "").match(/https?:\/\/[^\s<>"'「」『』、。]+/gi) ||
      []),
  ];
  for (const input of links) {
    if (typeof input !== "string" || !/^https?:\/\/\S+$/i.test(input.trim()))
      continue;
    const url = URL.parse(input.trim());
    if (
      !url ||
      url.href === b.menuUrl ||
      url.href === b.imageUrl ||
      url.href === b.circleUrl
    )
      continue;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (/(^|\.)circle\.ms$|^pbs\.twimg\.com$/.test(host)) continue;
    const title = sources.find(
      ([domain]) => host === domain || host.endsWith("." + domain),
    )?.[1];
    if (!title && input !== b.socialUrl && !b.socialUrls?.includes(input))
      continue;
    const key =
      title === "X"
        ? title + url.pathname.toLowerCase().replace(/\/$/, "")
        : url.href;
    if (!result.has(key))
      result.set(key, { label: title || host, href: url.href });
  }
  return [...result.values()];
}
