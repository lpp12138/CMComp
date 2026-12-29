// A plain catalog entry gives neighborhood context without becoming a mark.
export function isPrintMark(b) {
  return Boolean(!b.catalog || b.marked || b.hasItems || b.team);
}

// Imported rows can carry a purchase state even without a local timestamp.
export function showMapProgress(b) {
  return Boolean(
    isPrintMark(b) ||
    b.progressAt ||
    b.owner ||
    (b.progress && b.progress !== "pending"),
  );
}

export const initialFilter = { group: "all", colors: [], excluded: [] };

export function matchesMark(b, { group, colors }) {
  if (colors.length && !colors.includes(b.color || 0)) return false;
  switch (group) {
    case "starred":
      return b.marked;
    case "requests":
      return b.hasItems;
    case "pending":
      return (
        b.hasItems &&
        (b.remaining != null ? b.remaining > 0 : b.progress !== "bought")
      );
    case "team":
      return b.team;
    default:
      return true;
  }
}

export function filterMarks(booths, filter = initialFilter) {
  const excluded = new Set(filter.excluded);
  return booths.filter(
    (b) => !isPrintMark(b) || (matchesMark(b, filter) && !excluded.has(b.id)),
  );
}

export function toggleMarkColor(filter, color) {
  const { colors } = filter;
  return {
    ...filter,
    colors: colors.includes(color)
      ? colors.filter((c) => c !== color)
      : [...colors, color],
  };
}

export function selectMarks(filter, booths, selected) {
  const excluded = new Set(filter.excluded);
  for (const b of booths) {
    if (selected) excluded.delete(b.id);
    else excluded.add(b.id);
  }
  return { ...filter, excluded: [...excluded] };
}
