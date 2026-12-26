import assert from "node:assert/strict";
import test from "node:test";
import { checkImageSize } from "../src/mcpImageSize.js";

test("check compressed dimensions before passing a menu to the bitmap decoder", async () => {
  for (const [width, height, ok] of [
    [6000, 4000, true],
    [6001, 4000, false],
    [16385, 1, false],
    [0, 2, false],
  ]) {
    const png = Buffer.alloc(24);
    png.writeUInt32BE(0x89504e47);
    png.write("IHDR", 12);
    png.writeUInt32BE(width, 16);
    png.writeUInt32BE(height, 20);
    const gif = Buffer.alloc(10);
    gif.write("GIF89a");
    gif.writeUInt16LE(width, 6);
    gif.writeUInt16LE(height, 8);
    const jpeg = Buffer.from([
      255, 216, 255, 225, 0, 4, 255, 192, 255, 194, 0, 11, 8, 0, 0, 0, 0,
    ]);
    jpeg.writeUInt16BE(height, 13);
    jpeg.writeUInt16BE(width, 15);
    for (const bytes of [png, gif, jpeg]) {
      const pending = checkImageSize(new Blob([bytes]));
      if (ok) await pending;
      else await assert.rejects(pending, /size/);
    }
  }
  await assert.rejects(checkImageSize(new Blob(["bad"])));
});

test("WebP canvas and long JPEG metadata cannot hide oversized dimensions", async () => {
  for (const kind of ["VP8 ", "VP8X", "VP8L"]) {
    const buf = Buffer.alloc(30);
    buf.write("RIFF");
    buf.write("WEBP" + kind, 8);
    for (const edge of [1024, 9000]) {
      if (kind === "VP8L")
        buf.writeUInt32LE((edge - 1) | ((edge - 1) << 14), 21);
      else if (kind === "VP8X") {
        buf.writeUIntLE(edge - 1, 24, 3);
        buf.writeUIntLE(edge - 1, 27, 3);
      } else {
        buf.writeUInt16LE(edge, 26);
        buf.writeUInt16LE(edge, 28);
      }
      const pending = checkImageSize(new Blob([buf]));
      if (edge === 1024) await pending;
      else await assert.rejects(pending, /size/);
    }
  }
  const exif = Buffer.alloc(5000);
  exif.writeUInt16BE(5000);
  const jpeg = new Blob([
    Buffer.from([255, 216, 255, 225]),
    exif,
    Buffer.from([255, 192, 0, 11, 8, 32, 0, 32, 0]),
  ]);
  await assert.rejects(checkImageSize(jpeg), /size/);
});
