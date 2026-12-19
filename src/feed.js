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
  const old = same && previous.order ? previous.order : saved;
  // Watching an earlier page fills in late artwork without rewinding the
  // list. If the site reordered the batch, discard the unverified tail.
  const offset = result.watchOffset;
  let prefix = previous.ids;
  if (same && result.pageSize && Number.isInteger(offset) && offset >= 0) {
    if (
      result.visibleIds?.length === result.pageSize &&
      offset + result.pageSize < previous.ids.length &&
      result.visibleIds.every((id, i) => previous.ids[offset + i] === id)
    )
      return previous;
    prefix = prefix.slice(0, offset);
  }
  const live = appendScreen(
    same ? { ids: prefix, url: result.url } : { ids: [] },
    result,
  );
  if (!live.ids.length || !live.url) return live;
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
  const matches = old && live.ids.every((id, i) => old.ids[i] === id);
  const end = live.ids.length;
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
  if (action === "next") return frame.ids.length;
  if (action === "watch") {
    const index = focusId ? frame.ids.indexOf(focusId) : -1;
    return Math.floor((index < 0 ? frame.ids.length - 1 : index) / size) * size;
  }
  return 0;
}

// Only ordinary day lists are interchangeable. A block, a keyword or a
// different sort can place the very same circle on another screen.
export function browseDay(value) {
  const url = URL.parse(value);
  if (
    url?.origin !== "https://webcatalog.circle.ms" ||
    !/^\/circle\/list\/?$/i.test(url.pathname)
  )
    return null;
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

export function saveOrder(key, order) {
  const date = browseDay(order.url);
  const orders = [
    order,
    ...readOrders(key).filter(
      (o) =>
        (date === null ? o.url !== order.url : browseDay(o.url) !== date) ||
        (order.partial && !o.partial),
    ),
  ];
  // Keep ordinary browsing independent of recent searches. Drop older
  // lists first on small WebView storage quotas.
  let searches = 0;
  const recent = orders.filter(
    (o) => !URL.parse(o.url).searchParams.get("keyword") || ++searches <= 10,
  );
  while (recent.length) {
    try {
      localStorage.setItem(key, JSON.stringify(recent));
      return;
    } catch {
      recent.pop();
    }
  }
}

// A flick needs more runway than reading row by row. Only user input arms a
// request; rendering a short page or resolving a previous request never does.
export function runway(height, speed = 0) {
  return Math.min(height * 1.25, height * 0.65 + speed * 240);
}

export function createScrollGate() {
  let pending = false,
    lead = 0;
  return {
    move(down, height, speed) {
      pending = down;
      lead = down ? runway(height, speed) : 0;
    },
    take({ distance, busy, more }) {
      if (!pending) return 0;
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
