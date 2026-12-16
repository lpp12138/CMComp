import { isPrintMark } from "./printMarks.js";
import { paintPurchases } from "./purchaseLabels.js";
import { purchaseAnchors } from "./purchaseAnchors.js";
import { draw } from "./draw.js";
import { paintBooths } from "./exportBooths.js";
import { visibleTables } from "./venueData.js";

export function exportFrame(rect, floor, edge) {
  const k = edge / Math.max(rect.w, rect.h);
  return {
    camera: { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, k, floor },
    size: {
      w: Math.max(1, Math.round(rect.w * k)),
      h: Math.max(1, Math.round(rect.h * k)),
    },
  };
}

// A floor-sized export can reduce a desk to four pixels. Protect neighboring
// marks before placing optional labels in the space above or below each one.
function overviewMarks(c, { tables, marked, camera, size, layers }) {
  const { x, y, k } = camera;
  const marks = [];
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.lineWidth = 3;
  c.strokeStyle = "#34277f";
  for (const p of tables) {
    if (p.cell.corporate || p.w * k >= 48) continue;
    const rows = marked.get(p.code);
    if (!rows?.some(isPrintMark)) continue;
    const left = (p.x - x) * k + size.w / 2,
      top = (p.y - y) * k + size.h / 2;
    const r = (p.w * k) / 2 + 2;
    c.strokeRect(left - r, top - r, 2 * r, 2 * r);
    marks.push({ left, top, r, code: p.code });
  }
  if (!layers.numbers) return;
  c.font = "bold 22px system-ui";
  c.textAlign = "center";
  c.textBaseline = "middle";
  const used = [];
  for (const { left, top, r, code } of marks) {
    const w = c.measureText(code).width + 14;
    if (left < w / 2 || left > size.w - w / 2) continue;
    for (const y of [top - r - 18, top + r + 18]) {
      if (y < 16 || y > size.h - 16) continue;
      if (
        used.some(
          (p) =>
            Math.abs(p.left - left) < (p.w + w) / 2 && Math.abs(p.y - y) < 32,
        ) ||
        marks.some(
          (p) =>
            Math.abs(p.left - left) < w / 2 + p.r &&
            Math.abs(p.top - y) < 16 + p.r,
        )
      )
        continue;
      used.push({ left, y, w });
      c.fillStyle = "#34277f";
      c.beginPath();
      c.roundRect(left - w / 2, y - 15, w, 30, 5);
      c.fill();
      c.fillStyle = "white";
      c.fillText(code, left, y);
      break;
    }
  }
}

function captions(c, { size, camera, enabled, pointName, layers, tr, paper }) {
  const { k, x, y, floor } = camera;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.font = "bold 16px system-ui";
  c.textAlign = "center";
  c.textBaseline = "middle";
  const used = [];
  function tag(text, left, top, ink, booth) {
    const w = c.measureText(text).width + 16;
    if (left < 0 || top < 0 || left > size.w || top > size.h) return;
    left = Math.max(w / 2, Math.min(size.w - w / 2, left));
    top = Math.max(14, Math.min(size.h - 14, top));
    if (
      used.some(
        (p) => Math.abs(p.x - left) < (p.w + w) / 2 && Math.abs(p.y - top) < 29,
      )
    )
      return;
    used.push({ x: left, y: top, w, booth });
    c.fillStyle = ink;
    c.beginPath();
    c.roundRect(left - w / 2, top - 13, w, 26, 6);
    c.fill();
    c.fillStyle = "white";
    c.fillText(text, left, top);
  }
  if (paper) {
    for (const b of paper.booths) {
      if (b.x == null || b.y == null) continue;
      tag(
        [
          layers.numbers &&
            (!layers.markedNumbers || isPrintMark(b)) &&
            b.space,
          layers.names && b.name,
        ]
          .filter(Boolean)
          .join(" ") || "●",
        (b.x - x) * k + size.w / 2,
        (b.y / paper.ratio - y) * k + size.h / 2,
        "#5146ba",
        b,
      );
    }
    return used;
  }
  if (layers.directions)
    tag(
      tr(floor <= 2 ? "← 东馆　西馆 →" : "↑ 南馆　↓ 西馆"),
      size.w / 2,
      22,
      "#334969",
    );
  if (layers.legend)
    tag(
      tr("○ 未购买　◷ 在排　✓ 已购买　··· 连接廊"),
      size.w / 2,
      size.h - 22,
      "#334969",
    );
  if (layers.scale) {
    const step =
      [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200].find(
        (n) => n * k >= 80,
      ) || 200;
    tag("≈ " + step + " m", 20 + (step * k) / 2, size.h - 30, "#334969");
    c.fillStyle = "#334969";
    c.fillRect(20, size.h - 14, step * k, 4);
  }
  for (const p of enabled)
    tag(
      pointName(p),
      (p.x - x) * k + size.w / 2,
      (p.y - y) * k + size.h / 2,
      "#175f78",
    );
}

