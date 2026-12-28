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
import { isPending } from "./walkFilters.js";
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
  autoStops: [],
  mode: "short",
  accessible: false,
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
export function readWalkSettings(key) {
  const saved = read(key + ".walk", emptyRoute);
  return saved.mode === "accessible"
    ? { ...emptyRoute, ...saved, mode: "short", accessible: true }
    : { ...emptyRoute, ...saved };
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
      if (isPending(b)) pending.push(p);
      else if (todo) continue;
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
// Older routes have no source metadata. Keep their stops as manual choices.
export function replanPending({ start, end, via, autoStops = [] }, pending) {
  const automatic = new Set(autoStops);
  const manual = new Set(
    via.filter((id) => !automatic.has(id) && id !== start),
  );
  const fixedEnd = automatic.has(end) ? "" : end;
  manual.delete(fixedEnd);
  const remaining = new Set();
  for (const { id } of pending) {
    if (id !== start && id !== fixedEnd && !manual.has(id)) remaining.add(id);
  }
  const added = [...remaining];
  const nextEnd = fixedEnd || added.at(-1) || "";
  remaining.delete(nextEnd);
  return { via: [...manual, ...remaining], end: nextEnd, autoStops: added };
}

export function manualStop({ start, end, via, autoStops = [] }, role, id) {
  const next = new Set(via);
  if (role === "via" && id !== start && id !== end) next.add(id);
  else next.delete(id);
  return {
    ...(role === "via" ? {} : { [role]: id }),
    via: [...next],
    autoStops: autoStops.filter((v) => (v === end ? role !== "end" : v !== id)),
  };
}

export function indexRoutePoints(points) {
  const index = new Map();
  for (const point of points) {
    const { id } = point;
    if (!index.has(id)) index.set(id, point);
  }
  return index;
}

export function indexedRoutePoints(
  destinations,
  settings,
  detail,
  day,
  target,
  catalog,
) {
  const list = [
    ...destinations,
    ...Object.values(stops),
    ...(detail ? eventNodes.filter((p) => p.group) : []),
  ];
  const pointsById = indexRoutePoints(list);
  if (detail) {
    const routeIds = [
      settings.start,
      settings.end,
      ...settings.via,
      target?.id,
    ];
    // A filter narrows new choices, but must not break a route in progress
    // when its start, end or next stop drops out of the checklist.
    const hidden = new Set(
      routeIds.filter((id) => id?.startsWith("b:") && !pointsById.has(id)),
    );
    if (hidden.size && catalog) {
      for (const b of catalog) {
        if (b.day !== day) continue;
        const id = "b:" + b.id;
        if (hidden.has(id)) {
          const point = boothPoint(b);
          if (point) pointsById.set(id, point);
          hidden.delete(id);
        }
        // A personal stop keeps its saved identity when the team later
        // adds this booth, including when a worker reindexes the points.
        for (const alias of b.routeAliases || []) {
          if (!hidden.delete(alias)) continue;
          const point = boothPoint(b);
          if (point) pointsById.set(alias, { ...point, id: alias });
        }
        if (!hidden.size) break;
      }
    }
    for (const id of routeIds) {
      if (!id?.startsWith("t:") || pointsById.has(id)) continue;
      const c = resolveSpace(id.slice(2), day);
      const desk = c && desks.get(c.code);
      if (desk && !pointsById.has(desk.id)) {
        list.push(desk);
        pointsById.set(desk.id, desk);
      }
    }
  }
  return { points: list, pointsById };
}

export function routePoints(...args) {
  return indexedRoutePoints(...args).points;
}

export function routeCacheKey(pointsById, settings) {
  return JSON.stringify(
    [settings.start, settings.end, ...settings.via].map((id) => {
      const p = pointsById.get(id);
      return p ? [p.id, p.x, p.y, p.name, p.priority] : null;
    }),
  );
}

export function walkingRoute(points, settings, detail, day) {
  const index = Array.isArray(points) ? indexRoutePoints(points) : points;
  const find = (id) => index.get(id);
  return itinerary({
    ...settings,
    start: find(settings.start),
    end: find(settings.end),
    via: settings.via.map(find),
    detail,
    day,
  });
}
