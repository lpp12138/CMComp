// Positions and extents are fractions of the page. Font size is a percentage
// of the short edge, so portrait and landscape pages use the same scale.
export function createNote(id) {
  return {
    id,
    x: 0.08,
    y: 0.08,
    w: 0.36,
    h: 0.16,
    text: "",
    size: 4,
    color: "#162f58",
    paper: true,
  };
}
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
export function moveNote(note, dx, dy, resize = false) {
  return resize
    ? {
        ...note,
        w: clamp(note.w + dx, 0.08, 1 - note.x),
        h: clamp(note.h + dy, 0.05, 1 - note.y),
      }
    : {
        ...note,
        x: clamp(note.x + dx, 0, 1 - note.w),
        y: clamp(note.y + dy, 0, 1 - note.h),
      };
}

function wrap(ctx, text, width) {
  const lines = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = "";
    for (const char of paragraph) {
      if (line && ctx.measureText(line + char).width > width) {
        lines.push(line);
        line = "";
      }
      line += char;
    }
    lines.push(line);
  }
  return lines;
}

export function paintNotes(canvas, notes = [], { width, height } = canvas) {
  if (!notes.length || !width || !height) return;
  const ctx = canvas.getContext("2d");
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const note of notes) {
    if (!note.text.trim()) continue;
    const x = note.x * width,
      y = note.y * height,
      w = note.w * width,
      h = note.h * height;
    const unit = Math.min(width, height) / 100;
    const pad = Math.min(unit, w * 0.08, h * 0.15);
    if (note.paper) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(x, y, w, h);
    }
    const inner = w - 2 * pad;
    let font = note.size * unit,
      lines;
    // Shrink overflowing text to fit instead of silently cutting off notes.
    for (;;) {
      ctx.font = "600 " + font + "px system-ui,sans-serif";
      lines = wrap(ctx, note.text, inner);
      const fit = (h - 2 * pad) / (1.25 * lines.length);
      if (font <= fit) break;
      font = Math.min(font * 0.95, Math.max(fit, font * 0.7));
    }
    ctx.fillStyle = note.color;
    lines.forEach((line, i) =>
      ctx.fillText(line, x + pad, y + pad + (i + 0.5) * font * 1.25, inner),
    );
  }
  ctx.restore();
}
