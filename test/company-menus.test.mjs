import "./company-fixture.mjs";
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { missingCompanies } from "../src/companies.js";
import { dispatchTool } from "../src/agent.js";
import { personalApi } from "../src/personal.js";

const menuUrl = "https://example.org/day2";
const company = missingCompanies([], 2)[0];

test("a menu can be the first write to a virtual company, independently per day", async () => {
  const team = await personalApi("team");
  const ctx = {
    t: { ...team, booths: missingCompanies(team.booths) },
    api: personalApi,
    isLocal: true,
    writable: true,
    load: async () => {},
  };
  const update = () =>
    dispatchTool("update_menu", { id: company.id, menuUrl }, ctx);
  assert.deepEqual(await update(), { updated: 1 });
  const { booths } = await personalApi("team");
  assert.equal(booths.length, 1);
  assert.equal(booths[0].id, company.id);
  assert.equal(booths[0].menuUrl, menuUrl);
  assert.ok(missingCompanies(booths, 1).some((b) => b.space === company.space));
  // A second edit from a stale assistant card must not overwrite the user.
  await personalApi("booths/" + company.id, "PATCH", {
    menuUrl: "https://example.org/edit",
  });
  assert.deepEqual(await update(), { updated: 0 });
});

test("a virtual company card cannot duplicate a newly occupied team desk", async () => {
  const team = { id: "team", event: "C109" };
  const current = { ...team, booths: [{ ...company, id: "member-added" }] };
  const ctx = {
    t: { ...team, booths: [company] },
    api: async (path) => {
      assert.equal(path, "team");
      return current;
    },
    writable: true,
  };
  assert.deepEqual(
    await dispatchTool("update_menu", { id: company.id, menuUrl }, ctx),
    { updated: 0 },
  );
});
