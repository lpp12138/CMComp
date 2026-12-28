import test from "node:test";
import assert from "node:assert/strict";
import { mapTiles, mapRequest } from "../agent/webcatalog.mjs";
import { runInNewContext } from "node:vm";

test("C109 tiles stitch seams, reuse adjacent pieces and honor main AB placements", async () => {
  const wanted = mapRequest({
    day: 3,
    spaces: ["L19", "M27", "M27a"],
    tiles: true,
  });
  assert.deepEqual(wanted.spaces, ["L19"]);
  assert.deepEqual(wanted.tileSpaces, ["L19", "M27"]);
  const fetched = [],
    closed = [];
  const circles = [
    ["Ｌ", "19a", [1]],
    ["Ｍ", "27a", [2, 3]],
    ["Ｍ", "27b", [2, 3]],
    ["Ｍ", "28a", [4]],
  ].map(([block, space, ids], i) => ({
    block,
    space,
    day: "3",
    genre: "912",
    wcid: i + 1,
    name: "name" + i,
    isMain: i !== 2,
    is2SP: ids.length === 2,
    circleImages: ids.map((wcid) => ({ wcid })),
  }));
  const geoDataByWcid = new Map(
    [
      [4, 3, 5, 4],
      [5, 3, 6, 4],
      [6, 3, 7, 4],
      [40, 50, 41, 51],
    ].map((cut, i) => [i + 1, { wcid: i + 1, cut }]),
  );
  const data = {
    eventBase: { eventBase: { circleJyunbikais: circles } },
    mapBase: {
      lastModified: 42,
      acceptLanguage: "ja",
      comikeMapGeoDataList: [{ area: { area: "e7" }, geoDataByWcid }],
    },
  };
  function request(result) {
    const r = { result };
    queueMicrotask(() => r.onsuccess());
    return r;
  }
  const context = {
    location: { origin: "https://webcatalog.circle.ms" },
    indexedDB: {
      open: () =>
        request({
          transaction: (k) => ({
            objectStore: () => ({
              openCursor: () => request({ value: data[k] }),
            }),
          }),
          close() {},
        }),
    },
    document: {
      querySelector: () => null,
      createElement: () => {
        const draws = [];
        return {
          getContext: () => ({ drawImage: (_, x, y) => draws.push([x, y]) }),
          toDataURL: () => JSON.stringify(draws),
        };
      },
    },
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: async (path) => {
      fetched.push(path);
      return { ok: true, blob: () => path };
    },
    createImageBitmap: async (path) => ({ close: () => closed.push(path) }),
  };
  const read = runInNewContext("(" + mapTiles.toString() + ")", context);
  const { rows } = await read(wanted);
  assert.deepEqual(
    Array.from(rows, (r) => r.space),
    ["L19a", "M27ab"],
  );
  assert.equal(rows[1].genre, "912");
  assert.equal(rows[1].images.length, 2);
  assert.deepEqual(JSON.parse(rows[0].images[0]), [
    [-224, -240],
    [-224, 16],
    [32, -240],
    [32, 16],
  ]);
  assert.equal(fetched.length, 4);
  assert.ok(
    fetched.every(
      (p) =>
        p.startsWith("/MapTiles/tile256/ja/160/Day3-e7_w/") &&
        p.endsWith("?t=42"),
    ),
  );
  assert.equal(closed.length, 4);
  // A stalled tile unique to L19 should not discard M27's completed pair.
  const fetchTile = context.fetch;
  context.fetch = async (path, { signal }) => {
    if (!path.includes("/0-0.png")) return fetchTile(path);
    return new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason)),
    );
  };
  const delays = [];
  context.setTimeout = (abort, ms) => {
    delays.push(ms);
    setImmediate(abort);
  };
  for (const visibleCuts of [true, false]) {
    const partial = await read({ ...wanted, visibleCuts });
    assert.deepEqual(
      Array.from(partial.rows, (row) => row.space),
      ["M27ab"],
    );
  }
  assert.deepEqual(delays, [2500, 5000]);
  context.fetch = async () => ({ status: 429, ok: false });
  assert.equal((await read(wanted)).status, "limited");
  for (const retryAfter of ["12", "Wed, 21 Oct 2037 07:28:00 GMT"]) {
    context.fetch = async () => ({
      status: 429,
      ok: false,
      headers: { get: (key) => (key === "retry-after" ? retryAfter : null) },
    });
    const result = await read(wanted);
    assert.equal(result.status, "limited");
    assert.equal(result.retryAfter, retryAfter);
    assert.equal(result.rows.length, 0);
  }
});

test("sparse directory previews bound tile requests and stop queued work on 429", async () => {
  const spaces = Array.from({ length: 48 }, (_, i) => "L" + (10 + i));
  const desks = new Map(
    spaces.map((space, i) => [
      "1/" + space,
      [{ space, parts: [{ area: "e", cut: [i * 32, 0, i * 32 + 1, 1] }] }],
    ]),
  );
  let active = 0,
    peak = 0,
    requests = 0,
    limited = false;
  const read = runInNewContext("(" + mapTiles.toString() + ")", {
    location: { origin: "https://webcatalog.circle.ms" },
    document: {
      querySelector: () => null,
      createElement: () => ({
        getContext: () => ({ drawImage() {} }),
        toDataURL: () => "done",
      }),
    },
    cmcompMapIndex: { expires: Infinity, desks },
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: async () => {
      requests++;
      peak = Math.max(peak, ++active);
      await new Promise(setImmediate);
      active--;
      return limited ? { status: 429, ok: false } : { ok: true, blob() {} };
    },
    createImageBitmap: async () => ({ close() {} }),
  });
  const input = { day: 1, spaces, visibleCuts: true };
  assert.equal((await read(input)).rows.length, 48);
  assert.equal(peak, 6);
  assert.equal(requests, 48);
  limited = true;
  requests = 0;
  assert.equal((await read(input)).status, "limited");
  assert.equal(requests, 6);
});
