import assert from "node:assert/strict";
import test from "node:test";
import { purchaseSheets } from "../src/purchaseExport.js";

test("continued shopping sheets identify the request and preserve each detail exactly once", (t) => {
  globalThis.document = {
    createElement() {
      const body = [];
      const context = {
        scale() {},
        fillRect() {},
        measureText: (s) => ({ width: s.length * 14 }),
        fillText(s, x, y) {
          if (y > 132 && y < 1141) {
            assert.ok(y < 1113, "row must end above the footer");
            body.push(s);
          }
        },
      };
      return { body, getContext: () => context };
    },
  };
  t.after(() => delete globalThis.document);
  const details = Array.from({ length: 146 }, (_, i) => "part" + i);
  const row = {
    boothId: "east",
    hall: "东",
    space: "A01",
    circle: "社团",
    name: "新刊",
    requester: "阿明",
    bundle: details.join("\n"),
    limit: "2",
    price: 700,
    quantity: 2,
    purchased: 1,
    remaining: 1,
    subtotal: 1400,
    spent: 700,
  };
  const tr = (s) => (s === "（续）" ? "(cont.)" : s);
  for (const pictures of [false, true]) {
    const sheets = purchaseSheets([row], { event: "C", day: 1, tr, pictures });
    assert.equal(sheets.length, 3);
    const pages = sheets.map((sheet) => sheet.draw().body);
    pages.forEach((body, i) => {
      for (const label of ["东 A01", "社团", "新刊", "阿明"]) {
        assert.ok(
          body.includes(label),
          "missing " + label + " on page " + (i + 1),
        );
      }
      assert.equal(body.includes("(cont.)"), i > 0);
    });
    assert.deepEqual(
      pages.flat().filter((s) => s.startsWith("part")),
      details,
    );
    assert.equal(pages.flat().filter((s) => s === "限购 2").length, 1);
    assert.equal(pages.flat().filter((s) => s === "¥1,400").length, 1);
  }
});
