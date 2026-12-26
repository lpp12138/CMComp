// Each index is a row top, followed by one sentinel for the list bottom.
export function rowOffsets(rows, sizes, estimate) {
  const offsets = new Float64Array(rows.length + 1);
  for (let i = 0; i < rows.length; i++)
    offsets[i + 1] = offsets[i] + (sizes.get(rows[i].id) ?? estimate);
  return offsets;
}

export function rowAt(offsets, y) {
  let lo = 0,
    hi = offsets.length - 2;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (offsets[mid + 1] <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Keep unmeasurable rows at their previous size. Only adjust the suffix
// once, and only if measured heights changed the total mounted height.
export function measureRows(
  offsets,
  sizes,
  rows,
  first,
  end,
  children,
  skip = 0,
) {
  let delta = 0;
  for (let i = first; i < end; i++) {
    const height = children[i - first + skip].getBoundingClientRect().height;
    if (height) {
      sizes.set(rows[i].id, height);
      delta = offsets[i] + height - offsets[i + 1];
    }
    offsets[i + 1] += delta;
  }
  if (delta) for (let i = end + 1; i < offsets.length; i++) offsets[i] += delta;
}
