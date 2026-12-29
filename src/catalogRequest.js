// The WebCatalog filter takes a printed block letter (case sensitive),
// not the localized hall label. Sort 1 orders by table; sort 2 ranks hits.
export function mapRequest({
  day,
  block,
  spaces,
  query,
  tiles,
  profileId,
  lookup,
  detailCut,
  visibleCuts,
}) {
  if (![1, 2, 3].includes(day) || !Array.isArray(spaces)) return null;
  if (typeof block === "string") block = block.normalize("NFKC");
  const desks = new Set(),
    tileSpaces = new Set();
  for (const space of spaces) {
    const match = String(space)
      .normalize("NFKC")
      .match(/^([ァ-ヺぁ-ゖA-Za-z])(\d{1,2})(?:ab|a|b)?$/iu);
    if (!match) continue;
    block ||= match[1];
    if (tiles) tileSpaces.add(match[1] + match[2].padStart(2, "0"));
    if (match[1] === block) desks.add(block + match[2].padStart(2, "0"));
  }
  if (!desks.size) return null;
  if (profileId != null) {
    if (!/^\d+$/.test(profileId)) return null;
    return {
      day,
      block,
      spaces: [...desks],
      profileId: String(profileId),
      url: "https://webcatalog.circle.ms/circle/" + profileId,
    };
  }
  const url = new URL("https://webcatalog.circle.ms/circle/list");
  url.searchParams.set("day", day);
  url.searchParams.set("view", "web");
  // Circle's block filter compares full-width Latin letters literally.
  url.searchParams.set(
    "block",
    block.replace(/[a-z]/gi, (c) =>
      String.fromCharCode(c.charCodeAt(0) + 0xfee0),
    ),
  );
  url.searchParams.set("sort", "1");
  if (query?.trim()) url.searchParams.set("keyword", query.trim());
  return {
    url: url.href,
    day,
    block,
    spaces: [...desks],
    ...(lookup ? { lookup: true } : {}),
    ...(lookup && detailCut ? { identityOnly: true } : {}),
    ...(visibleCuts === true ? { visibleCuts: true } : {}),
    ...(tiles ? { tileSpaces: [...tileSpaces] } : {}),
  };
}
