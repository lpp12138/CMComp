import { mapBoothFields } from "./boothFields.js";
import { halls, groupForHall, matchesSide, locate } from "./layout.js";
import { events, activeEvent } from "./events.js";

// Normalize kana and text for free text only. A, a, ア and あ are four
// independent hall blocks, so location tokens have a separate parser.
function fold(value) {
  if (value == null || value === "") return "";
  return String(value)
    .normalize("NFKC")
    .replaceAll("東", "东")
    .toLowerCase()
    .replace(/[ァ-ヶ]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) - 96))
    .replace(/[\s・·]+/gu, "");
}

function location(value) {
  const input = String(value ?? "")
    .normalize("NFKC")
    .replace(/東/g, "东")
    .replace(/ホール|[馆館区區\s「」『』·・]/gu, "");
  // A-13 is a table, but A1-3 must not become A13.
  if (/\d[‐ー–—−-]+\d/u.test(input)) return input;
  return input.replace(/[‐ー–—−-]/gu, "");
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
function queryTokens(query, event) {
  const input = String(query || "")
    .normalize("NFKC")
    .trim();
  const fullDesk = boothQuery(input, event);
  if (fullDesk) return [deskToken(fullDesk, input)];
  const tokens = [];
  for (const group of input.split(/[,、]+/u)) {
    const parts = group.trim().split(/\s+/u);
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part) continue;
      // Keep weekday and split block/number together even beside free text.
      // Bound the scan to e.g. "1日目 土曜日 東 1 ke 15b".
      let value = part;
      let place = boothQuery(value, event);
      for (let j = i + 1; !place && j < parts.length && j < i + 6; j++) {
        value += " " + parts[j];
        place = boothQuery(value, event);
        if (place) i = j;
      }
      // A detached side belongs to the desk, even beside another keyword.
      // Keep a following block/number pair intact ("A12 B 13").
      if (
        place &&
        !place.side &&
        /^(?:ab?|b)$/i.test(parts[i + 1]) &&
        !/^\d{1,2}(?:ab?|b)?$/i.test(parts[i + 2])
      ) {
        const extended = value + " " + parts[i + 1];
        const sided = boothQuery(extended, event);
        if (sided?.side) {
          place = sided;
          value = extended;
          i++;
        }
      }
      if (place) tokens.push(deskToken(place, value));
      else {
        const hall = location(part);
        tokens.push(
          /^[东西南][1-9]?$/.test(hall) ? { hall } : { text: fold(part) },
        );
      }
    }
  }
  return tokens;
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
function learnStars(booths, normalized, genreOf) {
  const stars = booths.filter((b) => b.marked);
  if (!stars.length || stars.length === booths.length) return null;
  const authors = new Map();
  for (const b of stars) {
    const author = normalized(b.author);
    if (author) authors.set(author, (authors.get(author) || 0) + 1);
  }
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
    // Score each marked circle as if its own star had not yet been added.
    return (value, self) => {
      const group = rates.get(value);
      return group && (group.stars - self) / group.all >
        (stars.length - self) / booths.length;
    };
  }
  return {
    authors,
    colors: favored((b) => b.color),
    genres: favored((b) => normalized(genreOf(b))),
  };
}

export function directoryHall(booth) {
  const hall = String(booth.hall || "")
    .normalize("NFKC")
    .trim()
    .replace(/東/g, "东")
    .replace(/ホール|[馆館区區]|\s/gu, "");
  return hall || desk(booth.space)?.hall || "";
}

export function directoryArea(booth) {
  return groupForHall(directoryHall(booth)) || locate(booth)?.group;
}

// Official rows have already passed the remote keyword/day search. Preserve
// the site's order and apply the same structured conditions as local search.
const storedGenre = (booth) => booth.genre;
export function matchesDirectory(b, filter, genreOf = storedGenre) {
  return (
    (!filter.day || b.day === filter.day) &&
    (!filter.area || directoryArea(b) === filter.area) &&
    (!filter.hall || directoryHall(b) === filter.hall) &&
    (!filter.genre || genreOf(b) === filter.genre) &&
    (!filter.marked || !!b.marked) &&
    (!filter.color || b.color === filter.color) &&
    (!filter.hasMenu || !!(b.menuUrl || b.imageUrl))
  );
}

