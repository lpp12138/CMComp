import assert from "node:assert/strict";
import { test } from "node:test";
import { paintPurchases } from "../src/purchaseLabels.js";

function fixture(blocked) {
  const boxes = [],
    text = [],
    leaders = [];
  const context = {
    getImageData(left, top, width, height) {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const i = 4 * (y * width + x);
          if (blocked(x + left, y + top)) data[i + 3] = 255;
          else if (x > 300) data.fill(255, i, i + 4);
        }
      return { data };
    },
    save() {},
    restore() {},
    setTransform() {},
    beginPath() {},
    stroke() {},
    fill() {},
    lineTo() {},
    moveTo(x, y) {
      leaders.push([x, y]);
    },
    measureText(t) {
      return { width: Array.from(t).length * 13 };
    },
    roundRect(x, y, w, h) {
      boxes.push({ x, y, w, h });
    },
    fillText(t) {
      text.push(t);
    },
  };
  return {
    canvas: { width: 600, height: 420, getContext: () => context },
    boxes,
    text,
    leaders,
  };
}
const item = {
  x: 300,
  y: 200,
  title: "ア02b",
  lines: ["新刊セット ×2", "既刊 ×1"],
};
test("purchase labels use vacant space, keep leaders at the desks and skip off-screen anchors", () => {
  const { canvas, boxes, text, leaders } = fixture(
    (x, y) => (x > 195 && x < 410) || y > 300,
  );
  const near = { ...item, x: 299, title: "ア02a" };
  assert.deepEqual(paintPurchases(canvas, [item, near, { ...item, x: -1 }]), {
    placed: 2,
    omitted: 0,
  });
  assert.equal(
    text.join(""),
    [item.title, ...item.lines, near.title, ...near.lines].join(""),
  );
  assert.deepEqual(leaders, [
    [300, 200],
    [299, 200],
  ]);
  for (const { x, y, w, h } of boxes) {
    assert.ok((x + w <= 195 || x >= 410) && y + h <= 300);
    assert.ok(x > 0 && y > 0 && x + w < canvas.width);
  }
  const [a, b] = boxes;
  assert.ok(
    a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y,
  );
});
test("long Unicode lines wrap without losing the quantity, crowded plans report omissions", () => {
  const { canvas, text } = fixture(() => false);
  const product = "同人誌とアクリルスタンドのセット✨ ×12";
  assert.deepEqual(paintPurchases(canvas, [{ ...item, lines: [product] }]), {
    placed: 1,
    omitted: 0,
  });
  assert.ok(text.length > 2);
  assert.equal(text.slice(1).join(""), product);
  const full = fixture(() => true);
  assert.deepEqual(paintPurchases(full.canvas, [item]), {
    placed: 0,
    omitted: 1,
  });
  assert.deepEqual(full.boxes, []);
});

test("retry displaced labels in a reserved gutter, connecting at the desk edge", () => {
  const { canvas, boxes, leaders } = fixture((x, y) => y < 320);
  const a = { ...item, y: 80, halfW: 16, halfH: 12 };
  const unplaced = [];
  assert.deepEqual(paintPurchases(canvas, [a], { unplaced }), {
    placed: 0,
    omitted: 1,
  });
  assert.equal(unplaced[0], a);
  assert.deepEqual(
    paintPurchases(canvas, unplaced, {
      extended: true,
      gutter: { x: 0, y: 320, w: 600, h: 100 },
    }),
    { placed: 1, omitted: 0 },
  );
  assert.ok(boxes[0].y >= 320);
  assert.equal(leaders[0][1], 92);
});
