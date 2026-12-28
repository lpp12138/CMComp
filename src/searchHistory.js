import { activeEvent, dayNumbers, eventKey } from "./events.js";
import { boothQuery } from "./discovery.js";

const key = (event) => eventKey("cmcomp.recentSearches", event);
const disabledKey = (event) => eventKey("cmcomp.recentSearches.off", event);
export const historyLimit = 10;

const listeners = new Set();
function changed(event, added = false) {
  if (event === activeEvent()) {
    for (const notify of listeners) notify(added);
  }
}

export function watchSearchHistory(notify) {
  const keys = [null, key(), disabledKey()];
  const sync = (e) => {
    if (keys.includes(e.key)) notify(false);
  };
  listeners.add(notify);
  window.addEventListener("storage", sync);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", sync);
  };
}

export function recordingSearches(event = activeEvent()) {
  try {
    return localStorage.getItem(disabledKey(event)) !== "1";
  } catch {
    return null;
  }
}

export function setSearchRecording(enabled, event = activeEvent()) {
  try {
    if (enabled) localStorage.removeItem(disabledKey(event));
    else localStorage.setItem(disabledKey(event), "1");
  } catch {
    return false;
  }
  changed(event);
  return true;
}

export function recentSearches(event = activeEvent()) {
  return recordingSearches(event) ? savedSearches(event) : [];
}

export function savedSearches(event = activeEvent()) {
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
          .slice(0, historyLimit)
      : [];
  } catch {
    return [];
  }
}

function write(event, list, added = false) {
  try {
    if (list.length) localStorage.setItem(key(event), JSON.stringify(list));
    else localStorage.removeItem(key(event));
  } catch {
    // Private browsing may disable storage. Searching still works.
    return null;
  }
  changed(event, added);
  return list;
}

export function saveSearch(value, day = 0, event = activeEvent()) {
  const query = value?.trim();
  if (!query || !recordingSearches(event)) return;
  const explicit = boothQuery(query, event)?.day;
  if (explicit) day = explicit;
  if (day !== 0 && !dayNumbers(event).includes(day)) return;
  const previous = savedSearches(event).filter(
    (item) =>
      item.day !== day ||
      item.query.normalize("NFKC") !== query.normalize("NFKC"),
  );
  return write(
    event,
    [{ query, day }, ...previous].slice(0, historyLimit),
    true,
  );
}

export function forgetSearch(item, event = activeEvent()) {
  return write(
    event,
    item
      ? savedSearches(event).filter(
          (entry) => entry.query !== item.query || entry.day !== item.day,
        )
      : [],
  );
}
