import assert from "node:assert/strict";
import test from "node:test";
import { printHtml } from "../src/printHtml.js";

test("HTML export serializes each page before reading the next image", async () => {
  const sequence = [];
  const titles = ["</script>東", "西", "南"];
  const pages = titles.map((title, i) => ({
    title: {
      toJSON() {
        sequence.push("serialize " + i);
        return title;
      },
    },
    blob: {
      async arrayBuffer() {
        sequence.push("read " + i);
        return new Uint8Array([i]).buffer;
      },
    },
  }));
  const html = await (await printHtml(pages, { event: "</script>" })).text();
  assert.deepEqual(sequence, [
    "read 0",
    "serialize 0",
    "read 1",
    "serialize 1",
    "read 2",
    "serialize 2",
  ]);
  assert.equal(html.match(/<\/script>/gi).length, 1);
  const data = JSON.parse(
    html.slice(html.lastIndexOf(")({") + 2, html.lastIndexOf(")</script>")),
  );
  assert.equal(data.title, "</script>");
  assert.deepEqual(
    data.pages,
    titles.map((title, i) => ({
      title,
      src: "data:image/png;base64," + Buffer.from([i]).toString("base64"),
      marks: [],
    })),
  );
});
