import { mapPlans, hasTableFootprint } from "./layout.js";
import { toSite, hallBoxes, stops, links, desks } from "./venueData.js";

const span = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const length = (path) =>
  path.slice(1).reduce((d, p, i) => d + span(path[i], p), 0);
const cache = new Map();
const step = 0.5;

// Rasterise the published table footprints and walls only when routing in a
// hall. Transit outside the halls is instead limited to named connections.
function gridFor(group, day) {
  const key = group + day + ":" + (mapPlans[group].revision || 0);
  if (cache.has(key)) return cache.get(key);
  const box = hallBoxes[group],
    plan = mapPlans[group];
  const w = Math.floor(box.w / step) + 1,
    h = Math.floor(box.h / step) + 1;
  const grid = new Uint8Array(w * h);
  const point = (i) => ({
    x: box.x + (i % w) * step,
    y: box.y + Math.floor(i / w) * step,
    floor: box.floor,
  });
  const index = (p) =>
    Math.round((p.y - box.y) / step) * w + Math.round((p.x - box.x) / step);
  function block({ x, y }, width, height) {
    const dx = (x - box.x) / step,
      dy = (y - box.y) / step;
    for (
      let j = Math.max(0, Math.ceil(dy - height));
      j <= Math.min(h - 1, Math.floor(dy + height));
      j++
    ) {
      const left = Math.max(0, Math.ceil(dx - width)),
        right = Math.min(w - 1, Math.floor(dx + width));
      if (left <= right) grid.fill(1, j * w + left, j * w + right + 1);
    }
  }
  // Keep the public area inside the published trapezoid (East 7) or
  // irregular 4F outline. Do not shortcut a courtyard via the bounding box.
  const [l, t, r, b] = plan.bounds;
  const boundary =
    plan.outline ||
    (group === "e7"
      ? [
          [76, 107],
          [799, 107],
          [799, 261],
          [420, 836],
          [76, 836],
        ]
      : [
          [l + 5, t + 5],
          [l + r - 5, t + 5],
          [l + r - 5, t + b - 5],
          [l + 5, t + b - 5],
        ]);
  const polygon = boundary.map(([x, y]) => toSite(group, x, y));
  for (let j = 0; j < h; j++) {
    const y = box.y + step * j,
      intersections = [];
    polygon.forEach((p, i) => {
      const q = polygon[(i + 1) % polygon.length];
      if (p.y > y !== q.y > y)
        intersections.push(p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y));
    });
    intersections.sort((a, b) => a - b);
    let next = 0;
    for (let i = 0; i < w; i++) {
      while (intersections[next] <= box.x + i * step) next++;
      if (next % 2 === 0) grid[j * w + i] = 1;
    }
  }
  for (const cell of day === null ? [] : plan.tables) {
    if (!hasTableFootprint(cell, day)) continue;
    const p = desks.get(cell.code);
    block(p, p.w + 0.19, p.h + 0.19);
  }
  for (const [x, y, width, height] of plan.walls || plan.obstacles) {
    block(
      toSite(group, x + width / 2, y + height / 2),
      width * box.ratio + 0.25,
      height * box.ratio + 0.25,
    );
  }
  for (const [x, y, u, v] of plan.lines || []) {
    const n = Math.ceil(Math.hypot(x - u, y - v));
    for (let i = 0; i <= n; i++)
      block(
        toSite(group, x + ((u - x) * i) / n, y + ((v - y) * i) / n),
        0.8,
        0.8,
      );
  }
  // The center of a booth is not walkable. Pick the closest aisle outside
  // the table row. Ignore tiny isolated pockets between adjoining tables.
  const visit = new Int32Array(w * h),
    queue = new Int32Array(w * h);
  let biggest = 0,
    max = 0;
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] || visit[i]) continue;
    const tag = i + 1;
    let end = 1;
    queue[0] = i;
    visit[i] = tag;
    for (let k = 0; k < end; k++) {
      const n = queue[k];
      for (const p of [n + 1, n - 1, n - w, n + w]) {
        if (grid[p] === 0 && !visit[p]) {
          visit[p] = tag;
          queue[end++] = p;
        }
      }
    }
    if (end > max) {
      biggest = tag;
      max = end;
    }
  }
  for (let i = 0; i < grid.length; i++) if (visit[i] !== biggest) grid[i] = 1;
  const result = { grid, w, h, index, point };
  cache.set(key, result);
  if (cache.size > 8) cache.delete(cache.keys().next().value);
  return result;
}

