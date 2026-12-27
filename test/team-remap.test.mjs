import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server.mjs";
import { linkedShareAction, serverShareSources } from "../src/useTeamList.js";

const personal = {
  event: "C109",
  personal: true,
  booths: [{ id: "local", name: "Circle", day: 1, hall: "东1", space: "A01a" }],
  items: [
    { id: "book", name: "Book", quantity: 1, price: 100, boothId: "local" },
  ],
};

test("recovered local catalog IDs reuse the server share, including edits and withdrawal", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "cmcomp-remap-"));
  const app = createApp(dir, { CMCOMP_MODE: "team" }).listen(0, "127.0.0.1");
  t.after(async () => {
    app.closeAllConnections();
    await new Promise((resolve) => app.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  await once(app, "listening");
  let token;
  async function request(path, body) {
    const res = await fetch(
      "http://127.0.0.1:" + app.address().port + "/api/" + path,
      {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify(body),
      },
    );
    const result = await res.json();
    assert.ok(res.ok, JSON.stringify(result));
    return result;
  }
  token = (
    await request("teams", { nickname: "A", name: "Team", event: "C109" })
  ).token;
  await request("share", {
    event: "C109",
    source: "original",
    booth: { ...personal.booths[0], id: "original", color: 7 },
    items: [{ ...personal.items[0], boothId: "original" }],
  });
  const target = await request("team");
  const aliases = serverShareSources(target, personal);
  assert.deepEqual([...aliases], [["original", "local"]]);
  const row = target.shares[0];
  const edited = {
    ...personal,
    items: [{ ...personal.items[0], quantity: 2 }],
  };
  const payload = linkedShareAction(row, personal.booths[0], edited);
  assert.equal(payload.booth.id, "local");
  await request("share", payload);
  const after = await request("team");
  assert.equal(after.shares.length, 1);
  assert.equal(after.items.length, 1);
  assert.equal(after.items[0].quantity, 2);
  assert.equal(after.items[0].id, target.items[0].id);
  assert.equal(after.booths[0].priority, 7);
  const empty = { ...personal, items: [] };
  await request("share", linkedShareAction(row, personal.booths[0], empty));
  assert.deepEqual(
    serverShareSources(await request("team"), empty, aliases),
    aliases,
  );
  await request(
    "share",
    linkedShareAction(row, personal.booths[0], empty, true),
  );
  assert.deepEqual((await request("team")).shares, []);
});

test("never link through another member, unlinked product, wrong booth or ambiguous product IDs", () => {
  const share = { source: "a", boothId: "team", memberId: "me" };
  const item = {
    source: "a",
    sourceItem: "book",
    requesterId: "me",
    boothId: "team",
  };
  const target = { me: { id: "me" }, shares: [share], items: [item] };
  for (const patch of [
    { requesterId: "other" },
    { sourceItem: null },
    { boothId: "wrong" },
    { source: "unknown" },
  ])
    assert.equal(
      serverShareSources(
        { ...target, items: [{ ...item, ...patch }] },
        personal,
      ).size,
      0,
    );
  assert.equal(
    serverShareSources(
      { ...target, shares: [{ ...share, memberId: "other" }] },
      personal,
    ).size,
    0,
  );
  assert.equal(
    serverShareSources(
      { ...target, items: [item, { ...item, sourceItem: "extra" }] },
      {
        ...personal,
        items: [...personal.items, { id: "extra", boothId: "other" }],
        booths: [...personal.booths, { id: "other" }],
      },
    ).size,
    0,
  );
});
