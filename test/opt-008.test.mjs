import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "@babel/parser";

const source = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");

const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });

function findCallback(node, offset, prop) {
  if (!node || typeof node !== "object" || node.end < offset) return;
  if (node.type === "JSXAttribute" && node.name.name === prop)
    return node.value.expression;
  for (const child of Object.values(node)) {
    const callback = findCallback(child, offset, prop);
    if (callback) return callback;
  }
}

// Run the actual JSX callbacks with state setters replaced by a call log.
function handler(start, prop, scope) {
  const offset = source.indexOf(start);
  assert.notEqual(offset, -1);
  const callback = findCallback(ast, offset, prop);
  const code = source.slice(callback.start, callback.end);
  return new Function(...Object.keys(scope), "return (" + code + ")")(
    ...Object.values(scope),
  );
}

function click(n, page = 0, expanded = false) {
  const calls = [];
  const scope = {
    day: 1,
    selectedDay: page === 5 ? null : 1,
    page,
    n,
    companyOrigin: { current: 0 },
    go: (target) => calls.push(["go", target]),
    window: { scrollTo() {} },
    date: (day) => calls.push(["date", day]),
    reset: () => calls.push(["reset"]),
    restoreLibrary: (day) => calls.push(["restore", day]),
  };
  if (expanded) handler("<Venue", "onDay", scope)(n);
  else handler('className="days"', "onClick", scope)();
  return calls;
}

for (const expanded of [false, true]) {
  test(`map day selection preserves filters on repeat (expanded=${expanded})`, () => {
    assert.deepEqual(click(1, 0, expanded), []);
    assert.deepEqual(click(2, 0, expanded), [["date", 2], ["reset"]]);
  });
}

test("day tabs retain library restoration and company navigation", () => {
  assert.deepEqual(click(1, 1), []);
  assert.deepEqual(click(2, 1), [["date", 2], ["reset"], ["restore", 2]]);
  assert.deepEqual(click(1, 5)[0], ["go", 0]);
});
