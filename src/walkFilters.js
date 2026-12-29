import { initialFilter, isPrintMark, matchesMark } from "./printMarks.js";

export const initialWalkFilter = { ...initialFilter, starred: false };
export const walkGroups = {
  all: "全部摊位",
  requests: "有购买需求",
  pending: "待购",
  complete: "已买齐",
  team: "队伍摊位",
  menu: "有品书",
  note: "有备注",
};

const pending = { ...initialFilter, group: "pending" };

export function isPending(booth) {
  return Boolean(matchesMark(booth, pending));
}

export function hasWalkFilter({ group, colors, excluded, starred }) {
  return (
    !!starred || group !== "all" || colors.length > 0 || excluded.length > 0
  );
}

// The picker must still list individually unchecked booths. Plain catalog
// neighbors are searchable, but do not count as uncolored marks.
export function walkCandidates(booths, filter = initialWalkFilter) {
  const { group, colors, starred } = filter;
  if (group === "all" && !colors.length && !starred) return booths;
  return booths.filter((b) => {
    if (starred && !b.marked) return false;
    if (colors.length && !isPrintMark(b)) return false;
    if (!matchesMark(b, filter)) return false;
    switch (group) {
      case "complete":
        return b.hasItems && b.remaining === 0;
      case "menu":
        return b.imageUrl || b.menuUrl;
      case "note":
        return b.note || b.circleNote;
      default:
        return true;
    }
  });
}

export function filterWalkBooths(booths, filter = initialWalkFilter) {
  const candidates = walkCandidates(booths, filter);
  if (!filter.excluded.length) return candidates;
  const excluded = new Set(filter.excluded);
  return candidates.filter((b) => !excluded.has(b.id));
}
