import { resolveSpace } from "./layout.js";

// Only accept the IDs in the viewport. Keep earlier screens in reading order.
export function appendScreen(previous, frame) {
  // A restarted browser can reopen the same URL at its first card. Retire the
  // stale tail so one scroll always continues from the displayed screen.
  const rewound = frame.atStart && frame.visibleIds?.length;
  const ids = new Set(
    previous.url === frame.url && !rewound ? previous.ids : [],
  );
  for (const id of frame.visibleIds || []) ids.add(id);
  return { ids: [...ids], url: frame.url, more: !!frame.more };
}

// A replay advances only the reader. Check the exact unique batch and its
// boundaries so overlaps, reorderings and a shorter list take the normal path.
export function matchesCachedBatch(frame, result) {
  const order = frame.order;
  if (
    !result.pageSize || result.atStart || !result.more || !result.visibleIds?.length ||
    !order || order.partial || order.pageSize !== result.pageSize ||
    frame.url !== result.url || order.url !== result.url || !frame.more
  ) return false;
  const start = frame.ids.length;
  const end = start + result.visibleIds.length;
  const index = order.ends.indexOf(start);
  return index >= 0 && order.ends[index + 1] === end &&
    result.visibleIds.every((id, i) => order.ids[start + i] === id);
}

// Keep the live cursor separate from the cached reading order. Re-reading a
// matching prefix validates it without discarding screens further down.
export function advanceDirectory(previous, result, saved) {
  const date = browseDay(result.url);
  const same =
    !previous.placement &&
    (previous.url === result.url ||
      (date !== null && date === browseDay(previous.url)));
  if (
    date !== null &&
    result.status === "empty" &&
    !result.visibleIds?.length
  ) {
    // Circle can paint its SPA seconds after navigation completes. An empty
    // viewport does not establish either a new order or the end of a list.
    return same ? previous : browsePreview(saved ? [saved] : [], date);
  }
  let old = same && previous.order ? previous.order : saved;
  // Watching an earlier page fills in late artwork without rewinding the
  // list. If the site reordered the batch, discard the unverified tail.
  // The bridge slices raw cards first and de-duplicates within that slice.
  // Each live page needs a boundary, even when it contributes no new IDs.
  // Cache ends, in contrast, describe only screens with something to show.
  const size = result.pageSize;
  const offset = result.watchOffset;
  const watching = size && Number.isInteger(offset) && offset >= 0;
  let pageEnds = [];
  let watchedEnd;
  let prefix = previous.ids;
  if (same && size && prefix.length) {
    // Tabs restored from earlier versions only have a unique ID count.
    pageEnds =
      previous.pageEnds ??
      Array.from(
        { length: Math.ceil(prefix.length / size) },
        (_, i) => Math.min((i + 1) * size, prefix.length),
      );
    if (watching) {
      const page = Math.floor(offset / size);
      const start = pageEnds[page - 1] ?? 0;
      if (
        (page + 1 < pageEnds.length ? result.more :
          previous.url === result.url && previous.more === result.more) &&
        result.visibleIds?.length === pageEnds[page] - start &&
        result.visibleIds.every((id, i) => prefix[start + i] === id)
      )
        return previous;
      prefix = prefix.slice(0, start);
      if (result.more && page + 1 < pageEnds.length)
        watchedEnd = pageEnds[page];
      pageEnds = pageEnds.slice(0, page);
    } else if (result.atStart) pageEnds = [];
    else if (
      matchesCachedBatch(previous, result) &&
      !(saved?.ids.length > old.ids.length)
    ) {
      const end = prefix.length + result.visibleIds.length;
      return {
        ...previous,
        ids: prefix.concat(result.visibleIds),
        pageEnds: [...pageEnds, end],
        more: !!result.more,
        through: previous.through < prefix.length
          ? previous.through
          : Math.max(end, previous.through || 0),
      };
    }
  }
  const live = appendScreen(
    same ? { ids: prefix, url: result.url } : { ids: [] },
    result,
  );
  if (!live.ids.length || !live.url) return live;
  if (
    live.ids.length === watchedEnd &&
    live.ids.every((id, i) => id === previous.ids[i])
  )
    return previous;
  // A native window can resume in the middle. Only join that viewport
  // to an existing sequence when its position is known.
  let anchored = false;
  if (
    result.atStart === false &&
    (!same || !previous.ids.length) &&
    old &&
    !old.partial
  ) {
    const offset = old.ids.indexOf(live.ids[0]);
    if (offset >= 0 && live.ids.every((id, i) => old.ids[offset + i] === id)) {
      live.ids = old.ids.slice(0, offset + live.ids.length);
      anchored = true;
    }
  }
  // Consider a longer shared order only when the reader advanced. The
  // entire live prefix, including this batch, must still match below.
  if (
    same &&
    previous.order &&
    !previous.order.partial &&
    live.more &&
    !result.atStart &&
    live.ids.length > previous.ids.length &&
    saved?.url === live.url &&
    !saved.partial &&
    saved.ids.length > previous.order.ids.length
  )
    old = saved;
  const matches = old && live.ids.every((id, i) => old.ids[i] === id);
  const end = live.ids.length;
  if (size && !anchored)
    live.pageEnds = result.visibleIds?.length ? [...pageEnds, end] : pageEnds;
  const ends = anchored
    ? old.ends.filter((n) => n < end)
    : same && !result.atStart
      ? (previous.order?.ends || []).filter(
          (n) => n < end && n <= previous.ids.length,
        )
      : [];
  ends.push(end);
  const keep = matches && live.more && old.ids.length > end;
  if (keep) ends.push(...old.ends.filter((n) => n > end));
  const order = {
    url: live.url,
    ...(result.pageSize ? { pageSize: result.pageSize } : {}),
    ids: keep ? old.ids : live.ids,
    ends,
    partial:
      result.atStart || anchored
        ? false
        : same && previous.ids.length
          ? !!previous.order?.partial
          : result.atStart === false,
  };
  const rewound = result.atStart && previous.ids.length > end;
  const through =
    matches && same && !rewound
      ? Math.min(previous.through || 0, order.ids.length)
      : 0;
  const ahead = anchored || (same && previous.through < previous.ids.length);
  return {
    ...live,
    order,
    through: ahead && through ? through : Math.max(end, through),
  };
}

