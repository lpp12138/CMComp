import { isPrintMark } from "./printMarks.js";
import { overviewMarks } from "./overviewMarks.js";
import { markColor, markInk } from "./markColor.js";
import { paintCards, placeCards, paintPurchases } from "./purchaseLabels.js";
import { projectAnchor, purchaseAnchors } from "./purchaseAnchors.js";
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

function captions(c, options) {
  const { size, camera, enabled, pointName, layers, tr, paper } = options;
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
    c.fillStyle = markInk(ink);
    c.fillText(text, left, top);
  }
  if (paper) {
    for (const b of paper.booths) {
      if (b.x == null || b.y == null) continue;
      const point = projectAnchor(options, b.x, b.y / paper.ratio);
      if (!point) continue;
      tag(
        [
          layers.numbers &&
            (!layers.markedNumbers || isPrintMark(b)) &&
            b.space,
          layers.names && b.name,
        ]
          .filter(Boolean)
          .join(" ") || "●",
        point.x,
        point.y,
        markColor(b, layers),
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
function labelMargin(canvas, unplaced, cards) {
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
  const extra = [];
  const retry = paintPurchases(output, anchors, {
    extended: true,
    gutter,
    cards: extra,
    large: true,
  });
  if (!retry.placed) {
    output.width = 0;
    return { output: canvas, retry };
  }
  for (const card of cards) {
    for (const key of [
      "x",
      "y",
      "left",
      "top",
      "bw",
      "bh",
      "halfW",
      "halfH",
      "pitch",
      "font",
    ])
      card[key] *= scale;
    card.x += left;
    card.left += left;
    card.y += top;
    card.top += top;
  }
  cards.push(...extra);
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
  { preview = false, interactive = false, editable = false, positions } = {},
) {
  const { day, floor, islands, detail, paper, clip } = options;
  const { camera, size } = exportFrame(rect, floor, edge);
  const canvas = document.createElement("canvas");
  canvas.width = size.w;
  canvas.height = size.h;
  const c = canvas.getContext("2d");
  let tags,
    missing = 0,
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
      ? visibleTables(floor, clip || rect, day).filter(
          (t) =>
            (!options.hall || t.group === options.hall) &&
            (!islands || islands.codes.has(t.code)),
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
    // Use the spare paper for callouts without including adjacent halls.
    c.save();
    if (clip) {
      c.beginPath();
      c.rect(
        (clip.x - rect.x) * camera.k,
        (clip.y - rect.y) * camera.k,
        clip.w * camera.k,
        clip.h * camera.k,
      );
      c.clip();
    }
    const paintRoute = draw(canvas, data);
    missing = await paintBooths(canvas, data);
    paintRoute();
    c.restore();
    tags = overviewMarks(c, { ...data, camera, size });
  }
  const enabled = clip
    ? options.enabled.filter(
        (p) =>
          p.x >= clip.x &&
          p.x <= clip.x + clip.w &&
          p.y >= clip.y &&
          p.y <= clip.y + clip.h,
      )
    : options.enabled;
  tags = captions(c, { ...options, enabled, camera, size, rect }) || tags;
  c.globalCompositeOperation = "destination-over";
  c.fillStyle = clip ? "white" : "#f5f8fc";
  c.fillRect(0, 0, size.w, size.h);
  const anchors = options.layers.purchases
    ? purchaseAnchors({ ...options, camera, size, tables, rect })
    : [];
  const unplaced = [],
    cards = [];
  const labels = anchors.length
    ? paintPurchases(canvas, anchors, {
        unplaced,
        cards,
        large: true,
        fixed: !!clip,
      })
    : { placed: 0, omitted: 0 };
  let image = canvas,
    transform = { left: 0, top: 0, scaleX: 1, scaleY: 1 };
  // A fixed hall must always retain the same scale with or without labels.
  if (!clip && unplaced.length) {
    const {
      output,
      retry,
      transform: adjusted,
    } = labelMargin(canvas, unplaced, cards);
    if (adjusted) transform = adjusted;
    image = output;
    labels.placed += retry.placed;
    labels.omitted = retry.omitted;
  }
  const { width: w, height: h } = image;
  if (cards.length && !editable)
    paintCards(image.getContext("2d"), placeCards(cards, positions, w, h));
  const marks = interactive
    ? purchaseAnchors({
        ...options,
        camera,
        size,
        tables,
        rect,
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
      cards,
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
