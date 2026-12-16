import { events } from "./events.js";
import { socialLinks } from "./social.js";

const fold = (value) =>
  (value || "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

function account(input) {
  const u = URL.parse(input || "");
  if (!u) return;
  const host = u.hostname.replace(/^www\./, "");
  const path = u.pathname.split("/").filter(Boolean);
  if (
    ["x.com", "twitter.com"].includes(host) &&
    /^[a-z0-9_]{1,15}$/i.test(path[0] || "") &&
    !/^(?:i|search|home|intent|share)$/i.test(path[0])
  )
    return "x/" + path[0].toLowerCase();
  if (host === "pixiv.net" && path[0] === "users" && /^\d+$/.test(path[1]))
    return "pixiv/" + path[1];
  if (host === "bsky.app" && path[0] === "profile" && path[1])
    return "bsky/" + path[1].toLowerCase();
}

function mentions(text, value) {
  const key = fold(value).replaceAll("東", "东");
  if (key.length < 2) return false;
  for (let i = text.indexOf(key); i >= 0; i = text.indexOf(key, i + 1)) {
    if (/^[a-z0-9]/.test(key) && /[a-z0-9]/.test(text[i - 1] || "")) continue;
    if (/[a-z0-9]$/.test(key) && /[a-z0-9]/.test(text[i + key.length] || ""))
      continue;
    return true;
  }
  return false;
}

// Never combine a day from one post with a table or identity from another.
// A mixed schedule can identify a creator but cannot confirm one location.
export function webSources(results, event) {
  return results.map(({ title, snippet, url }, i) => {
    const text = [title, snippet]
      .filter(Boolean)
      .join(" ")
      .normalize("NFKC")
      .replaceAll("東", "东");
    const editions = new Set(
      [
        ...text.matchAll(
          /(?<![a-z0-9东南西])(?:cm?|comic\s*market|コミックマーケット|コミケ)\s*(\d{2,3})(?![\dab])/gi,
        ),
      ].map((m) => "C" + m[1]),
    );
    const days = new Set(
      [
        ...text.matchAll(/(?:Day\s*([123])\b|([123])\s*日目|第([123])天)/gi),
      ].map((m) => Number(m[1] || m[2] || m[3])),
    );
    for (const m of text.matchAll(
      /(?:(20\d\d)[年/-])?(\d{1,2})[月/-](\d{1,2})(?!\d)/g,
    )) {
      const d = events[event]?.dates.findIndex(
        (date) =>
          date.endsWith(
            "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0"),
          ) &&
          (!m[1] || date.startsWith(m[1])),
      );
      if (d >= 0) {
        days.add(d + 1);
        if (m[1]) editions.add(event);
      }
    }
    const seats = new Set(
      [
        ...text.matchAll(
          /([东西南])\s*([1-8]?)\s*(?:ホール|[馆館])?\s*[「『"]?([A-Za-zぁ-ゖァ-ヶ])[」』"]?\s*[-‐]?\s*(\d{1,2})([aAbB]{0,2})(?!\d)/gu,
        ),
      ].map(
        ([, area, hall, block, n, side]) =>
          area + hall + block + n.padStart(2, "0") + side.toLowerCase(),
      ),
    );
    const href = URL.parse(url || "");
    return {
      source: i + 1,
      text: fold(text),
      profile: account(url),
      editions,
      days,
      seats,
      url: ["http:", "https:"].includes(href?.protocol) ? href.href : undefined,
    };
  });
}