// A cache preview can be several pages ahead of the private reader.
// Only the confirmed live prefix may be used as a remote offset.
export function directoryOffset(frame, action, focusId) {
  const size = frame.order?.pageSize;
  if (!size || !frame.ids.length) return 0;
  const pages = frame.pageEnds;
  if (action === "next")
    return pages?.length && frame.more ? pages.length * size : frame.ids.length;
  if (action === "watch") {
    const index = focusId ? frame.ids.indexOf(focusId) : -1;
    if (pages?.length) {
      const page = index < 0 ? -1 : pages.findIndex((end) => end > index);
      return (page < 0 ? pages.length - 1 : page) * size;
    }
    return Math.floor((index < 0 ? frame.ids.length - 1 : index) / size) * size;
  }
  return 0;
}

export function directoryUrl(value) {
  const url = URL.parse(value);
  return url?.origin === "https://webcatalog.circle.ms" &&
    /^\/circle\/list\/?$/i.test(url.pathname)
    ? url
    : null;
}

// Only ordinary day lists are interchangeable. A block, a keyword or a
// different sort can place the very same circle on another screen.
export function browseDay(value) {
  const url = directoryUrl(value);
  if (!url) return null;
  for (const [key, val] of url.searchParams) {
    if (!val || key === "day" || (key === "view" && val === "web")) continue;
    return null;
  }
  const day = Number(url.searchParams.get("day"));
  return [0, 1, 2, 3].includes(day) ? day : null;
}

