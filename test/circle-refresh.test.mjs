import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { refreshCircle, fetchMapCuts } from "../src/circleSync.js";
import { personalApi } from "../src/personal.js";
import { socialLinks } from "../src/social.js";
import { createWebCatalog } from "../agent/webcatalog.mjs";

const csv =
  "Header,ComicMarketCD-ROMCatalog,ComicMarket109,UTF-8,Web 1.109.1\r\n" +
  'Circle,101,2,1,1,火,東,ア,16,1,"Test","","Author","","https://pixiv.net/users/123","","作品","Before",,,"",0,"","","",""\r\n';
const item = {
  name: "Test",
  day: 1,
  space: "ア16ab",
  webId: "555",
  favoriteColor: 2,
  images: [],
  socialUrls: ["https://x.com/test", "https://www.pixiv.net/users/123"],
  socialUrl: "https://x.com/test",
  menuUrl: "https://x.com/test/status/5",
  imageUrl: "https://example.org/1.jpg",
};
test("Circle refresh merges repeated favorite exports with loaded WebCatalog rows and retains manual work", async () => {
  const options = {
    request: async () => ({ status: "ready", csv, rows: [item] }),
  };
  const first = await refreshCircle(options);
  assert.equal(first.added, 1);
  const [b] = (await personalApi("team")).booths;
  assert.equal(b.marked, true);
  assert.equal(b.name, "Test");
  assert.equal(b.author, "Author");
  assert.equal(b.circleNote, "Before");
  assert.equal(b.menuUrl, item.menuUrl);
  assert.equal(b.webId, item.webId);
  await personalApi("booths/" + b.id, "PATCH", {
    note: "个人",
    progress: "queued",
    menuUrl: "https://example.org/manual",
    imageUrl: "https://example.org/banner.jpg",
  });
  await personalApi("items", "POST", { boothId: b.id, name: "新刊" });
  const result = await refreshCircle({
    request: async () => ({
      status: "ready",
      csv: csv.replace(",101,2,", ",101,4,").replace("Before", "After"),
      rows: [{ ...item, favoriteColor: 4 }],
    }),
  });
  assert.equal(result.added, 0);
  const team = await personalApi("team");
  assert.equal(team.booths.length, 1);
  const next = team.booths[0];
  assert.equal(next.id, b.id);
  assert.equal(next.progress, "queued");
  assert.equal(next.note, "个人");
  assert.equal(next.menuUrl, "https://example.org/manual");
  assert.equal(next.imageUrl, "https://example.org/banner.jpg");
  assert.equal(next.circleNote, "After");
  assert.equal(next.color, 4);
  assert.equal(team.items[0].name, "新刊");
});
test("Circle never updates an unsupported edition, cancelled or signed-out screen", async () => {
  const api = async () => assert.fail("unexpected write");
  const login = await refreshCircle({
    request: async () => ({ status: "login" }),
    api,
  });
  assert.ok(login.login);
  await assert.rejects(
    refreshCircle({ request: async () => ({ status: "wrongEvent" }), api }),
    /届次/,
  );
  await assert.rejects(
    refreshCircle({ event: "C110", api, request: api }),
    /尚未开放/,
  );
  await assert.rejects(
    refreshCircle({
      signal: AbortSignal.abort(),
      request: async () => ({ status: "ready", csv }),
      api,
    }),
    { name: "AbortError" },
  );
});
test("visible map rows are restricted to requested day and desks; no map session opens a browser", async () => {
  const offline = createWebCatalog(async () =>
    assert.fail("map must not create a browser"),
  );
  assert.equal(
    (await offline.run({ action: "mapCuts", day: 1, spaces: ["ア16"] })).status,
    "idle",
  );
  let saved;
  const request = async (_, data) => {
    assert.deepEqual(data, {
      action: "mapCuts",
      day: 1,
      block: "ア",
      spaces: ["ア16"],
    });
    return {
      status: "ready",
      rows: [item, { ...item, day: 2 }, { ...item, space: "ア17" }],
    };
  };
  await fetchMapCuts({
    day: 1,
    spaces: ["ア16a", "ア16b", "1111"],
    request,
    api: async (_, __, data) => (saved = data.rows),
  });
  assert.deepEqual(saved, [item]);
});
test("social links retain named services, deduplicate equivalent X domains and omit menu URLs", () => {
  const result = socialLinks({
    ...item,
    socialUrls: [
      ...item.socialUrls,
      "https://twitter.com/Test/",
      "https://test.booth.pm/",
      "https://bsky.app/profile/test.example",
      "https://sample.invalid/",
      "javascript:test",
      item.menuUrl,
    ],
  });
  assert.deepEqual(
    result.map(({ label }) => label),
    ["X", "Pixiv", "BOOTH", "Bluesky", "sample.invalid"],
  );
});
test("reading a missing thumbnail fetches only its circle even when a desk is shared", async () => {
  let rows;
  await fetchMapCuts({
    day: 1,
    spaces: ["ア16"],
    query: "Test",
    request: async (_, data) => {
      assert.equal(data.query, "Test");
      return {
        status: "ready",
        rows: [item, { ...item, name: "Neighbor", space: "ア16b" }],
      };
    },
    api: async (_, __, data) => {
      rows = data.rows;
    },
  });
  assert.deepEqual(rows, [item]);
  const rawRow = [];
  rawRow[17] = "https://x.com/private";
  assert.deepEqual(socialLinks({ rawRow }), []);
});

