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
