// Read the final ink, not just the geometry: a route, caption or an imported
// floor plan can occupy otherwise empty aisles. Use one cell per few pixels.
function inkGrid(c, width, height, step) {
  const cols = Math.ceil(width / step);
  const rows = Math.ceil(height / step);
  const grid = new Uint8Array(cols * rows);
  // Limit temporary RGBA allocations for a 4096 px export.
  for (let top = 0; top < height; top += step * 64) {
    const h = Math.min(step * 64, height - top);
    const { data } = c.getImageData(0, top, width, h);
    for (let y = 0; y < h; y++) {
      const row = Math.floor((top + y) / step) * cols;
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (
          data[i + 3] > 18 &&
          Math.min(data[i], data[i + 1], data[i + 2]) < 240
        )
          grid[row + Math.floor(x / step)] = 1;
      }
    }
  }
  return { grid, cols, rows };
}

// Find a gap by scanning rows around the desk. Reserve cards and
// leaders after placement to prevent subsequent labels from covering them.
function findGap({ grid, cols, rows, bounds }, ax, ay, w, h, radius) {
  let best,
    cost = Infinity;
  const minX = Math.max(bounds.x, ax - w - radius),
    maxX = Math.min(bounds.right - w, ax + radius);
  const minY = Math.max(bounds.y, ay - h - radius),
    maxY = Math.min(bounds.bottom - h, ay + radius);
  if (minX > maxX || minY > maxY) return;
  // Keep a rolling histogram of vertical whitespace. Each pixel cell in
  // the search region is checked once regardless of the card's dimensions.
  const empty = new Uint16Array(cols);
  const path = new Uint32Array(radius + 1);
  // Evaluate only a few representative positions per contiguous opening
  // for the broad gutter search, instead of tracing every possible line.
  const stride = bounds.gutter ? Math.max(1, Math.floor(w / 3)) : 1;

  for (let y = maxY + h - 1; y >= minY; y--) {
    const ty = Math.max(y, Math.min(y + h - 1, ay));
    let run = 0;
    scan: for (let col = minX; col < maxX + w; col++) {
      empty[col] = grid[y * cols + col] ? 0 : empty[col] + 1;
      run = empty[col] >= h ? run + 1 : 0;
      if (run < w) continue;
      const x = col - w + 1;
      if (
        stride > 1 &&
        ((run - w) % stride || (y - minY) % Math.max(1, Math.floor(h / 2)))
      )
        continue;
      const tx = Math.max(x, Math.min(x + w - 1, ax));
      const d2 = (tx - ax) ** 2 + (ty - ay) ** 2;
      if (d2 < 16 || d2 > radius * radius || d2 >= cost * cost) continue;
      // A leader may traverse a desk, but prefer short clear paths and
      // never cross another label. Adjacent desks may share a starting cell.
      const distance = Math.sqrt(d2);
      let score = distance;

      for (let i = 1; i < distance; i++) {
        const index =
          Math.round(ay + ((ty - ay) * i) / distance) * cols +
          Math.round(ax + ((tx - ax) * i) / distance);
        if (grid[index] === 2) continue scan;
        if (grid[index]) score += grid[index] === 3 ? 8 : 1;
        if (score >= cost) continue scan;
        path[i] = index;
      }
      if (score < cost) {
        best = { x, y, path: path.slice(1, Math.ceil(distance)) };
        cost = score;
      }
    }
  }
  if (!best) return;
  for (let y = best.y; y < best.y + h; y++)
    grid.fill(2, y * cols + best.x, y * cols + best.x + w);
  for (const i of best.path) grid[i] = 3;
  return best;
}

function wrap(c, texts, limit) {
  const rows = [];
  for (const text of texts) {
    let part = "";
    // Keep the quantity together on narrow cards.
    for (const ch of text.match(/ ×[0-9]+$|./gu) || []) {
      if (part && c.measureText(part + ch).width > limit) {
        rows.push(part);
        part = "";
      }
      part += ch;
    }
    if (part) rows.push(part);
  }
  return rows;
}

