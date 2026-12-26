import assert from "node:assert/strict";
import test from "node:test";
import { scanMenusAI } from "../src/menuSearch.js";
import { incompleteSearch } from "../agent/xMenus.js";

const options = {
  base: "https://api.deepseek.com/v1",
  key: "fixture",
  model: "deepseek-v4-pro",
};
const account = (id) => ({ id, socialUrl: "https://x.com/" + id });

test("blocked profiles yield to untouched handles and names before rotating retries", async () => {
  const booths = ["turn1", "turn2", "turn3"].map(account);
  booths.push({ id: "name", name: "No account" });
  const calls = [],
    reads = [];
  const run = (scope = booths) =>
    scanMenusAI(
      scope,
      "C109",
      options,
      undefined,
      async (_, body) => {
        calls.push(body.handles ?? body.circle);
        return [];
      },
      async (targets) => {
        reads.push(targets.map(({ id }) => id));
        return targets.map(({ id }) => ({
          id,
          status: "blocked",
          candidates: [],
        }));
      },
    );
  assert.deepEqual(
    (await run()).map((r) => r.status),
    ["incomplete", "incomplete", "deferred", "deferred"],
  );
  assert.deepEqual(
    (await run()).map((r) => r.status),
    ["incomplete", "incomplete", "incomplete", "deferred"],
  );
  assert.equal((await run())[3].status, "empty");
  await run();
  await run();
  await run([booths[0]]);
  assert.deepEqual(calls, [["turn1", "turn2"], ["turn3"], "No account"]);
  assert.deepEqual(reads, [
    ["turn1", "turn2"],
    ["turn3"],
    ["turn1", "turn2"],
    ["turn3", "turn1"],
    ["turn1"],
  ]);
});

test("failed grouped names yield to remaining names and stay retryable", async () => {
  const booths = Array.from({ length: 6 }, (_, id) => ({
    id,
    name: "Title" + id,
  }));
  const calls = [];
  const run = () =>
    scanMenusAI(
      booths,
      "C109",
      { base: "https://api.x.ai/v1", key: "fixture", model: "grok-4.7-latest" },
      undefined,
      async (_, body) => {
        calls.push(body.circles ?? body.circle);
        if (calls.length === 1) throw Error(incompleteSearch);
        return [];
      },
    );
  await run();
  await run();
  await run();
  const group = booths.slice(0, 5).map((b) => b.name);
  assert.deepEqual(calls, [group, "Title5", group]);
});

test("a stale image stays visible for this scan without caching a blocked profile", async () => {
  const handle = "oldedition";
  const stale = {
    handle,
    menuUrl: "https://x.com/oldedition/status/123",
    text: "C108 お品書き",
    verified: true,
    images: ["https://pbs.twimg.com/media/old.jpg"],
  };
  const current = {
    ...stale,
    menuUrl: "https://x.com/oldedition/status/456",
    text: "C109 お品書き",
  };
  let searches = 0,
    reads = 0;
  const run = async () =>
    (
      await scanMenusAI(
        [account(handle)],
        "C109",
        options,
        undefined,
        async (route) => {
          if (route === "chat") return { text: "[]" };
          searches++;
          return [stale];
        },
        async () => [
          ++reads === 1
            ? { id: handle, status: "blocked", candidates: [] }
            : { id: handle, status: "ready", candidates: [current] },
        ],
      )
    )[0];
  assert.deepEqual(
    (await run()).candidates.map((p) => p.menuUrl),
    [stale.menuUrl],
  );
  for (let i = 0; i < 2; i++)
    assert.ok(
      (await run()).candidates.some((p) => p.menuUrl === current.menuUrl),
    );
  assert.equal(reads, 2);
  assert.equal(searches, 1);
});

test("a blocked account does not suppress the next circle's official lookup", async () => {
  const booths = [
    account("blockedfirst"),
    {
      id: "official",
      day: 1,
      name: "Next circle",
      space: "ケ54a",
      webId: "123",
    },
  ];
  const calls = [];
  const run = () =>
    scanMenusAI(
      booths,
      "C109",
      options,
      undefined,
      async (route, body) => {
        if (route === "webcatalog") {
          calls.push(route);
          return {
            status: "ready",
            rows: [{ ...booths[1], socialUrl: "https://x.com/nextacct" }],
          };
        }
        calls.push(body.handles);
        return [];
      },
      async (targets) =>
        targets.map(({ id }) => ({ id, status: "blocked", candidates: [] })),
    );
  await run();
  await run();
  assert.deepEqual(calls, [["blockedfirst"], "webcatalog", ["nextacct"]]);
});
