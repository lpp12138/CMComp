import { renderMap } from "./mapExport.js";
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

// Each click captures one immutable draft. Render one page at a time, retaining
// compressed output rather than a full-size canvas per page.
export async function exportPlan(sheets, format, context, report, signal) {
  const pages = [];
  const total = sheets.reduce((n, s) => n + s.grid.rows * s.grid.cols, 0);
  let omitted = 0,
    missing = 0;
  for (const sheet of sheets) {
    for (const rect of pageRects(sheet)) {
      signal.throwIfAborted();
      report(pages.length + 1, total);
      await new Promise((resolve) => setTimeout(resolve, 0));
      const page = await renderMap(sheet.options, rect, sheet.options.edge, {
        interactive: format === "html",
      });
      omitted += page.omitted;
      missing += page.missing;
      pages.push({ ...page, title: sheet.title });
    }
  }
  signal.throwIfAborted();
  let blob,
    ext = format;
  if (format === "pdf") blob = await mapPdf(pages.map((p) => p.blob));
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
    ext = "zip";
    blob = new Blob([zipSync(files, { level: 0 })], {
      type: "application/zip",
    });
  }
  return { blob, ext, omitted, missing };
}
