import assert from "node:assert/strict";
import test from "node:test";
import {
  companyById,
  companyCards,
  companyPurchaseDays,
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

test("a signed-in screen fills saved positions once across days without persisting previews or changing edits", async () => {
  await import("fake-indexeddb/auto");
  const { personalApi: api } = await import("../src/personal.js");
  const old = { boothId: "55", name: "Sample company" };
  receiveCompanies([old]);
  const [first, second, third] = missingCompanies([]);
  await api("booths/" + first.id, "PATCH", { note: "keep", marked: true });
  await api("booths/" + second.id, "PATCH", { space: "999", hall: "南3·4" });
  await api("booths/" + third.id, "PATCH", {
    hall: "西3·4",
    thumbnailUrl: "https://example.com/custom.jpg",
  });
  const next = {
    ...old,
    hall: "西3·4",
    space: "1450",
    thumbnailUrl: "data:image/jpeg;base64,AA==",
  };
  receiveCompanies([next]);
  const before = (await api("team")).booths;
  assert.equal(displayCompany(before[0]).space, "1450");
  assert.equal(
    displayCompany(before[2]).thumbnailUrl,
    "https://example.com/custom.jpg",
  );
  assert.deepEqual(await api("company-placements", "PATCH", [next]), {
    updated: 2,
  });
  assert.deepEqual(await api("company-placements", "PATCH", [next]), {
    updated: 0,
  });
  receiveCompanies([]);
  const saved = (await api("team")).booths;
  assert.equal(saved.length, 3);
  assert.equal(saved[0].space, "1450");
  assert.equal(saved[0].hall, "西3·4");
  assert.equal(saved[0].note, "keep");
  assert.equal(saved[0].marked, true);
  assert.equal(saved[0].thumbnailUrl, undefined);
  assert.equal(saved[1].space, "999");
  assert.equal(saved[1].hall, "南3·4");
  assert.equal(saved[2].space, "1450");
});

test("one event-wide company card keeps the star and targets the selected purchase day", () => {
  const first = { id: "a", boothId: "11", day: 1, marked: true };
  const second = { id: "b", boothId: "11", day: 2 };
  const manual = { id: "c", hall: "西3·4", space: "1101", day: 3 };
  const other = { id: "d", hall: "南3·4", space: "1101", day: 2 };
  assert.deepEqual(companyCards([second, first, manual, other], 2), [
    { booth: first, purchase: second },
    { booth: manual, purchase: manual },
    { booth: other, purchase: other },
  ]);
  assert.equal(
    companyCards([manual, { ...manual, hall: "西34", day: 1 }], 1).length,
    1,
  );
});

test("mixed manual and official purchase days share the card's unambiguous desk identity", () => {
  const manual = {
    id: "manual",
    corporate: true,
    day: 1,
    hall: "西 3·4",
    space: "1111",
    marked: true,
  };
  const official = {
    ...manual,
    id: "second",
    day: 2,
    hall: "西34",
    boothId: "81",
    marked: false,
  };
  const third = { ...official, id: "third", day: 3, boothId: 81 };
  const other = { ...manual, id: "south", day: 3, hall: "南3·4" };
  const rows = [manual, official, third, other];
  assert.ok(sameCompany(official, manual));
  assert.ok(sameCompany(official, third));
  assert.ok(!sameCompany(manual, other));
  assert.deepEqual(companyCards(rows, 2)[0], {
    booth: manual,
    purchase: official,
  });
  for (const selected of [manual, official, third])
    assert.deepEqual(
      [...companyPurchaseDays(rows, selected)],
      [
        [1, "manual"],
        [2, "second"],
        [3, "third"],
      ],
    );
  const conflict = { ...third, boothId: "82" };
  assert.ok(!sameCompany(official, conflict));
  assert.equal(companyCards([manual, official, conflict], 2).length, 3);
  assert.deepEqual(
    [...companyPurchaseDays([manual, official, conflict], manual)],
    [[1, "manual"]],
  );
});
