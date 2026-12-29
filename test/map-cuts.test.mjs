import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchMapCuts,
  createCutQueue,
  upgradeMapCuts,
} from "../src/circleSync.js";
import { personalApi } from "../src/personal.js";
import {
  needsLargerCut,
  needsCut,
  indexCuts,
  attachCuts,
  mapNeighbors,
} from "../src/mapCuts.js";
import { inLibrary } from "../src/library.js";
import { withDeferredCuts } from "../src/boothFields.js";
import { filterWalkBooths, initialWalkFilter } from "../src/walkFilters.js";

const row = (space, webId) => ({
  name: "同名",
  day: 1,
  space,
  webId,
  images: ["data:image/jpeg;base64,YQ=="],
  favoriteColor: 0,
  menuUrl: "https://example.org/menu",
});
test("a team overlays only occupied halves on the same day", () => {
  const personal = ["ケ54a", "ケ54b", "ケ55ab"].map((space) => ({
    id: space, space, day: 1,
  }));
  personal.push({ ...personal[0], day: 2, id: "tomorrow" });
  const spaces = (...shared) =>
    mapNeighbors(personal, shared, 1).map((b) => b.space);
  assert.deepEqual(spaces(), ["ケ54a", "ケ54b", "ケ55ab"]);
  assert.deepEqual(spaces(personal[3]), spaces());
  assert.deepEqual(spaces(personal[0]), ["ケ54b", "ケ55ab"]);
  assert.deepEqual(spaces(personal[1]), ["ケ54a", "ケ55ab"]);
  assert.deepEqual(spaces({ day: 1, space: "ケ54" }), ["ケ54b", "ケ55ab"]);
  assert.deepEqual(spaces({ day: 1, space: "ケ54ab" }), ["ケ55ab"]);
  assert.deepEqual(spaces(personal[0], personal[1], personal[2]), []);
});

test("team filtering excludes local neighbors without opening deferred thumbnails", () => {
  const cuts = [{ blob: new Blob(["a"]) }, { blob: new Blob(["b"]) }];
  const personal = withDeferredCuts({ day: 1, space: "ケ55ab", id: "private" }, cuts);
  const shared = { day: 1, space: "ケ54a", team: true, id: "shared" };
  const [neighbor] = mapNeighbors([personal], [shared], 1);
  assert.notEqual(neighbor.id, personal.id);
  assert.deepEqual(
    filterWalkBooths([shared, neighbor], { ...initialWalkFilter, group: "team" }),
    [shared],
  );
  assert.ok(cuts.every((entry) => entry.blob && !entry.url));
  try {
    assert.ok(neighbor.thumbnailUrl && neighbor.secondThumbnailUrl);
    assert.equal(neighbor.thumbnailUrl, personal.thumbnailUrl);
    assert.equal(neighbor.secondThumbnailUrl, personal.secondThumbnailUrl);
  } finally {
    for (const entry of cuts) if (entry.url) URL.revokeObjectURL(entry.url);
  }
});

test("team cut fallback cannot replace a different WCID at the same desk", () => {
  const index = indexCuts([{ ...row("ケ54a", "111"), thumbnailUrl: "local" }]);
  const other = { ...row("ケ54a", "112"), thumbnailUrl: "team" };
  assert.equal(attachCuts(other, index), other);
  assert.equal(attachCuts(row("ケ54", "112"), index).thumbnailUrl, undefined);
  assert.equal(attachCuts(row("ケ54", undefined), index).thumbnailUrl, "local");
  assert.equal(attachCuts(row("ケ54", 111), index).thumbnailUrl, "local");
});

test("sheet aliases match a Circle URL only at the original placement", () => {
  const index = indexCuts([{ ...row("ケ54a", "111"), thumbnailUrl: "local" }]);
  const alias = {
    name: "Alias", day: 1, space: "ケ54a",
    circleUrl: "https://webcatalog.circle.ms/circle/111",
  };
  assert.equal(attachCuts(alias, index).thumbnailUrl, "local");
  for (const change of [{ day: 2 }, { space: "ケ54b" }, { space: "ケ55a" }, { webId: "222" }])
    assert.equal(attachCuts({ ...alias, ...change }, index).thumbnailUrl, undefined);
});

