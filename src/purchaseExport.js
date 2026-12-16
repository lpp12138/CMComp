import Papa from "papaparse";
import { purchasedQuantity } from "./shopping.js";

export function purchaseRows(t, day) {
  const members = new Map((t.members ?? []).map((m) => [m.id, m.name]));
  const items = new Map();
  for (const item of t.items) {
    if (!items.has(item.boothId)) items.set(item.boothId, []);
    items.get(item.boothId).push(item);
  }
  // Follow the order in the shopping tab, retaining separate requests.
  return t.booths
    .filter((b) => b.day === day)
    .flatMap((b) =>
      (items.get(b.id) ?? []).map((item) => {
        const { name, price, quantity } = item;
        const purchased = purchasedQuantity(item, b);
        return {
          boothId: b.id,
          day,
          hall: b.hall,
          space: b.space,
          circle: b.name || "",
          name,
          bundle: item.bundle || "",
          limit: item.limit || "",
          requester: members.get(item.requesterId) || "",
          price,
          quantity,
          purchased,
          remaining: quantity - purchased,
          subtotal: price * quantity,
          spent: price * purchased,
        };
      }),
    );
}

const columns = {
  day: "日期",
  hall: "展馆",
  space: "摊位号",
  circle: "社团名称",
  name: "物品名称",
  bundle: "套装说明",
  limit: "限购",
  requester: "需求人",
  price: "单价（円）",
  quantity: "需求数量",
  purchased: "已购",
  remaining: "待购",
  subtotal: "小计",
  spent: "已购金额",
};

export function purchaseCsv(rows, tr) {
  const data = Papa.unparse({
    fields: Object.values(columns).map(tr),
    data: rows.map((row) => Object.keys(columns).map((key) => row[key])),
  });
  return new Blob(["\uFEFF", data], { type: "text/csv;charset=utf-8" });
}

const yen = (n) => "¥" + n.toLocaleString("en-US");
const width = 827,
  height = 1169,
  margin = 36,
  line = 19;
const widths = [157, 199, 95, 82, 80, 57, 85];

function wrap(c, text, w) {
  const lines = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let s = "";
    for (const char of paragraph) {
      if (s && c.measureText(s + char).width > w) {
        lines.push(s);
        s = "";
      }
      s += char;
    }
    lines.push(s);
  }
  return lines;
}

function paginate(c, rows, tr) {
  const pages = [[]];
  const room = height - 132 - 56; // keep the header and footer free
  let left = room;
  c.font = "14px system-ui";
  for (const row of rows) {
    const cells = [
      [row.hall, row.space].filter(Boolean).join(" ") + "\n" + row.circle,
      [row.name, row.bundle, row.limit && tr("限购") + " " + row.limit]
        .filter(Boolean)
        .join("\n"),
      row.requester,
      yen(row.price),
      row.purchased + " / " + row.quantity,
      String(row.remaining),
      yen(row.subtotal),
    ].map((text, i) => (i < 3 ? wrap(c, text, widths[i] - 12) : [text]));
    const lines = Math.max(...cells.map((a) => a.length));
    // A long bundle description can occupy more than one entire page.
    for (let start = 0; start < lines;) {
      if (left < Math.min(lines * line + 14, room)) {
        pages.push([]);
        left = room;
      }
      const n = Math.min(lines - start, Math.floor((left - 14) / line));
      const h = n * line + 14;
      pages
        .at(-1)
        .push({ cells: cells.map((a) => a.slice(start, start + n)), h });
      left -= h;
      start += n;
    }
  }
  return pages;
}

// Draw one A4 page at a time at 200 dpi. The preview and PDF use these same pixels.
export async function purchasePages(rows, { event, day, tr }) {
  if (!rows.length) return [];
  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height * 2;
  const c = canvas.getContext("2d");
  c.scale(2, 2);
  const pages = paginate(c, rows, tr);
  const blobs = [];
  const total = (key) => rows.reduce((sum, row) => sum + row[key], 0);
  const summary = [
    tr("已购") + " " + total("purchased") + " / " + total("quantity"),
    tr("待购") + " " + total("remaining"),
    tr("预计") + " " + yen(total("subtotal")),
    tr("已购金额") + " " + yen(total("spent")),
  ].join("     ·     ");
  const labels = [
    "摊位",
    "物品名称",
    "需求人",
    "单价",
    "已购",
    "待购",
    "小计",
  ].map(tr);
  const ink = "#172333";
  function drawCells(cells, y, heading = false) {
    let x = margin;
    cells.forEach((lines, i) => {
      const w = widths[i];
      c.textAlign = i >= 3 ? "right" : "left";
      lines.forEach((s, j) => {
        c.fillStyle = !heading && i === 5 && +s > 0 ? "#143fa3" : ink;
        c.font = heading
          ? "bold 12px system-ui"
          : i === 5 || (!i && !j)
            ? "bold 14px system-ui"
            : "14px system-ui";
        c.fillText(s, x + (i >= 3 ? w - 6 : 6), y + 21 + j * line, w - 12);
      });
      x += w;
    });
  }
  try {
    for (const [page, entries] of pages.entries()) {
      c.fillStyle = "white";
      c.fillRect(0, 0, width, height);
      c.fillStyle = ink;
      c.textAlign = "left";
      c.font = "bold 24px system-ui";
      c.fillText(tr("购买列表"), margin, 54, 420);
      c.textAlign = "right";
      c.font = "bold 16px system-ui";
      c.fillText(event + "   /   Day " + day, width - margin, 54, 280);
      c.textAlign = "left";
      c.font = "14px system-ui";
      c.fillText(summary, margin, 84, width - 2 * margin);
      c.fillStyle = "#e8eff7";
      c.fillRect(margin, 100, width - 2 * margin, 32);
      drawCells(
        labels.map((label) => [label]),
        100,
        true,
      );
      let y = 132;
      for (const { cells, h } of entries) {
        drawCells(cells, y);
        y += h;
        c.fillStyle = "#b8c6d7";
        c.fillRect(margin, y, width - 2 * margin, 1);
      }
      c.fillStyle = ink;
      c.font = "12px system-ui";
      c.textAlign = "left";
      c.fillText("CMComp", margin, height - 28);
      c.textAlign = "right";
      c.fillText(page + 1 + " / " + pages.length, width - margin, height - 28);
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) throw new Error("Purchase page encoding failed");
      blobs.push(blob);
    }
    return blobs;
  } finally {
    canvas.width = 0;
  }
}
