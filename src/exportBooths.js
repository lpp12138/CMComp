import { isPrintMark } from "./printMarks.js";
import { deskSlots } from "./deskSlots.js";
import { progressLabels } from "./progress.js";

// Canvas export cannot capture Venue's DOM tiles. Leave the coloured rim and
// small-scale desk numbers from draw() in place, then add the visible details.
function loadPhoto(src, deadline) {
  if (Date.now() >= deadline) return null;
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
    const timer = setTimeout(() => {
      image.removeAttribute("src");
      finish(null);
    }, deadline - Date.now());
    function finish(value) {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      resolve(value);
    }
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = src;
  });
}

function drawTile(c, { x, y, w, h, lines }, images) {
  const photos = images.filter(Boolean);
  if (!lines.length && !photos.length) return;
  const font = Math.min(
    17,
    Math.max(8, Math.floor(w / 5)),
    Math.floor(h / (1.2 * (lines.length + (photos.length ? 2 : 0)))),
  );
  const pitch = Math.ceil(font * 1.15);
  const imageHeight = photos.length ? h - pitch * lines.length : 0;
  c.fillStyle = "#fff";
  c.fillRect(x, y, w, h);
  photos.forEach((image, i) => {
    const width = w / photos.length;
    const scale = Math.min(
      width / image.naturalWidth,
      imageHeight / image.naturalHeight,
    );
    const dw = image.naturalWidth * scale,
      dh = image.naturalHeight * scale;
    c.drawImage(
      image,
      x + width * (i + 0.5) - dw / 2,
      y + (imageHeight - dh) / 2,
      dw,
      dh,
    );
  });
  c.fillStyle = "#172b45";
  c.font = "600 " + font + "px system-ui,sans-serif";
  const top = y + (h + imageHeight - pitch * lines.length) / 2;
  lines.forEach((line, i) => {
    const width = w - 1;
    c.fillText(line, x + w / 2, top + pitch * (i + 0.5), width);
  });
}

export async function paintBooths(
  canvas,
  { camera, size, layers, marked, tables, pixelRatio = 1, tr = (s) => s },
) {
  const c = canvas.getContext("2d");
  const { k } = camera;
  const tiles = [];
  for (const p of tables) {
    const rows = marked.get(p.code);
    const corporate = p.cell.corporate;
    const px = Math.min(p.w, p.h) * k;
    if (!rows?.length || (corporate && !layers.companies) || px < 24) continue;
    const slots = !corporate && deskSlots(rows);
    const groups = slots ? slots.map((b) => (b ? [b] : [])) : [rows];
    const width = (p.w * k) / groups.length;
    const inset = Math.min(4, Math.max(1, width * 0.055));
    groups.forEach((group, i) => {
      const [first] = group;
      if (!first) return;
      const side = slots
        ? i
          ? "b"
          : "a"
        : first.secondThumbnailUrl || /ab$/i.test(first.space)
          ? "ab"
          : "";
      const label =
        layers.markedNumbers && !group.some(isPrintMark)
          ? ""
          : (layers.numbers
              ? width < 36 && !corporate
                ? p.code.slice(-2)
                : p.code
              : "") + (layers.ab ? side : "");
      const count = group.reduce((n, b) => n + (b.quantity || 0), 0);
      const flags = [
        layers.star && group.some((b) => b.marked) && "★",
        layers.seen && group.some((b) => b.seen) && "✓",
        layers.qty && count && "×" + count,
        layers.team && group.some((b) => b.team) && "●",
      ]
        .filter(Boolean)
        .join("");
      const status =
        layers.progress &&
        group
          .filter(
            (b) =>
              !b.catalog ||
              b.marked ||
              b.hasItems ||
              b.progressAt ||
              b.owner ||
              b.team ||
              (b.progress && b.progress !== "pending"),
          )
          .map((b) => {
            const key = b.progress || "pending";
            return width < 40
              ? { pending: "○", queued: "◷", bought: "☑", other: "!" }[key] ||
                  "○"
              : tr(progressLabels[key] || progressLabels.pending);
          })
          .join(" ");
      const name =
        px >= 38 &&
        (corporate ? layers.companyNames : layers.names) &&
        group.map((b) => b.name).join(" / ");
      const note =
        px >= 60 &&
        [
          layers.editor && (first.progressBy || first.owner),
          layers.note && first.note,
        ]
          .filter(Boolean)
          .join(" · ");
      const urls = [];
      if (px >= 64 && (corporate ? layers.companyMenus : layers.thumbnails)) {
        for (const row of group.slice(0, 2)) {
          const src = corporate
            ? row.imageUrl || row.thumbnailUrl
            : row.thumbnailUrl || row.imageUrl;
          if (src) urls.push(src);
        }
        if (group.length === 1 && first.secondThumbnailUrl)
          urls.push(first.secondThumbnailUrl);
      }
      if (!flags && !status && !name && !note && !urls.length) return;
      // Only abbreviate free text. A shortened desk number or quantity can
      // misdirect the shopper even if the remaining text fits comfortably.
      const abbreviate = (text) => {
        if (!text) return "";
        const chars = Array.from(text);
        const limit = Math.max(4, Math.floor(width / 8));
        return chars.length > limit
          ? chars.slice(0, limit - 1).join("") + "…"
          : text;
      };
      tiles.push({
        x: size.w / 2 + (p.x - camera.x - p.w / 2) * k + i * width + inset,
        y: size.h / 2 + (p.y - camera.y - p.h / 2) * k + inset,
        w: width - 2 * inset,
        h: p.h * k - 2 * inset,
        lines: [
          label,
          flags,
          status,
          abbreviate(name),
          abbreviate(note),
        ].filter(Boolean),
        urls,
      });
    });
  }
  let missing = 0;
  const deadline = Date.now() + 8000;
  c.save();
  try {
    c.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    c.textAlign = "center";
    c.textBaseline = "middle";
    // Bound the number of full-resolution menus decoded at once.
    for (let i = 0; i < tiles.length; i += 8) {
      const batch = tiles.slice(i, i + 8);
      const images = await Promise.all(
        batch.map((tile) =>
          Promise.all(tile.urls.map((src) => loadPhoto(src, deadline))),
        ),
      );
      batch.forEach((tile, index) => {
        missing += images[index].filter((img) => !img).length;
        drawTile(c, tile, images[index]);
      });
    }
  } finally {
    c.restore();
  }
  return missing;
}
