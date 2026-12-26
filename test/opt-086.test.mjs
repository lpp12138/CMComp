import assert from "node:assert/strict";
import test from "node:test";
import "fake-indexeddb/auto";
import {
  displayCompany,
  missingCompanies,
  receiveCompanies,
} from "../src/companies.js";
import { personalApi as api } from "../src/personal.js";

test("company placements respect partial manual edits before and after reopening", async () => {
  const base = { boothId: "86", name: "Example" };
  receiveCompanies([base]);
  const [space, hall, compatible] = missingCompanies([]);
  await api("booths/" + space.id, "PATCH", { space: "999" });
  await api("booths/" + hall.id, "PATCH", { hall: "南3·4" });
  await api("booths/" + compatible.id, "PATCH", { hall: "西3" });

  const row = {
    ...base,
    space: "1450",
    hall: "西3·4",
    thumbnailUrl: "data:image/jpeg;base64,AA==",
  };
  receiveCompanies([row]);
  const preview = (await api("team")).booths.map(displayCompany);
  assert.equal(preview[0].thumbnailUrl, row.thumbnailUrl);
  assert.deepEqual(await api("company-placements", "PATCH", [row]), {
    updated: 1,
  });
  receiveCompanies([]);
  const { personalApi: reopened } = await import("../src/personal.js?reopen086");
  const saved = (await reopened("team")).booths;
  const positions = (rows) => rows.map((b) => [b.space, b.hall]);
  assert.deepEqual(positions(saved), [
    ["999", ""],
    ["", "南3·4"],
    ["1450", "西3"],
  ]);
  assert.deepEqual(positions(preview), positions(saved));
  assert.equal(saved[0].thumbnailUrl, undefined);
});
