import { events } from "./events.js";

const fold = (s) =>
  String(s ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/gu, "");
const fields = ["name", "author", "genre", "description"];
const enrichment = ["author", "genre", "description", "socialUrls", "menuUrl"];

// A provider may not observe cancellation (for example an extension waiting for
// its content script). Bound the wait too, and ignore any eventual late result.
function request(signal, run) {
  signal.throwIfAborted();
  let cancel;
  return new Promise((resolve, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    Promise.resolve(run(signal)).then(resolve, reject);
  }).finally(() => signal.removeEventListener("abort", cancel));
}

async function webLeads(search, query, ctrl) {
  try {
    const deadline = AbortSignal.any([ctrl, AbortSignal.timeout(100000)]);
    const response = await request(deadline, (s) => search(query, s));
    const results = response.results
      .filter((r) => r.url && !r.unlinked)
      .slice(0, 6);
    return { status: results.length ? "leads" : "empty", results };
  } catch {
    return { status: "unavailable", results: [] };
  }
}

// One placement may appear on multiple screens, with more information on
// later screens. A thinner duplicate must never restore an excluded author.
function collect(rows, candidates, blocked, args, event, screen) {
  for (const row of rows) {
    if (row.event && row.event !== event) {
      screen.invalid = (screen.invalid || 0) + 1;
      continue;
    }
    if (
      (args.day && row.day !== args.day) ||
      (args.marked !== undefined && row.marked !== args.marked)
    )
      continue;
    // Preserve case and kana distinctions in the block and keep desk sides.
    const space = row.space.normalize("NFKC").replace(/\s+/gu, "");
    const key = JSON.stringify([String(row.webId), row.day, space]);
    const entry = candidates.get(key);
    if (entry === null) continue;
    if (
      blocked.size &&
      (blocked.has(fold(row.webId)) ||
        blocked.has(fold(row.name)) ||
        blocked.has(fold(row.author)))
    ) {
      candidates.set(key, null);
      continue;
    }
    if (!entry) {
      candidates.set(key, { ...row, foundBy: [screen.term] });
      continue;
    }
    if (!entry.menuUrl && row.menuUrl) {
      if (row.imageUrl) entry.imageUrl = row.imageUrl;
      else delete entry.imageUrl;
    } else if (
      entry.menuUrl &&
      row.menuUrl === entry.menuUrl &&
      !entry.imageUrl &&
      row.imageUrl
    ) {
      entry.imageUrl = row.imageUrl;
    }
    for (const field of enrichment) {
      if (!entry[field] && row[field]) entry[field] = row[field];
    }
    if (!entry.socialUrl && row.socialUrl) entry.socialUrl = row.socialUrl;
    if (!entry.foundBy.includes(screen.term)) entry.foundBy.push(screen.term);
  }
}

