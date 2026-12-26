export function groupPins(booths) {
  const groups = new Map();
  for (const booth of booths) {
    const { x, y } = booth;
    if (x == null || y == null || !String(x).trim() || !String(y).trim())
      continue;
    if (!Number.isFinite(+x) || !Number.isFinite(+y)) continue;
    const key = [+x, +y].join(",");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(booth);
  }
  return groups;
}
