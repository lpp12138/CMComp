import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import {
  clearCompanyCache,
  companyDirectory,
  companyEntry,
  companyStats,
  readCompanyCache,
  writeCompanyCache,
} from "../src/companyCache.js";
import {
  companyById,
  missingCompanies,
  receiveCompanies,
} from "../src/companies.js";

test("corporate cache stores one local Blob for all days, never private fields or URLs", async () => {
  const row = {
    boothId: "12",
    name: "Sample",
    space: "111",
    hall: "南3·4",
    note: "private note",
    marked: true,
    circleUrl: "https://example.com/?private",
    thumbnailUrl: "data:image/jpeg;base64,AQID",
  };
  const entry = await companyEntry(row);
  await writeCompanyCache([entry], []);
  const [restored] = await readCompanyCache();
  assert.ok(restored.image instanceof Blob);
  assert.equal(restored.image.size, 3);
  for (const key of ["note", "marked", "circleUrl", "thumbnailUrl"])
    assert.ok(!(key in restored));
  const local = companyDirectory();
  local.put(restored);
  receiveCompanies(local.rows());
  const cards = missingCompanies([]);
  assert.equal(cards.length, 3);
  assert.equal(new Set(cards.map((b) => b.thumbnailUrl)).size, 1);
  assert.equal(companyById(cards[0].id).thumbnailUrl, undefined);
  assert.equal(companyStats(local.entries).bytes, 3);
  const url = cards[0].thumbnailUrl;
  assert.equal(await companyEntry(row, restored), restored);
  assert.equal(
    await companyEntry({ boothId: "12", name: "Sample" }, restored),
    restored,
  );
  const replacement = await companyEntry(
    { ...row, thumbnailUrl: "data:image/jpeg;base64,BAUG" },
    restored,
  );
  local.put(replacement);
  await assert.rejects(fetch(url));
  const fresh = local.rows()[0].thumbnailUrl;
  assert.notEqual(fresh, url);
  assert.deepEqual(
    new Uint8Array(await (await fetch(fresh)).arrayBuffer()),
    new Uint8Array([4, 5, 6]),
  );
  await writeCompanyCache([replacement], []);
  await assert.rejects(
    writeCompanyCache([entry, { boothId: "13", image: () => {} }], []),
  );
  assert.deepEqual(
    new Uint8Array(await (await readCompanyCache())[0].image.arrayBuffer()),
    new Uint8Array([4, 5, 6]),
  );
  local.reset();
  await assert.rejects(fetch(fresh));
  receiveCompanies([]);
  await clearCompanyCache();
  assert.deepEqual(await readCompanyCache(), []);
});

test("4F coordinate updates replace stale hit targets and clear independently of 1F", async () => {
  const { updateCompanyMap, desks, visibleTables } = await import("../src/venueData.js");
  const { resolveSpace } = await import("../src/layout.js");
  const circle = desks.get("ケ54");
  const row = { name: "Test", boothId: "101", hall: "西3·4", space: "1111", rect: [5, 70, 9, 76] };
  const stored = await companyEntry(row);
  assert.deepEqual((await companyEntry({ name: "Test", boothId: "101" }, stored)).rect, row.rect);
  const moved = await companyEntry({ ...row, space: "1122", rect: undefined }, stored);
  assert.equal(moved.rect, undefined);
  updateCompanyMap([stored, { ...row, space: "1123", rect: [1, 10, 2, 11] }]);
  const desk = desks.get("1111");
  assert.equal(desk.floor, 4);
  assert.equal(desks.has("1123"), false);
  const hit = (day) => visibleTables(4, { x: desk.x, y: desk.y, w: 0, h: 0 }, day);
  for (const day of [1, 2, 3]) assert.deepEqual(hit(day), [desk]);
  updateCompanyMap([{ ...row, rect: [10, 80, 14, 86] }]);
  assert.equal(hit(1).length, 0);
  assert.notEqual(desks.get("1111").x, desk.x);
  updateCompanyMap([]);
  assert.equal(desks.has("1111"), false);
  assert.equal(resolveSpace("1111", 1), null);
  assert.equal(desks.get("ケ54"), circle);
});