// Consecutive pages often read the same catalog objects. Invalidate even
// in-place edits, and let removed booths be collected. Personal notes,
// purchases, scoring, and workspace membership are always read afresh.
const normalizedCards = new WeakMap();
function cardText(b) {
  const { name, description } = b;
  const reading = b.rawRow?.[11];
  let previous = normalizedCards.get(b);
  if (
    !previous ||
    previous.name !== name ||
    previous.description !== description ||
    previous.reading !== reading
  ) {
    previous = {
      name,
      description,
      reading,
      title: fold(name),
      info: fold(description),
      phonetic: fold(reading),
    };
    normalizedCards.set(b, previous);
  }
  return previous;
}

export function searchCircles(
  booths,
  items = [],
  filter = {},
  preferences = {},
  aliases = [],
) {
  return searchCirclePage(booths, items, filter, preferences, aliases).rows;
}

const spaceOrder = new Intl.Collator("ja", { numeric: true });
const nameOrder = new Intl.Collator("ja");

// The local list reads preference badges but never displays numeric scores.
// Reuse the booth objects in ordinary searches, sorting only the result array.
export function localDirectoryRows(booths, items, filter, preferences, aliases) {
  const { rows } = searchCirclePage(booths, items, filter, preferences, aliases, {
    reuseRows: true,
  });
  if (filter.order === "space")
    rows.sort(
      (a, b) =>
        a.day - b.day ||
        halls.indexOf(a.hall) - halls.indexOf(b.hall) ||
        spaceOrder.compare(a.space, b.space),
    );
  if (filter.order === "name")
    rows.sort((a, b) => nameOrder.compare(a.name, b.name));
  return rows;
}