export function paintPurchases(
  canvas,
  anchors,
  {
    pixelRatio = 1,
    extended = false,
    unplaced = [],
    gutter,
    cards,
    paint = !cards,
    large = false,
    fixed = false,
  } = {},
) {
  const { width, height } = canvas;
  const visible = anchors.filter(
    (a) =>
      a.x >= 0 && a.x < width && a.y >= 0 && a.y < height && a.lines.length,
  );
  if (!visible.length) return { placed: 0, omitted: 0 };
  const c = canvas.getContext("2d");
  const base = Math.round(
    Math.max(13 * pixelRatio, Math.max(width, height) / (large ? 76 : 132)),
  );
  const step = Math.max(3, Math.round(base / 5));
  const map = inkGrid(c, width, height, step);
  map.bounds = gutter
    ? {
        gutter: true,
        x: Math.ceil(gutter.x / step) + 1,
        y: Math.ceil(gutter.y / step) + 1,
        right: Math.floor((gutter.x + gutter.w) / step) - 1,
        bottom: Math.floor((gutter.y + gutter.h) / step) - 1,
      }
    : { x: 1, y: 1, right: map.cols - 2, bottom: map.rows - 2 };
  const edge = Math.max(width, height);
  for (const { x, y, halfW = 0, halfH = 0 } of visible) {
    const left = Math.max(0, Math.floor((x - halfW) / step)),
      right = Math.min(map.cols, Math.floor((x + halfW) / step) + 1);
    for (
      let i = Math.max(0, Math.floor((y - halfH) / step));
      i < map.rows && i <= Math.floor((y + halfH) / step);
      i++
    )
      map.grid.fill(1, i * map.cols + left, i * map.cols + right);
  }
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = "source-over";
  const collected = cards || [];
  let placed = 0;
  for (const anchor of visible) {
    const { x, y, title, lines, halfW = 0, halfH = 0 } = anchor;
    let box, font, pitch, text, w, h;
    for (const span of extended
      ? [11, 6]
      : fixed
        ? [11, 6, 3, 8]
        : [11, 6, 3]) {
      const radius = Math.ceil(
        (extended || span === 8
          ? edge * 0.65
          : Math.max(halfW, halfH) + edge * (span === 11 ? 0.13 : 0.23)) / step,
      );
      font =
        span === 11
          ? base
          : Math.max(Math.round(pixelRatio * 11), Math.round(base * 0.75));
      pitch = font * 1.18;
      const limit = Math.min(font * span, width * 0.58);
      c.font = "600 " + font + "px system-ui,sans-serif";
      text = wrap(c, lines, limit);
      w =
        Math.ceil(
          (Math.max(
            Math.min(limit, c.measureText(title).width),
            ...text.map((t) => c.measureText(t).width),
          ) +
            font) /
            step,
        ) + 2;
      h = Math.ceil(((text.length + 1) * pitch + font * 0.35) / step) + 2;
      box = findGap(
        map,
        Math.floor(x / step),
        Math.floor(y / step),
        w,
        h,
        radius,
      );
      if (box) break;
    }
    if (!box) {
      unplaced.push(anchor);
      continue;
    }
    const left = (box.x + 1) * step,
      top = (box.y + 1) * step;
    const bw = (w - 2) * step,
      bh = (h - 2) * step;
    collected.push({
      id: anchor.id,
      color: anchor.color,
      x,
      y,
      title,
      halfW,
      halfH,
      left,
      top,
      bw,
      bh,
      font,
      pitch,
      text,
    });
    placed++;
  }
  if (paint) paintCards(c, collected);
  c.restore();
  return { placed, omitted: visible.length - placed };
}

export function placeCards(cards, positions, width, height) {
  return cards.map((card) => {
    const point = positions?.[card.id];
    if (!point) return card;
    const clamp = (v, span, length) =>
      Math.max(2, Math.min(length - span - 2, v * length - span / 2));
    return {
      ...card,
      left: clamp(point.x, card.bw, width),
      top: clamp(point.y, card.bh, height),
    };
  });
}

export function paintCards(c, cards) {
  c.save();
  c.globalCompositeOperation = "source-over";
  c.textAlign = "left";
  c.textBaseline = "middle";
  for (const {
    x,
    y,
    halfW,
    halfH,
    left,
    top,
    bw,
    bh,
    font,
    color = "#255698",
  } of cards) {
    c.beginPath();
    const dx = Math.max(left, Math.min(x, left + bw)) - x;
    const dy = Math.max(top, Math.min(y, top + bh)) - y;
    const ratio = Math.min(
      1,
      dx ? halfW / Math.abs(dx) : Infinity,
      dy ? halfH / Math.abs(dy) : Infinity,
    );
    c.moveTo(x + ratio * dx, y + ratio * dy);
    c.lineTo(x + dx, y + dy);
    c.strokeStyle = "white";
    c.lineWidth = font * 0.26;
    c.stroke();
    c.strokeStyle = color;
    c.lineWidth = Math.max(1.5, font * 0.13);
    c.stroke();
  }
  for (const {
    left,
    top,
    bw,
    bh,
    font,
    text,
    pitch,
    title,
    color = "#255698",
  } of cards) {
    c.strokeStyle = color;
    c.lineWidth = Math.max(1.5, font * 0.13);
    c.beginPath();
    c.roundRect(left, top, bw, bh, font * 0.35);
    c.fillStyle = "#fff";
    c.fill();
    c.stroke();
    c.fillStyle = "#192e47";
    c.font = "600 " + font + "px system-ui,sans-serif";
    const first = top + (bh - text.length * pitch) / 2;
    c.fillText(title, left + font / 2, first, bw - font);
    c.fillStyle = "#192e47";
    c.font = "500 " + font + "px system-ui,sans-serif";
    text.forEach((line, i) =>
      c.fillText(line, left + font / 2, first + pitch * (i + 1), bw - font),
    );
  }
  c.restore();
}
