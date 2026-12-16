import { matchesSide } from "./layout.js";
import { events, activeEvent } from "./events.js";

// Normalize kana and text for free text only. A, a, ア and あ are four
// independent hall blocks, so location tokens have a separate parser.
function fold(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replaceAll("東", "东")
    .toLowerCase()
    .replace(/[ァ-ヶ]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) - 96))
    .replace(/[\s・·]+/gu, "");
}

function location(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/東/g, "东")
    .replace(/ホール|[馆館区區]|[\s「」『』‐ー–—−·・-]/gu, "");
}

function desk(value) {
  const m = location(value).match(
    /^([东西南][1-9]?)?([ァ-ヺぁ-ゖA-Za-z])(\d{1,2})([aA][bB]|[aAbB])?$/u,
  );
  return (
    m && { hall: m[1], code: m[2] + Number(m[3]), side: m[4]?.toLowerCase() }
  );
}

// With a hall prefix, lowercase romanization can also denote a kana
// block. Preserve the printed case for unqualified codes and explicit kana.
const readings =
  "a i u e o ka ki ku ke ko sa shi su se so ta chi tsu te to na ni nu ne no ha hi fu he ho ma mi mu me mo ya yu yo ra ri ru re ro wa wo n".split(
    " ",
  );
const kana =
  "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん";
// Resolve weekday shorthand only in front of a complete booth address.
export function boothQuery(value, event = activeEvent()) {
  const input = String(value ?? "")
    .normalize("NFKC")
    .trim();
  const match = input.match(
    /^(?:([1-3])日目\s*)?(?:[(【]?([日月火水木金土])(?:[曜耀]日?)?[)】]?|(?:周|週|星期)([日一二三四五六]))\s*(.+)$/u,
  );
  if (!match) return address(input);
  const booth = address(match[4]);
  if (!booth) return null;
  const weekday = match[2]
    ? "日月火水木金土".indexOf(match[2])
    : "日一二三四五六".indexOf(match[3]);
  const index = events[event].dates.findIndex(
    (date) => new Date(date).getUTCDay() === weekday,
  );
  const valid = index >= 0 && (!match[1] || Number(match[1]) === index + 1);
  return { ...booth, day: valid ? index + 1 : -1, query: match[4] };
}

// A single kana block has one hiragana and one katakana spelling. Its
// romanization is another possible printed block only if it is one letter.
export function blockVariants(block) {
  const reading = fold(block);
  const index = kana.indexOf(reading);
  const roman = index < 0 ? reading : readings[index];
  const hira = kana[readings.indexOf(roman)];
  const variants = [];
  if (hira) variants.push(hira, String.fromCharCode(hira.charCodeAt(0) + 96));
  if (/^[a-z]$/.test(roman)) variants.push(roman, roman.toUpperCase());
  return variants;
}

function address(value) {
  const input = location(value);
  const exact = desk(input);
  // Quoted blocks are literal, including lowercase Latin on printed labels.
  if (
    exact &&
    (/[「『]\s*[a-z]\s*[」』]/u.test(value) ||
      !exact.hall ||
      !/^[a-z]/.test(exact.code))
  )
    return { ...exact, codes: [exact.code] };
  const m = input.match(
    /^([东西南][1-9]?)?([A-Za-z]{1,3})(\d{1,2})([aA][bB]|[aAbB])?$/u,
  );
  if (!m) return null;
  const [, hall, letters, num, side] = m;
  // A separated reading or explicit side disambiguates "ke 15b" from
  // compact titles or abbreviations such as "KE54".
  if (!hall && !side && !/[a-z][\s-]+[0-9]/i.test(value)) return null;
  const blocks = blockVariants(letters);
  if (!blocks.length) return null;
  return {
    hall,
    codes: blocks.map((block) => block + Number(num)),
    side: side?.toLowerCase(),
  };
}

function deskToken(desk, value) {
  // A bare "B2" can refer to either a table or an item size.
  return { desk, text: /^[a-z]\d{1,2}$/i.test(value) ? fold(value) : "" };
}
function queryTokens(query) {
  const input = String(query || "")
    .normalize("NFKC")
    .trim();
  const fullDesk = boothQuery(input);
  if (fullDesk) return [deskToken(fullDesk, input)];
  return input
    .split(/[\s,、]+/u)
    .filter(Boolean)
    .map((part) => {
      const place = boothQuery(part);
      if (place) return deskToken(place, part);
      const hall = location(part);
      if (/^[东西南][1-9]?$/.test(hall)) return { hall };
      return { text: fold(part) };
    });
}

export function isTextQuery(query) {
  const tokens = queryTokens(query);
  return tokens.length > 0 && tokens.every((part) => !!part.text);
}

function phrases(list) {
  const terms = new Map();
  for (const label of (list || "").split(/[,，、\n]/u)) {
    const text = fold(label);
    if (text) terms.set(text, label.trim());
  }
  return [...terms];
}

