// The live overlay works in CSS pixels. Only marked desks and controls are
// obstacles: blank aisles and unmarked tables can both carry shopping cards.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const side = (a, b, p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

function crosses([a, b], [c, d]) {
  // Multiple requests may originate from exactly the same point. They may
  // fan out, but they must not run on top of one another.
  if (a.x === c.x && a.y === c.y)
    return (
      side(a, b, d) === 0 &&
      (b.x - a.x) * (d.x - a.x) + (b.y - a.y) * (d.y - a.y) > 0
    );
  return (
    Math.max(a.x, b.x) >= Math.min(c.x, d.x) &&
    Math.max(c.x, d.x) >= Math.min(a.x, b.x) &&
    Math.max(a.y, b.y) >= Math.min(c.y, d.y) &&
    Math.max(c.y, d.y) >= Math.min(a.y, b.y) &&
    side(a, b, c) * side(a, b, d) <= 0 &&
    side(c, d, a) * side(c, d, b) <= 0
  );
}

// Separating axes are the two screen axes and the normal of the leader.
function cuts([a, b], { left, top, bw, bh }) {
  if (
    Math.max(a.x, b.x) < left ||
    Math.min(a.x, b.x) > left + bw ||
    Math.max(a.y, b.y) < top ||
    Math.min(a.y, b.y) > top + bh
  )
    return false;
  const center = { x: left + bw / 2, y: top + bh / 2 };
  return (
    2 * Math.abs(side(a, b, center)) <=
    bw * Math.abs(b.y - a.y) + bh * Math.abs(b.x - a.x)
  );
}

// Attach at the closest card edge and start at the outline of the booth.
function leader({ x, y, halfW = 0, halfH = 0, left, top, bw, bh }) {
  const dx = clamp(x, left, left + bw) - x,
    dy = clamp(y, top, top + bh) - y;
  const scale = (w, h) =>
    Math.min(
      dx ? w / Math.abs(dx) : Infinity,
      dy ? h / Math.abs(dy) : Infinity,
    );
  const at = (t) => ({ x: x + dx * t, y: y + dy * t });
  return [at(scale(halfW, halfH)), at(1)];
}

function clear(card, placed) {
  for (const other of placed)
    if (
      crosses(card.line, other.line) ||
      cuts(card.line, other) ||
      cuts(other.line, card)
    )
      return false;
  return true;
}

