import Papa from "papaparse";
import { purchasedQuantity, safeAmount } from "./shopping.js";
import { tr as translate } from "./i18n.js";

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
          subtotal: safeAmount(price * quantity),
          spent: safeAmount(price * purchased),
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
  const data = Papa.unparse(
    {
      fields: Object.values(columns).map(tr),
      data: rows.map((row) =>
        Object.keys(columns).map((key) =>
          (key === "price" || key === "subtotal" || key === "spent") &&
          typeof row[key] === "number" && !Number.isSafeInteger(row[key])
            ? tr("金额超限")
            : row[key],
        ),
      ),
    },
    // Match the prefix alone so multiline cells are covered too.
    { escapeFormulae: /^[=+\-@\t\r\n]/ },
  );
  return new Blob(["\uFEFF", data], { type: "text/csv;charset=utf-8" });
}

const yen = (n) =>
  Number.isSafeInteger(n) ? "¥" + n.toLocaleString("en-US") : translate("金额超限");
const width = 827,
  height = 1169,
  margin = 36,
  line = 19;
// Reserve space in both layouts so a per-slide change never moves later rows.
const cutWidth = 66,
  minHeight = 70;
const widths = [193, 174, 84, 82, 80, 57, 85];

function photo(src) {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
    function finish(value) {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      resolve(value);
    }
    const timer = setTimeout(() => {
      finish(null);
      image.removeAttribute("src");
    }, 8000);
    image.onload = () =>
      finish(image.naturalWidth && image.naturalHeight ? image : null);
    image.onerror = () => finish(null);
    image.src = src;
  });
}

function pagePictures(entries, booths) {
  const sources = new Map();
  const urls = new Set();
  for (const { row } of entries) {
    const { boothId } = row;
    if (sources.has(boothId)) continue;
    const b = booths.get(boothId);
    const primary = b?.corporate
      ? b.imageUrl || b.thumbnailUrl
      : b?.thumbnailUrl || b?.imageUrl;
    const list = [primary, b?.secondThumbnailUrl].filter(Boolean);
    sources.set(boothId, list);
    for (const src of list) urls.add(src);
  }
  const loaded = new Map();
  async function load() {
    await Promise.all(
      [...urls].map(async (src) => {
        loaded.set(src, await photo(src));
      }),
    );
    return [...sources.values()].filter(
      (list) => !list.length || list.some((src) => !loaded.get(src)),
    ).length;
  }
  let pending;
  return {
    preload() {
      return (pending ??= load());
    },
    draw(c, boothId, y) {
      const images = sources
        .get(boothId)
        .map((src) => loaded.get(src))
        .filter(Boolean);
      if (!images.length) {
        c.fillStyle = "#8795a7";
        c.font = "14px system-ui";
        c.textAlign = "center";
        c.fillText("—", margin + cutWidth / 2, y + minHeight / 2 + 5);
        return;
      }
      const slot = cutWidth / images.length;
      images.forEach((image, i) => {
        const scale = Math.min(
          (slot - 6) / image.naturalWidth,
          (minHeight - 10) / image.naturalHeight,
        );
        const w = image.naturalWidth * scale,
          h = image.naturalHeight * scale;
        c.drawImage(
          image,
          margin + i * slot + (slot - w) / 2,
          y + (minHeight - h) / 2,
          w,
          h,
        );
      });
    },
  };
}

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

function paginate(c, rows, tr, pictures) {
  const pages = [[]];
  const room = height - 132 - 56; // keep the header and footer free
  let left = room;
  c.font = "14px system-ui";
  for (const row of rows) {
    const boothLines = [
      [row.hall, row.space].filter(Boolean).join(" "),
      row.circle,
    ].filter(Boolean);
    const boothLabel = boothLines.join("\n");
    const cells = [
      boothLabel,
      [row.name, row.bundle, row.limit && tr("限购") + " " + row.limit]
        .filter(Boolean)
        .join("\n"),
      row.requester || "",
      yen(row.price),
      row.purchased + " / " + row.quantity,
      String(row.remaining),
      yen(row.subtotal),
    ].map((text, i) =>
      i < 3 ? wrap(c, text, widths[i] - 12 - (i ? 0 : cutWidth)) : [text],
    );
    const lines = Math.max(...cells.map((a) => a.length));
    // Bound repeated labels so even a page-long name leaves room for new text.
    let continuation;
    // A long bundle description can occupy more than one entire page.
    for (let start = 0; start < lines;) {
      if (left < Math.min(Math.max(minHeight, lines * line + 14), room)) {
        pages.push([]);
        left = room;
      }
      if (start && !continuation) {
        continuation = [
          [tr("（续）"), ...cells[0].slice(0, 3)],
          wrap(c, String(row.name || ""), widths[1] - 12).slice(0, 3),
          cells[2].slice(0, 3),
        ];
      }
      const capacity = Math.floor((left - 14) / line);
      let n = Math.min(lines - start, capacity);
      continuation?.forEach((label, i) => {
        if (cells[i].length - start + label.length > capacity) {
          n = Math.min(n, capacity - label.length);
        }
      });
      const fragment = cells.map((a, i) => [
        ...(continuation?.[i] ?? []),
        ...a.slice(start, start + n),
      ]);
      const used = Math.max(...fragment.map((a) => a.length));
      const h = Math.max(minHeight, used * line + 14);
      // Use the full booth column for plain lists without moving requests
      // between sheets when the user switches pictures on or off.
      if (
        !pictures &&
        !start &&
        n === lines &&
        cells[0].length > boothLines.length
      ) {
        fragment[0] = wrap(c, boothLabel, widths[0] - 12);
      }
      pages.at(-1).push({ row, cells: fragment, h });
      left -= h;
      start += n;
    }
  }
  return pages;
}

