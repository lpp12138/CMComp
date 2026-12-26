import { c109, resolveSpace } from "./layout.js";
import { publicLink } from "./mcpLinks.js";

const failures = {
  login: "请在个人版连接并登录 Circle.ms 后重试",
  wrongEvent: "官网当前届次与个人库不一致",
  limited: "官网暂时限流，请稍后重试",
  idle: "请先打开 Circle.ms 目录或指定搜索词",
  paused: "目录读取已暂停，请重新连接",
};

function favorite({ favoriteColor: color }) {
  if (Number.isInteger(color) && color >= 0 && color <= 18) return color > 0;
}

export function placementKey(row) {
  const space = String(row.space ?? "").normalize("NFKC").replace(/\s+/gu, "");
  return JSON.stringify([String(row.webId || row.id), row.day, space]);
}

export function catalogExclusions(exclude = []) {
  const fold = (value) =>
    String(value ?? "").normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
  const blocked = new Set(exclude.map(fold).filter(Boolean));
  return (row) =>
    blocked.size > 0 &&
    [row.webId, row.name, row.author].some((value) => blocked.has(fold(value)));
}

export function catalogLinks(urls, limit, primary) {
  const links = new Set();
  const first = publicLink(primary);
  if (first) links.add(first);
  if (Array.isArray(urls)) {
    for (const value of urls) {
      const url = publicLink(value);
      if (url) links.add(url);
      if (links.size >= limit) break;
    }
  }
  return [...links];
}

export function catalogText(value, limit) {
  if (typeof value !== "string") return;
  const text = value.trim();
  if (!text) return;
  const cut = text.length > limit;
  const part = cut ? text.slice(0, limit) : text;
  // An upstream reader may already have split a surrogate pair.
  return part.replace(/[\uD800-\uDBFF]$/, "").toWellFormed() + (cut ? "…" : "");
}

// Only public card evidence and the observed favorite flag leave the device.
// Favorite memos, PR, cut images and sync metadata stay with the import rows.
function evidence(row, hasLayout) {
  const { day, space, name } = row;
  const webId = String(row.webId);
  const menuUrl = publicLink(row.menuUrl);
  const socialUrls = catalogLinks(row.socialUrls, 6, row.socialUrl);
  const result = {
    webId,
    name,
    day,
    space,
    circleUrl: "https://webcatalog.circle.ms/circle/" + webId,
    cuts: Array.isArray(row.images) ? row.images.length : 0,
  };
  const hall =
    catalogText(row.hall, 40) || (hasLayout && resolveSpace(space, day)?.hall);
  if (hall) result.hall = hall;
  for (const key of ["author", "genre", "description"]) {
    const value = catalogText(row[key], key === "description" ? 600 : 100);
    if (value) result[key] = value;
  }
  if (favorite(row) !== undefined) result.marked = favorite(row);
  if (socialUrls.length) {
    result.socialUrl = socialUrls[0];
    result.socialUrls = socialUrls;
  }
  if (menuUrl) {
    result.menuUrl = menuUrl;
    const image = publicLink(row.imageUrl);
    if (image) result.imageUrl = image;
  }
  return result;
}

// Repeated cards from a lazy repaint must not displace a later result or
// import the same placement twice. Never combine two conflicting identities.
function mergeCard(previous, row) {
  if (
    !previous ||
    previous.name !== row.name ||
    (String(previous.author ?? "").trim() &&
      String(row.author ?? "").trim() &&
      previous.author !== row.author) ||
    (previous.favoriteColor != null &&
      row.favoriteColor != null &&
      previous.favoriteColor !== row.favoriteColor)
  )
    return null;
  if (previous === row) return previous;
  const merged = { ...previous };
  for (const field of [
    "author",
    "genre",
    "description",
    "socialUrl",
    "socialUrls",
    "favoriteColor",
  ]) {
    const value = merged[field];
    if (
      (value == null ||
        (typeof value === "string" && !value.trim()) ||
        (Array.isArray(value) && !value.length)) &&
      row[field] != null
    )
      merged[field] = row[field];
  }
  if (!merged.images?.length && row.images?.length) merged.images = row.images;
  if (!merged.menuUrl && row.menuUrl) {
    merged.menuUrl = row.menuUrl;
    merged.imageUrl = row.imageUrl;
  } else if (
    merged.menuUrl &&
    merged.menuUrl === row.menuUrl &&
    !merged.imageUrl &&
    row.imageUrl
  ) {
    merged.imageUrl = row.imageUrl;
  }
  return merged;
}

