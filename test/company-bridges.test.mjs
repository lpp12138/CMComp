import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";
import { createWebCatalog } from "../agent/webcatalog.mjs";
import { readCompanies } from "../agent/companyReader.mjs";
import { mobileCatalog } from "../src/mobileCatalog.js";
import { reader } from "../scripts/mobile-reader.mjs";

const url = "https://webcatalog.circle.ms/booth/list";
const input = { action: "companies" };
const next = { ...input, next: true };
const frame = ({ next }) => ({
  status: "ready",
  rows: [{ boothId: next ? "2" : "1" }],
  more: !next,
});

test("desktop company viewport has an independent page and shares Circle rate limits", async () => {
  const visits = [];
  let closed = 0,
    status = 200;
  const catalog = createWebCatalog(
    async () => ({
      once() {},
      async newPage() {
        return {
          async goto(to) {
            visits.push(to);
            return {
              status: () => status,
              ok: () => status === 200,
              headers: () => ({ "retry-after": "20" }),
            };
          },
          url: () => url,
          isClosed: () => false,
          async close() {
            closed++;
          },
          async evaluate(fn, arg) {
            assert.equal(fn, readCompanies);
            return frame(arg);
          },
        };
      },
    }),
    () => 1000,
  );
  assert.deepEqual(await catalog.run(input), frame({}));
  assert.deepEqual(visits, [url]);
  assert.deepEqual(await catalog.run(next), frame(next));
  assert.deepEqual(visits, [url]);
  assert.equal(closed, 1);
  status = 401;
  assert.equal((await catalog.run(input)).status, "login");
  status = 429;
  await assert.rejects(catalog.run(input), /20 秒/);
  await assert.rejects(catalog.run(input), /20 秒/);
  assert.equal(visits.length, 3);
  await catalog.close();
});

test("native company reads use their own slot and only load the list on first request", async () => {
  const calls = [];
  const plugin = {
    async run(call) {
      calls.push(call);
      return { result: frame(call.input) };
    },
  };
  assert.deepEqual(await mobileCatalog(input, null, plugin, reader), frame({}));
  assert.deepEqual(
    await mobileCatalog(next, null, plugin, reader),
    frame(next),
  );
  assert.deepEqual(
    calls.map((c) => [c.slot, c.url, c.show]),
    [
      ["companies", url, false],
      ["companies", undefined, false],
    ],
  );
  assert.match(reader.script, /async function readCompanies/);
});

test("extension reuses only its own company tab and removes it at the last screen", async () => {
  const state = { catalogTab: 11 };
  let created = 0,
    removed = 0;
  const tab = { id: 22, url, status: "complete", active: false };
  const env = {
    URL,
    setTimeout,
    readCompanies,
    catalogPanel() {},
    chrome: {
      webRequest: { onCompleted: { addListener() {} } },
      storage: {
        session: {
          async get() {
            return state;
          },
          async set(data) {
            Object.assign(state, data);
          },
          async remove(key) {
            delete state[key];
          },
        },
      },
      tabs: {
        async create(options) {
          assert.equal(options.url, url);
          assert.equal(options.active, false);
          created++;
          return tab;
        },
        async get(id) {
          assert.equal(id, 22);
          return tab;
        },
        async remove(id) {
          assert.equal(id, 22);
          removed++;
        },
      },
      scripting: {
        async executeScript({ func, args }) {
          assert.equal(func, readCompanies);
          return [{ result: frame(args[0]) }];
        },
      },
    },
  };
  runInNewContext(
    readFileSync(new URL("../extension/catalog.js", import.meta.url), "utf8"),
    env,
  );
  assert.deepEqual(await env.cmcompCatalog(input), frame({}));
  assert.equal(removed, 0);
  assert.deepEqual(await env.cmcompCatalog(next), frame(next));
  assert.equal(created, 1);
  assert.equal(removed, 1);
  assert.deepEqual(state, { catalogTab: 11 });
});
