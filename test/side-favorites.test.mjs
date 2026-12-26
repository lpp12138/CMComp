import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { refreshCircle } from "../src/circleSync.js";
import { personalApi } from "../src/personal.js";
import { writeFavorites } from "../src/circle.js";
test("same name on adjacent sides keeps both official favorite identities", async () => {
  const header =
    "Header,ComicMarketCD-ROMCatalog,ComicMarket109,UTF-8,Web 1.109.1";
  const row = (id, side) =>
    "Circle," +
    id +
    ',2,1,1,火,東,ア,16,1,"Test","","Author' +
    side +
    '","","","","作品","Note' +
    side +
    '",,,"",' +
    side +
    ',"","","",""';
  const csv = [header, row(101, 0), row(102, 1)].join("\r\n");
  const rows = ["a", "b"].map((side, i) => ({
    day: 1,
    space: "ア16" + side,
    name: "Test",
    webId: String(555 + i),
    favoriteColor: 2,
    images: [],
    menuUrl: "https://x.com/test/status/" + (10 + i),
  }));
  const result = await refreshCircle({
    request: async () => ({ status: "ready", csv, rows }),
  });
  const { booths } = await personalApi("team");

  const out = writeFavorites(booths);
  assert.deepEqual(booths.map((b) => [b.sourceId, b.webId]).sort(), [
    ["C109:101", "555"],
    ["C109:102", "556"],
  ]);
  assert.match(out, /Circle,101,/);
  assert.match(out, /Circle,102,/);
});
