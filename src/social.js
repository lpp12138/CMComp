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

// Only a creator's profile identifies an account. Artwork, posts and
// commissions may carry the very same numbers in their URLs.
export function pixivProfileId(href) {
  const url = href instanceof URL ? href : URL.parse(href);
  if (
    !url ||
    !/^https?:$/.test(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    !/^(?:www\.)?pixiv\.net$/.test(url.hostname)
  )
    return;
  if (url.pathname === "/member.php") {
    const ids = url.searchParams.getAll("id");
    if (ids.length === 1 && /^[1-9]\d*$/.test(ids[0])) return ids[0];
    return;
  }
  return url.pathname.match(/^\/(?:en\/)?users\/([1-9]\d*)\/?$/)?.[1];
}

function profileKey(url, host) {
  if (url.username || url.password || url.port) return url.href;
  if (host === "pixiv.net") {
    const id = pixivProfileId(url);
    if (id) return "pixiv:" + id;
  }
  if (/^(?:mobile\.)?(?:twitter|x)\.com$/.test(host)) {
    const name = url.pathname.match(/^\/([a-z0-9_]{1,15})\/?$/i)?.[1];
    if (name && !/^(?:search|intent|home|share|i|explore|login)$/i.test(name))
      return "x:" + name.toLowerCase();
  }
  if (host === "skeb.jp") {
    const name = url.pathname.match(/^\/@([a-z0-9_]+)\/?$/i)?.[1];
    if (name) return "skeb:" + name.toLowerCase();
  }
  return url.href;
}

export function socialLinks(b) {
  const result = new Map();
  const links = [
    b.socialUrl,
    ...(Array.isArray(b.socialUrls) ? b.socialUrls : []),
    b.rawRow?.[14],
    ...(b.rawRow?.slice(22) || []),
    ...((b.description || "").match(
      /https?:\/\/[^\s<>"'「」『』、。，；：（）【】！？]+/gi,
    ) || []),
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
    const key = profileKey(url, host);
    if (key.startsWith("skeb:")) url.protocol = "https:";
    if (!result.has(key))
      result.set(key, { label: title || host, href: url.href });
  }
  return [...result.values()];
}

// Keep the platform names stable for data consumers. Only disambiguate
// repeated labels in the card, where touch users cannot hover for a URL.
export function socialDisplayLinks(links) {
  const counts = new Map();
  for (const { label } of links)
    counts.set(label, (counts.get(label) || 0) + 1);
  const seen = new Map();
  return links.map((link) => {
    const { label, href } = link;
    if (counts.get(label) === 1) return link;
    const url = new URL(href);
    const { hostname, pathname } = url;
    const parts = pathname.split("/").filter(Boolean);
    const account =
      pixivProfileId(url) ||
      hostname.match(/^([^.]+)\.(?:booth\.pm|fanbox\.cc)$/i)?.[1] ||
      (label === "X" ? parts[0] : parts.at(-1));
    const suffix =
      account && /^[\w@.-]+$/.test(account)
        ? " " + (account.length > 20 ? account.slice(0, 16) + "…" : account)
        : "";
    const name = label + suffix;
    const n = (seen.get(name) || 0) + 1;
    seen.set(name, n);
    return { ...link, label: suffix && n === 1 ? name : name + " #" + n };
  });
}