// An itinerary has fixed barriers and day. Keep its searches local so changing
// either setting never reuses a stale path or modifies the shared hall grid.
function createAisleSearch() {
  const halls = new Map();
  const routes = new Map();
  return (a, b, day, barriers) => {
    if (!halls.has(a.group))
      halls.set(a.group, hallSearch(a.group, day, barriers));
    const search = halls.get(a.group);
    // Reuse gate connections on adjacent legs and paths already evaluated
    // by the stop ordering pass. Keep directions distinct for tied paths.
    if (!routes.has(a)) routes.set(a, new Map());
    const paths = routes.get(a);
    if (!paths.has(b)) paths.set(b, search(a, b));
    return paths.get(b);
  };
}

function hallSearch(group, day, barriers) {
  const { grid, w, h, point, index } = gridFor(group, day);
  const obstacles = barriers.filter((p) => p.group === group);
  const cells = obstacles.length ? grid.slice() : grid;
  for (const p of obstacles) {
    // Allow half a step beyond the 3 m closure so a grid edge cannot cut through it.
    const radius = 3 + step / 2,
      limit = Math.ceil(radius / step),
      c = index(p);
    for (let y = -limit; y <= limit; y++)
      for (let x = -limit; x <= limit; x++) {
        const i = c + y * w + x;
        if (cells[i] === 0 && span(p, point(i)) <= radius) cells[i] = 1;
      }
  }
  function nearest(p) {
    const c = index(p);
    if (cells[c] === 0 && span(point(c), p) < step) return c;
    let distance = Infinity,
      selected = -1;
    const limit = Math.round((Math.max(p.w || 0, p.h || 0) / 2 + 6) / step);
    for (let j = -limit; j <= limit; j++) {
      for (let i = -limit; i <= limit; i++) {
        const candidate = c + i + j * w;
        if (cells[candidate] !== 0) continue;
        const d = span(p, point(candidate));
        if (d <= limit * step && d < distance) {
          distance = d;
          selected = candidate;
        }
      }
    }
    return selected;
  }
  const previous = new Int32Array(w * h),
    queue = new Int32Array(w * h);
  const positions = new Map();
  function position(p) {
    if (!positions.has(p)) positions.set(p, nearest(p));
    return positions.get(p);
  }
  let start = -1,
    head,
    count;
  return (a, b) => {
    const source = position(a),
      end = position(b);
    if (source < 0 || end < 0) return null;
    if (source !== start) {
      start = source;
      previous.fill(-1);
      previous[start] = start;
      queue[0] = start;
      head = 0;
      count = 1;
    }
    // Resume the same BFS for each successive gate or destination.
    while (previous[end] === -1 && head < count) {
      const here = queue[head++];
      // Keep the original tie order without allocating a neighbour array
      // for each of the hall's thousands of cells.
      if (cells[here + 1] === 0 && previous[here + 1] === -1) {
        previous[here + 1] = here;
        queue[count++] = here + 1;
      }
      if (cells[here - 1] === 0 && previous[here - 1] === -1) {
        previous[here - 1] = here;
        queue[count++] = here - 1;
      }
      if (cells[here + w] === 0 && previous[here + w] === -1) {
        previous[here + w] = here;
        queue[count++] = here + w;
      }
      if (cells[here - w] === 0 && previous[here - w] === -1) {
        previous[here - w] = here;
        queue[count++] = here - w;
      }
    }
    if (previous[end] === -1) return null;
    const turns = [end];
    let direction = 0;
    for (let p = end; p !== start; p = previous[p]) {
      const d = previous[p] - p;
      if (direction && d !== direction) turns.push(p);
      direction = d;
    }
    if (start !== end) turns.push(start);
    const path = turns.reverse().map(point);
    return { a, b, path, metres: length(path), kind: "aisle" };
  };
}
const transit = new Set(links.flatMap(({ a, b }) => [a.id, b.id]));
function blocked(a, b, barriers) {
  return barriers.some((p) => {
    if (p.floor !== a.floor && p.floor !== b.floor) return false;
    if (a.floor !== b.floor) return span(p, a.floor === p.floor ? a : b) <= 3;
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const t = Math.max(
      0,
      Math.min(
        1,
        ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1),
      ),
    );
    return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y) <= 3;
  });
}
const same = (a, b) => a.id === b.id || (a.code && a.code === b.code);
// Keep the selected point's identity for navigation, but list every booth
// sharing this stop in input order. Never annotate the shared desk objects.
function mergeStop(first, next, prioritize = false) {
  const selected =
    prioritize &&
    next.priority &&
    (!first.priority || next.priority < first.priority)
      ? next
      : first;
  if (!first.code) return selected;
  const names = new Set(first.names ?? [first.name]);
  for (const name of next.names ?? [next.name]) names.add(name);
  return names.size > 1 ? { ...selected, names: [...names] } : selected;
}

