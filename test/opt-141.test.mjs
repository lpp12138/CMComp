import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { parse } from "@babel/parser";

const source = readFileSync(
  new URL("../src/Buyer.jsx", import.meta.url),
  "utf8",
);
const panel = parse(source, {
  sourceType: "module",
  plugins: ["jsx"],
}).program.body.find((node) => node.declaration?.id?.name === "CirclePanel");

function searchInput(node) {
  if (!node || typeof node !== "object") return;
  if (
    node.type === "JSXOpeningElement" &&
    node.name.name === "input" &&
    node.attributes.some(
      (a) => a.name?.name === "type" && a.value?.value === "search",
    )
  )
    return node;
  for (const child of Object.values(node)) {
    const input = searchInput(child);
    if (input) return input;
  }
}

const handler = searchInput(panel).attributes.find(
  (a) => a.name?.name === "onKeyDown",
).value.expression;

for (const nativeEvent of [
  { isComposing: true, keyCode: 13 },
  { isComposing: false, keyCode: 229 },
]) {
  test(`CirclePanel waits for Enter after IME selection (${nativeEvent.keyCode})`, () => {
    const searches = [];
    const context = {
      keyword: "とう",
      onSearch: (query) => searches.push(query),
    };
    const keyDown = runInNewContext(
      source.slice(handler.start, handler.end),
      context,
    );
    let prevented = 0;
    const preventDefault = () => prevented++;
    keyDown({ key: "Enter", nativeEvent, preventDefault });
    assert.deepEqual(searches, []);
    assert.equal(prevented, 0);

    context.keyword = " 東 ";
    keyDown({
      key: "Enter",
      nativeEvent: { isComposing: false, keyCode: 13 },
      preventDefault,
    });
    assert.deepEqual(searches, ["東"]);
    assert.equal(prevented, 1);
  });
}
