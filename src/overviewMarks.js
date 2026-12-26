import { isPrintMark } from "./printMarks.js";
import { markColor, markInk } from "./markColor.js";
import { deskSlots } from "./deskSlots.js";

// Work in logical print pixels so doubling the resolution keeps the layout.
export function overviewMarks(c, { tables, marked, camera, size, layers }) {
  const unit = Math.max(size.w, size.h) / 2048;
  const width = size.w / unit,
    height = size.h / unit,
    k = camera.k / unit;
  const marks = [],
    tags = [];
  for (const p of tables) {
    if ((p.cell.corporate && !layers.companies) || p.w * k >= 48) continue;
    const rows = marked.get(p.code);
    if (!rows?.some(isPrintMark)) continue;
    const slots = !p.cell.corporate && deskSlots(rows);
    (slots || rows).forEach((booth, i) => {
      if (!booth || !isPrintMark(booth)) return;
      const side = slots ? (i ? 1 : -1) : 0;
      const x = (p.x - camera.x + (side * p.w) / 4) * k + width / 2,
        y = (p.y - camera.y) * k + height / 2;
      if (x < 0 || y < 0 || x > width || y > height) return;
      marks.push({
        booth,
        x,
        y,
        side,
        color: markColor(booth, layers),
        w: Math.max(6, (p.w * k) / (slots ? 2 : 1)),
        h: Math.max(9, p.h * k),
        code: p.code + (layers.ab && slots ? (i ? "b" : "a") : ""),
      });
    });
  }
  c.save();
  c.setTransform(unit, 0, 0, unit, 0, 0);
  c.font = "bold 24px system-ui";
  c.textAlign = "center";
  c.textBaseline = "middle";
  const occupied = [...marks];
  if (layers.numbers)
    for (const m of marks) {
      const w = c.measureText(m.code).width + 20,
        h = 36;
      const sign = m.side || 1;
      for (const [dx, dy] of [
        [sign, 0],
        [-sign, 0],
        [0, -1],
        [0, 1],
        [sign, -1],
        [sign, 1],
        [-sign, -1],
        [-sign, 1],
      ]) {
        const x = Math.max(
          w / 2 + 2,
          Math.min(width - w / 2 - 2, m.x + dx * ((m.w + w) / 2 + 10)),
        );
        const y = m.y + dy * ((m.h + h) / 2 + 10);
        if (
          y < h / 2 + 2 ||
          y > height - h / 2 - 2 ||
          occupied.some(
            (p) =>
              Math.abs(p.x - x) < (p.w + w) / 2 + 3 &&
              Math.abs(p.y - y) < (p.h + h) / 2 + 3,
          )
        )
          continue;
        occupied.push({ x, y, w, h });
        tags.push({
          x: x * unit,
          y: y * unit,
          w: w * unit,
          h: h * unit,
          booth: m.booth,
        });
        c.beginPath();
        c.moveTo(m.x, m.y);
        c.lineTo(x, y);
        c.strokeStyle = "white";
        c.lineWidth = 7;
        c.stroke();
        c.strokeStyle = m.color;
        c.lineWidth = 4;
        c.stroke();
        c.beginPath();
        c.roundRect(x - w / 2, y - h / 2, w, h, 8);
        c.strokeStyle = "white";
        c.lineWidth = 4;
        c.stroke();
        c.fillStyle = m.color;
        c.fill();
        c.fillStyle = markInk(m.color);
        c.fillText(m.code, x, y);
        break;
      }
    }
  for (const { x, y, w, h, color } of marks) {
    c.strokeStyle = "white";
    c.lineWidth = 4;
    c.strokeRect(x - w / 2, y - h / 2, w, h);
    c.strokeStyle = color;
    c.lineWidth = 2;
    c.strokeRect(x - w / 2, y - h / 2, w, h);
    if (w <= 10) {
      c.fillStyle = color;
      c.fillRect(x - w / 2, y - h / 2, w, h);
    }
  }
  c.restore();
  return tags;
}
