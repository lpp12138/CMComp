import ranges from "./genreRanges.json" with { type: "json" };
import names from "./genres.json" with { type: "json" };

export const venues = {
  e123: "东 1·2·3",
  e7: "东 7",
  w12: "西 1·2",
  s12: "南 1·2",
};
// Circle offers independent block and genre choices for the selected day.
export function directoryOptions(day) {
  const blocks = new Set(),
    genres = new Set();
  for (const [key, runs] of Object.entries(ranges)) {
    if (day && +key[0] !== day) continue;
    for (const [, code] of runs) {
      if (!code) continue;
      blocks.add(key.slice(1));
      if (names[code]) genres.add(String(code));
    }
  }
  return {
    blocks: [...blocks],
    genres: [...genres].sort().map((code) => [code, names[code]]),
  };
}

export function cleanFilters(day, value = {}) {
  const filters = {};
  if (Object.hasOwn(venues, value.area)) filters.area = value.area;
  const options = directoryOptions(day);
  if (options.blocks.includes(value.block)) filters.block = value.block;
  if (options.genres.some(([code]) => code === value.genre))
    filters.genre = value.genre;
  if (value.sort === "0" || value.sort === "1") filters.sort = value.sort;
  return filters;
}

export function urlFilters(value) {
  const p = URL.parse(value)?.searchParams;
  if (!p) return {};
  const filters = {};
  if (p.get("area")) filters.area = p.get("area");
  if (p.get("block")) filters.block = p.get("block").normalize("NFKC");
  if (p.get("genre")) filters.genre = p.get("genre");
  if (
    p.get("sort") === "0" ||
    (p.get("sort") === "1" && p.get("keyword") && !Object.keys(filters).length)
  )
    filters.sort = p.get("sort");
  return filters;
}