// Paginate without allocating a full bitmap per slide. Continuations retain
// the original row reference so the editor can identify the request.
export function purchaseSheets(
  rows,
  { event, day, tr, pictures = false, booths = [] },
) {
  if (!rows.length) return [];
  const measure = document.createElement("canvas").getContext("2d");
  const pages = paginate(measure, rows, tr, pictures);
  const byId = pictures && new Map(booths.map((b) => [b.id, b]));
  const title = tr("购买列表");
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
  function drawCells(c, cells, y, heading = false) {
    let x = margin;
    cells.forEach((lines, i) => {
      const inset = !heading && !i && pictures ? cutWidth : 0;
      x += inset;
      const w = widths[i] - inset;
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
  return pages.map((entries, page) => {
    const cuts = pictures && pagePictures(entries, byId);
    return {
      preload: cuts ? cuts.preload : async () => 0,
      rows: entries.map(({ row }) => row),
      draw(number = page + 1, count = pages.length) {
        const canvas = document.createElement("canvas");
        canvas.width = width * 2;
        canvas.height = height * 2;
        const c = canvas.getContext("2d");
        c.scale(2, 2);
        c.fillStyle = "white";
        c.fillRect(0, 0, width, height);
        c.fillStyle = ink;
        c.textAlign = "left";
        c.font = "bold 24px system-ui";
        c.fillText(title, margin, 54, 420);
        c.textAlign = "right";
        c.font = "bold 16px system-ui";
        c.fillText(event + "   /   Day " + day, width - margin, 54, 280);
        c.textAlign = "left";
        c.font = "14px system-ui";
        c.fillText(summary, margin, 84, width - 2 * margin);
        c.fillStyle = "#e8eff7";
        c.fillRect(margin, 100, width - 2 * margin, 32);
        drawCells(
          c,
          labels.map((label) => [label]),
          100,
          true,
        );
        let y = 132;
        const rule = "#b8c6d7";
        c.fillStyle = rule;
        c.fillRect(margin, 100, width - 2 * margin, 1);
        c.fillRect(margin, y, width - 2 * margin, 1);
        for (const [index, { row, cells, h }] of entries.entries()) {
          if (index % 2) {
            c.fillStyle = "#f4f7fa";
            c.fillRect(margin, y + 1, width - 2 * margin, h - 1);
          }
          if (cuts) cuts.draw(c, row.boothId, y);
          drawCells(c, cells, y);
          y += h;
          c.fillStyle = rule;
          c.fillRect(margin, y, width - 2 * margin, 1);
        }
        let x = margin;
        c.fillRect(x, 100, 1, y - 99);
        for (const w of widths) {
          x += w;
          c.fillRect(x, 100, 1, y - 99);
        }
        c.fillStyle = ink;
        c.font = "12px system-ui";
        c.textAlign = "left";
        c.fillText("CMComp", margin, height - 28);
        c.textAlign = "right";
        c.fillText(number + " / " + count, width - margin, height - 28);
        return canvas;
      },
    };
  });
}

// Draw one A4 page at a time at 200 dpi for the standalone list.
export async function purchasePages(rows, options) {
  const blobs = [];
  for (const sheet of purchaseSheets(rows, options)) {
    await sheet.preload();
    const canvas = sheet.draw();
    try {
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) throw new Error("Purchase page encoding failed");
      blobs.push(blob);
    } finally {
      canvas.width = 0;
    }
  }
  return blobs;
}
