// Small lookups avoid allocating an index. For a batch, resolve the first
// occurrence of each ID once, preserving the legacy Array.find semantics.
export function rosterLookup(booths, count) {
  if (count < 4) return (id) => booths.find((b) => b.id === id);
  const positions = new Map();
  for (let i = 0; i < booths.length; i++) {
    const id = booths[i].id;
    if (!positions.has(id)) positions.set(id, i);
  }
  return (id) => {
    const row = booths[positions.get(id)];
    // A batch may span asynchronous writes. Never redirect a stale slot.
    return row?.id === id ? row : undefined;
  };
}

export function listItems({ booths, items }, { boothId, limit, offset }) {
  const paged = limit !== undefined || offset !== undefined;
  const start = offset ?? 0;
  const max = paged ? (limit ?? 30) : items.length;
  const selected = boothId ? items.filter((i) => i.boothId === boothId) : items;
  const results = [];
  const find = rosterLookup(
    booths,
    boothId ? 1 : Math.min(max, selected.length - start),
  );
  const target = boothId && selected.length ? find(boothId) : undefined;
  const encoder = paged && new TextEncoder();
  let room = 240 * 1024;
  for (let i = start; i < selected.length && results.length < max; i++) {
    const item = selected[i];
    const {
      progress = "pending",
      progressNote,
      progressBy,
      progressAt,
    } = (boothId ? target : find(item.boothId)) ?? {};
    const row = { ...item, progress, progressNote, progressBy, progressAt };
    if (paged) {
      room -= encoder.encode(JSON.stringify(row)).length + 1;
      if (room < 0) {
        if (!results.length)
          throw Error("单条购买需求超过传输上限，请在客户端查看");
        break;
      }
    }
    results.push(row);
  }
  if (!paged) return results;
  const end = start + results.length;
  return {
    total: selected.length,
    offset: start,
    nextOffset: end < selected.length ? end : null,
    results,
  };
}
