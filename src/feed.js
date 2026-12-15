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
