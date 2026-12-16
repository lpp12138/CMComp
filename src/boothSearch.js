import { resolveSpace, matchesSide } from "./layout.js";
import { blockVariants } from "./discovery.js";
import { dayNumbers, events } from "./events.js";

export function boothTargets(desk, day = desk?.day) {
  if (!desk) return null;
  if (desk.day === -1) return [];
  const targets = [];
  for (const date of day ? [day] : dayNumbers("C109")) {
    for (const code of desk.codes) {
      const cell = resolveSpace(code, date, desk.hall);
      if (cell)
        targets.push({
          day: date,
          code: cell.code,
          block: cell.block,
          hall: cell.hall,
          side: desk.side,
        });
    }
  }
  return targets;
}

// Suggestions stay separate from the requested seats. Never turn a
// different printed block into a match for an exact search.
export function boothAlternatives(desk, day = desk?.day) {
  if (!desk) return [];
  const codes = new Set();
  for (const code of desk.codes) {
    for (const block of blockVariants(code[0])) {
      const variant = block + code.slice(1);
      if (!desk.codes.includes(variant)) codes.add(variant);
    }
  }
  return boothTargets({ ...desk, codes: [...codes] }, day);
}

export function queryForTarget({ day, hall, code, side }) {
  const date = events.C109.dates[day - 1];
  const weekday = date && "日月火水木金土"[new Date(date).getUTCDay()];
  const prefix = date ? `${day}日目(${weekday})` : "";
  return (
    prefix +
    hall.replace("东", "東") +
    "「" +
    code[0] +
    "」" +
    code.slice(1) +
    (side || "")
  );
}

// Official rows are authoritative. The requested placement changes their
// order only, never which circles are shown.
export function rankBoothRows(rows, target) {
  function rank(row) {
    const cell = resolveSpace(row.space, row.day);
    if (row.day !== target.day || cell?.code !== target.code) return 2;
    return matchesSide(target.side, cell.side || "a") ? 0 : 1;
  }
  return [...rows].sort((a, b) => rank(a) - rank(b));
}