function journey(
  start,
  end,
  {
    day = 1,
    mode = "short",
    accessible = false,
    closed = [],
    avoid = [],
    barriers = [],
    detail = true,
    aisleSearch: aisle = createAisleSearch(),
  },
) {
  if (same(start, end)) return [];
  if (avoid.includes(start.group) || avoid.includes(end.group)) return null;
  const edges = new Map();
  function add(edge) {
    if (!edge) return;
    const { a, b, kind } = edge;
    if (
      (accessible || mode === "accessible") &&
      (kind === "escalator" || kind === "stairs")
    )
      return;
    if (
      edge.id &&
      (edge.path
        ? edge.path.some((p, i) => i && blocked(edge.path[i - 1], p, barriers))
        : blocked(a, b, barriers))
    )
      return;
    if (closed.includes(edge.id) || [a, b].some((p) => avoid.includes(p.group)))
      return;
    const metres = edge.metres ?? span(a, b) + Math.abs(a.floor - b.floor) * 7;
    for (const reverse of [false, true]) {
      const [from, to] = reverse ? [b, a] : [a, b];
      if (!edges.has(from.id)) edges.set(from.id, []);
      const path = edge.path
        ? reverse
          ? [...edge.path].reverse()
          : edge.path
        : [from, to];
      edges.get(from.id).push({ ...edge, a: from, b: to, path, metres });
    }
  }
  if (
    detail &&
    start.group &&
    start.group === end.group &&
    !transit.has(start.id) &&
    !transit.has(end.id)
  ) {
    const path = aisle(start, end, day, barriers);
    if (path) return [path];
  }
  for (const edge of links) add(edge);
  for (const p of [start, end]) {
    if (edges.has(p.id)) continue;
    // Before publication only permanent facilities are routable. Use the
    // building outline and walls without importing another event's desks.
    if (
      (!detail && stops[p.id]?.kind !== "wc") ||
      !p.group ||
      transit.has(p.id)
    )
      return null;
    for (const gate of Object.values(stops)) {
      if (
        gate.kind === "gate" &&
        gate.group === p.group &&
        !blocked(gate, gate, barriers)
      )
        add(aisle(p, gate, detail ? day : null, barriers));
    }
  }
  const cost = new Map([[start.id, 0]]),
    prev = new Map(),
    open = new Set([start.id]);
  while (open.size) {
    let id,
      best = Infinity;
    for (const p of open)
      if (cost.get(p) < best) {
        id = p;
        best = cost.get(p);
      }
    if (id === end.id) {
      const result = [];
      while (id !== start.id) {
        const edge = prev.get(id);
        result.push(edge);
        id = edge.a.id;
      }
      return result.reverse();
    }
    open.delete(id);
    for (const edge of edges.get(id) || []) {
      const next = edge.b.id,
        d = best + edge.metres;
      if (d >= (cost.get(next) ?? Infinity)) continue;
      cost.set(next, d);
      prev.set(next, edge);
      open.add(next);
    }
  }
  return null;
}

// Edge weights must come from the same aisle and transit graph as the
// rendered route. All venue links are bidirectional. Populate by row to
// let the aisle search reuse one BFS frontier for every target.
function costMatrix(points, options) {
  const costs = points.map(() => new Float64Array(points.length));
  for (let i = 0; i < points.length - 1; i++) {
    for (let j = i + 1; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue;
      const edges = journey(points[i], points[j], options);
      costs[i][j] = costs[j][i] = edges
        ? edges.reduce((sum, edge) => sum + edge.metres, 0)
        : Infinity;
    }
  }
  return costs;
}

