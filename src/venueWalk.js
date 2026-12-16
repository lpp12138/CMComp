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
  const key = group + day;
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

function aisle(a, b, day, barriers) {
  const { grid, w, h, point, index } = gridFor(a.group, day);
  const cells = grid.slice();
  const obstacles = barriers.filter((p) => p.group === a.group);
  for (const p of obstacles) {
    const c = index(p);
    for (let x = -6; x <= 6; x++)
      for (let y = -6; y <= 6; y++)
        if (x * x + y * y <= 36 && span(p, point(c + y * w + x)) <= 3.25)
          cells[c + y * w + x] = 1;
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
  const start = nearest(a),
    end = nearest(b);
  if (start < 0 || end < 0) return null;
  const previous = new Int32Array(w * h),
    queue = new Int32Array(w * h);
  queue[0] = start;
  cells[start] = 1;
  let count = 1;
  for (let i = 0; i < count; i++) {
    const here = queue[i];
    if (here === end) {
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
    }
    for (const p of [here + 1, here - 1, here + w, here - w]) {
      if (cells[p] !== 0) continue;
      cells[p] = 1;
      previous[p] = here;
      queue[count++] = p;
    }
  }
  return null;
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
function journey(
  start,
  end,
  {
    day = 1,
    mode = "short",
    closed = [],
    avoid = [],
    barriers = [],
    detail = true,
  },
) {
  if (same(start, end)) return [];
  if (avoid.includes(start.group) || avoid.includes(end.group)) return null;
  const edges = new Map();
  function add(edge) {
    if (!edge) return;
    const { a, b, kind } = edge;
    if (mode === "accessible" && (kind === "escalator" || kind === "stairs"))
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

// Keep both endpoints fixed. Greedy ordering avoids a factorial multi-stop
// search on a phone. Each leg uses the shortest connected aisle/transit path.
export function itinerary({
  start,
  end,
  via = [],
  mode = "short",
  ...settings
}) {
  if (!start || !end) return null;
  const pending = via.filter(
    (v, i) =>
      v &&
      !same(v, start) &&
      !same(v, end) &&
      via.findIndex((t) => t && same(v, t)) === i,
  );
  const order = [start];
  while (pending.length) {
    const from = order.at(-1);
    const score = (p) =>
      span(p, from) +
      Math.abs(from.floor - p.floor) * 50 +
      (mode === "priority" && p.priority ? -100000 : 0) +
      (mode === "halls" && p.group !== from.group ? 100000 : 0);
    const next =
      mode === "manual"
        ? 0
        : pending.reduce(
            (idx, p, i) => (score(p) < score(pending[idx]) ? i : idx),
            0,
          );
    order.push(...pending.splice(next, 1));
  }
  order.push(end);
  const legs = [];
  for (let i = 1; i < order.length; i++) {
    const a = order[i - 1],
      b = order[i],
      edges = journey(a, b, { mode, ...settings });
    if (!edges) return { failed: [a, b], legs: [], order: [], metres: 0 };
    legs.push({ a, b, edges, metres: edges.reduce((n, e) => n + e.metres, 0) });
  }
  return { legs, order, metres: legs.reduce((n, l) => n + l.metres, 0) };
}
