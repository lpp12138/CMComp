import { activeEvent, dayNumbers, eventKey } from "./events.js";
import { boothQuery } from "./discovery.js";

const key = (event) => eventKey("cmcomp.recentSearches", event);
const limit = 10;

export function recentSearches(event = activeEvent()) {
  try {
    const list = JSON.parse(localStorage.getItem(key(event)));
    const days = [0, ...dayNumbers(event)];
    return Array.isArray(list)
      ? list
          .filter(
            (entry) =>
              typeof entry?.query === "string" &&
              entry.query.trim() &&
              days.includes(entry.day),
          )
          .slice(0, limit)
      : [];
  } catch {
    return [];
  }
}

function write(event, list) {
  try {
    if (list.length) localStorage.setItem(key(event), JSON.stringify(list));
    else localStorage.removeItem(key(event));
  } catch {
    // Private browsing may disable storage. Searching still works.
  }
  return list;
}

export function saveSearch(value, day = 0, event = activeEvent()) {
  const query = value?.trim();
  if (!query) return;
  const explicit = boothQuery(query, event)?.day;
  if (explicit) day = explicit;
  if (day !== 0 && !dayNumbers(event).includes(day)) return;
  const previous = recentSearches(event).filter(
    (item) =>
      item.day !== day ||
      item.query.normalize("NFKC") !== query.normalize("NFKC"),
  );
  return write(event, [{ query, day }, ...previous].slice(0, limit));
}

export function forgetSearch(item, event = activeEvent()) {
  return write(
    event,
    item
      ? recentSearches(event).filter(
          (entry) => entry.query !== item.query || entry.day !== item.day,
        )
      : [],
  );
}