test("only complete official exports unstar missing official favorites and preserve purchase data", async () => {
  const refresh = (csv, status = "ready") =>
    refreshCircle({ request: async () => ({ status, csv, rows: [] }) });
  await refresh(csv);
  const before = await personalApi("team");
  const booth = before.booths.find((b) => b.sourceId === "C109:101");
  const mine = await personalApi("booths", "POST", {
    name: "Local only",
    space: "ア18",
    day: 1,
    marked: true,
  });
  await personalApi("items", "POST", { boothId: booth.id, name: "保留" });
  const header = csv.split("\r\n")[0] + "\r\n";
  await refresh(header, "partial");
  assert.equal(
    (await personalApi("team")).booths.find((b) => b.id === booth.id).marked,
    true,
  );
  await refresh(header);
  const after = await personalApi("team");
  assert.equal(after.booths.find((b) => b.id === booth.id).marked, false);
  assert.equal(after.booths.find((b) => b.id === mine.id).marked, true);
  assert.ok(
    after.items.some((i) => i.boothId === booth.id && i.name === "保留"),
  );
});

test("Circle links offscreen favorites by update ID and retains a manually selected homepage", async () => {
  const source = csv
    .replace(",101,", ",102,")
    .replace('"Test"', '"Offscreen"')
    .replace("ア,16", "ア,17");
  const profiles = [
    { updateId: "999", webId: "other", links: ["https://x.com/neighbor"] },
    {
      updateId: "102",
      webId: "789",
      links: [
        "https://x.com/new",
        "https://twitter.com/new",
        "https://store.booth.pm/",
      ],
    },
  ];
  const run = (profiles) =>
    refreshCircle({
      request: async () => ({
        status: "ready",
        csv: source,
        rows: [],
        profiles,
      }),
    });
  const read = async () =>
    (await personalApi("team")).booths.find((b) => b.sourceId === "C109:102");
  assert.equal((await run(profiles)).linked, 1);
  const b = await read();
  assert.equal(b.webId, "789");
  assert.equal(b.circleUrl, "https://webcatalog.circle.ms/circle/789");
  assert.equal(b.socialUrl, "https://x.com/new");
  const manual = "https://example.org/mine";
  await personalApi("booths/" + b.id, "PATCH", { socialUrl: manual });
  await run(profiles);
  await run([]);
  const after = await read();
  assert.equal(after.id, b.id);
  assert.equal(after.socialUrl, manual);
  assert.deepEqual(
    socialLinks(after)
      .map((v) => v.label)
      .sort(),
    ["BOOTH", "Pixiv", "X", "example.org"],
  );
});

test("complete Circle sync replaces unbound favorite artwork without dropping the purchase or note", async () => {
  const name = "Old cut";
  const row = { name, day: 1, space: "ア17", sourceId: "C109:888", marked: true };
  const saved = async () => (await personalApi("team")).booths.find(b => b.name === name);
  await personalApi("favorites", "POST", { rows: [row] });
  await personalApi("cuts", "POST", {
    format: "cmcomp-cuts-C109",
    rows: [{ ...row, images: ["data:image/png;base64,YQ=="] }],
  });
  const before = await saved();
  assert.ok(before.thumbnailUrl);
  await personalApi("booths/" + before.id, "PATCH", { note: "keep" });
  await personalApi("items", "POST", { boothId: before.id, name: "Book" });
  const run = status => refreshCircle({ request: async () => ({
    status, csv: csv.replace(",101,", ",888,").replace(",16,", ",17,").replace("Test", name),
    profiles: status === "ready" ? [{ updateId: "888", webId: "99901", links: [] }] : [],
  }) });
  await run("partial");
  assert.equal((await saved()).thumbnailUrl, before.thumbnailUrl);
  await run("ready");
  const after = await saved();
  assert.equal(after.thumbnailUrl, undefined);
  await assert.rejects(fetch(before.thumbnailUrl));
  await personalApi("webcatalog", "POST", {
    rows: [{ ...row, webId: after.webId, images: ["data:image/png;base64,Yg=="] }],
  });
  const replaced = await saved();
  assert.notEqual(replaced.thumbnailUrl, before.thumbnailUrl);
  assert.equal(after.id, before.id);
  assert.equal(after.webId, "99901");
  assert.equal(after.note, "keep");
  assert.ok((await personalApi("team")).items.some(b => b.boothId === before.id));
});

test("a changed official ID discards only the conflicting favorite artwork and revision", async () => {
  const target = { name: "Moved", thumbnailUrl: "https://example.org/old.jpg", day: 1, space: "ケ54a", webId: "84301", sourceId: "C109:843" };
  const neighbor = { name: "Neighbor", day: 1, space: "ケ54b", webId: "84302", sourceId: "C109:844" };
  const rows = [target, neighbor];
  await personalApi("favorites", "POST", { rows });
  await personalApi("webcatalog", "POST", {
    rows: rows.map(row => ({ ...row, images: ["data:image/png;base64,Yg=="], revision: "before" })),
  });
  const load = async () => {
    const { booths } = await personalApi("team");
    return rows.map(row => booths.find(b => b.sourceId === row.sourceId));
  };
  const [one, two] = await load();
  assert.ok(one.thumbnailUrl && two.thumbnailUrl);
  await personalApi("favorites", "POST", { rows: [{ ...target, thumbnailUrl: undefined, webId: "84303" }, neighbor] });
  const [after, other] = await load();
  assert.equal(after.id, one.id);
  assert.equal(after.webId, "84303");
  assert.equal(after.thumbnailUrl, undefined);
  assert.equal(after.catalogRevision, undefined);
  assert.equal(other.thumbnailUrl, two.thumbnailUrl);
  await assert.rejects(fetch(one.thumbnailUrl));
});
