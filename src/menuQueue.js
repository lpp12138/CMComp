export const publicLink = (s) =>
  typeof s === "string" && /^https?:\/\//i.test(s) && URL.canParse(s);

export function readable(b) {
  return !!b.imageUrl || publicLink(b.menuUrl);
}

export function neighbor(stories, index, direction, imagesOnly = false) {
  for (let i = index + direction; stories[i]; i += direction)
    if (imagesOnly ? stories[i].imageUrl : readable(stories[i])) return i;
}

// Resolve before removal, by identity. The successor takes the old slot.
export function afterRead(stories, id) {
  const i = stories.findIndex((b) => b.id === id);
  return i < 0 ? null : (stories[i + 1] || stories[i - 1])?.id ?? null;
}

export function readerIndex(booths, stories, cursor) {
  if (cursor == null || !stories.length) return 0;
  if (booths === stories)
    return Math.max(0, stories.findIndex((b) => b.id === cursor));

  // Filtering preserves order. The number of visible booths before the
  // cursor points to it or its next visible neighbor, unless at the end.
  let visible = 0;
  for (const booth of booths) {
    if (booth.id === cursor) return Math.min(visible, stories.length - 1);
    if (stories[visible]?.id === booth.id) visible++;
  }
  return 0;
}
