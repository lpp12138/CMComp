import { printStyles } from "./printPaper.js";
import { paintNotes } from "./printNotes.js";
import { renderMap, exportFrame } from "./mapExport.js";
import { mapPdf } from "./mapPdf.js";
import { printHtml } from "./printHtml.js";

export function pageRects({ rect, grid: { cols, rows } }) {
  const w = rect.w / cols,
    h = rect.h / rows;
  return Array.from({ length: cols * rows }, (_, i) => ({
    x: rect.x + (i % cols) * w,
    y: rect.y + Math.floor(i / cols) * h,
    w,
    h,
  }));
}

export function paperCanvas(page, source, index, count) {
  if (page.kind === "list" && source.list)
    return source.list.draw(index + 1, count);
  const canvas = document.createElement("canvas");
  const { w, h } = exportFrame(page.rect, 0, page.edge).size;
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext("2d");
  c.fillStyle = "white";
  c.fillRect(0, 0, w, h);
  return canvas;
}

// Keep text coordinates on the same page even if an automatic label margin
// changes the map bounds. The preview uses the same centered fit.
export function fitPage(image, page) {
  const { w, h } = exportFrame(page.rect, page.floor, page.edge).size;
  if (image.w === w && image.h === h) return image.canvas;
  const canvas = paperCanvas(page, {});
  const scale = Math.min(w / image.w, h / image.h);
  const left = (w - image.w * scale) / 2,
    top = (h - image.h * scale) / 2;
  canvas
    .getContext("2d")
    .drawImage(image.canvas, left, top, image.w * scale, image.h * scale);
  for (const m of image.marks || []) {
    m.x = (left + m.x * image.w * scale) / w;
    m.y = (top + m.y * image.h * scale) / h;
  }
  image.canvas.width = 0;
  return canvas;
}

export async function exportPlan(sheets, format, context, report, signal) {
  const pages = [];
  const total = sheets.length;
  let omitted = 0,
    missing = 0;
  for (const [i, page] of sheets.entries()) {
    signal.throwIfAborted();
    report(i + 1, total);
    await new Promise((resolve) => setTimeout(resolve, 0));
    signal.throwIfAborted();
    const image =
      page.kind === "map"
        ? await renderMap(page.source.options, page.rect, page.edge, {
            preview: true,
            positions: page.positions,
            interactive: format === "html",
          })
        : null;
    if (page.source.list) missing += await page.source.list.preload();
    let canvas = image?.canvas;
    let blob;
    try {
      signal.throwIfAborted();
      canvas = image
        ? fitPage(image, page)
        : paperCanvas(page, page.source, i, total);
      paintNotes(canvas, page.notes);
      blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      signal.throwIfAborted();
    } finally {
      if (canvas) canvas.width = 0;
    }
    if (!blob) throw new Error("PNG encoding failed");
    omitted += image?.omitted || 0;
    missing += image?.missing || 0;
    pages.push({ blob, marks: image?.marks, title: page.title });
  }
  signal.throwIfAborted();
  let blob,
    ext = format;
  if (format === "print") await printPages(pages, signal, context.paper);
  else if (format === "pdf")
    blob = await mapPdf(
      pages.map((p) => p.blob),
      context.paper,
      signal,
    );
  else if (format === "html") blob = await printHtml(pages, context);
  else if (total === 1) blob = pages[0].blob;
  else {
    const { zipSync } = await import("fflate");
    const files = {};
    for (const [i, p] of pages.entries()) {
      signal.throwIfAborted();
      files[String(i + 1).padStart(3, "0") + ".png"] = new Uint8Array(
        await p.blob.arrayBuffer(),
      );
    }
    signal.throwIfAborted();
    ext = "zip";
    blob = new Blob([zipSync(files, { level: 0 })], {
      type: "application/zip",
    });
  }
  signal.throwIfAborted();
  return { blob, ext, omitted, missing };
}

// Print all pages in a single job, preserving mixed orientations.
async function printPages(pages, signal, paper) {
  const frame = document.createElement("iframe");
  frame.style.cssText =
    "position:fixed;left:-10000px;width:1px;height:1px;border:none";
  document.body.append(frame);
  const doc = frame.contentDocument;
  const style = doc.createElement("style");
  style.textContent = printStyles(paper);
  doc.head.append(style);
  const urls = [];
  function cleanup() {
    frame.remove();
    urls.forEach((url) => URL.revokeObjectURL(url));
  }
  try {
    for (const { blob } of pages) {
      signal.throwIfAborted();
      const img = doc.createElement("img");
      img.src = URL.createObjectURL(blob);
      urls.push(img.src);
      doc.body.append(img);
      await img.decode();
      img.className = img.naturalWidth > img.naturalHeight ? "wide" : "tall";
    }
    signal.throwIfAborted();
    frame.contentWindow.onafterprint = () => setTimeout(cleanup, 500);
    frame.contentWindow.print();
  } catch (e) {
    cleanup();
    throw e;
  }
}
