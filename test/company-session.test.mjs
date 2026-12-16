import assert from "node:assert/strict";
import test from "node:test";
import {
  companyById,
  displayCompany,
  missingCompanies,
  receiveCompanies,
  sameCompany,
} from "../src/companies.js";
import { shareFields } from "../src/circle.js";

test("company images stay in the session, independent of private records and daily purchases", () => {
  const card = {
    boothId: "18",
    name: "Example",
    circleUrl: "https://webcatalog.circle.ms/booth/18",
    thumbnailUrl: "data:image/jpeg;base64,AA==",
  };
  receiveCompanies([card]);
  const [first] = missingCompanies([], 1);
  assert.equal(first.space, "");
  assert.equal(first.webId, undefined);
  assert.equal(shareFields(first).thumbnailUrl, undefined);
  const saved = { ...companyById(first.id), marked: true, note: "private" };
  assert.equal(saved.thumbnailUrl, undefined);
  assert.equal(displayCompany(saved).thumbnailUrl, card.thumbnailUrl);
  receiveCompanies([card, { ...card, boothId: "19" }], true);
  assert.equal(missingCompanies([saved]).length, 5);
  const [same, other] = missingCompanies([saved], 2);
  assert.ok(sameCompany(first, same));
  assert.ok(!sameCompany(first, other));
  assert.equal(same.marked, false);
  receiveCompanies([]);
  assert.deepEqual(missingCompanies([]), []);
  assert.equal(displayCompany(saved).thumbnailUrl, undefined);
  assert.equal(saved.note, "private");
});
