import { resolveSpace } from "./layout.js";

// Only accept the IDs in the viewport. Keep earlier screens in reading order.
export function appendScreen(previous, frame) {
  // A restarted browser can reopen the same URL at its first card. Retire the
  // stale tail so one scroll always continues from the displayed screen.
  const rewound =
    frame.atStart &&
    frame.visibleIds?.length &&
    previous.ids.length &&
    !frame.visibleIds.includes(previous.ids.at(-1));
  const ids = new Set(
    previous.url === frame.url && !rewound ? previous.ids : [],
  );
  for (const id of frame.visibleIds || []) ids.add(id);
  return { ids: [...ids], url: frame.url, more: !!frame.more };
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