test("two unstarred namesakes retain distinct sides without populating a personal list", async () => {
  const rows = [row("ケ54a", "111"), row("ケ54b", "112")];
  const saved = await personalApi("webcatalog", "POST", { rows });
  assert.equal(saved.matched, 2);
  const { booths } = await personalApi("team");
  assert.equal(booths.length, 2);
  const [a, b] = booths.sort((a, b) => a.space.localeCompare(b.space));
  assert.ok(a.thumbnailUrl && b.thumbnailUrl);
  assert.notEqual(a.thumbnailUrl, b.thumbnailUrl);
  assert.equal(
    attachCuts({ ...b, space: "ケ54" }, indexCuts([a, b])).space,
    "ケ54b",
  );
  assert.equal(needsCut([a]), true);
  assert.equal(needsCut([a], true), false);
  assert.equal(needsCut([a, b]), false);
  assert.equal(needsCut([{ ...a, space: "ケ54ab" }]), true);
  assert.equal(inLibrary(a), false);
  assert.equal(inLibrary(a, true), true);
  assert.equal(inLibrary({ ...a, note: "买" }), true);
  assert.equal(attachCuts(rows[1], indexCuts([a])).thumbnailUrl, undefined);
  assert.equal(
    attachCuts(rows[1], indexCuts(booths)).thumbnailUrl,
    b.thumbnailUrl,
  );
  await assert.rejects(
    personalApi("catalog", "POST", { rows: [{ ...a, day: 3 }] }, "C110"),
    /日期/,
  );
});

test("visible blocks stay ordered, omit unrelated rows, retry gaps and cancel stale responses", async () => {
  const calls = [],
    saved = [];
  const options = {
    day: 1,
    spaces: ["ケ54", "コ07", "ケ55", "ケ54b"],
    request: async (_, body) => {
      calls.push(body.spaces);
      return {
        status: "ready",
        rows: [
          row("ケ54a", "11"),
          row("コ07b", "12"),
          row("ケ56a", "13"),
          { ...row("ケ55a", "14"), day: 2 },
        ],
      };
    },
    api: async (_, method, { rows }) => {
      saved.push(...rows);
      return { matched: rows.length };
    },
  };
  const result = await fetchMapCuts(options);
  assert.deepEqual(calls, [["ケ54", "ケ55"], ["コ07"]]);
  assert.deepEqual(
    saved.map((r) => r.webId),
    ["11", "12"],
  );
  assert.equal(result.missing, 1);
  await fetchMapCuts(options);
  assert.deepEqual(calls.slice(2), [["ケ55"]]);
  const ctrl = new AbortController();
  await assert.rejects(
    fetchMapCuts({
      ...options,
      force: true,
      signal: ctrl.signal,
      request: async (...args) => {
        ctrl.abort();
        return options.request(...args);
      },
    }),
    { name: "AbortError" },
  );
  assert.equal(saved.length, 2);
});

test("partial desk cuts retry immediately while complete neighbours stay cached", async () => {
  const calls = [];
  const options = {
    day: 1,
    spaces: ["ア16", "ア17", "ア18", "ア19"],
    request: async (_, body) => {
      calls.push(body.spaces);
      const retry = calls.length > 1;
      const [image] = row().images;
      return {
        status: "ready",
        rows: [
          row("ア16a", "201"),
          { ...row("ア16b", "202"), images: retry ? [image] : [] },
          { ...row("ア17ab", "203"), images: retry ? [image, image] : [image] },
          { ...row("ア18a", "204"), images: [retry ? image : "bad-data"] },
          {
            ...row("ア19ab", "205"),
            images: [],
            thumbnailUrl: "https://example.org/a.jpg",
            secondThumbnailUrl: "https://example.org/b.jpg",
          },
        ],
      };
    },
  };
  const first = await fetchMapCuts(options);
  assert.equal(first.missing, 3);
  const before = (await personalApi("team")).booths;
  assert.ok(before.find((b) => b.webId === "201").thumbnailUrl);
  const remote = before.find((b) => b.webId === "205");
  assert.equal(remote.thumbnailUrl, "https://example.org/a.jpg");
  assert.equal(remote.secondThumbnailUrl, "https://example.org/b.jpg");
  assert.equal((await fetchMapCuts(options)).missing, 0);
  assert.deepEqual(calls[1], ["ア16", "ア17", "ア18"]);
  const after = (await personalApi("team")).booths;
  assert.ok(after.find((b) => b.webId === "203").secondThumbnailUrl);
  assert.ok(after.find((b) => b.webId === "204").thumbnailUrl);
  await fetchMapCuts(options);
  assert.equal(calls.length, 2);
});
async function loadViewport({ spaces, ...options }) {
  let status;
  const queue = createCutQueue(
    ({ codes, force, signal }) =>
      fetchMapCuts({
        ...options,
        spaces: codes,
        force,
        signal,
        requirePair: true,
      }),
    (s) => {
      status = typeof s === "function" ? s(status) : s;
    },
  );
  await queue.update(spaces);
  return status;
}

