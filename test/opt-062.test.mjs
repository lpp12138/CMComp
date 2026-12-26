import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "@babel/parser";

// Exercise the pane's JSX handlers directly without a device or a browser.
const source = readFileSync(
  new URL("../src/MenuZoom.jsx", import.meta.url),
  "utf8",
);
const { program } = parse(source, { sourceType: "module", plugins: ["jsx"] });
const body = program.body.find(
  (node) => node.declaration?.id?.name === "MenuZoom",
).declaration.body.body;
const dialog = body.find((node) => node.type === "ReturnStatement").argument;
const attrs = dialog.children.find((node) =>
  node.openingElement?.attributes.some(
    (a) => a.value?.value === "mr-zoom-pane",
  ),
).openingElement.attributes;

test("MenuZoom ignores a third contact until a pinch slot is released and a new contact starts", () => {
  const captured = [];
  const pane = {
    clientWidth: 320,
    clientHeight: 480,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: (id) => captured.push(id),
  };
  const points = new Map();
  function handler(name) {
    const { start, end } = attrs.find((a) => a.name.name === name).value
      .expression;
    return Function(
      "b",
      "pane",
      "fingers",
      "tap",
      "return " + source.slice(start, end),
    )(
      { imageUrl: "poster.svg" },
      { current: pane },
      { current: points },
      { current: null },
    );
  }
  const down = handler("onPointerDown");
  const lost = handler("onLostPointerCapture");
  const touch = (pointerId) =>
    down({
      pointerId,
      button: 0,
      clientX: pointerId * 20,
      clientY: 50,
      target: { closest: () => null },
    });
  touch(1);
  touch(2);
  touch(3);
  assert.deepEqual([...points.keys()], [1, 2]);
  assert.deepEqual(captured, [1, 2]);
  lost({ pointerId: 1 });
  assert.deepEqual([...points.keys()], [2]);
  touch(4);
  assert.deepEqual([...points.keys()], [2, 4]);
  assert.deepEqual(captured, [1, 2, 4]);
});
