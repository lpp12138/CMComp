import assert from "node:assert/strict";
import test from "node:test";
import { PageSizes, PDFDocument } from "pdf-lib";
import { mapPdf } from "../src/mapPdf.js";

test("PNG pages retain order and individually fit portrait and landscape A4", async () => {
  // Solid blue 1×2 and 2×1 PNGs.
  const previews = [
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAACCAIAAAAW4yFwAAAADklEQVR4nGNgCP3PAMQACKoCqQYnWNMAAAAASUVORK5CYII=",
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGNgCP0PRAAHVQKpBK/s+wAAAABJRU5ErkJggg==",
  ].map(
    (value) => new Blob([Buffer.from(value, "base64")], { type: "image/png" }),
  );
  const blob = await mapPdf(previews);
  assert.equal(blob.type, "application/pdf");
  const doc = await PDFDocument.load(await blob.arrayBuffer());
  const [width, height] = PageSizes.A4;
  assert.deepEqual(
    doc.getPages().map((page) => page.getSize()),
    [
      { width, height },
      { width: height, height: width },
    ],
  );
  await assert.rejects(mapPdf([]), RangeError);
});
