import test from "node:test";
import assert from "node:assert/strict";
import { menuSearch } from "../agent/menuSearch.js";
import { scanMenusAI } from "../src/menuSearch.js";
import { menuPatch } from "../src/menuDecision.js";
import { assessMenus, conflictingMenu, exactMenu } from "../agent/assess.js";

const options = {
  base: "https://api.x.ai/v1",
  key: "fixture",
  model: "grok-4.7-latest",
};
const image = "https://pbs.twimg.com/media/test.jpg";
const booth = {
  id: 1,
  name: "花畑",
  space: "A01a",
  hall: "东7",
  socialUrl: "https://x.com/garden",
};

test("mixed Grok citations recover missing authors only from matching originals", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    if (!String(url).includes("tweet-result"))
      return Response.json({
        citations: [
          "https://x.com/garden/status/11",
          "https://x.com/i/status/22",
          "https://x.com/i/status/33",
          "https://x.com/forest/status/44",
        ],
        output: [
          {
            type: "message",
            content: [
              { type: "output_text", text: "https://x.com/garden/status/11" },
            ],
          },
        ],
      });
    const id = new URL(url).searchParams.get("id");
    calls.push(id);
    return Response.json({
      id_str: id,
      user: {
        screen_name: { 11: "garden", 22: "snow", 33: "outsider", 44: "forest" }[
          id
        ],
      },
      text: "C109 お品書き",
      photos: [{ url: image }],
    });
  });
  const posts = await menuSearch({
    ...options,
    event: "C109",
    handles: ["garden", "snow", "forest"],
  });
  assert.deepEqual(posts.map((p) => p.handle).sort(), [
    "forest",
    "garden",
    "snow",
  ]);
  assert.equal(calls.length, 4);
});

test("rank current menus ahead of old, pending and negated posts even without a model decision", async () => {
  const texts = [
    "C108 お品書き",
    "C109 お品書きはまだです",
    "C109 お品書きを作る余裕がない",
    "C109 お品書きです",
  ];
  const [row] = await scanMenusAI(
    [booth],
    "C109",
    options,
    undefined,
    async (route) =>
      route === "chat"
        ? { text: "[]" }
        : texts.map((text, i) => ({
            text,
            menuUrl: "https://x.com/garden/status/" + i,
            verified: true,
            handle: "garden",
            images: [image],
          })),
  );
  assert.equal(row.candidates[0].text, texts.at(-1));
  assert.equal(row.candidates.length, 4);
  assert.equal(menuPatch(booth, row.candidates), undefined);
});

test("model preference reorders review-only candidates without granting write permission", async () => {
  const [row] = await scanMenusAI(
    [booth],
    "C109",
    options,
    undefined,
    async (route) =>
      route === "chat"
        ? { text: "[2]" }
        : ["C109 お品書き A", "C109 お品書き B"].map((text, i) => ({
            text,
            menuUrl: "https://x.com/garden/status/" + i,
            images: [],
          })),
    undefined,
    "name",
  );
  assert.equal(row.candidates[0].text, "C109 お品書き B");
  assert.equal(menuPatch(booth, row.candidates), undefined);
});

test("quoted blocks, wrong desks and explicit absence of a menu", () => {
  const post = (text) => ({
    text: "C109 花畑 お品書き " + text,
    images: [image],
  });
  assert.ok(exactMenu(post("東7「A」ブロック－01a"), booth, "C109"));
  for (const desk of ["東7“B”02b", "東7 B02b", "東7「A」01b", "東7 A01B"])
    assert.ok(conflictingMenu(post(desk), booth), desk);
  for (const text of ["は作ってません", "とか作る余裕無い", "はなしです"])
    assert.equal(exactMenu(post(text + " A01a"), booth, "C109"), false, text);
});

test("hall and block conflicts require review even without a seat suffix", () => {
  const target = { ...booth, hall: "東1", space: "A-12a" };
  for (const [location, confident] of [
    ["東1 B-34", false],
    ["東１ホール「Ｂ」ブロック－３４", false],
    ["東1 B-12", false],
    ["東1 A-12 新刊 B5", true],
    ["東1 B5", true],
  ]) {
    const candidate = {
      text: `C110 ${location} お品書き`,
      images: [image],
      menuUrl: "https://x.com/garden/status/1",
    };
    const [row] = assessMenus(
      { booths: [target], event: "C110" },
      [{ id: target.id, candidates: [candidate] }],
      () => ["x", "garden"],
    );
    assert.equal(row.candidates[0].confident, confident, location);
    if (!confident)
      assert.equal(menuPatch(target, row.candidates), undefined, location);
  }
});

