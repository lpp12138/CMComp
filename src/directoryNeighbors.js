// Freeze the clicked result order, but resolve edits and removals from live records.
export function directoryNeighbors(order, selected, booths, page) {
  const matches = !!page && order.every((id, i) => page[i]?.id === id);
  const ids =
    matches && page.length > order.length
      ? [...new Set(page.map((b) => b.id))]
      : order;
  const index = ids.indexOf(selected);
  const byId = new Map(booths.map((b) => [b.id, b]));
  function find(step) {
    if (index < 0) return;
    for (let i = index + step; i >= 0 && i < ids.length; i += step) {
      const booth = byId.get(ids[i]);
      if (booth) return booth;
    }
  }
  return { ids, matches, previous: find(-1), next: find(1) };
}
