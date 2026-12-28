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
