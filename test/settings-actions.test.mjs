import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { parse } from "@babel/parser";

const source = readFileSync(
  new URL("../src/LocalSettings.jsx", import.meta.url),
  "utf8",
);
const component = parse(source, {
  sourceType: "module",
  plugins: ["jsx"],
}).program.body.find(
  (node) => node.declaration?.id?.name === "LocalSettings",
).declaration;
const store = component.body.body.find((node) => node.id?.name === "store");

for (const action of ["onChat", "onExplore", "onScan"]) {
  test(`${action} waits for successful settings persistence before starting`, async () => {
    const calls = [];
    let pending = Promise.withResolvers();
    const context = {
      invalidBase: true,
      section: "storage",
      choose: (section) => calls.push(section),
      requestAnimationFrame: (callback) => callback(),
      baseInput: { current: { focus: () => calls.push("focus") } },
      cache: {},
      value: { model: "new" },
      saveMenuCachePolicy: () => pending.promise,
      save: (value) => calls.push(value.model),
      setSaving: (value) => calls.push(["saving", value]),
      setCacheError: (value) => calls.push(["error", value]),
      editCache() {},
      mark() {},
      say() {},
      [action]: () => calls.push(action),
    };
    const handler = `() => store(${action})`;
    assert.ok(
      source
        .replace(/\s+/g, " ")
        .includes(`disabled={saving} onClick={${handler}}`),
    );
    const click = runInNewContext(
      source.slice(store.start, store.end) + "\n(" + handler + ")",
      context,
    );
    await click();
    assert.deepEqual(calls, ["model", "focus"]);
    calls.length = 0;
    context.invalidBase = false;
    const failed = click();
    assert.deepEqual(calls, [["saving", true]]);
    pending.reject(new Error("cache unavailable"));
    await failed;
    assert.deepEqual(calls, [
      ["saving", true],
      ["error", true],
      ["saving", false],
    ]);
    calls.length = 0;
    pending = Promise.withResolvers();
    const retry = click();
    assert.deepEqual(calls, [["saving", true]]);
    pending.resolve();
    await retry;
    assert.deepEqual(calls, [
      ["saving", true],
      ["error", false],
      ["saving", false],
      "new",
      action,
    ]);
  });
}