test("viewport repairs only incomplete desks once after painting complete neighbours", async () => {
  const calls = [];
  const status = await loadViewport({
    day: 1,
    spaces: ["ケ01", "ケ02", "ケ03", "コ04"],
    request: async (_, body) => {
      calls.push(body.spaces);
      return {
        status: "ready",
        rows:
          calls.length === 1
            ? [
                row("ケ01b", "1"),
                row("ケ02a", "2"),
                row("ケ02b", "3"),
                row("ケ03ab", "4"),
                row("コ04a", "6"),
                row("コ04b", "7"),
              ]
            : [row("ケ01b", "1"), row("ケ01a", "5"), row("ケ03ab", "4")],
      };
    },
    api: async () => ({ matched: 1 }),
  });
  assert.deepEqual(calls, [
    ["ケ01", "ケ02", "ケ03", "コ04"],
    ["ケ01", "ケ03"],
  ]);
  assert.equal(status, "partial");
});

test("a single list thumbnail never masks the missing map neighbour", async () => {
  const calls = [];
  const options = {
    day: 3,
    spaces: ["L19"],
    request: async (_, body) => {
      calls.push(body.spaces);
      return {
        status: "ready",
        rows: (calls.length === 1 ? ["L19a"] : ["L19a", "L19b"]).map(
          (space) => ({ ...row(space, space), day: 3 }),
        ),
      };
    },
    api: async () => ({ matched: 1 }),
  };
  await fetchMapCuts(options);
  await loadViewport(options);
  await loadViewport(options);
  assert.deepEqual(calls, [["L19"], ["L19"]]);
});

test("a ready but unmounted map result is repaired once, an explicit empty is final", async () => {
  for (const status of ["ready", "empty"]) {
    const calls = [];
    const result = await loadViewport({
      day: 3,
      spaces: ["M32"],
      request: async (_, body) => {
        calls.push(!!body.force);
        return { status, rows: [] };
      },
    });
    assert.deepEqual(calls, status === "ready" ? [false, true] : [false]);
    assert.equal(result, "partial");
  }
});

test("pan retains an overlapping block, drops old queued blocks and aborts on hall change", async () => {
  const calls = [];
  let status;
  const queue = createCutQueue(
    (args) => {
      const job = Promise.withResolvers();
      calls.push({ ...args, ...job });
      return job.promise;
    },
    (s) => {
      status = typeof s === "function" ? s(status) : s;
    },
  );
  queue.update(["M32", "L19", "M31"]);
  queue.update(["M32", "M33", "J21"]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].signal.aborted, false);
  calls[0].resolve({ status: "ready" });
  await calls[0].promise;
  assert.deepEqual(
    calls.map((c) => c.codes),
    [
      ["M32", "L19", "M31"],
      ["M33", "J21"],
    ],
  );
  queue.update(["ケ54"]);
  assert.equal(calls[1].signal.aborted, true);
  calls[1].resolve({ status: "login" });
  await calls[1].promise;
  assert.equal(status, "loading");
  assert.deepEqual(calls[2].codes, ["ケ54"]);
  calls[2].resolve({ status: "ready", missing: 1 });
  await calls[2].promise;
  assert.equal(status, "partial");
  queue.update(["ケ54"], true);
  assert.equal(calls[3].force, true);
  queue.stop();
  assert.equal(calls[3].signal.aborted, true);
});

