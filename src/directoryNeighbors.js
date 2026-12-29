// Freeze the clicked result order, but resolve edits and removals from live records.
export function directorySequence(order, page) {
  // Check the prefix against the same unique sequence that we hand back to
  // the caller. Overlapping batches must not prevent a later extension.
  const positions = new Map();
  let ids = order;
  let matches = !!page;
  if (page) {
    for (const { id } of page) {
      if (positions.has(id)) continue;
      if (positions.size < order.length && order[positions.size] !== id) {
        matches = false;
        break;
      }
      positions.set(id, positions.size);
    }
    if (positions.size < order.length) matches = false;
    if (matches && positions.size > order.length) ids = [...positions.keys()];
  }
  if (!matches) {
    positions.clear();
    order.forEach((id, i) => {
      if (!positions.has(id)) positions.set(id, i);
    });
  }
  return { ids, matches, positions };
}

export function directoryBooths(booths) {
  const byId = new Map();
  for (const booth of booths) byId.set(booth.id, booth);
  return byId;
}

export function neighborsAt({ ids, matches, positions }, selected, byId) {
  const index = positions.get(selected) ?? -1;
  function find(step) {
    if (index < 0) return;
    for (let i = index + step; i >= 0 && i < ids.length; i += step) {
      const booth = byId.get(ids[i]);
      if (booth) return booth;
    }
  }
  return { ids, matches, index, previous: find(-1), next: find(1) };
}

export function directoryNeighbors(order, selected, booths, page) {
  return neighborsAt(directorySequence(order, page), selected, directoryBooths(booths));
}