// Keep the requested long edge. Only shrink the drawing if the shorter
// edge has too little room for an additional strip of labels.
function labelMargin(canvas, unplaced) {
  const { width, height } = canvas;
  const wide = width >= height;
  const edge = Math.max(width, height);
  const margin = Math.round(edge * 0.15);
  const scale = Math.min(1, (edge - margin) / Math.min(width, height));
  const w = Math.round(width * scale),
    h = Math.round(height * scale);
  const output = document.createElement("canvas");
  output.width = wide ? edge : w + margin;
  output.height = wide ? h + margin : edge;
  const left = (output.width - w - (wide ? 0 : margin)) / 2;
  const top = (output.height - h - (wide ? margin : 0)) / 2;
  const c = output.getContext("2d");
  c.fillStyle = "white";
  c.fillRect(0, 0, output.width, output.height);
  c.drawImage(canvas, left, top, w, h);
  const gutter = wide
    ? { x: 0, y: h, w: edge, h: margin }
    : { x: w, y: 0, w: margin, h: edge };
  const anchors = unplaced.map((a) => ({
    ...a,
    x: a.x * scale + left,
    y: a.y * scale + top,
    halfW: a.halfW * scale,
    halfH: a.halfH * scale,
  }));
  const retry = paintPurchases(output, anchors, { extended: true, gutter });
  if (!retry.placed) {
    output.width = 0;
    return { output: canvas, retry };
  }
  canvas.width = 0;
  return {
    output,
    retry,
    transform: { left, top, scaleX: w / width, scaleY: h / height },
  };
}

export async function renderMap(
  options,
  rect,
  edge,
  { preview = false, interactive = false } = {},
) {
  const { day, floor, islands, detail, paper } = options;
  const { camera, size } = exportFrame(rect, floor, edge);
  const canvas = document.createElement("canvas");
  canvas.width = size.w;
  canvas.height = size.h;
  const c = canvas.getContext("2d");
  let missing = 0,
    tables = [];
  if (paper) {
    await paper.image.decode();
    c.drawImage(
      paper.image,
      -rect.x * camera.k,
      -rect.y * camera.k,
      100 * camera.k,
      (100 * camera.k) / paper.ratio,
    );
  } else {
    tables = detail
      ? visibleTables(floor, rect, day).filter(
          (t) => !islands || islands.codes.has(t.code),
        )
      : [];
    // At close zoom, scale glyphs and strokes with the output resolution.
    // Keep one logical pixel per output pixel for dense whole-hall plans.
    const pixelRatio = Math.min(edge / 850, Math.max(1, camera.k / 65));
    const data = {
      ...options,
      camera: { ...camera, k: camera.k / pixelRatio },
      size: { w: size.w / pixelRatio, h: size.h / pixelRatio },
      tables,
      boxes: islands?.boxes,
      pixelRatio,
      deferRoute: true,
    };
    const paintRoute = draw(canvas, data);
    missing = await paintBooths(canvas, data);
    c.save();
    overviewMarks(c, { ...data, camera, size });
    c.restore();
    paintRoute();
  }
  const tags = captions(c, { ...options, camera, size });
  c.globalCompositeOperation = "destination-over";
  c.fillStyle = "#f5f8fc";
  c.fillRect(0, 0, size.w, size.h);
  const anchors = options.layers.purchases
    ? purchaseAnchors({ ...options, camera, size, tables })
    : [];
  const unplaced = [];
  const labels = anchors.length
    ? paintPurchases(canvas, anchors, { unplaced })
    : { placed: 0, omitted: 0 };
  let image = canvas,
    transform = { left: 0, top: 0, scaleX: 1, scaleY: 1 };
  if (unplaced.length) {
    const {
      output,
      retry,
      transform: adjusted,
    } = labelMargin(canvas, unplaced);
    if (adjusted) transform = adjusted;
    image = output;
    labels.placed += retry.placed;
    labels.omitted = retry.omitted;
  }
  const { width: w, height: h } = image;
  const marks = interactive
    ? purchaseAnchors({
        ...options,
        camera,
        size,
        tables,
        interactive: true,
      }).map(({ x, y, ...rest }) => ({
        ...rest,
        x: (x * transform.scaleX + transform.left) / w,
        y: (y * transform.scaleY + transform.top) / h,
      }))
    : undefined;
  if (preview)
    return {
      canvas: image,
      w,
      h,
      marks,
      missing,
      ...labels,
      hit: {
        camera,
        size,
        tables,
        tags,
        marked: options.marked,
        layers: options.layers,
        left: transform.left,
        top: transform.top,
        width: size.w * transform.scaleX,
        height: size.h * transform.scaleY,
      },
    };
  const blob = await new Promise((resolve) =>
    image.toBlob(resolve, "image/png"),
  );
  image.width = 0;
  if (!blob) throw new Error("PNG encoding failed");
  return { blob, marks, missing, w, h, ...labels };
}
