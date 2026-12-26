import { paperBox } from "./printPaper.js";
import { c109 } from "./layout.js";
import { hallBoxes, stops, eventNodes } from "./venueData.js";
import {
  atlasKey,
  read,
  initialLayers,
  emptyRoute,
  mapBooths,
  routePoints,
  walkingRoute,
  floorBounds,
} from "./mapScene.js";
import { islandView } from "./mapIslands.js";
import { purchaseSheets } from "./purchaseExport.js";
import { filterMarks, initialFilter } from "./printMarks.js";
import { tr } from "./i18n.js";

let serial = 0;
export const nextId = () => ++serial;

export function fixedArea(area) {
  return !!area && (area.startsWith("floor") || Object.hasOwn(hallBoxes, area));
}

// hallBoxes describe the desk plans. Include the south and west entrances
// that extend beyond those plans in the building outlines (venuePaths).
function hallRect({ group, x, y, w, h }) {
  const right = Math.max(x + w, group === "s34" ? 833 : 0);
  const bottom = Math.max(
    y + h,
    { w12: 355, w34: 346, s12: 193, s34: 193 }[group] || 0,
  );
  return { x: x - 2, y: y - 2, w: right - x + 4, h: bottom - y + 4 };
}

export function areasFor({
  event,
  day,
  team,
  scope,
  lastView,
  local,
  imageUrl,
}) {
  const useView =
    lastView?.key === atlasKey(event, day, team, scope) &&
    (lastView.floor || imageUrl);
  const areas = {
    view: {
      ...(useView ? lastView : { floor: 1, rect: floorBounds[1] }),
      title: tr("当前视野"),
    },
  };
  for (const [f, rect] of Object.entries(floorBounds))
    areas["floor" + f] = {
      floor: +f,
      rect,
      title: tr("当前整层") + " · " + f + "F",
    };
  if (c109(event))
    for (const p of Object.values(hallBoxes))
      areas[p.group] = {
        floor: p.floor,
        title: tr(p.name),
        rect: hallRect(p),
      };
  if (imageUrl)
    areas.local = {
      floor: 0,
      title: tr("本地底图"),
      rect: { x: 0, y: 0, w: 100, h: 100 / (local?.ratio || 1) },
    };
  return areas;
}

export function newPage(day, kind, origin) {
  if (kind !== "map")
    origin = {
      floor: 1,
      rect: {
        x: 0,
        y: 0,
        ...(kind === "list" ? { w: 1654, h: 2338 } : { w: 297, h: 210 }),
      },
    };
  const saved = read("cmcomp.layers.v2", initialLayers);
  return {
    id: nextId(),
    kind,
    day,
    name: "",
    notes: [],
    area: "view",
    floor: origin.floor,
    rect: origin.rect,
    base: origin.rect,
    layers: { ...saved.layers, markedNumbers: true },
    radius: saved.radius ?? "all",
    filter: saved.layers.todo
      ? { ...initialFilter, group: "pending" }
      : initialFilter,
    part: 0,
    pictures: false,
    edge: 2048,
  };
}
function fixedSource(page) {
  if (fixedArea(page.area))
    return { clip: page.base, hall: hallBoxes[page.area]?.group };
  // Reset restores the immutable base rectangle, including its mask.
  if (page.originalRect === page.base) return page.splitSource;
}

// A sheet can include blank margins added by orientPage. Preserve the
// original venue mask inside each tile until the user reframes it.
export function splitPage(page, rect) {
  const source = fixedSource(page);
  let splitSource;
  if (source) {
    const { clip, hall } = source;
    const x = Math.max(rect.x, clip.x);
    const y = Math.max(rect.y, clip.y);
    splitSource = {
      hall,
      clip: {
        x,
        y,
        w: Math.max(0, Math.min(rect.x + rect.w, clip.x + clip.w) - x),
        h: Math.max(0, Math.min(rect.y + rect.h, clip.y + clip.h) - y),
      },
    };
  }
  return {
    ...page,
    id: nextId(),
    rect,
    area: "custom",
    splitSource,
    positions: undefined,
    base: rect,
    orientation: "auto",
    originalRect: rect,
  };
}