test("a map preview cannot downgrade existing full catalog images", async () => {
  const full = row("M21a", "123456");
  await personalApi("webcatalog", "POST", { rows: [full] });
  const current = async () =>
    (await personalApi("team")).booths.find((b) => b.webId === full.webId)
      .thumbnailUrl;
  const image = await current();
  assert.ok(image);
  await personalApi("webcatalog", "POST", {
    rows: [
      { ...full, mapPreview: true, images: ["data:image/png;base64,Yg=="] },
    ],
  });
  assert.equal(await current(), image);
});

test("map upgrade follows physical display size and handles legacy previews", () => {
  const image = {
    src: "blob:cached",
    naturalWidth: 56,
    naturalHeight: 80,
    clientWidth: 48,
    clientHeight: 90,
  };
  assert.equal(needsLargerCut(image, 1), false);
  assert.equal(needsLargerCut(image, 2), true);
  assert.equal(needsLargerCut({ ...image, clientHeight: 35 }, 2), false);
  assert.equal(
    needsLargerCut({
      ...image,
      naturalWidth: 90,
      naturalHeight: 128,
      clientWidth: 135,
      clientHeight: 238,
    }),
    true,
  );
  assert.equal(
    needsLargerCut({ ...image, naturalWidth: 180, naturalHeight: 256 }, 5),
    false,
  );
});

test("HD upgrades replace both AB previews together without changing favorites or neighbouring booths", async () => {
  const previous = {
    ...row("H12ab", "24017933"),
    day: 3,
    mapPreview: true,
    images: ["data:image/png;base64,YQ==", "data:image/png;base64,Yg=="],
    favoriteColor: 4,
  };
  await personalApi("webcatalog", "POST", { rows: [previous] });
  const desk = async () =>
    (await personalApi("team")).booths.find((b) => b.webId === previous.webId);
  const before = await desk();
  const full = "data:image/jpeg;base64,Yw==";
  let calls = 0;
  const run = (images) =>
    upgradeMapCuts({
      day: 3,
      upgrades: [{ code: "H12", webId: previous.webId, space: previous.space }],
      request: async (_, input) => {
        assert.deepEqual(input, {
          action: "mapCuts",
          day: 3,
          block: "H",
          spaces: ["H12"],
        });
        return {
          status: "ready",
          rows: [
            { ...previous, mapPreview: false, images, favoriteColor: 0 },
            { ...row("H13a", "999888"), day: 3, images: [full] },
          ],
        };
      },
      checkImage: async (src) => src === full,
      onBatch: () => {
        calls++;
      },
    });
  await run([full]);
  await run([full, previous.images[0]]);
  assert.equal((await desk()).thumbnailUrl, before.thumbnailUrl);
  assert.equal((await desk()).secondThumbnailUrl, before.secondThumbnailUrl);
  await run([full, full]);
  const updated = await desk();
  assert.equal(calls, 1);
  assert.equal(updated.color, 4);
  assert.equal(updated.marked, true);
  assert.notEqual(updated.thumbnailUrl, before.thumbnailUrl);
  assert.notEqual(updated.secondThumbnailUrl, before.secondThumbnailUrl);
  assert.equal(
    (await personalApi("team")).booths.some((b) => b.webId === "999888"),
    false,
  );
});

test("a visible tile request spans blocks, protects favorites and rejects a wrong WCID or side", async () => {
  const target = [
    { ...row("ケ47a", "4701"), name: "Locally renamed", favoriteColor: 4 },
    row("コ09b", "902"),
    row("ア17ab", "1701"),
  ].map(({ images, ...b }) => b);
  await personalApi("webcatalog", "POST", { rows: target });
  const calls = [],
    batches = [];
  const image = row().images[0];
  const result = await fetchMapCuts({
    day: 1,
    visibleCuts: true,
    spaces: target.map((b) => b.space),
    targets: target,
    request: async (_, input) => {
      calls.push(input);
      return {
        status: "ready",
        rows: [
          row("ケ47a", "4701"),
          row("ケ47a", "4702"),
          row("コ09a", "902"),
          row("コ09b", "902"),
          { ...row("ア17ab", "1701"), images: [image, image] },
        ].map((b) => ({
          ...b,
          mapPreview: true,
          circleNote: "must not merge",
        })),
      };
    },
    onBatch: (saved) => batches.push(saved),
  });
  assert.deepEqual(calls, [
    {
      action: "mapCuts",
      day: 1,
      block: "ケ",
      spaces: ["ケ47", "コ09", "ア17"],
      tiles: true,
      visibleCuts: true,
    },
  ]);
  assert.deepEqual(result.missingSpaces, []);
  assert.equal(result.matched, 3);
  assert.equal(batches.length, 1);
  const updated = batches[0].cutUpdates;
  assert.equal(updated.length, 3);
  const saved = updated.find((b) => b.webId === "4701");
  assert.equal(saved.marked, true);
  assert.equal(saved.color, 4);
  assert.equal(saved.name, target[0].name);
  assert.notEqual(saved.circleNote, "must not merge");
  assert.ok(updated.find((b) => b.webId === "1701").secondThumbnailUrl);
  assert.equal(
    (await personalApi("team")).booths.some((b) => b.webId === "4702"),
    false,
  );
});