// A catalog result proves placement only. Keep search snippets separate so a
// similarly named artist or a post from another edition cannot prove a release.
export async function discoverCircles(args, ctx, signal, { search, catalog }) {
  signal?.throwIfAborted();
  const { day, marked, names = [], limit = 5, offset = 0, exclude = [] } = args;
  const { event, id, me } = ctx.t;
  const member = me?.id;
  const query = args.query.trim();
  const topic = fold(query);
  if (!topic) throw Error("请输入有效的公开关键词");
  if (day && Object.hasOwn(events, event) && !events[event].dates[day - 1])
    throw Error("该届次没有指定日期");

  const abort = AbortSignal.timeout(260000);
  const ctrl = signal ? AbortSignal.any([abort, signal]) : abort;
  const blocked = new Set(exclude.map(fold));
  const aliases = new Set(names.map(fold));
  const named = (row) =>
    aliases.size > 0 &&
    (aliases.has(fold(row.name)) || aliases.has(fold(row.author)));
  // Treat width and case variants as one lookup. Preserve distinct word
  // boundaries and send the first spelling through to the catalog.
  const terms = new Map();
  for (const term of [query, ...names]) {
    const key = term
      .trim()
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\s+/gu, " ");
    if (key && !terms.has(key)) terms.set(key, term.trim());
  }
  const screens = [];
  const candidates = new Map();
  const edition = /^C\d{2,3}$/.test(event) ? event + " " : "";
  const pending = args.catalogOnly
    ? { status: "skipped", results: [] }
    : ctx.capabilities?.webSearch === false
      ? { status: "unavailable", reason: "notConfigured", results: [] }
      : webLeads(search, edition + query, ctrl);
  function checkScope() {
    signal?.throwIfAborted();
    const current = ctx.t;
    if (
      current.event !== event ||
      current.id !== id ||
      current.me?.id !== member
    )
      throw Error("当前清单已切换，请重新查询");
  }
  // The signed-in catalog owns a single search window. Never race requests
  // to it, even after a timeout where the upstream operation may be pending.
  const disabled =
    events[event]?.catalog === null
      ? "unsupportedEvent"
      : ctx.isLocal === false
        ? "personalOnly"
        : ctx.capabilities?.catalog === false
          ? "notConnected"
          : undefined;
  let canRead = !disabled;
  if (disabled)
    screens.push({ term: query, status: "unavailable", reason: disabled });
  for (const term of terms.values()) {
    checkScope();
    if (!canRead || ctrl.aborted) break;
    const deadline = AbortSignal.any([ctrl, AbortSignal.timeout(90000)]);
    try {
      const page = await request(deadline, (s) =>
        catalog(
          {
            query: term,
            ...(day && { day }),
            ...(marked !== undefined && { marked }),
          },
          s,
        ),
      );
      if (page.event && page.event !== event) throw Error("官网目录届次不符");
      const screen = {
        term,
        status: page.status,
        more: page.more,
        matched: page.matched,
        unknownFavorites: page.unknownFavorites,
        invalid: page.invalid,
        ...(page.compact && { compact: true }),
      };
      collect(page.results, candidates, blocked, args, event, screen);
      screens.push(screen);
    } catch {
      screens.push({ term, status: "unavailable" });
      canRead = false;
      break;
    }
  }
  checkScope();

  // Keep public web search running during catalog enrichment. Partition once
  // instead of normalizing the same names during each sort comparison.
  const preferred = [],
    others = [];
  for (const row of candidates.values()) {
    if (row) (named(row) ? preferred : others).push(row);
  }
  const profiles = { attempted: 0, confirmed: 0 };
  const matches = [];
  for (const row of preferred.concat(others)) {
    if (canRead && profiles.attempted < args.profileLimit && !ctrl.aborted) {
      profiles.attempted++;
      const deadline = AbortSignal.any([ctrl, AbortSignal.timeout(60000)]);
      try {
        const { getCatalogProfile } = await import("./mcpProfile.js");
        const detail = await request(deadline, (s) =>
          getCatalogProfile(row, ctx, s),
        );
        row.profileStatus = detail.status;
        if (detail.status === "ready") {
          profiles.confirmed++;
          if (detail.menuUrl && detail.menuUrl !== row.menuUrl)
            delete row.imageUrl;
          if (detail.socialUrls?.length) row.socialUrl = detail.socialUrls[0];
          for (const key of enrichment) {
            if (detail[key]) row[key] = detail[key];
          }
        }
      } catch {
        row.profileStatus = "unavailable";
        if (deadline.aborted) canRead = false;
      }
      checkScope();
      if (blocked.size && blocked.has(fold(row.author))) continue;
    }
    const matchedFields = fields.filter(
      (field) => row[field] && fold(row[field]).includes(topic),
    );
    if (!matchedFields.length && (args.requireTopic || !named(row))) continue;
    row.matchedFields = matchedFields;
    row.evidence = matchedFields.length ? "keyword" : "identityOnly";
    matches.push(row);
  }
  const web = await pending;
  checkScope();
  matches.sort((a, b) => b.matchedFields.length - a.matchedFields.length);
  return {
    event,
    query,
    screens,
    web,
    profiles,
    offset,
    nextOffset: offset + limit < matches.length ? offset + limit : null,
    partial:
      profiles.confirmed < profiles.attempted ||
      abort.aborted ||
      web.status === "unavailable" ||
      screens.some(
        (s) =>
          s.status === "unavailable" ||
          s.more ||
          s.compact ||
          s.invalid ||
          s.unknownFavorites,
      ),
    matched: matches.length,
    results: matches.slice(offset, offset + limit),
    note:
      screens[0]?.status === "unavailable" && web.status !== "leads"
        ? "本轮无法核实参展，请说明来源限制并停止推荐。不要重复调用 search_catalog 或 web_search，不能使用个人库或历史卡片补足。"
        : "目录每词仅查一屏。keyword 为字面命中，identityOnly 只核对了名称。网页线索未按日期、收藏或排除条件核实，不能直接推荐。新刊与品书需另核对原帖。",
  };
}
