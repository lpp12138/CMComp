import {
  ground,
  preset,
  boothPoint,
  stops,
  eventNodes,
  desks,
} from "./venueData.js";
import { locate, resolveSpace } from "./layout.js";
import { itinerary } from "./venueWalk.js";
export function atlasKey(event, day, team, scope) {
  return (
    "cmcomp.atlas.v3." +
    event +
    "." +
    day +
    (team ? ".team." + (scope || "") : ".personal")
  );
}
export const initialLayers = { preset: "browse", layers: preset("browse") };
export const emptyRoute = {
  start: "main",
  end: "",
  via: [],
  mode: "short",
  closed: [],
  avoid: [],
  barriers: [],
};
export const world = {
  x: ground[0],
  y: ground[1],
  w: ground[2],
  h: ground[3],
  floor: 1,
};
export const floorBounds = {
  1: world,
  2: { x: 142, y: 0, w: 699, h: 510 },
  3: { x: 710, y: 0, w: 142, h: 190 },
  4: { x: 592, y: 0, w: 250, h: 356 },
};
export function read(key, backup) {
  try {
    return JSON.parse(localStorage[key]) || backup;
  } catch {
    return backup;
  }
}
export function mapBooths(booths, detail, todo) {
  const marked = new Map(),
    destinations = [],
    pending = [];
  if (detail)
    for (const b of booths) {
      const p = boothPoint(b);
      if (!p) continue;
      destinations.push(p);
      if (b.hasItems && b.progress !== "bought") pending.push(p);
      if (todo && (!b.hasItems || b.progress === "bought")) continue;
      if (!marked.has(p.code)) marked.set(p.code, []);
      marked.get(p.code).push(b);
    }
  for (const values of marked.values())
    if (values.length > 1)
      values.sort(
        (a, b) =>
          Number(locate(a)?.side === "b") - Number(locate(b)?.side === "b"),
      );
  return { marked, destinations, pending };
}
export function routePoints(destinations, settings, detail, day, target) {
  const list = [
    ...destinations,
    ...Object.values(stops),
    ...(detail ? eventNodes.filter((p) => p.group) : []),
  ];
  if (detail) {
    for (const id of [
      settings.start,
      settings.end,
      ...settings.via,
      target?.id,
    ]) {
      if (!id?.startsWith("t:") || list.some((v) => v.id === id)) continue;
      const c = resolveSpace(id.slice(2), day);
      if (c) list.push(desks.get(c.code));
    }
  }
  return list;
}
export function walkingRoute(points, settings, detail, day) {
  const find = (id) => points.find((p) => p.id === id);
  return itinerary({
    ...settings,
    start: find(settings.start),
    end: find(settings.end),
    via: settings.via.map(find),
    detail,
    day,
  });
}