// The caller may need counts across every match but evidence for only one
// page. Keep stable tie order within score buckets, with aliases ranked last.
export function searchCirclePage(
  booths,
  items,
  filter,
  preferences = {},
  aliases = [],
  {
    offset = 0,
    accept,
    matchedOnly = false,
    genreOf = storedGenre,
    reuseRows = false,
  } = {},
) {
  // Imported records may carry stale badges from an earlier search.
  function result(b, score, reasons) {
    if (reuseRows && !filter.preferred && !filter.explain && !b.reasons) return b;
    const scored = (fields) => ({ ...fields, score, reasons: reasons || [] });
    return reuseRows ? mapBoothFields(b, scored) : scored(b);
  }
  const limit =
    Number.isInteger(filter.limit) && filter.limit >= 0
      ? filter.limit
      : Infinity;
  const end = offset + limit;
  const event = Object.hasOwn(events, filter.event) ? filter.event : undefined;
  const terms = [filter.query, ...aliases];
  const queries = terms.map((term) => queryTokens(term, event));
  const fullNames = new Map();
  queries.forEach((parts, i) => {
    if (parts.length > 1 && parts.every((part) => part.text))
      fullNames.set(parts, fold(terms[i]));
  });
  const preferred = Boolean(filter.preferred);
  const include = phrases(preferred && preferences.include);
  const exclude = [
    ...phrases(preferred && preferences.exclude),
    ...phrases(filter.exclude),
  ];
  const colors = new Set(preferences.colors || []);
  if (!preferred && !exclude.length && !queries[0].length) {
    const rows = [];
    let total = 0;
    for (const b of booths) {
      if (!matchesDirectory(b, filter, genreOf) || (accept && !accept(b)))
        continue;
      if (total >= offset && total < end) rows.push(result(b, 0));
      total++;
    }
    return { rows, total, matchedTotal: 0 };
  }
  // Memoize repeated authors, genres and halls within this request only.
  const normalized = new Map();
  function canonical(value) {
    if (value == null || value === "") return "";
    let text = normalized.get(value);
    if (text === undefined) {
      text = fold(value);
      normalized.set(value, text);
    }
    return text;
  }
  // Preferences are learned from the entire collection before applying
  // day, star and other structural constraints.
  const learned =
    preferred && preferences.learn && learnStars(booths, canonical, genreOf);
  const tokens = queries.flat();
  const needsText =
    include.length ||
    exclude.length ||
    tokens.some((part) => part.text != null && (!part.desk || part.text));
  const needsDesk = tokens.some((part) => part.desk || part.hall);
  const purchases = new Map();
  if (needsText)
    for (const item of items) {
      const list = purchases.get(item.boothId) || [];
      list.push(fold(item.name));
      purchases.set(item.boothId, list);
    }
  const primary = new Map(),
    additional = new Map();
  let total = 0,
    matchedTotal = 0;
  for (const b of booths) {
    if (!matchesDirectory(b, filter, genreOf) || (accept && !accept(b)))
      continue;
    const card = needsText ? cardText(b) : null;
    const name = card?.title || "";
    const author = needsText || learned ? canonical(b.author) : "";
    const genre = needsText || learned ? canonical(genreOf(b)) : "";
    const fields = needsText
      ? [
          name,
          author,
          genre,
          card.phonetic,
          card.info,
          fold(b.circleNote),
          fold(b.note),
          ...(purchases.get(b.id) || []),
        ]
      : [];
    const matches = (term) =>
      fields.some((field) => field && field.includes(term));
    const seat = needsDesk ? desk(b.space) : null;
    const hall = needsDesk ? location(b.hall || seat?.hall) : "";
    let textHall;
    const parts = queries.find((tokens) =>
      tokens.every((part) => {
        if (part.hall) return hall.startsWith(part.hall);
        const d = part.desk;
        if (!d)
          return (
            matches(part.text) ||
            (textHall ??= canonical(b.hall)).includes(part.text) ||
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
    // Score a complete multiword name like an exact match on each token.
    const fullName = fullNames.get(parts);
    const exact = fullName && (name === fullName || author === fullName);
    let score = 0;
    const reasons = preferred ? [] : null;
    for (const { text } of parts) {
      if (!text) continue;
      if (exact || name === text || author === text) score += 200;
      else if (name.includes(text) || author.includes(text)) score += 100;
    }
    // Ranking saturates at four matches and explanations use only two.
    const hits = include.length ? [] : include;
    for (const term of include) {
      if (matches(term[0])) hits.push(term);
      if (hits.length === 4) break;
    }
    if (preferred) {
      if (hits.length) {
        score += Math.min(hits.length, 4) * 16;
        reasons.push(...hits.slice(0, 2).map(([, label]) => label));
      }
      if (colors.has(b.color)) {
        score += 12;
        reasons.push("偏好色 " + b.color);
      }
      if (learned) {
        const self = b.marked ? 1 : 0;
        let affinity = 0;
        if (learned.authors.get(author) > self) {
          affinity += 6;
          reasons.push("星标作者");
        }
        if (learned.genres(genre, self)) {
          affinity += 5;
          reasons.push("常标题材 " + genreOf(b));
        }
        if (!colors.has(b.color) && learned.colors(b.color, self)) {
          affinity += 3;
          reasons.push("常标颜色 " + b.color);
        }
        score += b.marked ? Math.max(8, affinity) : affinity;
        if (b.marked) reasons.push("已星标");
      }
    }
    // A star contributes to the ordinary sort, but alone cannot establish
    // a preference match, especially when the request already filters stars.
    const matched = preferred && reasons.length > (learned && b.marked ? 1 : 0);
    if (matchedOnly && !matched) continue;
    total++;
    if (matched) matchedTotal++;
    const buckets = parts === queries[0] ? primary : additional;
    let group = buckets.get(score);
    if (!group) {
      group = [];
      buckets.set(score, group);
    }
    // No item past this point in a tie can appear on the requested page.
    if (group.length < end)
      group.push(
        filter.explain
          ? { b, reasons: reasons || [], parts, fields, hits }
          : result(b, score, reasons),
      );
  }
  const rows = [];
  let skip = offset;
  for (const buckets of [primary, additional]) {
    for (const score of [...buckets.keys()].sort((a, b) => b - a)) {
      for (const entry of buckets.get(score)) {
        if (skip) {
          skip--;
          continue;
        }
        if (rows.length >= limit) return { rows, total, matchedTotal };
        if (!filter.explain) {
          rows.push(entry);
          continue;
        }
        rows.push(explain(entry, score, terms[queries.indexOf(entry.parts)]));
      }
    }
  }
  return { rows, total, matchedTotal };
}

function explain(entry, score, query) {
  const { b, reasons, parts, fields, hits } = entry;
  const hit = { ...b, score, reasons };
  // A local note or a requested item is not evidence of a published
  // work. Report the matching fields without copying their contents.
  const sources = (term) => {
    const labels = [
      "name",
      "author",
      "genre",
      "reading",
      "description",
      "circleNote",
      "note",
    ];
    const names = new Set();
    fields.forEach((value, i) => {
      if (value && value.includes(term)) names.add(labels[i] || "item");
    });
    return [...names];
  };
  if (parts.length) {
    const matchedFields = parts.flatMap(({ text, hall }) => {
      const found = text && sources(text);
      if (found?.length) return found;
      return [hall || (text && fold(b.hall).includes(text)) ? "hall" : "space"];
    });
    hit.match = {
      query,
      fields: [...new Set(matchedFields)],
    };
  }
  if (hits.length)
    hit.preferenceMatches = hits.slice(0, 2).map(([term, label]) => ({
      term: label,
      fields: sources(term),
    }));
  return hit;
}