// Fixed endpoints, at most 10 intermediate stops. Each state stores the
// cheapest remaining distance and the first stop of that suffix.
function exactOrder(points, costs) {
  const last = points.length - 1, masks = 1 << (last - 1);
  const next = new Uint8Array(last * masks);
  const memo = new Float64Array(last * masks).fill(-1);
  function solve(from, mask) {
    if (!mask) return costs[from][last];
    const state = from * masks + mask;
    if (memo[state] >= 0) return memo[state];
    let best = Infinity;
    for (let i = 1; i < last; i++) {
      const bit = 1 << (i - 1);
      if (!(mask & bit)) continue;
      const value = costs[from][i] + solve(i, mask ^ bit);
      if (value < best) {
        best = value;
        next[state] = i;
      }
    }
    memo[state] = best;
    return best;
  }
  let mask = masks - 1, from = 0;
  if (!Number.isFinite(solve(from, mask))) return points;
  const result = [points[0]];
  while (mask) {
    from = next[from * masks + mask];
    mask ^= 1 << (from - 1);
    result.push(points[from]);
  }
  return [...result, points[last]];
}

// Bounded 2-opt on a symmetric distance matrix. Neither endpoint moves.
function improveOrder(points, costs) {
  const indices = points.map((_, i) => i);
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (let i = 1; i < indices.length - 2; i++) {
      for (let j = i + 1; j < indices.length - 1; j++) {
        const a = indices[i - 1], b = indices[i];
        const c = indices[j], d = indices[j + 1];
        if (costs[a][c] + costs[b][d] + 1e-8 < costs[a][b] + costs[c][d]) {
          indices.splice(i, j - i + 1, ...indices.slice(i, j + 1).reverse());
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return indices.map((index) => points[index]);
}

export function itinerary({
  start,
  end,
  via = [],
  mode = "short",
  ...settings
}) {
  if (!start || !end) return null;
  const pending = [];
  for (const point of via) {
    if (!point) continue;
    if (same(point, start)) {
      start = mergeStop(start, point);
      continue;
    }
    if (same(point, end)) {
      end = mergeStop(end, point);
      continue;
    }
    const index = pending.findIndex((other) => same(point, other));
    if (index < 0) pending.push(point);
    else pending[index] = mergeStop(pending[index], point, mode === "priority");
  }
  const options = { mode, ...settings, aisleSearch: createAisleSearch() };
  const optimize = mode === "short" || mode === "accessible";
  if (mode === "manual" || pending.length < 2)
    return walkOrder([start, ...pending, end], options);
  if (optimize && pending.length <= 10) {
    const points = [start, ...pending, end];
    return walkOrder(exactOrder(points, costMatrix(points, options)), options);
  }

  const order = [start];
  while (pending.length) {
    const from = order.at(-1);
    const score = (p) =>
      span(p, from) +
      Math.abs(from.floor - p.floor) * 50 +
      (mode === "priority" && p.priority ? (p.priority - 19) * 100000 : 0) +
      (mode === "halls" && p.group !== from.group
        ? p.group === end.group ? 200000 : 100000
        : 0);
    const next = pending.reduce(
      (idx, p, i) => (score(p) < score(pending[idx]) ? i : idx),
      0,
    );
    order.push(...pending.splice(next, 1));
  }
  order.push(end);
  if (!optimize) return walkOrder(order, options);
  if (order.length <= 26)
    return walkOrder(improveOrder(order, costMatrix(order, options)), options);

  // Avoid a quadratic number of aisle searches on long shopping lists.
  // Optimise five stops at a time, keeping the neighbouring stops fixed.
  for (let i = 0; i < order.length - 3; i += 5) {
    const slice = order.slice(i, i + 7);
    order.splice(i, slice.length, ...exactOrder(slice, costMatrix(slice, options)));
  }
  return walkOrder(order, options);
}

function walkOrder(order, options) {
  const legs = [];
  for (let i = 1; i < order.length; i++) {
    const a = order[i - 1],
      b = order[i],
      edges = journey(a, b, options);
    if (!edges) return { failed: [a, b], legs: [], order: [], metres: 0 };
    legs.push({ a, b, edges, metres: edges.reduce((n, e) => n + e.metres, 0) });
  }
  return { legs, order, metres: legs.reduce((n, l) => n + l.metres, 0) };
}