export function browsePreview(orders, day) {
  const order = orders.find((o) => {
    const date = browseDay(o.url);
    return !o.partial && date !== null && (day == null || day === date);
  });
  const url =
    "https://webcatalog.circle.ms/circle/list" +
    (day ? "?day=" + day + "&view=web" : "");
  return {
    url: order?.url ?? (day == null ? "" : url),
    ids: [],
    order,
    through: order?.ends[0] ?? 0,
    more: false,
    preview: true,
  };
}

// Persist the selected list separately from the order cache. Its most recent
// entry can belong to another tab, a previous search, or an expanded alias.
export function directorySource(frame) {
  const { url, original, initialUrl, prefix, ids, otherDays } = frame;
  if (!directoryUrl(url) || frame.pending) return;
  if (browseDay(url) !== null) return { url };
  if (frame.preview) return;
  if (frame.placement) return { url, placement: true, ids, otherDays };
  return {
    url,
    ...(prefix ? { original, initialUrl, prefix } : {}),
    empty: !ids.length,
  };
}

export function restoreDirectory(orders, source, day, days) {
  const url = directoryUrl(source?.url);
  if (!url || ![0, ...days].includes(Number(url.searchParams.get("day"))))
    return browsePreview(orders, day);
  const date = browseDay(url.href);
  if (date !== null) return browsePreview(orders, date);
  if (source.placement && Array.isArray(source.ids))
    return {
      url: url.href,
      placement: true,
      ids: source.ids,
      otherDays: source.otherDays,
      more: false,
    };
  const order = !source.empty
    ? orders.find((o) => o.url === url.href && !o.partial)
    : undefined;
  const { original, initialUrl, prefix } = source;
  return {
    url: url.href,
    ...(Array.isArray(prefix) && typeof original === "string"
      ? { original, initialUrl, prefix }
      : {}),
    ids: [],
    order,
    through: order?.ends[0] ?? 0,
    more: false,
    preview: true,
  };
}

// Find the first cached batch with any locally available rows below the
// viewport. Missing pages must not trigger a live fetch during restoration.
export function nextCachedEnd({ order, through }, byId) {
  if (!order) return;
  for (let i = through; i < order.ids.length; i++) {
    if (byId.has(order.ids[i])) return order.ends.find((end) => end > i);
  }
}

export function revealDirectory(frame, webId) {
  const index = frame.order?.ids.indexOf(webId) ?? -1;
  if (index < 0) return;
  const through = frame.order.ends.find((end) => end > index);
  if (!through) return;
  return through > frame.through ? { ...frame, through } : frame;
}

export function readOrders(key) {
  try {
    return JSON.parse(localStorage.getItem(key)).filter(
      (order) =>
        URL.parse(order?.url) &&
        Array.isArray(order.ids) &&
        Array.isArray(order.ends) &&
        order.ends.at(-1) === order.ids.length,
    );
  } catch {
    return [];
  }
}

export function saveOrder(key, order, more = false) {
  const date = browseDay(order.url);
  // Another tab may have advanced between the live read and this write.
  const stored = readOrders(key);
  const sameList = (o) =>
    date === null ? o.url === order.url : browseDay(o.url) === date;
  if (more && !order.partial) {
    const shared = stored.find((o) => !o.partial && sameList(o));
    const end = order.ids.length;
    if (
      shared && shared.ids.length > end &&
      order.ids.every((id, i) => shared.ids[i] === id)
    ) {
      order = {
        ...order,
        ids: shared.ids,
        ends: [...order.ends, ...shared.ends.filter((n) => n > end)],
      };
    }
  }
  const orders = [
    order,
    ...stored.filter(
      (o) => !sameList(o) || (order.partial && !o.partial),
    ),
  ];
  // Keep ordinary browsing independent of recent searches. Drop older
  // lists first on small WebView storage quotas.
  let searches = 0;
  const recent = orders.filter((o) => {
    const params = URL.parse(o.url).searchParams;
    return !["keyword", "genre", "block"].some((key) => params.get(key)) ||
      ++searches <= 10;
  });
  while (recent.length) {
    try {
      localStorage.setItem(key, JSON.stringify(recent));
      return;
    } catch {
      recent.pop();
    }
  }
}

