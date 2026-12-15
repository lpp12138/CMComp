export const events = {
  C109: {
    id: "C109",
    dates: ["2026-12-29", "2026-12-30", "2026-12-31"],
    halls: [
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
    ],
    plan: "C109",
    companies: true,
    catalog: "https://webcatalog.circle.ms/",
  },
  C110: {
    id: "C110",
    dates: ["2027-08-14", "2027-08-15"],
    halls: [],
    plan: null,
    companies: false,
    catalog: null,
  },
};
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
