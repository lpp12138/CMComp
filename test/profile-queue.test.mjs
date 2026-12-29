import test from "node:test";
import assert from "node:assert/strict";
import { fetchBoothSocial } from "../src/circleSync.js";
import { mobileCatalog } from "../src/mobileCatalog.js";
import { mapRequest } from "../agent/webcatalog.mjs";
test("explicit profile survives queued viewport change, or immediately retries", async () => {
  const booth = {
    day: 1,
    hall: "东1",
    space: "ケ54a",
    id: "test-queue",
    webId: "941",
    name: "Test",
  };
  const gate = Promise.withResolvers(),
    started = Promise.withResolvers(),
    calls = [];
  const plugin = {
    async run({ input }) {
      calls.push(input.target?.profileId || input.target?.url);
      if (calls.length === 1) {
        started.resolve();
        await gate.promise;
      }
      return {
        result: {
          status: "ready",
          rows: input.target?.profileId
            ? [{ ...booth, socialUrl: "https://x.com/Test" }]
            : [],
        },
      };
    },
  };
  const request = (_, input) =>
    mobileCatalog(input, null, plugin, { mapRequest });
  const viewport = (space) =>
    request(null, { action: "mapCuts", day: 1, block: "ケ", spaces: [space] });
  const tap = () =>
    fetchBoothSocial({ booth, request, api: async () => ({ changed: true }) });
  const first = viewport("ケ53");
  await started.promise;
  const detail = tap();
  const next = viewport("ケ55");
  gate.resolve();
  await Promise.all([first, next]);
  const saved = await detail;
  const retry = await tap();
  assert.ok(saved || retry);
});

test("a separate reader serializes profiles without waiting for tiles or replacing the warm map", async (t) => {
  const tiles = Promise.withResolvers();
  const profile = Promise.withResolvers();
  t.after(() => {
    tiles.resolve();
    profile.resolve();
  });
  const calls = [];
  const plugin = {
    async run({ input, url, show }) {
      const id = input.target.profileId;
      calls.push(id || input.action);
      assert.equal(show, false);
      if (input.action === "tiles") {
        assert.equal(url, undefined);
        await tiles.promise;
      }
      if (id) assert.equal(url, "https://webcatalog.circle.ms/circle/" + id);
      if (id === "941") await profile.promise;
      return {
        result: {
          status: id === "942" ? "empty" : "ready",
          rows: id === "941" ? [{ webId: id }] : [],
        },
      };
    },
  };
  const request = (options) =>
    mobileCatalog(
      { action: "mapCuts", day: 1, spaces: ["ケ54"], ...options },
      null,
      plugin,
      { mapRequest },
    );
  await request({ force: true });
  const blocked = request({ tiles: true });
  const first = request({ profileId: "941" });
  const second = request({ profileId: "942" });
  await new Promise(setImmediate);
  assert.deepEqual(calls, ["mapCuts", "tiles", "941"]);
  profile.resolve();
  await new Promise(setImmediate);
  assert.deepEqual(calls, ["mapCuts", "tiles", "941", "942"]);
  assert.deepEqual((await first).rows, [{ webId: "941" }]);
  assert.equal((await second).status, "empty");
  tiles.resolve();
  await blocked;
  await request({ tiles: true });
  assert.deepEqual(calls, ["mapCuts", "tiles", "941", "942", "tiles"]);
});

test("Capacitor routes profiles to detail while work is occupied", async () => {
  const gate = Promise.withResolvers();
  const calls = [];
  const plugin = new Proxy(
    {
      async run({ input, slot }) {
        calls.push(slot);
        if (!input.target.profileId) await gate.promise;
        return { result: { status: "ready", rows: [] } };
      },
    },
    { get: (obj, key) => obj[key] ?? (() => {}) },
  );
  const request = (profileId) =>
    mobileCatalog(
      { action: "mapCuts", day: 1, spaces: ["ケ54"], profileId },
      null,
      plugin,
      { mapRequest },
    );
  const map = request();
  const circle = request("941");
  await new Promise((resolve) => setImmediate(resolve));
  try {
    assert.deepEqual(calls, ["work", "detail"]);
  } finally {
    gate.resolve();
    await Promise.all([map, circle]);
  }
  assert.deepEqual(calls, ["work", "detail"]);
});

test("a slow detail image never delays social links or cancels the viewport", async (t) => {
  const waiting = Promise.withResolvers();
  t.after(() => waiting.resolve());
  const calls = [];
  const plugin = {
    async run({ slot, input }) {
      calls.push(slot);
      if (slot !== "detail") await waiting.promise;
      if (input.target.lookup) assert.equal(input.target.identityOnly, true);
      return { result: { status: "ready", rows: [{ webId: "941" }] } };
    },
  };
  const read = patch => mobileCatalog({
    action: "mapCuts", day: 1, spaces: ["ケ54"], ...patch,
  }, null, plugin, { mapRequest });
  const map = read({});
  const art = read({ detailCut: true, force: true });
  const placement = read({ detailCut: true, lookup: true });
  const links = read({ profileId: "941" });
  await new Promise(setImmediate);
  assert.deepEqual(calls, ["work", "artwork", "detail", "detail"]);
  assert.equal((await placement).status, "ready");
  assert.equal((await links).rows[0].webId, "941");
  waiting.resolve();
  assert.equal((await map).status, "ready");
  assert.equal((await art).status, "ready");
});