test("partial tiles publish immediately then repair only missing sides, including decode failures", async () => {
  const targets = [
    row("ケ42a", "1"),
    row("ケ42b", "2"),
    row("コ10a", "3"),
    row("ア18a", "4"),
  ];
  const events = [];
  const result = await fetchMapCuts({
    day: 1,
    visibleCuts: true,
    targets,
    spaces: targets.map((b) => b.space),
    request: async (_, body) => {
      events.push(body.spaces);
      if (body.tiles)
        return {
          status: "ready",
          rows: [targets[0], targets[2], targets[3]].map((b) => ({
            ...b,
            mapPreview: true,
          })),
        };
      if (body.block === "ケ") return { status: "ready", rows: [targets[0]] };
      return { status: "ready", rows: [targets[3]] };
    },
    api: async (_, __, data) => {
      assert.equal(data.visibleCuts, true);
      return {
        matched: data.rows.length,
        missingCuts: data.rows[0].mapPreview ? ["ア18"] : [],
      };
    },
    onBatch: async (saved) => {
      await Promise.resolve();
      events.push(saved.matched);
    },
  });
  assert.deepEqual(events, [
    ["ケ42", "コ10", "ア18"],
    3,
    ["ケ42"],
    ["ア18"],
    1,
  ]);
  assert.deepEqual(result.missingSpaces, ["ケ42"]);
  assert.equal(result.missing, 1);
});

test("cold readers warm once, legacy readers fall back by block, and retries do not reopen closed tabs", async () => {
  const targets = [row("ケ41a", "1"), row("コ09a", "2"), row("ア18a", "3")];
  for (const mode of ["native", "legacy", "retry"]) {
    const calls = [];
    const result = await fetchMapCuts({
      day: 1,
      visibleCuts: true,
      targets,
      spaces: targets.map((b) => b.space),
      cutRetry: mode === "retry",
      retry: true,
      request: async (_, body) => {
        assert.equal(body.retry, undefined);
        assert.equal(body.visibleCuts, mode === "retry" ? undefined : true);
        calls.push(body.spaces);
        const warm = mode === "native" && calls.length > 1 && body.tiles;
        return {
          status: "ready",
          rows: targets
            .filter((b) =>
              warm
                ? body.spaces.includes(b.space.slice(0, -1))
                : b.space.startsWith(body.block),
            )
            .map((b) => ({ ...b, mapPreview: warm })),
        };
      },
      api: async () => ({ matched: 1 }),
    });
    assert.deepEqual(result.missingSpaces, []);
    assert.deepEqual(
      calls,
      mode === "retry"
        ? [["ケ41"], ["コ09"], ["ア18"]]
        : mode === "legacy"
          ? [["ケ41", "コ09", "ア18"], ["コ09", "ア18"], ["ア18"]]
          : [
              ["ケ41", "コ09", "ア18"],
              ["コ09", "ア18"],
            ],
    );
  }
});

test("partial progress survives rate limits, disconnection and sign-out without further fallback", async () => {
  for (const status of ["limited", "login", "throw"]) {
    let calls = 0,
      updates = 0;
    const read = fetchMapCuts({
      day: 1,
      visibleCuts: true,
      spaces: ["ケ41a", "コ09a", "ア18a"],
      request: async () => {
        if (++calls === 1)
          return { status: "ready", rows: [row("ケ41a", "1")] };
        if (status === "throw") throw Error("offline");
        return { status, retryAfter: 36 };
      },
      api: async () => ({ matched: 1 }),
      onBatch: () => updates++,
    });
    if (status === "throw") {
      await assert.rejects(read, {
        message: "offline",
        missingSpaces: ["コ09", "ア18"],
      });
    } else {
      const result = await read;
      assert.equal(result.status, status);
      assert.equal(result.retryAfter, 36);
      assert.deepEqual(result.missingSpaces, ["コ09", "ア18"]);
      assert.equal(result.matched, 1);
    }
    assert.equal(calls, 2);
    assert.equal(updates, 1);
  }
});

