import { marginMM, paperBox } from "./printPaper.js";
// Map and shopping previews have opaque backgrounds. Compress RGB strips to
// avoid retaining several full RGBA buffers while processing 4096px images.
async function compressRgb(bitmap, signal) {
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = 128;
  const ctx = canvas.getContext("2d", {
    alpha: false,
    willReadFrequently: true,
  });
  let y = 0;
  const strips = new ReadableStream({
    pull(controller) {
      signal?.throwIfAborted();
      const height = Math.min(canvas.height, bitmap.height - y);
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, height);
      ctx.drawImage(bitmap, 0, -y);
      const { data } = ctx.getImageData(0, 0, canvas.width, height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) {
        data[n++] = data[i];
        data[n++] = data[i + 1];
        data[n++] = data[i + 2];
      }
      controller.enqueue(new Uint8Array(data.buffer, 0, n));
      y += height;
      if (y === bitmap.height) controller.close();
    },
  });
  try {
    const stream = strips.pipeThrough(new CompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } finally {
    canvas.width = 0;
    bitmap.close();
  }
}

export async function mapPdf(pages, paper = "A4", signal) {
  signal?.throwIfAborted();
  if (!pages.length) throw new RangeError("No pages to export");
  const { PDFDocument, drawImage, degrees } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const points = (mm) => Math.round(((mm * 72) / 25.4) * 100) / 100;
  const margin = points(marginMM);
  for (const png of pages) {
    signal?.throwIfAborted();
    const native =
      typeof document !== "undefined" &&
      typeof createImageBitmap === "function" &&
      typeof CompressionStream === "function";
    const image = native
      ? await createImageBitmap(png)
      : await pdf.embedPng(await png.arrayBuffer());
    const { width, height } = image;
    const box = paperBox(paper, width > height);
    const w = points(box.width),
      h = points(box.height);
    const scale = Math.min((w - 2 * margin) / width, (h - 2 * margin) / height);
    const page = pdf.addPage([w, h]);
    const fit = {
      x: (w - width * scale) / 2,
      y: (h - height * scale) / 2,
      width: width * scale,
      height: height * scale,
    };
    if (!native) {
      page.drawImage(image, fit);
      await image.embed();
      continue;
    }
    const stream = pdf.context.stream(await compressRgb(image, signal), {
      Type: "XObject",
      Subtype: "Image",
      Filter: "FlateDecode",
      Width: width,
      Height: height,
      BitsPerComponent: 8,
      ColorSpace: "DeviceRGB",
    });
    const name = page.node.newXObject("Image", pdf.context.register(stream));
    page.pushOperators(
      ...drawImage(name, {
        ...fit,
        rotate: degrees(0),
        xSkew: degrees(0),
        ySkew: degrees(0),
      }),
    );
  }
  signal?.throwIfAborted();
  const bytes = await pdf.save();
  signal?.throwIfAborted();
  return new Blob([bytes], { type: "application/pdf" });
}
