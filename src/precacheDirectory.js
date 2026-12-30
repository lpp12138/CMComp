import { cutClock } from "./cutClock.js";
import { catalogSearchUrl } from "./directoryUrl.js";
import { dayNumbers } from "./events.js";
import { directoryUrl } from "./feed.js";
import { resolveSpace } from "./layout.js";

const wrongPage = "官网返回了其他页面，请重试";
const stalled = "官网暂未返回下一页，请稍后重试";
const interrupted = "查找未完成，请重新搜索";

// Keep the reader's exact URL for its next cursor, but compare parameters
// independently of the order in which a WebView serialized them.
function target(value) {
  const url = directoryUrl(value);
  if (!url) throw Error(wrongPage);
  const params = url.searchParams;
  if (params.get("keyword") === "") params.delete("keyword");
  if (params.get("view") === "web") params.delete("view");
  params.sort();
  return params.toString();
}

// A fresh search deliberately sends no known revisions. Every new WCID must
// have a readable card, even if the interactive directory already knows it.
export async function precacheDirectory({
  day = 0,
  area,
  block,
  query = "",
  signal,
  request,
  onPage,
}) {
  day = Number(day);
  query = query.trim();
  block = block?.normalize("NFKC");
  // Long, image-heavy WebViews can be reclaimed partway through a hall.
  // Use independent daily cursors so completed days can be left alone.
  if (!day && area && !block && !query) {
    let total = 0;
    for (const date of dayNumbers("C109"))
      total += await precacheDirectory({
        day: date,
        area,
        signal,
        request,
        onPage,
      });
    return total;
  }
  const filters = { area, block };
  let url = catalogSearchUrl(query, day, filters);
  const params = new URL(url).searchParams;
  if (
    ![0, 1, 2, 3].includes(day) ||
    (area && params.get("area") !== area) ||
    (block && params.get("block")?.normalize("NFKC") !== block)
  )
    throw Error(wrongPage);

  const expected = target(url);
  const seen = new Set();
  const missing = new Set();
  let offset = 0;
  for (;;) {
    signal?.throwIfAborted();
    const cutReadAt = cutClock();
    const page = await request(
      "webcatalog",
      {
        action: offset ? "next" : "search",
        day,
        query,
        directory: true,
        precacheCuts: true,
        directoryUrl: url,
        ...(area || block ? { directoryFilters: filters } : {}),
        offset,
      },
      signal,
    );
    signal?.throwIfAborted();
    if (page?.status === "login") throw Error("请连接 Circle.ms 后重试");
    if (page?.status === "wrongEvent")
      throw Error("官网当前届次与个人库不一致");
    if (page?.status === "limited" || page?.status === 429)
      throw Object.assign(Error("Circle.ms 已限流，请稍后再试"), {
        status: 429,
        retryAfter: page.retryAfter,
      });
    if (
      !["ready", "empty"].includes(page?.status) ||
      !Array.isArray(page.rows) ||
      typeof page.more !== "boolean"
    )
      throw Error(interrupted);
    if (target(page.url) !== expected) throw Error(wrongPage);
    if (offset && (page.restarted || page.atStart || page.status === "empty"))
      throw Error(stalled);

    const rows = [];
    for (const row of page.rows) {
      if (!row?.webId || !row.name?.trim() || ![1, 2, 3].includes(+row.day))
        throw Error(interrupted);
      if (
        (day && +row.day !== day) ||
        (block && !row.space?.normalize("NFKC").startsWith(block))
      )
        throw Error(wrongPage);
      const seat = area && resolveSpace(row.space, row.day);
      if (seat && seat.group !== area) throw Error(wrongPage);
      const id = String(row.webId);
      if (seen.has(id)) continue;
      seen.add(id);
      missing.delete(id);
      rows.push(row);
    }
    // The reader can see a WCID whose placement it cannot parse. Keep
    // caching valid cards, and let an overlapping page supply a missing ID.
    for (const id of page.visibleIds ?? [])
      if (!seen.has(String(id))) missing.add(String(id));
    if (rows.length) await onPage(rows, cutReadAt);
    signal?.throwIfAborted();
    if (!page.more || !rows.length) {
      if (missing.size)
        throw Error("预缓存未完成，部分社团资料无法读取。请稍后重试。");
      if (page.more) throw Error(stalled);
      return seen.size;
    }
    // Native and extension readers slice raw DOM positions before removing
    // duplicate IDs. Legacy viewport readers advance by scrolling instead.
    offset += page.pageSize || page.rows.length;
    url = page.url;
  }
}
