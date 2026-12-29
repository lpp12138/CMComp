import east from "./east.json" with { type: "json" };
import west from "./west.json" with { type: "json" };
import corporate from "./companyHalls.json" with { type: "json" };

export const halls = [
  "东1",
  "东2",
  "东3",
  "东7",
  "西1",
  "西2",
  "南1",
  "南2",
  "西3·4",
  "南3·4",
];
export const plans = { ...east, ...west };
export const normalize = (s) =>
  String(s || "")
    .normalize("NFKC")
    .replaceAll("東", "东")
    .replace(/[\s「」『』‐ー–—−·・-]/gu, "");
export const c109 = (event) =>
  /^(?:C|CM|COMICMARKET|コミックマーケット)?109$/i.test(normalize(event));
const hallGroups = new Map();
export const groupForHall = (hall) => hallGroups.get(normalize(hall));
const lookup = new Map();
for (const [group, plan] of Object.entries(plans)) {
  plan.tables = plan.cells.map(([block, n, x, y, hall]) => {
    const code = block + String(n).padStart(2, "0");
    const cell = { block, n, x, y, hall, code, group };
    hallGroups.set(hall, group);
    lookup.set(code, cell);
    return cell;
  });
}
// The corporate guide uses top-left coordinates instead of desk centres.
// Its booths span all three days and have no a/b subdivisions.
export const corporatePlans = {};
for (const page of corporate.groups) {
  const group = page.id;
  hallGroups.set(normalize(page.name), group);
  for (const floor of ["3", "4"]) hallGroups.set(page.name[0] + floor, group);
  const tables = page.booths.map((booth) => {
    const { x, y, w, h, space } = booth;
    const cell = {
      ...booth,
      group,
      corporate: true,
      block: "",
      n: Number(space),
      code: String(space),
      side: "",
      x: x + w / 2,
      y: y + h / 2,
    };
    lookup.set(cell.code, cell);
    return cell;
  });
  const widths = tables.map((t) => Math.min(t.w, t.h)).sort((a, b) => a - b);
  corporatePlans[group] = {
    ...page,
    corporate: true,
    tables,
    bounds: [0, 0, page.width, page.height],
    size: widths[Math.floor(widths.length / 2)] ?? 12,
    source: corporate.source + "#page=" + (group === "w34" ? 10 : 12),
  };
}
export const mapPlans = { ...plans, ...corporatePlans };

// C109's authenticated c1 grid is a schematic, not a survey. Fit each
// wing independently, keeping positions stable across partial image batches.
export function replaceCompanyTables(rows) {
  for (const plan of Object.values(corporatePlans)) {
    for (const cell of plan.tables) lookup.delete(cell.code);
    plan.tables = [];
    plan.revision = (plan.revision || 0) + 1;
  }
  for (const { space, hall, rect, name } of rows) {
    const group = groupForHall(hall);
    const plan = corporatePlans[group];
    const code = normalize(space);
    if (!plan || !/^\d{3,4}$/.test(code) || lookup.has(code) ||
        !Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isFinite)) continue;
    const [left, top, right, bottom] = rect;
    const west = group === "w34";
    const start = west ? 58 : 0, end = west ? 112 : 58;
    if (left < 0 || left >= right || right > 60 ||
        top < start || bottom <= top || bottom > end) continue;
    const dx = plan.width / 60, dy = plan.height / (end - start);
    const cell = {
      group, hall, name, corporate: true, block: "", side: "", code,
      n: Number(code), space: code,
      x: (left + right) / 2 * dx, y: ((top + bottom) / 2 - start) * dy,
      w: (right - left) * dx, h: (bottom - top) * dy,
    };
    lookup.set(code, cell);
    plan.tables.push(cell);
  }
}

// C109 Appeal enclosure pp. 3–5. Some printed spaces have no circles.
// Printed positions absent from both C109's WebCatalog circle index and
// map geometry on all three days. Their absence does not establish an aisle.
const unassigned = new Set(
  [
    "B06 B17 F32 F33 F43 J32 J33 J43 P17 P18 T29 T30 T40",
    "え07 え18 え19 え34 え35 え46 け11 け19 け34 け42 し21 ぬ06",
    "は11 は19 は34 は42 ま07 ま18 ま19 ま34 ま35 ま46",
    "f10 f11 f12 f31 f32 f33 k10 k11 k12 k35 k36 k37 p33 p34 p35",
  ].flatMap((group) => group.split(" ")),
);
export function available(cell, day) {
  const code = cell.code ?? cell.block + String(cell.n).padStart(2, "0");
  return !unassigned.has(code) && hasTableFootprint(cell, day);
}
export function hasTableFootprint({ block: b, n }, day) {
  if (b === "ア" && n >= 89 && n <= 92) return false;
  if (b === "あ" && ((n >= 16 && n <= 21) || n === 35 || (n >= 62 && n <= 65)))
    return false;
  if (b === "め" && (n === 20 || (n >= 62 && n <= 65))) return false;
  if (day === 3 && ["イ", "N", "O"].includes(b)) return false;
  if (day === 2 && b === "き") return false;
  return true;
}
export function resolveSpace(space, day, hall = "") {
  const term = normalize(space);
  const company = term.match(
    /^(?:企业|企業)?([西南](?:(?:34|[34])(?:ホール|馆)?)?)?(\d{3,4})$/u,
  );
  if (company) {
    const cell = lookup.get(company[2]);
    if (!cell?.corporate) return null;
    for (const v of [company[1], hall]) {
      const place = normalize(v).replace(/ホール|馆|区/g, "");
      if (place && place !== cell.hall[0] && groupForHall(place) !== cell.group)
        return null;
    }
    return cell;
  }
  const match = term.match(
    /^([东西南](?:[1237](?:ホール|馆)?)?)?([ァ-ヺぁ-ゖA-Za-z])(\d{1,2})(([aA][bB]|[aAbB])?)$/u,
  );
  if (!match) return null;
  const [, prefix, block, num, side] = match;
  const cell = lookup.get(block + num.padStart(2, "0"));
  if (!cell || !available(cell, +day)) return null;
  for (const v of [prefix, hall]) {
    if (v && !cell.hall.startsWith(normalize(v).replace(/ホール|馆|区/g, "")))
      return null;
  }
  return { ...cell, side: side.toLowerCase() };
}
export function locate(b) {
  return resolveSpace(b.space, b.day, b.hall);
}
// An AB query covers both halves, whether sold as one space or split.
// A single side still includes a circle occupying the entire desk.
export function matchesSide(requested, occupied) {
  return (
    !requested ||
    !occupied ||
    requested === "ab" ||
    occupied === "ab" ||
    requested === occupied
  );
}
export function boothMatches(b, q) {
  return boothMatcher(q)(b);
}

// A query can span several days, each with different available tables.
export function boothMatcher(q) {
  const term = normalize(q);
  if (!term) return () => true;
  const lower = term.toLowerCase();
  const spaces = new Map();
  return (b) => {
    if (!spaces.has(b.day)) spaces.set(b.day, resolveSpace(term, b.day));
    const p = spaces.get(b.day);
    const hit = p && locate(b);
    if (p && hit && p.code === hit.code && matchesSide(p.side, hit.side))
      return true;
    return (
      (!(p && hit) && normalize(b.hall + b.space).includes(term)) ||
      [b.name, b.note, b.circleNote, b.author].some((v) =>
        normalize(v).toLowerCase().includes(lower),
      )
    );
  };
}
