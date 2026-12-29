import { isPrintMark, showMapProgress } from "./printMarks.js";
import { mapProgress } from "./progress.js";
import { paintGenreAreas } from "./genreAreas.js";
import { deskSlots } from "./deskSlots.js";
// World positions use approximate metres. Always draw to the viewport rather
// than allocating a bitmap proportional to the scale of the whole site.
import { markColor, markInk } from "./markColor.js";
import { mapPlans, available } from "./layout.js";
import { basemap, hallBoxes, toSite, intersects, links } from "./venueData.js";

const colors = [
  "#d7e7fd",
  "#d4f2f0",
  "#d8f0dc",
  "#fff1ce",
  "#f8ddf1",
  "#eae2ff",
];
function zone({ group, x, y }, day) {
  if (group === "e123") {
    if (day === 1)
      return x < 260
        ? 0
        : x < 282
          ? 4
          : x < 333
            ? 3
            : x < 370
              ? 2
              : x < 495
                ? 1
                : 0;
    if (day === 2) return x < 330 ? 3 : x < 500 ? 2 : x < 680 ? 1 : 0;
    return x < 337 ? 3 : 0;
  }
  if (group === "e7") return [0, 5, y > 480 ? 1 : 2, 0][day];
  if (group === "w12")
    return x < 430
      ? (day === 1 && x < 246) || y > 920
        ? 3
        : 2
      : day === 1 && y > 920 && x > 615
        ? 0
        : 1;
  return y < 298 ? 0 : 1;
}
// Ready-to-draw geometry cached in vector form. Large scales still use a
// viewport-size canvas, independent of the size of a full-size floor plan.
let sheets;
const tints = {
  east: "#e2f4ee",
  eastAnnex: "#d4f2f0",
  west: "#ffebbb",
  south: "#e5dafe",
  westRoof: "#ffe1ac",
  southRoof: "#d9e2ff",
  conference: "#f1f4f8",
  foyer: "#fcfbf7",
  eastGallery: "#f8fbfe",
  southDining: "#fff0d4",
  southDeck: "#eee8ff",
  eastJoint: "#f4fafc",
  eastBridge: "#c3e1ed",
  southBridge: "#c3e1ed",
  queue: "#ffdeb0",
};
const overlays = {
  east: "e123",
  eastAnnex: "e7",
  west: "w12",
  south: "s12",
  westRoof: "w34",
  southRoof: "s34",
};
function plans() {
  if (sheets) return sheets;
  sheets = basemap.map((p) => {
    const paths = {};
    for (const key of ["base", "void", "wall", "fine"])
      if (p[key]) paths[key] = new Path2D(p[key]);
    const numbers = [p.base, p.void, p.wall, p.fine]
      .filter(Boolean)
      .join(" ")
      .match(/-?\d+(?:\.\d+)?/g)
      .map(Number);
    const xs = numbers.filter((_, i) => !(i % 2)),
      ys = numbers.filter((_, i) => i % 2);
    const x = Math.min(...xs),
      y = Math.min(...ys);
    return {
      ...p,
      ...paths,
      box: { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y },
    };
  });
  return sheets;
}
function foundation(c, { floor, detail, layers, viewport, k, hall }) {
  const paths = plans();
  const stroke = (path, ink, width) => {
    if (!path) return;
    c.strokeStyle = ink;
    c.lineWidth = Math.min(1.6, width / k);
    c.stroke(path);
  };
  const fill = (path, ink) => {
    if (!path) return;
    c.fillStyle = ink;
    c.fill(path);
  };
  const drawPanels = (ghost) => {
    for (const p of paths) {
      if (!intersects(p.box, viewport)) continue;
      if (hall && overlays[p.key] && overlays[p.key] !== hall) continue;
      const current = p.floor === floor;
      const waiting = p.key === "queue";
      if (waiting && (!detail || !layers.queue)) continue;
      if (!waiting && !layers.outline) continue;
      if (ghost) {
        // Backgrounds put the connecting decks in context without suggesting
        // that a person can walk straight through the air above another hall.
        if (!p.base || waiting || p.floor !== 1 || current || floor !== 2)
          continue;
      } else if (!current) continue;
      c.save();
      if (p.clip) {
        c.beginPath();
        c.rect(...p.clip);
        c.clip();
      }
      if (ghost) {
        fill(p.base, "#e4eaf0");
        stroke(p.base, "#b4c6d3", 0.8);
        c.restore();
        continue;
      }
      if (p.context) {
        stroke(p.wall, "#b8c8d5", 0.9);
        stroke(p.fine, "#bccbd5", 0.6);
        c.restore();
        continue;
      }
      const room = overlays[p.key];
      const near = room && detail && k >= 2.5;
      const ink = room ? "#476276" : "#758da2";
      if (p.base) {
        if (k <= 2 && !waiting) {
          c.save();
          c.translate(0, Math.min(2.6, 1.9 / k));
          fill(p.base, "#7a94ab4a");
          c.restore();
        }
        fill(p.base, near ? "#f9fbfd" : tints[p.key] || "#fbfcfe");
        if (p.key === "east" || p.key === "eastAnnex") {
          c.save();
          c.clip(p.base);
          if (p.key === "east") {
            c.fillStyle = "#f8fcfe";
            c.fillRect(165, 375, 345, 48);
            c.fillStyle = "#d9e2e9";
            c.fillRect(160, 423, 322, 122);
            if (detail && layers.closed) {
              c.beginPath();
              c.rect(160, 423, 322, 122);
              c.clip();
              c.strokeStyle = "#ddac9f";
              c.lineWidth = 1.2 / k;
              const pitch = Math.max(4, 10 / k);
              c.beginPath();
              for (let x = 38; x < 482; x += pitch) {
                c.moveTo(x, 545);
                c.lineTo(x + 122, 423);
              }
              c.stroke();
            }
          } else {
            c.fillStyle = "#edf2f6";
            c.fillRect(60, 290, 150, 80);
            c.fillStyle = "#f8fcfe";
            c.fillRect(80, 370, 67, 25);
          }
          c.restore();
        }
        if (p.key === "west") {
          c.save();
          c.clip(p.base);
          c.fillStyle = "#fffaf1";
          c.fillRect(688, 262, 74, 90);
          c.restore();
        }
        stroke(p.base, waiting ? "#c17b3d" : ink, near ? 0.75 : 1.05);
      }
      fill(
        p.void,
        p.key === "eastGallery"
          ? "#dee6ed"
          : p.key === "southDeck" || p.key === "southDining"
            ? "#e8eef4"
            : room
              ? "#c1cedb"
              : "#d8e2ea",
      );
      if (p.key === "eastGallery") {
        stroke(p.void, "#bac8d3", 0.7);
      }
      if (k > 0.24) stroke(p.fine, "#819aaf", k < 0.55 ? 0.55 : 0.8);
      if (p.wall) stroke(p.wall, ink, k < 0.65 ? 0.9 : 1.22);
      c.restore();
    }
  };
  drawPanels(true);
  drawPanels(false);
}
const fills = {
  1: "#c3ddf5",
  2: "#ffe0a3",
  3: "#dbecac",
  4: "#ffc6cc",
  5: "#bceadf",
  6: "#9ae4de",
  9: "#e8d2f6",
};

