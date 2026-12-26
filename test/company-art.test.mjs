import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { missingCompanies } from "../src/companies.js";
import { withCompanyArt } from "../src/companyArt.js";

test("the public build has no packaged corporate directory or images", () => {
  assert.equal(
    existsSync(new URL("../public/companies/C109/", import.meta.url)),
    false,
  );
  assert.deepEqual(missingCompanies([]), []);
});

test("saved desks retain user images without requesting packaged cuts", () => {
  const booth = { day: 2, hall: "西3", space: "１１１１", imageUrl: "menu" };
  assert.deepEqual(withCompanyArt(booth), { ...booth, corporate: true });
  assert.equal(
    withCompanyArt({ ...booth, thumbnailUrl: "custom" }).thumbnailUrl,
    "custom",
  );
});

import { companyId, companyMapUrl } from "../src/companyArt.js";
import { shareAction } from "../src/teamCloud.js";
import { combined } from "../src/tables.js";
import { encodeRows, decodeRows } from "../src/sheets.js";
import { validateTable } from "../src/cloudValidation.js";

test("company identity survives encrypted table and Google sheet formats without a session or a desk number", () => {
  for (const located of [true, false]) {
    const original = {
      id: "corp-1-ms-987",
      name: "Test company",
      day: 1,
      hall: located ? "西3·4" : "",
      space: located ? "1111" : "",
      boothId: "987",
      corporate: true,
      note: "private",
      thumbnailUrl: "data:image/jpeg;base64,AA==",
    };
    const { booth, items } = shareAction(original, {
      event: "C109",
      items: [
        {
          id: "item",
          name: "Product",
          quantity: 1,
          price: 100,
          boothId: original.id,
        },
      ],
    });
    assert.equal(booth.boothId, "987");
    assert.equal(booth.corporate, true);
    assert.equal(booth.thumbnailUrl, undefined);
    assert.equal(booth.note, "");
    const git = { version: 1, booths: [booth], items };
    validateTable(git);
    for (const table of [git, decodeRows(encodeRows(git, "alice"), "alice")]) {
      const team = combined("repo", "bob", [{ login: "alice", table }], "team");
      const [b] = team.booths;
      assert.equal(b.boothId, "987");
      assert.equal(b.corporate, true);
      assert.equal(b.circleUrl, "https://webcatalog.circle.ms/booth/987");
      assert.equal(
        companyMapUrl(b),
        "https://webcatalog.circle.ms/map?boothId=987&hall=c1",
      );
      assert.equal(team.items[0].boothId, b.id);
      if (located) assert.equal(b.space, original.space);
    }
  }
});

test("old records recover map IDs only from official data and use a hall guide for a printed number", () => {
  const url = "https://webcatalog.circle.ms/booth/321";
  const old = {
    name: "Example",
    day: 2,
    circleUrl: url + "?foo=bar",
    id: "old",
  };
  assert.equal(withCompanyArt(old).boothId, "321");
  assert.equal(withCompanyArt(old).corporate, true);
  assert.equal(companyId({ id: "corp-2-ms-321" }), "321");
  assert.equal(
    companyId({ circleUrl: url.replace(".ms/", ".ms.example.org/") }),
    "",
  );
  assert.equal(companyId({ circleUrl: url.replace("booth", "circle") }), "");
  assert.equal(companyId({ id: "corp-1-1111" }), "");
  assert.match(companyMapUrl({ hall: "西3", space: "1111" }), /\.pdf#page=10$/);
  assert.match(
    companyMapUrl({ hall: "南3·4", space: "1111" }),
    /\.pdf#page=12$/,
  );
});