export function compareCircle(booth, sources, event, origin) {
  if (!origin) return { status: "local" };
  const accounts = new Set(
    socialLinks(booth)
      .map((l) => account(l.href))
      .filter(Boolean),
  );
  const hall = (booth.hall || "").normalize("NFKC").replace("東", "东");
  const seat = (booth.space || "")
    .normalize("NFKC")
    .replace(/[「」\s-]/g, "")
    .match(/^([A-Za-zぁ-ゖァ-ヶ])(\d{1,2})([aAbB]{0,2})$/u);
  if (seat) seat[3] = seat[3].toLowerCase();
  let best = { status: "unmatched", origin };
  for (const { source, text, profile, editions, days, seats, url } of sources) {
    const sameAccount = accounts.has(profile);
    const name = mentions(text, booth.name);
    const author = mentions(text, booth.author);
    if (!name && !author && !sameAccount) continue;
    const match = { source, origin, url };
    const mixed = editions.size > 1 || days.size > 1 || seats.size > 1;
    const otherEvent = editions.size === 1 && !editions.has(event);
    if (
      otherEvent &&
      Number([...editions][0].slice(1)) < Number(event.slice(1))
    ) {
      if (["partial", "unmatched"].includes(best.status))
        best = { ...match, status: "past", edition: [...editions][0] };
      continue;
    }
    const otherDay =
      days.size === 1 && booth.day && !days.has(Number(booth.day));
    const table = [...seats][0];
    let otherSeat = false,
      sameSeat = false;
    if (!mixed && table && seat && hall) {
      const area = table.match(/^[东西南]\d?/)[0];
      const code = seat[1] + seat[2].padStart(2, "0");
      const place = table.slice(area.length);
      const side = place.slice(code.length);
      otherSeat =
        !(hall.startsWith(area) || area.startsWith(hall)) ||
        !place.startsWith(code) ||
        !!(
          seat[3] &&
          side &&
          !seat[3].includes(side) &&
          !side.includes(seat[3])
        );
      sameSeat = !otherSeat && seat[3] === side;
    }
    if (
      otherEvent ||
      (editions.has(event) && !mixed && (otherDay || otherSeat))
    ) {
      if (best.status !== "conflict")
        best = {
          ...match,
          status: "conflict",
          field: otherEvent ? "event" : otherDay ? "day" : "space",
        };
      continue;
    }
    if (
      !mixed &&
      sameSeat &&
      editions.has(event) &&
      days.has(Number(booth.day)) &&
      (name || sameAccount)
    )
      return { ...match, status: "space" };
    if (best.status === "conflict") continue;
    if (
      sameAccount ||
      (name && author && fold(booth.name) !== fold(booth.author))
    )
      best = { ...match, status: "identity" };
    else if (best.status === "unmatched")
      best = { ...match, status: "partial" };
  }
  return best;
}

// A web recommendation may name the author rather than the exhibiting circle.
// Use the answer only to select a real booth. Never pass it to compareCircle
// as independent evidence or turn a name from the web into a saved booth.
function samePlace(a, b) {
  const split = (value) =>
    value
      .normalize("NFKC")
      .replaceAll("東", "东")
      .replace(/ホール|[馆館\s「」-]/gu, "")
      .match(/^([东西南])(\d?)([A-Za-zぁ-ゖァ-ヶ])(\d{1,2})([abAB]*)$/u);
  const x = split(a),
    y = split(b);
  return (
    x &&
    y &&
    x[1] === y[1] &&
    (!x[2] || !y[2] || x[2] === y[2]) &&
    x[3] === y[3] &&
    +x[4] === +y[4] &&
    x[5].toLowerCase() === y[5].toLowerCase()
  );
}
export function recommendedBooths(answer, sources, booths, event) {
  const items = [];
  const seen = new Set();
  for (const line of answer.split("\n")) {
    const bullet = line.match(/^\s*(?:[-*•]|\d+[.)、．])\s*(.+)/u)?.[1];
    if (
      !bullet ||
      /不推|不符合|排除|対象外|おすすめでき|not recommended|not a match/i.test(
        bullet,
      )
    )
      continue;
    // A consignment may list its organizer first and its host second.
    const host = /寄售|委[託托]|consign(?:ment|ed)|sold at/i.test(bullet)
      ? [...bullet.matchAll(/\*\*([^*]+)\*\*/g)]
          .slice(1)
          .find(([, name]) => sources.some((s) => mentions(s.text, name)))?.[1]
      : undefined;
    const label = (
      host ??
      bullet.match(/^\*\*([^*]+)\*\*/)?.[1] ??
      bullet.split(/\s+[—–-]\s+|[（(：:]/, 1)[0]
    ).trim();
    const key = fold(label);
    if (!key || key.length > 80 || seen.has(key)) continue;
    const source = sources.find((s) => mentions(s.text, label));
    const [place] = webSources([{ title: bullet }], event);
    if (place.editions.size && !place.editions.has(event)) continue;
    if (place.days.size > 1 || place.seats.size > 1) continue;
    const seat =
      place.days.size === 1 && place.seats.size === 1
        ? [...place.seats][0]
        : null;
    // A model-supplied seat alone cannot establish an alias.
    const seatSource =
      seat &&
      sources.find(
        (s) =>
          mentions(s.text, label) &&
          s.seats.size === 1 &&
          samePlace([...s.seats][0], seat) &&
          s.days.size === 1 &&
          s.days.has([...place.days][0]) &&
          s.editions.size === 1 &&
          s.editions.has(event),
      );
    const exact = booths.filter((row) => {
      if (place.days.size && !place.days.has(+row.day)) return false;
      const named = fold(row.name) === key || fold(row.author) === key;
      if (!seat) return named;
      const code = (row.hall + row.space).normalize("NFKC").replace("東", "东");
      return samePlace(seat, code) && (named || seatSource);
    });
    const row = exact.length === 1 ? exact[0] : undefined;
    if (!row && !source) continue;
    seen.add(key);
    items.push({
      name: label,
      url: seatSource?.url ?? source?.url,
      row,
      seatSource,
    });
    if (items.length === 6) break;
  }
  return items;
}