export function pageSource(page, ctx) {
  const { day, kind, filter, layers, radius, floor, edge } = page;
  const { event, scope, team, pointName } = ctx;
  const { booths, rows, local, walk } = ctx.days[day];
  if (kind === "blank") return {};
  const filtered = filterMarks(booths, filter);
  const ids = new Set(filtered.map((b) => b.id));
  const items = rows.filter((r) => ids.has(r.boothId));
  if (kind === "list") {
    const parts = purchaseSheets(items, {
      event,
      day,
      tr,
      booths,
      pictures: page.pictures,
    });
    // Never repeat the last sheet when purchases are removed.
    const part = page.part;
    return { items, part, count: parts.length, list: parts[part] };
  }
  const detail = c109(event);
  const { marked, destinations } = mapBooths(filtered, detail, false);
  const settings =
    walk || read(atlasKey(event, day, team, scope) + ".walk", emptyRoute);
  const points = routePoints(destinations, settings, detail, day);
  const route = walkingRoute(points, settings, detail, day);
  const islands =
    detail && floor === 1 && radius !== "all"
      ? islandView(day, 1, marked, +radius)
      : null;
  return {
    items,
    options: {
      day,
      ...(fixedSource(page) ?? { clip: null }),
      detail,
      marked,
      route,
      blockades: settings.barriers,
      closed: settings.closed,
      rows: items,
      tr,
      pointName,
      layers,
      edge,
      floor,
      islands,
      paper: floor === 0 && local ? { ...local, booths: filtered } : null,
      enabled: [...Object.values(stops), ...(detail ? eventNodes : [])].filter(
        (p) => p.floor === floor && layers[p.kind],
      ),
    },
  };
}

export function resizePage(rect, aspect) {
  const w = Math.max(rect.w, rect.h * aspect),
    h = w / aspect;
  return { x: rect.x + (rect.w - w) / 2, y: rect.y + (rect.h - h) / 2, w, h };
}

export function orientPage(page, orientation, paper) {
  const originalRect = page.originalRect ?? page.rect;
  const box = paperBox(paper, orientation === "wide");
  return {
    ...page,
    orientation,
    originalRect,
    rect:
      orientation === "auto"
        ? originalRect
        : resizePage(originalRect, box.innerWidth / box.innerHeight),
  };
}

// Page records are immutable. Keep the moved page selected after a reorder.
export function editDeck(deck, action) {
  const { pages, active } = deck;
  const page = pages[active];
  const next = pages.slice();
  switch (action.type) {
    case "paper":
      return {
        ...deck,
        paper: action.paper,
        pages: pages.map((p) =>
          p.orientation && p.orientation !== "auto"
            ? orientPage(p, p.orientation, action.paper)
            : p,
        ),
      };
    case "select":
      return { ...deck, active: action.index };
    case "patch":
      next[active] = { ...page, ...action.diff };
      break;
    case "move":
      next.splice(action.to, 0, ...next.splice(action.from, 1));
      return { ...deck, pages: next, active: action.to };
    case "delete":
      if (pages.length === 1) return deck;
      next.splice(active, 1);
      return {
        ...deck,
        pages: next,
        active: Math.min(active, next.length - 1),
      };
    case "insert":
      next.splice(active + 1, 0, ...action.pages);
      return { ...deck, pages: next, active: active + 1 };
    case "replace":
      next.splice(active, 1, ...action.pages);
      break;
    default:
      return deck;
  }
  return { ...deck, pages: next, active };
}

export function history(state, action) {
  const { past, present, future } = state;
  if (action.type === "undo")
    return !past.length
      ? state
      : {
          past: past.slice(0, -1),
          present: past.at(-1),
          future: [present, ...future],
        };
  if (action.type === "redo")
    return !future.length
      ? state
      : {
          past: [...past, present],
          present: future[0],
          future: future.slice(1),
        };
  const next = editDeck(present, action);
  if (next === present) return state;
  if (action.type === "select") return { ...state, present: next, group: null };
  const merge =
    action.group &&
    action.group === state.group &&
    action.time - state.time < 500;
  return {
    past: merge ? past : [...past.slice(-49), present],
    present: next,
    future: [],
    group: action.group,
    time: action.time,
  };
}