// A rolling histogram of vacant space lets a single sweep consider the
// viewport without testing each candidate against every marked booth.
function pack(cards, obstacles, width, height, spread) {
  const placed = [],
    overflow = [];
  const step = Math.max(4, Math.ceil(Math.max(width, height) / 120));
  const cols = Math.floor(width / step),
    rows = Math.floor(height / step);
  const busy = new Uint8Array(cols * rows);
  const heights = new Uint16Array(cols);
  const blocked = obstacles.slice();
  const barriers = obstacles.filter((r) => r.blockLeaders);
  for (const { x, y, halfW = 0, halfH = 0 } of cards)
    blocked.push({
      left: x - halfW,
      top: y - halfH,
      bw: halfW * 2,
      bh: halfH * 2,
    });
  function reserve({ left, top, bw, bh }) {
    const start = Math.max(0, Math.floor((left - 2) / step));
    const end = Math.min(cols, Math.ceil((left + bw + 2) / step));
    if (start >= end) return;
    const bottom = Math.min(rows, Math.ceil((top + bh + 2) / step));
    for (let j = Math.max(0, Math.floor((top - 2) / step)); j < bottom; j++)
      busy.fill(1, j * cols + start, j * cols + end);
  }
  blocked.forEach(reserve);
  function position(card) {
    const { x, y, bw, bh, preferred } = card;
    if (bw > width || bh > height) return;
    const tx = preferred?.left ?? x - bw / 2;
    const ty = preferred?.top ?? y - bh / 2;
    let best,
      cost = Infinity;
    function consider(left, top) {
      const edge =
        !spread || preferred
          ? 0
          : Math.min(left, top, width - left - bw, height - top - bh);
      // Leave a visible length of leader even for a card with one item.
      const short = preferred
        ? 0
        : Math.max(
            0,
            Math.min(
              bw / 2 + (card.halfW || 0) + 16 - Math.abs(left - tx),
              bh / 2 + (card.halfH || 0) + 16 - Math.abs(top - ty),
            ),
          );
      const d =
        (left - tx) ** 2 +
        (top - ty) ** 2 +
        short * short * 12 +
        edge * Math.max(width, height) * 1.5;
      if (d >= cost) return;
      const next = { ...card, left, top };
      next.line = leader(next);
      if (!clear(next, placed) || barriers.some((r) => cuts(next.line, r)))
        return;
      cost = d;
      best = next;
    }
    // A drag should follow the finger without snapping to the search grid.
    if (preferred) {
      const left = clamp(tx, 0, width - bw),
        top = clamp(ty, 0, height - bh);
      if (
        !blocked.some(
          (r) =>
            left < r.left + r.bw + 2 &&
            left + bw + 2 > r.left &&
            top < r.top + r.bh + 2 &&
            top + bh + 2 > r.top,
        )
      )
        consider(left, top);
      if (best) return best;
    }
    const w = Math.ceil(bw / step),
      h = Math.ceil(bh / step);
    const stride = Math.ceil(w / 4);
    const target = Math.round(tx / step);
    heights.fill(0);
    for (let j = 0; j < rows; j++) {
      let run = 0;
      const top = (j + 1 - h) * step;
      for (let i = 0; i < cols; i++) {
        heights[i] = busy[j * cols + i] ? 0 : heights[i] + 1;
        run = heights[i] >= h ? run + 1 : 0;
        // Try both ends of a gap, the requested x, and intermediate
        // positions. Wide gaps need only a few segment intersection tests.
        if (
          run >= w &&
          ((run - w) % stride === 0 ||
            i === cols - 1 ||
            heights[i + 1] < h - 1 ||
            busy[j * cols + i + 1] ||
            i + 1 - w === target)
        )
          consider((i + 1 - w) * step, top);
      }
    }
    return best;
  }
  for (const card of cards) {
    const next = position(card);
    if (!next) {
      overflow.push(card);
      continue;
    }
    placed.push(next);
    blocked.push(next);
    reserve(next);
  }
  return { placed, overflow };
}

export function layoutCards(cards, obstacles, width, height) {
  if (!cards.length || width <= 0 || height <= 0)
    return { placed: [], overflow: cards.slice() };
  const rank = (c) =>
    c.dragging ? -1 : (c.done ? 2 : 0) + (c.preferred ? 0 : 1);
  const sorted = cards.slice().sort((a, b) => rank(a) - rank(b));
  // Placing cards locally can box in the centre of a dense cluster. Try
  // fanning out toward the edges if there is overflow. For large crowds,
  // skip the first pass to keep a single sweep per card.
  const local =
    cards.length <= 40 && pack(sorted, obstacles, width, height, false);
  if (local && !local.overflow.length) return local;
  const axis = width < height ? "x" : "y";
  const center = cards.reduce((sum, c) => sum + c[axis], 0) / cards.length;
  const distance = (c) => Math.abs(c[axis] - center);
  sorted.sort((a, b) => rank(a) - rank(b) || distance(b) - distance(a));
  const outer = pack(sorted, obstacles, width, height, true);
  if (!local) return outer;
  const pending = (result) => result.overflow.filter((c) => !c.done).length;
  const delta =
    pending(local) - pending(outer) ||
    local.overflow.length - outer.overflow.length;
  return delta > 0 ? outer : local;
}

// Most phone layouts have free space just above the zoom buttons. In
// landscape those buttons stack on the right. Pick the strip with least
// obstruction, preferring controls over desks and lower gaps over higher.
export function overflowStrip(obstacles, width, height) {
  const bh = 82;
  const lowest = Math.max(0, height - bh - 4);
  let top = lowest;
  let best = Infinity;
  for (let y = lowest; ; y = Math.max(0, y - 6)) {
    let cost = 0;
    for (const r of obstacles) {
      const overlap = Math.min(y + bh, r.top + r.bh) - Math.max(y, r.top);
      if (overlap <= 0) continue;
      const visible = Math.min(width, r.left + r.bw) - Math.max(0, r.left);
      if (visible <= 0) continue;
      cost += overlap * visible + (r.control ? height * width : 0);
      if (cost >= best) break;
    }
    if (cost < best) {
      top = y;
      best = cost;
    }
    if (!y || !best) break;
  }
  return { left: 0, top, bw: width, bh, blockLeaders: true };
}