// Use the complete plan so the ends stay fixed when panning or filtering
// booths. Work in printed coordinates: toSite also handles East 7's rotation.
const rowLabels = new WeakMap();
function withRowEnds(plan) {
  if (rowLabels.has(plan)) return rowLabels.get(plan);
  const rows = new Map();
  for (const { block, x, y } of plan.tables) {
    if (!rows.has(block)) rows.set(block, { xs: [], ys: [] });
    const { xs, ys } = rows.get(block);
    xs.push(x);
    ys.push(y);
  }
  const labels = [...plan.labels];
  const { size } = plan;
  for (const [block, { xs, ys }] of rows) {
    // Double rows run horizontally in South. Skip irregular perimeter blocks.
    const vertical = Math.max(...xs) - Math.min(...xs) <= size * 1.1;
    if (!vertical && Math.max(...ys) - Math.min(...ys) > size * 1.1) continue;
    const [across, along] = vertical ? [xs, ys] : [ys, xs];
    const mid = (Math.min(...across) + Math.max(...across)) / 2;
    // Leave space for the facing row's letter in East 7's shared aisle.
    const gap = size * 1.2;
    for (const end of [Math.min(...along) - gap, Math.max(...along) + gap]) {
      const [x, y] = vertical ? [mid, end] : [end, mid];
      // The printed N, O and P labels are already at one end.
      if (
        !plan.labels.some(
          ([b, u, v]) => b === block && Math.hypot(u - x, v - y) < size,
        )
      )
        labels.push([block, x, y]);
    }
  }
  rowLabels.set(plan, labels);
  return labels;
}

