import { normalize } from "./layout.js";

const number = (value) =>
  String(value ?? "")
    .normalize("NFKC")
    .trim();
const keyword = (value) => number(value).toLowerCase();

export function rangeError({ from, to }) {
  const [start, end] = [number(from), number(to)];
  if ([start, end].some((n) => n && (!/^\d{1,4}$/.test(n) || +n < 1)))
    return "摊位号须为 1 至 9999 的整数";
  if (start && end && +start > +end) return "起始号不能大于结束号";
  return "";
}

// Block case and kana distinguish different tables. Only free-text search
// folds Latin case; desk ranges include both sides of every desk.
function desk(space) {
  return normalize(space).match(
    /^(?:[东西南](?:[1237](?:ホール|馆)?)?)?([ァ-ヺぁ-ゖA-Za-z]?)(\d{1,4})(?:[aA][bB]?|[bB])?$/u,
  );
}

export function scopeOptions(booths) {
  const days = new Set(),
    halls = new Set(),
    blocks = new Set();
  for (const b of booths) {
    if (b.day) days.add(String(b.day));
    if (b.hall) halls.add(normalize(b.hall));
    const block = desk(b.space)?.[1];
    if (block) blocks.add(block);
  }
  return {
    day: [...days].sort((a, b) => +a - +b),
    hall: [...halls].sort(),
    block: [...blocks].sort(),
  };
}

export function selectBooths(booths, scope = {}) {
  if (rangeError(scope)) return [];
  const { day, starred } = scope;
  const hall = normalize(scope.hall),
    block = normalize(scope.block);
  const from = number(scope.from),
    to = number(scope.to);
  const query = keyword(scope.query);
  return booths.filter((b) => {
    if ((starred || scope.color) && !b.marked) return false;
    if (scope.color && +b.color !== +scope.color) return false;
    if (day && +b.day !== +day) return false;
    if (hall && normalize(b.hall) !== hall) return false;
    if (block || from || to) {
      const parsed = desk(b.space);
      if (!parsed || (block && parsed[1] !== block)) return false;
      const n = +parsed[2];
      if (!n || (from && n < +from) || (to && n > +to)) return false;
    }
    return (
      !query ||
      [b.name, b.author, b.space].some((v) => keyword(v).includes(query))
    );
  });
}

export function scopeKey(scope) {
  return JSON.stringify([
    +scope.day || null,
    normalize(scope.hall),
    normalize(scope.block),
    +number(scope.from) || null,
    +number(scope.to) || null,
    keyword(scope.query),
    !!(scope.starred || scope.color),
    +scope.color || null,
  ]);
}
