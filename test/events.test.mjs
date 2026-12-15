import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { dayNumbers, eventKey } from "../src/events.js";
import { personalApi as api } from "../src/personal.js";
test("events isolate plans, backups, media and dates; carry only unique matches", async () => {
  const old = (...args) => api(args[0], args[1], args[2], "C109");
  const next = (...args) => api(args[0], args[1], args[2], "C110");
  assert.notEqual(
    eventKey("cmcomp.token", "C110"),
    eventKey("cmcomp.token", "C109"),
  );
  assert.deepEqual(dayNumbers("C110"), [1, 2]);
  const a = await old("booths", "POST", {
    day: 3,
    name: "本屋",
    hall: "东1",
    space: "ア16a",
    marked: true,
    note: "限定本",
    progress: "bought",
  });
  await old(
    "booths/" + a.id + "/image",
    "POST",
    new Blob(["png"], { type: "image/png" }),
  );
  await old("items", "POST", { name: "本", boothId: a.id });
  const restore = await next("backup");
  assert.equal((await next("team")).booths.length, 0);
  await assert.rejects(next("booths", "POST", { name: "B", day: 3 }), /日期/);
  await assert.rejects(next("restore", "POST", await old("backup")), /活动/);
  await next("inherit", "POST", { from: "C109" });
  assert.equal((await next("team")).following.length, 1);
  await next("booths", "POST", {
    day: 1,
    name: "本屋",
    hall: "西2",
    space: "A01",
  });
  const data = await next("team");
  assert.equal(data.event, "C110");
  assert.equal(data.booths[0].marked, true);
  assert.equal(data.booths[0].note, "限定本");
  assert.equal(data.booths[0].space, "A01");
  assert.equal(data.booths[0].progress, undefined);
  assert.equal(data.items.length, 0);
  await next("restore", "POST", restore);
  assert.equal(Object.keys((await old("backup")).images).length, 1);
});
