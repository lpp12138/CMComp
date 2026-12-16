import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import { missingCompanies } from "../src/companies.js";
import { withCompanyArt } from "../src/companyArt.js";

test("all three C109 days share the 127 packaged company cuts", () => {
  const files = readdirSync(
    new URL("../public/companies/C109/", import.meta.url),
  );
  assert.equal(files.length, 127);
  for (const day of [1, 2, 3]) {
    const booths = missingCompanies([], day).map(withCompanyArt);
    assert.deepEqual(
      booths.map((b) => b.thumbnailUrl).sort(),
      files.map((file) => "/companies/C109/" + file).sort(),
    );
  }
});

test("saved company desks retain their own menus and custom thumbnails", () => {
  const booth = { day: 2, hall: "西3", space: "１１１１", imageUrl: "menu" };
  const shown = withCompanyArt(booth);
  assert.equal(shown.thumbnailUrl, "/companies/C109/1111.webp");
  assert.equal(shown.imageUrl, "menu");
  assert.equal(booth.thumbnailUrl, undefined);
  assert.equal(
    withCompanyArt({ ...booth, thumbnailUrl: "custom" }).thumbnailUrl,
    "custom",
  );
  const circle = { ...booth, hall: "东1" };
  assert.equal(withCompanyArt(circle), circle);
});