// Compare each group's star rate against the whole collection. Bulk imports
// start with every booth starred, which carries no ranking signal.
function learnStars(booths) {
  const stars = booths.filter((b) => b.marked);
  if (!stars.length || stars.length === booths.length) return null;
  const authors = new Set(stars.map((b) => fold(b.author)).filter(Boolean));
  function favored(key) {
    const rates = new Map();
    for (const b of booths) {
      const value = key(b);
      if (!value) continue;
      const group = rates.get(value) || { all: 0, stars: 0 };
      group.all++;
      if (b.marked) group.stars++;
      rates.set(value, group);
    }
    const result = new Set();
    for (const [value, group] of rates) {
      if (group.stars / group.all > stars.length / booths.length)
        result.add(value);
    }
    return result;
  }
  return {
    authors,
    colors: favored((b) => b.color),
    genres: favored((b) => fold(b.genre)),
  };
}

export function directoryHall(booth) {
  const hall = String(booth.hall || "")
    .normalize("NFKC")
    .trim()
    .replace(/東/g, "东")
    .replace(/ホール|[馆館]|\s/gu, "");
  return hall || desk(booth.space)?.hall || "";
}

// Official rows have already passed the remote keyword/day search. Preserve
// the site's order and apply the same structured conditions as local search.
export function matchesDirectory(b, filter) {
  return (
    (!filter.day || b.day === filter.day) &&
    (!filter.hall || directoryHall(b) === filter.hall) &&
    (!filter.genre || b.genre === filter.genre) &&
    (!filter.marked || !!b.marked) &&
    (!filter.color || b.color === filter.color) &&
    (!filter.hasMenu || !!(b.menuUrl || b.imageUrl))
  );
}

export function searchCircles(
  booths,
  items = [],
  filter = {},
  preferences = {},
  aliases = [],
) {
  const queries = [filter.query, ...aliases].map(queryTokens);
  const preferred = Boolean(filter.preferred);
  const include = phrases(preferred && preferences.include);
  const exclude = phrases(preferred && preferences.exclude);
  const colors = new Set(preferences.colors || []);
  const learned = preferred && preferences.learn && learnStars(booths);
  const purchases = new Map();
  for (const item of items) {
    const list = purchases.get(item.boothId) || [];
    list.push(item.name);
    purchases.set(item.boothId, list);
  }
  const results = [],
    additional = [];
  for (const b of booths) {
    if (!matchesDirectory(b, filter)) continue;
    const name = fold(b.name);
    const author = fold(b.author);
    const genre = fold(b.genre);
    const fields = [
      name,
      author,
      genre,
      ...[
        b.rawRow?.[11],
        b.description,
        b.circleNote,
        b.note,
        ...(purchases.get(b.id) || []),
      ].map(fold),
    ].filter(Boolean);
    const matches = (term) => fields.some((field) => field.includes(term));
    const seat = desk(b.space);
    const hall = location(b.hall || seat?.hall);
    const parts = queries.find((tokens) =>
      tokens.every((part) => {
        if (part.hall) return hall.startsWith(part.hall);
        const d = part.desk;
        if (!d)
          return (
            matches(part.text) ||
            fold(b.hall).includes(part.text) ||
            (/^\d{4}$/.test(part.text) && fold(b.space) === part.text)
          );
        if (part.text && matches(part.text)) return true;
        return (
          (!d.day || d.day === b.day) &&
          d.codes.includes(seat?.code) &&
          (!d.hall || hall.startsWith(d.hall)) &&
          matchesSide(d.side, seat.side)
        );
      }),
    );
    if (!parts) continue;
    if (exclude.some(([term]) => matches(term))) continue;
    // Keep exact name and author searches ahead of preference hints.
    let score = 0;
    const reasons = [];
    for (const { text } of parts) {
      if (!text) continue;
      if (name === text || author === text) score += 200;
      else if (name.includes(text) || author.includes(text)) score += 100;
    }
    if (preferred) {
      const hits = include.filter(([term]) => matches(term));
      if (hits.length) {
        score += Math.min(hits.length, 4) * 16;
        reasons.push(...hits.slice(0, 2).map(([, label]) => label));
      }
      if (colors.has(b.color)) {
        score += 12;
        reasons.push("偏好色 " + b.color);
      }
      if (learned) {
        if (b.marked) {
          score += 8;
          reasons.push("已星标");
        } else {
          if (learned.authors.has(author)) {
            score += 6;
            reasons.push("星标作者");
          }
          if (learned.genres.has(genre)) {
            score += 5;
            reasons.push("常标题材 " + b.genre);
          }
          if (!colors.has(b.color) && learned.colors.has(b.color)) {
            score += 3;
            reasons.push("常标颜色 " + b.color);
          }
        }
      }
    }
    (parts === queries[0] ? results : additional).push({
      ...b,
      score,
      reasons,
    });
  }
  const byScore = (a, b) => b.score - a.score;
  results.sort(byScore);
  for (const hit of additional.sort(byScore)) results.push(hit);
  return Number.isInteger(filter.limit) && filter.limit >= 0
    ? results.slice(0, filter.limit)
    : results;
}

// The web feed already points at personal records. Match only the additional
// records by text or booth, never re-interpret a Circle search result.
export function mergedDirectory(
  official,
  booths,
  items,
  query,
  day,
  filter,
  prefs,
  aliases,
) {
  const seen = new Set(official.map((b) => b.id));
  const local = searchCircles(
    booths,
    items,
    { query, day, preferred: filter.preferred },
    prefs,
    aliases,
  );
  const rows = [...official, ...local.filter((b) => !seen.has(b.id))];
  const matches = rows.filter((b) => matchesDirectory(b, filter));
  return { rows, matches };
}