// Speed is in px/ms. Allow for one page read and half a screen of slack.
// A fast fling still needs a head start after a cheap cached response.
export function runway(height, speed = 0, latency = 1800) {
  const travel = speed * latency + height / 2;
  const minimum = Math.min(height * 4, Math.max(height * 2, speed * 1600));
  return Math.min(height * 6, Math.max(minimum, travel));
}

// Only user input arms one request. A short result, a timer or a busy ->
// idle transition cannot start a chain of speculative directory reads.
export function createScrollGate() {
  let pending = false,
    height = 0,
    speed = 0,
    latency = 1800;
  return {
    move(down, viewport, velocity = 0) {
      pending = down;
      height = viewport;
      speed = velocity;
    },
    loaded(ms) {
      // Dampen outliers from slow recoveries. A queued gesture uses the
      // latest estimate when it rechecks the newly appended page.
      latency = 0.6 * latency + 0.4 * Math.min(4500, ms);
    },
    take({ distance, busy, more, saveData }) {
      if (!pending) return 0;
      // Save-Data keeps demand paging at the edge, with no speculative lead.
      const lead = saveData ? 1 : runway(height, speed, latency);
      if (!more || distance > lead) {
        pending = false;
        return 0;
      }
      if (busy) return 0;
      pending = false;
      return lead;
    },
  };
}

// The live viewport supplies every candidate and every directory field.
// Personal storage only binds these rows to an actionable ID and user state.
export function chatScreenRows(frame, booths, selectedDay) {
  const live = new Map(
    frame.rows.filter((row) => row.webId).map((row) => [row.webId, row]),
  );
  const personal = new Map(
    booths.filter((b) => live.has(b.webId)).map((b) => [b.webId, b]),
  );
  const results = [];
  for (const webId of new Set(frame.visibleIds ?? live.keys())) {
    const row = live.get(webId);
    const saved = personal.get(webId);
    if (!saved?.id || !row?.name?.trim()) continue;
    const day = Number(row.day);
    if (selectedDay && day !== selectedDay) continue;
    const desk = resolveSpace(row.space, day);
    if (!desk) continue;
    results.push({
      id: saved.id,
      webId,
      ...(row.socialUrl ? { socialUrl: row.socialUrl } : {}),
      ...(row.socialUrls ? { socialUrls: row.socialUrls } : {}),
      name: row.name.trim(),
      day,
      hall: desk.hall,
      space: desk.code + (desk.side || ""),
      author: row.author,
      marked: !!saved.marked,
      hasMenu: !!(saved.menuUrl || saved.imageUrl),
    });
  }
  return results;
}

// A chat search has no directory polling loop. Let the current screen paint
// without navigating, scrolling, or consuming another search.
export async function settleChatScreen(first, watch, signal) {
  signal.throwIfAborted();
  if (!first.url || !["ready", "empty"].includes(first.status)) return first;
  let frame = first;

  for (const delay of [300, 600, 850, 1100]) {
    const cutsOnly = frame.rows.length > 0;
    if (cutsOnly && frame.rows.some((r) => r.images?.some(Boolean))) break;
    await waitForPaint(cutsOnly ? 450 : delay, signal);
    signal.throwIfAborted();
    const next = await watch();
    signal.throwIfAborted();
    if (next.status === "idle") break;
    if (!["ready", "empty"].includes(next.status)) return next;
    if (next.url !== first.url) break;
    if (cutsOnly) {
      // A watch can contain only the changed rows, or a different viewport.
      const updated = new Map(
        next.rows
          .filter((r) => r.images?.some(Boolean))
          .map((r) => [r.webId, r]),
      );
      return {
        ...frame,
        rows: frame.rows.map((row) => updated.get(row.webId) ?? row),
      };
    }
    frame = next;
  }
  return frame;
}

function waitForPaint(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
  });
}
