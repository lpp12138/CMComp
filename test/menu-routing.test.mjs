import test from "node:test";
import assert from "node:assert/strict";
import { menuPatch } from "../src/menuDecision.js";
import { scanMenusAI } from "../src/menuSearch.js";
import { resolveSpace } from "../src/layout.js";
const options = {
  base: "https://api.deepseek.com/v1",
  model: "deepseek-v4-pro",
  key: "fixture",
};
const booth = {
  id: "one",
  day: 1,
  space: "A01a",
  hall: "东7",
  name: "月見本舗",
  socialUrl: "https://x.com/moon",
};
const post = {
  handle: "moon",
  verified: true,
  menuUrl: "https://x.com/moon/status/123",
  images: ["https://pbs.twimg.com/media/test.jpg"],
  text: "C109 お品書き 月見本舗 南2 a01a",
};
const signal = new AbortController().signal;
test("different printed case must not bypass review", async () => {
  assert.equal(resolveSpace("A01a", 1).hall, "东7");
  assert.equal(resolveSpace("a01a", 1).hall, "南2");
  const [row] = await scanMenusAI(
    [booth],
    "C109",
    options,
    signal,
    async () => ({ text: "[]" }),
    async () => [{ id: booth.id, candidates: [post] }],
    "reader",
  );

  assert.equal(menuPatch(booth, row.candidates), undefined);
});
test("when the booth day changes, rerun model selection", async () => {
  let calls = 0;
  async function run(day) {
    const b = { ...booth, day, id: "judge" };
    const [row] = await scanMenusAI(
      [b],
      "C109",
      options,
      signal,
      async () => ({ text: ++calls === 1 ? "[1]" : "[]" }),
      async () => [
        {
          id: b.id,
          candidates: [
            { ...post, text: "C109 お品書き 初日", confident: true },
          ],
        },
      ],
      "reader",
    );
    return menuPatch(b, row.candidates);
  }
  assert.ok(await run(1));
  const second = await run(2);
  assert.equal(calls, 2);
  assert.equal(second, undefined);
});
test("separate original links for two booths sharing an account survive refresh", async () => {
  const bs = ["1234", "5678"].map((id, i) => ({
    ...booth,
    id,
    space: "A0" + (i + 1) + "a",
    menuUrl: "https://x.com/moon/status/" + id,
  }));
  const rows = await scanMenusAI(
    bs,
    "C109",
    options,
    signal,
    async (route, data) => {
      if (route === "chat") return { text: "[]" };
      assert.equal(data.links.length, 2);
      return bs.map((b) => ({
        ...post,
        menuUrl: b.menuUrl,
        images: ["https://pbs.twimg.com/media/" + b.id + ".jpg"],
      }));
    },
  );
  const urls = rows.map((r) => r.candidates.map((c) => c.menuUrl));
  assert.ok(bs.every((b, i) => urls[i].includes(b.menuUrl)));
});
test("scan_menus apply should not write wrong block to a marked booth", async () => {
  const { dispatchTool } = await import("../src/agent.js");
  const b = {
    ...booth,
    id: "test-booth",
    marked: true,
    imageUrl: "",
    menuUrl: "",
  };
  const t = { id: "isolated", event: "C109", booths: [b], items: [] };
  const ctx = {
    writable: true,
    isLocal: true,
    t,
    load: async () => {},
    api: async (path, method, data) => {
      if (path === "team") return structuredClone(t);
      assert.equal(path, "booths/" + b.id);
      assert.equal(method, "PATCH");
      Object.assign(b, data);
    },
    scan: (targets, sig) =>
      scanMenusAI(
        targets,
        "C109",
        options,
        sig,
        async () => ({ text: "[]" }),
        async () => [{ id: b.id, candidates: [{ ...post, images: [] }] }],
        "reader",
      ),
  };
  const result = await dispatchTool("scan_menus", { apply: true }, ctx, signal);

  assert.equal(result.updated, 0);
});

test("explicit desk contradictions override model approval", async () => {
  for (const detail of ["a01a", "東7 A01b", "南2 A01a", "2日目 東7 A01a"]) {
    const [row] = await scanMenusAI(
      [booth],
      "C109",
      options,
      signal,
      async () => ({ text: "[1]" }),
      async () => [
        {
          id: booth.id,
          candidates: [
            {
              ...post,
              text: "C109 お品書き 月見本舗 " + detail,
              confident: true,
            },
          ],
        },
      ],
      "reader",
    );
    assert.equal(menuPatch(booth, row.candidates), undefined, detail);
  }
});