// Reserve room for the bridge envelope and import counts. When a whole
// screen is too large, retain every identity and topic before optional URLs.
function compactResults(results) {
  // One to six bytes per input code unit, including JSON escapes.
  // Bound the fixed keys, punctuation and numeric fields separately.
  const budget = 240 * 1024;
  let chars = 0;
  for (const row of results) {
    for (const value of Object.values(row)) {
      if (typeof value === "string") chars += value.length;
      else if (Array.isArray(value))
        for (const url of value) chars += url.length;
    }
    if (chars > budget) break;
  }
  if (chars * 6 + results.length * 320 + 2 <= budget) return false;
  const fits = () =>
    new TextEncoder().encode(JSON.stringify(results)).length <= budget;
  if (chars <= budget && fits()) return false;
  for (const row of results) {
    delete row.socialUrl;
    delete row.socialUrls;
    delete row.imageUrl;
  }
  if (!fits()) {
    for (const row of results) delete row.menuUrl;
    if (!fits()) throw Error("本屏资料过长，请减小 limit 后重试。");
  }
  return true;
}

export async function catalogScreen(args, ctx, signal, request) {
  signal?.throwIfAborted();
  const { event, id } = ctx.t || {};
  const hasLayout = !!event && c109(event);
  if (event && !hasLayout) throw Error("当前届次的官网目录尚未开放");
  if (ctx.capabilities?.catalog === false)
    throw Error("请在个人版连接 Circle.ms 后重试");
  const query = args.query?.trim();
  if (args.apply && args.query !== undefined && !query)
    throw Error("搜索词不能为空，若要合入当前屏请省略 query");
  const response = await request(
    "webcatalog",
    query || args.day
      ? { action: "search", query, day: args.day, chat: true }
      : { action: "read" },
    signal,
  );
  signal?.throwIfAborted();
  if (event !== ctx.t?.event || id !== ctx.t?.id) throw Error("当前清单已切换");
  const { status = "ready", more, rows } = response || {};
  if (status !== "ready" && status !== "empty")
    throw Error(
      Object.hasOwn(failures, status) ? failures[status] : "官网目录暂不可用",
    );
  if (!Array.isArray(rows) || (status === "empty" && rows.length))
    throw Error("官网目录响应不完整，请稍后重试");

  const placements = new Map();
  // The reader drops unparseable cards before returning rows. Preserve this
  // distinction from an empty result, even when all visible cards failed.
  const skipped = Array.isArray(response.visibleIds)
    ? Math.max(0, response.visibleIds.length - rows.length)
    : 0;
  let invalid = skipped;
  let unknownFavorites = 0;
  let valid = false;
  for (const row of rows) {
    if (
      ![1, 2, 3].includes(row?.day) ||
      !(typeof row.webId === "string"
        ? /^[1-9]\d{0,19}$/.test(row.webId)
        : Number.isSafeInteger(row.webId) && row.webId > 0) ||
      typeof row.name !== "string" ||
      !row.name.trim() ||
      typeof row.space !== "string" ||
      row.space.length > 40 ||
      !row.space.trim()
    ) {
      invalid++;
      continue;
    }
    const key = placementKey(row);
    const previous = placements.get(key);
    const card =
      typeof row.webId === "string"
        ? row
        : { ...row, webId: String(row.webId) };
    placements.set(
      key,
      previous === undefined ? card : mergeCard(previous, card),
    );
  }
  const matches = [];
  const excluded = catalogExclusions(args.exclude);
  for (const row of placements.values()) {
    if (!row) {
      invalid++;
      continue;
    }
    valid = true;
    if (args.day && row.day !== args.day) continue;
    if (excluded(row)) continue;
    if (args.marked !== undefined && favorite(row) !== args.marked) {
      if (favorite(row) === undefined) unknownFavorites++;
      continue;
    }
    matches.push(row);
  }
  if (invalid && !valid) throw Error("未能解析本屏社团，请稍后重试");
  const selected = matches.slice(0, args.limit);
  const results = selected.map((row) => evidence(row, hasLayout));
  const compact = compactResults(results);
  const saved =
    args.apply && selected.length
      ? await ctx.api("webcatalog", "POST", { rows: selected })
      : null;
  if (saved) await ctx.load();
  return {
    source: "Circle.ms",
    scope: "screen",
    status,
    more: typeof more === "boolean" ? more : null,
    matched: matches.length,
    ...(invalid && { invalid }),
    ...(unknownFavorites && { unknownFavorites }),
    ...(compact && { compact }),
    message:
      "仅本屏，符合条件 " +
      matches.length +
      " 个，返回 " +
      selected.length +
      " 个。" +
      (unknownFavorites ? "已排除收藏状态未知的社团。" : "") +
      (invalid ? "已排除资料不完整或冲突的社团。" : "") +
      (compact ? "已精简链接，可用 get_catalog_profile 逐个查详情。" : "") +
      (!matches.length ? "可换用具体社团原名或作者名核对。" : ""),
    saved,
    results,
  };
}