export function draw(
  canvas,
  {
    boxes = [],
    clip,
    hall,
    pixelRatio,
    deferRoute,
    livePhotoSize = 0,
    camera,
    size,
    layers,
    day,
    detail,
    marked,
    focus,
    tables,
    route,
    blockades,
    closed,
    tr,
  },
) {
  const { x: cx, y: cy, k, floor } = camera;
  if (!size.w || !size.h || !k) return;
  const dpr = pixelRatio ?? Math.min(devicePixelRatio || 1, 3),
    width = Math.round(size.w * dpr),
    height = Math.round(size.h * dpr);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const c = canvas.getContext("2d");
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, size.w, size.h);
  c.translate(size.w / 2, size.h / 2);
  c.scale(k, k);
  c.translate(-cx, -cy);
  c.textBaseline = "middle";
  c.textAlign = "center";
  c.lineJoin = "round";
  c.lineCap = "round";
  const viewport = {
    x: cx - size.w / (2 * k),
    y: cy - size.h / (2 * k),
    w: size.w / k,
    h: size.h / k,
  };
  const visible = (x, y, r = 0) =>
    Math.abs(x - cx) < viewport.w / 2 + r &&
    Math.abs(y - cy) < viewport.h / 2 + r;
  function line(points, color, lineWidth, dash = []) {
    c.beginPath();
    for (const p of points) c.lineTo(p.x, p.y);
    c.strokeStyle = color;
    c.lineWidth = lineWidth;
    c.setLineDash(dash);
    c.stroke();
    c.setLineDash([]);
  }
  function label(text, x, y, ink, bg, fs = 12, max = 160) {
    if (!text || !visible(x, y, max / k)) return;
    c.font = "650 " + fs / k + "px system-ui,sans-serif";
    if (bg) {
      c.fillStyle = bg;
      const w = Math.min(max / k, c.measureText(text).width) + 10 / k;
      c.beginPath();
      c.roundRect(x - w / 2, y - (fs + 8) / (2 * k), w, (fs + 8) / k, 5 / k);
      c.fill();
    }
    c.fillStyle = ink;
    c.fillText(text, x, y, max / k);
  }
  foundation(c, { floor, detail, layers, viewport, k, hall });
  const halls = Object.values(hallBoxes).filter(
    (p) =>
      p.floor === floor &&
      (!hall || p.group === hall) &&
      intersects(p, viewport),
  );
  for (const { group } of halls) {
    const plan = mapPlans[group];
    if (detail && layers.outline) {
      if (plan.outline) {
        c.beginPath();
        for (const [x, y] of plan.outline) {
          const p = toSite(group, x, y);
          c.lineTo(p.x, p.y);
        }
        c.closePath();
        c.fillStyle = k > 2 ? "#ffffffc9" : "#ffffff49";
        c.fill();
        c.lineWidth = Math.min(1, 1.25 / k);
        c.strokeStyle = "#596c80";
        c.stroke();
      }
    }
    if (detail && layers.genre && !plan.corporate) {
      const footprint = plans().find(
        (p) => overlays[p.key] === group && p.floor === floor,
      );
      c.save();
      if (footprint?.base) c.clip(footprint.base);
      paintGenreAreas(c, group, day, k);
      c.restore();
    }
    if (detail && layers.outline) {
      c.fillStyle = k < 1 ? "#5977909c" : "#5d7185";
      for (const [a, b, d, e] of plan.walls || plan.obstacles) {
        const p = toSite(group, a, b),
          q = toSite(group, a + d, b + e);
        if (
          !visible(
            p.x,
            p.y,
            Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y)) + 2,
          )
        )
          continue;
        c.fillRect(p.x, p.y, q.x - p.x, q.y - p.y);
      }
      for (const [a, b, d, e] of plan.lines || [])
        line([toSite(group, a, b), toSite(group, d, e)], "#566a7e", 0.65);
    }
  }
  for (const { kind, a, b, id, path } of links) {
    if (a.floor !== floor || b.floor !== floor) continue;
    const route = path || [a, b];
    if (layers[kind])
      line(route, kind === "corridor" ? "#226994" : "#648aa4", 1.65 / k, [
        5 / k,
        4 / k,
      ]);
    if (layers.closed && closed.includes(id))
      line(route, "#c73854", 4 / k, [5 / k, 4 / k]);
  }
  if (floor === 1 && layers.outline && k < 2.5) {
    for (const id of [
      "eastHelp-bridge",
      "bridge-main",
      "plaza-southPass",
      "southPass-southHall",
    ]) {
      const edge = links.find((v) => v.id === id);
      line(edge.path, "#ffffffa8", 4.6 / k);
      line(edge.path, "#588298", 1.65 / k, [4 / k, 4 / k]);
    }
  }
  if (layers.halls) {
    const sub = (name, x, y, min, limit = 150) => {
      if (k < min) return;
      label(tr(name), x, y, "#49637a", "#f8fcffdf", k < 0.6 ? 10 : 11, limit);
    };
    if (floor === 1) {
      sub("东 8", 152, 340, 0.4, 68);
      sub("会议栋", 623, 438, 0.31, 72);
      sub("东 4·5·6", 310, 479, 0.28, 107);
      if (detail && layers.closed) sub("施工中", 310, 479 + 19 / k, 0.34);
      if (k < 2.5 && layers.outline) {
        sub("↗ 2F", 539, 433, 0.3, 55);
        sub("2F", 828, 344, 0.61, 44);
      }
      if (detail && layers.queue) {
        sub("东侧待机区", 61, 325, 0.75);
        sub("正面待机区", 724, 534, 1.2);
      }
      sub("GALLERIA", 343, 399, 0.65, 99);
      sub("西馆中庭", 721, 291, 1.2, 70);
    } else if (floor === 2) {
      sub("GALLERIA", 332, 399, 0.25);
      sub("入口大厅", 654, 351, 0.24, 96);
      sub("入口广场", 750, 354, 0.9, 82);
      sub("南馆大厅", 780, 162, 0.2, 100);
      sub("东西连接桥", 519, 433, 1.2);
      sub("南馆连廊", 828, 254, 1.3);
      sub("会议栋", 645, 405, 1.1);
    } else if (floor === 3) {
      sub("南馆餐饮区", 790, 162, 0.25);
    } else if (floor === 4) {
      sub("屋顶展示场", 775, 295, 0.5, 98);
    }
  }
  if (detail) {
    if (boxes.length) {
      c.fillStyle = layers.genre ? "#f8fafc55" : "#e5ebf2";
      c.strokeStyle = "#8798ae";
      c.lineWidth = Math.min(0.25, 1 / k);
      for (const box of boxes) {
        if (!intersects(box, viewport)) continue;
        const { x, y, w, h } = box;
        c.fillRect(x, y, w, h);
        c.strokeRect(x, y, w, h);
      }
    }
    // Below the DOM tile threshold, paint the ticks after the desks so a
    // neighbouring desk cannot crop a small badge. Keep the number below it.
    const ticks = [];
    for (const t of tables) {
      if (t.cell.corporate && !layers.companies) continue;
      const { x, y, w, h, cell, code } = t;
      const list = marked.get(code) || [];
      const active = list.find(isPrintMark);
      const numbers = layers.numbers && (!layers.markedNumbers || !!active);
      const selected = focus?.code === code;
      const tint = active && markColor(active, layers);
      const highlight = selected ? "#e36e3c" : tint;
      const px = Math.min(w, h) * k;
      const slots = px >= 14 && !cell.corporate && deskSlots(list);
      const status =
        layers.progress &&
        !slots &&
        list.length &&
        list.filter(showMapProgress);
      const bought =
        status?.length && status.every((b) => mapProgress(b) === "bought");
      const tick = bought && px < 24;
      if (tick)
        ticks.push([
          x,
          y - (px >= 10 ? h / 4 : 0),
          Math.min(12, Math.max(8, px / 2)),
        ]);
      if (px < 3.5 && !highlight && !tick) {
        if (layers.zones && (!layers.genre || cell.corporate) && px >= 0.35) {
          c.fillStyle = cell.corporate
            ? "#b08d61"
            : {
                e123: "#77baa5",
                e7: "#61b9bb",
                w12: "#d7a858",
                s12: "#9e90d8",
              }[cell.group];
          c.fillRect(x - w / 2, y - h / 2, w * 0.89, h * 0.89);
        }
        continue;
      }
      // Don't paint an opaque full desk underneath a translucent half.
      if (slots) {
        for (let i = 0; i < 2; i++) {
          const b = slots[i],
            side = i ? "b" : "a";
          const sx = x + ((i ? 1 : -1) * w) / 4;
          const focused = selected && (!focus.side || focus.side === side);
          const color = focused
            ? "#e36e3c"
            : b && isPrintMark(b) && markColor(b, layers);
          const done = layers.progress && b && mapProgress(b) === "bought";
          const small = done && px < 24;
          if (small) ticks.push([sx, y - h / 4, px / 2]);
          if (done) c.globalAlpha = focused ? 0.55 : 0.34;
          c.fillStyle =
            color ||
            (layers.genre && "#ffffff80") ||
            (layers.zones && colors[zone(cell, day)]) ||
            "#edf1f8";
          c.fillRect(sx - w / 4, y - h / 2, w / 2, h);
          c.strokeStyle = "#8795a6";
          c.lineWidth = 0.75 / k;
          c.strokeRect(sx - w / 4, y - h / 2, w / 2, h);
          if (
            !(livePhotoSize && done && px >= 44) &&
            (numbers || layers.ab) &&
            (!layers.markedNumbers || (b && isPrintMark(b)))
          )
            label(
              (numbers ? code.slice(-2) : "") + (layers.ab ? side : ""),
              sx,
              y + (small ? h / 4 : 0),
              color && !done ? markInk(color) : "#273952",
              null,
              Math.min(12, px * 0.48),
              w * k * 0.45,
            );
          if (done) c.globalAlpha = 1;
        }
        continue;
      }
      const dw = highlight ? Math.max(4 / k, w) : w,
        dh = highlight ? Math.max(4 / k, h) : h;
      // Apply alpha to the real table surface, border and number together.
      if (bought) c.globalAlpha = selected ? 0.55 : 0.34;
      c.fillStyle =
        highlight ||
        (layers.genre && !cell.corporate && "#ffffff9c") ||
        (layers.zones
          ? cell.corporate
            ? code.length === 3
              ? "#ffcee6"
              : fills[code[1]]
            : colors[zone(cell, day)]
          : "#fff") ||
        "#d4e1eb";
      c.fillRect(x - dw / 2, y - dh / 2, dw, dh);
      if (px >= 5 && layers.zones) {
        c.lineWidth = Math.min(0.13, 0.7 / k);
        c.strokeStyle = "#8795a6";
        c.strokeRect(x - w / 2, y - h / 2, w, h);
      }
      if (px < 7) {
        if (bought) c.globalAlpha = 1;
        continue;
      }
      // A translucent photo must not reveal another copy of its text below.
      if (livePhotoSize && bought && px >= livePhotoSize &&
          (cell.corporate ? layers.companyMenus : layers.thumbnails) &&
          list.some((b) => b.thumbnailUrl || b.imageUrl)) {
        c.globalAlpha = 1;
        continue;
      }
      const name = cell.corporate
        ? layers.companyNames && (list[0]?.name || cell.name)
        : layers.names && list[0]?.name;
      const ink = highlight && !bought ? markInk(highlight) : "#273952";
      const underBadge = bought && px < 72;
      const showName = name && px >= 38 && !underBadge;
      if (numbers && (!tick || px >= 10))
        label(
          cell.corporate ? code : String(cell.n).padStart(2, "0"),
          x,
          y + (underBadge ? h / 4 : showName ? -7 / k : 0),
          ink,
          null,
          Math.min(15, px * (tick ? 0.45 : 0.63)),
          w * k * 0.9,
        );
      if (showName)
        label(
          Array.from(name)
            .slice(0, Math.max(3, Math.floor((w * k) / 9)))
            .join(""),
          x,
          y + (numbers ? 9 / k : 0),
          ink,
          null,
          11,
          w * k * 0.9,
        );
      if (bought) c.globalAlpha = 1;
    }
    for (const [x, y, diameter] of ticks) {
      const r = diameter / (2 * k);
      c.beginPath();
      c.arc(x, y, r, 0, 2 * Math.PI);
      c.fillStyle = "#007256";
      c.fill();
      c.strokeStyle = "#fff";
      c.lineWidth = 1 / k;
      c.stroke();
      c.beginPath();
      c.moveTo(x - 0.48 * r, y);
      c.lineTo(x - 0.12 * r, y + 0.34 * r);
      c.lineTo(x + 0.5 * r, y - 0.36 * r);
      c.lineWidth = 0.33 * r;
      c.stroke();
    }
  }
  const hallFont = clip ? Math.max(13, Math.max(size.w, size.h) / 78) : null;
  for (const { group, x, y, w, h, name, ratio } of halls) {
    const plan = mapPlans[group];
    if (layers.halls && (!detail || k < 2.5)) {
      label(
        tr(name) + (layers.floors && k * w >= 109 ? " · " + floor + "F" : ""),
        x + w * (group === "w34" ? 0.45 : group === "e7" ? 0.63 : 0.5),
        y + h * (group === "w34" ? 0.2 : 0.5),
        "#253454",
        "#ffffffeb",
        hallFont || (k < 0.7 ? 11 : 13),
        Math.max(63, k * w - 6),
      );
    }
    if (detail && layers.zones && k >= 2.5 && !plan.corporate) {
      const deskPixels = plan.size * ratio * k;
      for (const [block, u, v] of deskPixels >= 8
        ? withRowEnds(plan)
        : plan.labels) {
        if (!available({ block, n: 1 }, day)) continue;
        const p = toSite(group, u, v);
        label(
          block,
          p.x,
          p.y,
          "#06423e",
          null,
          Math.min(20, Math.max(9, deskPixels * 0.8)),
          20,
        );
      }
    }
    if (layers.halls && detail && k >= 2.5) {
      const names = plan.corporate
        ? plan.labels
            .filter((p) => /^[西南]\d/.test(p.text))
            .map((p) => [p.text, p.x, p.y])
        : {
            e123: [
              ["东 3", 196, 399],
              ["东 2", 509, 399],
              ["东 1", 821, 399],
            ],
            e7: [["东 7", 699, 130]],
            w12: [
              ["西 1", 348, 890],
              ["西 2", 510, 890],
            ],
            s12: [
              ["南 2", 496, 186],
              ["南 1", 496, 419],
            ],
          }[group];
      if (!names.length && clip)
        label(tr(name), x + w / 2, y + h / 2, "white", "#3c566d", hallFont);
      for (const [text, u, v] of names) {
        const p = toSite(group, u, v);
        label(tr(text), p.x, p.y, "white", "#3c566d", hallFont || 12);
      }
    }
  }
  if (deferRoute) return paintRoute;
  paintRoute();
  function paintRoute() {
    if (layers.closed)
      for (const p of blockades.filter((p) => p.floor === floor)) {
        c.beginPath();
        c.arc(p.x, p.y, 3, 0, Math.PI * 2);
        c.fillStyle = "#da395877";
        c.fill();
        label("×", p.x, p.y, "white", "#bb2444", 13);
      }
    if (!route || route.failed) return;
    for (const leg of route.legs) {
      for (const { a, b, path } of leg.edges) {
        if (a.floor !== floor && b.floor !== floor) continue;
        if (a.floor !== b.floor) {
          if (layers.route) {
            const here = a.floor === floor ? a : b;
            label(
              a.floor === floor ? "→ " + b.floor + "F" : a.floor + "F →",
              here.x,
              here.y,
              "white",
              "#0e6b60",
            );
          }
        } else if (layers.route) {
          line(path, "#ffffff", 6 / k);
          line(path, "#087c72", 3.7 / k);
        }
      }
      if (layers.distances && floor === leg.b.floor)
        label(
          "≈ " + Math.round(leg.metres) + " m",
          leg.b.x,
          leg.b.y + 24 / k,
          "#124b40",
          "#ffffff",
        );
    }
    route.order.forEach((p, i) => {
      if (floor !== p.floor || !(layers.stops || (layers.next && i === 1)))
        return;
      label(
        i === 0 ? tr("起点") : String(i),
        p.x,
        p.y,
        "#fff",
        i === 1 ? "#d04f23" : "#096e65",
        14,
      );
    });
  }
}
