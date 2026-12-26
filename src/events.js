import { events } from "../agent/events.js";
export { events };
const selected =
  (globalThis.location?.search &&
    new URLSearchParams(location.search).get("event")) ||
  globalThis.localStorage?.["cmcomp.event"];
// Each mounted tab keeps the event it opened until a deliberate reload.
const current = Object.hasOwn(events, selected) ? selected : "C109";
export const activeEvent = () => current;
export const eventKey = (key, id = current) =>
  id === "C109" ? key : key + "." + id;
export function switchEvent(id) {
  if (!Object.hasOwn(events, id) || id === current) return;
  localStorage["cmcomp.event"] = id;
  location.assign(location.pathname + "?event=" + id);
}
export const dayNumbers = (id) =>
  events[id]?.dates.map((_, i) => i + 1) || [1, 2, 3];
const normalized = (name) =>
  name?.normalize("NFKC").toLowerCase().replace(/\s/g, "");
export function carryFavorites(state) {
  const matches = new Map();
  for (const b of state.booths) {
    const key = normalized(b.name);
    matches.set(key, matches.has(key) ? null : b);
  }
  state.following = (state.following || []).filter((old) => {
    const b = matches.get(normalized(old.name));
    if (
      !b ||
      (old.author &&
        b.author &&
        normalized(old.author) !== normalized(b.author))
    )
      return true;
    b.marked = true;
    if (!b.note) b.note = old.note || "";
    if (!b.color && old.color) b.color = old.color;
    return false;
  });
}