test("after a scroll keeps one card, stale fallback blocks yield to current desks", async () => {
  const targets = [row("ケ41a", "1"), row("コ09a", "2"), row("ア18a", "3")];
  const current = new Set(targets);
  const calls = [];
  const result = await fetchMapCuts({
    day: 1,
    visibleCuts: true,
    targets,
    spaces: targets.map((b) => b.space),
    isCurrent: (target) => current.has(target),
    request: async (_, body) => {
      calls.push(body.spaces);
      return {
        status: "ready",
        rows: targets.filter((b) => b.space.startsWith(body.block)),
      };
    },
    api: async () => ({ matched: 1 }),
    onBatch: () => current.delete(targets[1]),
  });
  assert.deepEqual(calls, [["ケ41", "コ09", "ア18"], ["ア18"]]);
  assert.equal(result.matched, 2);
  assert.deepEqual(result.missingSpaces, ["コ09"]);
});

test("large prefetches publish at most 80 desks per batch and honor cancellation between batches", async () => {
  const targets = Array.from({ length: 81 }, (_, i) =>
    row("ア" + String(i + 1).padStart(2, "0") + "a", String(i + 1)),
  );
  const ctrl = new AbortController();
  const calls = [];
  await assert.rejects(
    fetchMapCuts({
      day: 1,
      visibleCuts: true,
      signal: ctrl.signal,
      targets,
      spaces: targets.map((b) => b.space),
      request: async (_, body) => {
        calls.push(body.spaces.length);
        return { status: "ready", rows: targets };
      },
      api: async (_, __, { rows }) => ({ matched: rows.length }),
      onBatch: (saved) => {
        assert.equal(saved.matched, 80);
        ctrl.abort();
      },
    }),
    { name: "AbortError" },
  );
  assert.deepEqual(calls, [80]);
});

test("detail artwork ignores stale responses, neighbors and identical bytes", async () => {
  const image = "data:image/png;base64,YQ==";
  const booth = { name: "Current", day: 1, space: "ケ54a", webId: "93001", thumbnailUrl: image };
  const controller = new AbortController();
  const run = (patch, checkImage = async () => true) => upgradeMapCuts({
    day: 1, upgrades: [{ ...booth, code: "ケ54" }],
    detail: { booth, isLocal: true },
    signal: controller.signal,
    request: async (_, input) => {
      assert.equal(input.detailCut, true);
      assert.equal(input.force, true);
      assert.deepEqual(input.spaces, ["ケ54"]);
      return { status: "ready", rows: [{ ...booth, images: ["data:image/png;base64,Yg=="], ...patch }] };
    },
    checkImage,
    api: () => assert.fail("must not replace the cached cut"),
  });
  await run({ space: "ケ54b" });
  await run({ webId: "93002" });
  await run({ images: [image] }, () => assert.fail("unchanged bytes"));
  await run({}, async () => false);
  await assert.rejects(run({}, async () => {
    controller.abort();
    return true;
  }), { name: "AbortError" });
});

test("visible desks in one block read the catalog cards directly and write full artwork", async () => {
  const target = row("ケ47a", "4701");
  const calls = [];
  await fetchMapCuts({
    day: 1, visibleCuts: true, spaces: [target.space], targets: [target],
    request: async (_, body) => {
      calls.push(body);
      return { status: "ready", rows: [target] };
    },
    api: async (_, method, data) => {
      assert.deepEqual(Object.keys(data).sort(), ["rows", "visibleCuts"]);
      assert.deepEqual(data.rows[0].images, target.images);
      return { matched: 1 };
    },
  });
  assert.deepEqual(calls, [
    { action: "mapCuts", day: 1, block: "ケ", spaces: ["ケ47"], visibleCuts: true },
  ]);
});
