import { resolveSpace } from "./layout.js";
import { dayNumbers } from "./events.js";

export function boothTargets(desk, day) {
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

export function boothRows(rows, target) {
  return rows.flatMap((row) => {
    if (!row.webId || row.day !== target.day) return [];
    const cell = resolveSpace(row.space, row.day, row.hall);
    if (
      cell?.code !== target.code ||
      (target.side && !(cell.side || "a").includes(target.side))
    )
      return [];
    return [{ ...row, hall: cell.hall }];
  });
}