test("empty web hits fall back only for missing accounts in this batch, then reuse the result", async () => {
  const targets = ["found", "miss", "later"].map((handle, id) => ({
    id,
    socialUrl: "https://x.com/" + handle,
  }));
  const searches = [],
    reads = [];
  const make = (handle) => ({
    handle,
    text: "C109 お品書き",
    images: [image],
    menuUrl: "https://x.com/" + handle + "/status/87",
    verified: true,
  });
  const run = () =>
    scanMenusAI(
      targets,
      "C109",
      {
        base: "https://api.deepseek.com/v1",
        model: "deepseek-v4-pro",
        key: "fixture",
      },
      undefined,
      async (route, body) => {
        if (route === "chat") return { text: "[1,2]" };
        searches.push(body.handles);
        return body.handles.includes("found") ? [make("found")] : [];
      },
      async (bs) => {
        reads.push(bs.map((b) => b.id));
        return bs.map((b) => ({
          id: b.id,
          candidates: [
            make("wrong"),
            { ...make("miss"), handle: undefined, verified: undefined },
          ],
        }));
      },
    );
  const first = await run();
  assert.deepEqual(
    first.map((r) => r.status),
    ["ready", "ready", "deferred"],
  );
  assert.deepEqual(
    first[1].candidates.map((p) => p.menuUrl),
    [make("miss").menuUrl],
  );
  assert.equal(menuPatch(targets[1], first[1].candidates)?.imageUrl, image);
  const second = await run();
  assert.deepEqual(
    second.map((r) => r.status),
    ["ready", "ready", "empty"],
  );
  assert.deepEqual(searches, [["found", "miss"], ["later"]]);
  assert.deepEqual(reads, [[1], [2]]);
});

test("unreadable excerpts are replaced only by matching profile originals, with no duplicate or guessed image", async () => {
  const b = { ...booth, id: "retry", socialUrl: "https://x.com/retry" };
  const lead = {
    handle: "retry",
    menuUrl: "https://x.com/retry/status/901",
    text: "C109 お品書き 摘要",
    verified: false,
    images: [],
  };
  const original = {
    menuUrl: "https://twitter.com/retry/status/901?s=20",
    text: "C109 お品書き 原文",
    images: [image],
  };
  const [row] = await scanMenusAI(
    [b],
    "C109",
    options,
    undefined,
    async (route) =>
      route === "chat"
        ? { text: "[1]" }
        : [
            lead,
            {
              ...lead,
              menuUrl: "https://x.com/retry/status/902",
              text: "C108 お品書き",
            },
          ],
    async () => [{ id: b.id, candidates: [original] }],
  );
  assert.equal(row.candidates.length, 2);
  assert.equal(row.candidates[0].text, original.text);
  assert.equal(row.candidates[1].verified, false);
  assert.deepEqual(menuPatch(b, row.candidates), {
    id: b.id,
    menuUrl: original.menuUrl,
    imageUrl: image,
  });
});

test("an old edition alone cannot suppress profile recovery, and cancelling it leaves the search retryable", async () => {
  const b = { id: "winter", socialUrl: "https://x.com/winter" };
  const old = {
    handle: "winter",
    menuUrl: "https://x.com/winter/status/1",
    verified: true,
    images: [image],
    text: "C108 お品書き",
  };
  const ctrl = new AbortController();
  let searches = 0;
  const request = async (route) => {
    if (route === "chat") return { text: "[1]" };
    searches++;
    return [old];
  };
  await assert.rejects(
    scanMenusAI([b], "C109", options, ctrl.signal, request, async () => {
      ctrl.abort();
      return [];
    }),
    { name: "AbortError" },
  );
  const [row] = await scanMenusAI(
    [b],
    "C109",
    options,
    undefined,
    request,
    async () => [
      {
        id: b.id,
        candidates: [
          {
            ...old,
            menuUrl: "https://x.com/winter/status/2",
            text: "C109 お品書き",
          },
        ],
      },
    ],
  );
  assert.equal(searches, 2);
  assert.equal(row.candidates[0].text, "C109 お品書き");
  assert.equal(row.candidates[1].confident, false);
});
