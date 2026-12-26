import assert from "node:assert/strict";
import { test } from "node:test";
import { corporatePlans, resolveSpace } from "../src/layout.js";
import { desks } from "../src/venueData.js";

// Keep this process free of company-fixture.mjs. map.test.mjs covers the
// complementary case with synthetic rectangles loaded before the map.
test("the bundled map resolves no corporate desks without supplied coordinates", () => {
  for (const plan of Object.values(corporatePlans)) {
    assert.deepEqual(plan.tables, []);
  }
  for (const code of ["1111", "111", "2243"]) {
    assert.equal(desks.has(code), false);
    for (const day of [1, 2, 3]) {
      assert.equal(resolveSpace(code, day), null);
      assert.equal(resolveSpace("企業" + code, day), null);
    }
  }
  assert.ok(desks.has("ア16"));
});
