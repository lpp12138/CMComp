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
        ...text.matchAll(/(?:C|コミックマーケット|コミケ)\s*(\d{2,3})(?!\d)/gi),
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
          /([东西南])\s*([1-8]?)\s*(?:ホール)?\s*[「『"]?([A-Za-zぁ-ゖァ-ヶ])[」』"]?\s*[-‐]?\s*(\d{1,2})([aAbB]{0,2})(?!\d)/gu,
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
    .match(/^([A-Za-zぁ-ゖァ-ヶ])(\d{1,2})([ab]{0,2})$/u);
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
    if (otherEvent || (!mixed && (otherDay || otherSeat))) {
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
