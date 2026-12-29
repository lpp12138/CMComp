// Serialized into the extension too. Circle uses full-width Latin block
// letters and distinguishes east A from south a.
export function catalogSearchUrl(query, day, filters = {}) {
  const url = new URL("https://webcatalog.circle.ms/circle/list");
  const keyword = query?.trim() || "";
  const { area, block, genre, sort } = filters;
  const filtered =
    area || block || genre || sort === "0" || (keyword && sort === "1");
  if (keyword || filtered) url.searchParams.set("keyword", keyword);
  if (/^\d{3}$/.test(genre)) url.searchParams.set("genre", genre);
  if ([1, 2, 3].includes(day)) url.searchParams.set("day", day);
  if (["e123", "e7", "w12", "s12"].includes(area))
    url.searchParams.set("area", area);
  if (block && /^[A-Za-zァ-ヺぁ-ゖ]$/u.test(block))
    url.searchParams.set(
      "block",
      block.replace(/[a-z]/i, (c) =>
        String.fromCharCode(c.charCodeAt(0) + 0xfee0),
      ),
    );
  if (url.searchParams.has("day") || filtered)
    url.searchParams.set("view", "web");
  if (filtered) url.searchParams.set("sort", sort === "0" ? "0" : "1");
  else if (keyword) url.searchParams.set("sort", "2");
  return url.href;
}
