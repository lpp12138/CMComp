import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformWithOxc } from "vite";

const source = readFileSync(
  new URL("../src/main.jsx", import.meta.url),
  "utf8",
);
const start = source.lastIndexOf("<select", source.indexOf('name="boothId"'));
const { code } = await transformWithOxc(
  "const control = " +
    source.slice(start, source.indexOf("</select>", start) + 9),
  "control.jsx",
  { jsx: { runtime: "classic" } },
);
const render = new Function(
  "React",
  "b",
  "day",
  "todays",
  "extra",
  "select",
  code + "\nreturn control",
);
const submit = source.slice(
  source.indexOf("function submit(e)"),
  source.indexOf('if (modal === "修改 Circle 收藏" && officialEdit)'),
);
const first = { id: "a", day: 1 },
  company = { id: "c", day: 1 };

test("An unavailable booth leaves the purchase select empty and required", () => {
  for (const b of [undefined, { id: "b", day: 2 }, first, company]) {
    const html = renderToStaticMarkup(
      render(React, b, 1, [first], [company], () => {}),
    );
    assert.match(html, /required=""/);
    const target = b?.day === 1 ? b.id : "";
    assert.ok(
      html
        .replace(' disabled=""', "")
        .includes('value="' + target + '" selected=""'),
      html,
    );
  }
});

test("Purchase submit rejects fallback, stale and mismatched IDs before writes", () => {
  for (const modal of ["添加物品", "编辑物品"]) {
    for (const [b, id, valid] of [
      [undefined, "a", false],
      [first, "", false],
      [first, "c", false],
      [{ id: "b", day: 2 }, "b", false],
      [first, "a", true],
      [company, "c", true],
    ]) {
      const deps = {
        b,
        day: 1,
        modal,
        form: true,
        fail: () => false,
        FormData: class extends URLSearchParams {},
      };
      const check = new Function(
        ...Object.keys(deps),
        submit + "return true; } return submit;",
      )(...Object.values(deps));
      assert.equal(
        check({
          preventDefault() {},
          nativeEvent: {},
          currentTarget: { boothId: id },
        }),
        valid,
      );
    }
  }
});
