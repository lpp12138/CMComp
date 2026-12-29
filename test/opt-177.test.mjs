import { catalogSearchUrl } from "../src/directoryUrl.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { runInNewContext } from "node:vm";

const source = readFileSync(
  new URL("../extension/catalog.js", import.meta.url),
  "utf8",
);
const chat = { action: "search", chat: true, query: "assistant" };
const manual = { action: "search", directory: true, query: "directory" };

function worker(blocked, firstCreation) {
  const gate = Promise.withResolvers(),
    starts = [],
    tabs = new Map(),
    saved = {};
  let response;
  const chrome = {
    webRequest: {
      onCompleted: {
        addListener(fn) {
          response = fn;
        },
      },
    },
    storage: {
      session: {
        async get() {
          return { ...saved };
        },
        async set(data) {
          Object.assign(saved, data);
        },
      },
    },
    tabs: {
      async create({ url }) {
        const tab = { id: tabs.size + 1, url, status: "complete" };
        tabs.set(tab.id, tab);
        if (tab.id === 1 && firstCreation) await firstCreation;
        return tab;
      },
      async update(id, patch) {
        return Object.assign(tabs.get(id), patch);
      },
      async get(id) {
        return tabs.get(id);
      },
      async query() {
        return [...tabs.values()];
      },
    },
    scripting: {
      async executeScript({ target, func }) {
        if (func !== env.readCards) return [{ result: true }];
        const query = new URL(tabs.get(target.tabId).url).searchParams.get(
          "keyword",
        );
        starts.push(query);
        if (query === blocked) await gate.promise;
        return [{ result: { cards: [], total: 0, exhausted: true } }];
      },
    },
  };
  const env = {
    catalogSearchUrl,
    chrome,
    URL,
    setTimeout,
    readCards() {},
    catalogPanel() {},
    parseCard() {},
    directoryPaint() {},
    directorySize: 60,
  };
  runInNewContext(source, env);
  return {
    run: env.cmcompCatalog,
    starts,
    release: gate.resolve,
    saved,
    limit: () => response({ statusCode: 429 }),
  };
}

for (const [first, second] of [
  [chat, manual],
  [manual, chat],
]) {
  test(`extension lets ${second.query} finish while ${first.query} waits`, async () => {
    const { run, starts, release, saved } = worker(first.query);
    const pending = run(first);
    await tick();
    let finished = false;
    const other = run(second).then((value) => {
      finished = true;
      return value;
    });
    await tick();
    const beforeRelease = [...starts];
    const completedIndependently = finished;
    release();
    const results = await Promise.all([pending, other]);
    assert.deepEqual(beforeRelease, [first.query, second.query]);
    assert.equal(completedIndependently, true);
    assert.notEqual(saved.chatReader.id, saved.catalogTab);
    for (const [i, request] of [first, second].entries())
      assert.equal(
        new URL(results[i].url).searchParams.get("keyword"),
        request.query,
      );
  });
}

test("chat watches serialize with chat search and leave manual watch available", async () => {
  const { run, starts, release } = worker(chat.query);
  const pending = run(chat);
  await tick();
  const follow = run({ ...chat, action: "watch" });
  const watch = run({ ...manual, action: "watch" }).catch((e) => e);
  await tick();
  const beforeRelease = [...starts];
  release();
  await Promise.all([pending, follow]);
  assert.deepEqual(beforeRelease, [chat.query]);
  assert.deepEqual(starts, [chat.query, chat.query]);
  assert.equal((await watch).status, "idle");
});

test("extension 429 stops both readers, including queued chat searches", async () => {
  const { run, limit, starts, release } = worker(chat.query);
  const pending = run(chat);
  await tick();
  const queued = run({ ...chat, query: "later" });
  limit();
  release();
  await Promise.all(
    [pending, queued, run(manual)].map((p) => assert.rejects(p, /已限流/)),
  );
  assert.deepEqual(starts, [chat.query]);
});

test("a simultaneous manual lookup cannot adopt a newly created AI reader", async () => {
  const { run, saved } = worker();
  const [assistant, user] = await Promise.all([
    run(chat),
    run({ action: "search", query: chat.query }),
  ]);
  assert.equal(assistant.url, user.url);
  assert.notEqual(saved.catalogTab, saved.chatReader.id);
});

test("manual search skips a visible AI tab while Chrome still owes its id", async () => {
  const creation = Promise.withResolvers();
  const { run, saved } = worker(undefined, creation.promise);
  const pending = run(chat);
  await tick();
  const manualSearch = run({ action: "search", query: chat.query });
  await tick();
  const userTab = saved.catalogTab;
  creation.resolve();
  await Promise.all([pending, manualSearch]);
  assert.equal(userTab, 2);
  assert.equal(saved.chatReader.id, 1);
});
