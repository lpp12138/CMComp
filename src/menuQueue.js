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
