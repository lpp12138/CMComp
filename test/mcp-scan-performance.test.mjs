import test from "node:test";
import assert from "node:assert/strict";
import { profile } from "../src/browserScan.js";
import { socialLinks } from "../src/social.js";
import { runMenuScan, sharedAccounts } from "../src/mcpScan.js";

function ownersFresh(booths) {
  const ids = new Map();
  for (const booth of booths) {
    for (const { href } of socialLinks(booth)) {
      const key = profile(href)?.join("/");
      if (!key) continue;
      if (!ids.has(key)) ids.set(key, new Set());
      ids.get(key).add(booth.id);
    }
  }
  return new Set([...ids.keys()].filter((k) => ids.get(k).size > 1));
}

const account = "https://x.com/Sample";
const sky = "https://bsky.app/profile/sample.test";
const candidate = {
  text: "C109 お品書き",
  verified: true,
  confident: true,
  menuUrl: "https://x.com/sample/status/1",
  images: [],
};

test("ownership cache tracks array edits, CSV fields, descriptions and excluded links", () => {
  const a = { id: "a", socialUrl: account, socialUrls: [sky] };
  const b = { id: "b", socialUrls: [], rawRow: [] };
  const rows = [a, b];
  const check = () => {
    assert.deepEqual(sharedAccounts(rows), ownersFresh(rows));
  };
  check();
  b.socialUrls.push("https://mobile.twitter.com/SAMPLE");
  check();
  b.socialUrls[0] = sky;
  check();
  b.socialUrls.length = 0;
  check();
  b.socialUrl = account;
  check();
  for (const key of ["menuUrl", "circleUrl", "imageUrl"]) {
    b[key] = account;
    check();
    delete b[key];
    check();
  }
  delete b.socialUrl;
  b.rawRow[14] = sky;
  check();
  b.rawRow[14] = account;
  check();
  b.rawRow[23] = sky;
  check();
  b.rawRow.length = 22;
  check();
  b.rawRow[14] = null;
  check();
  b.description = "新刊 " + sky;
  check();
  b.description = "詳細 " + account;
  check();
  rows.reverse();
  check();
  b.id = a.id;
  check();
  b.id = "different";
  check();
  rows.pop();
  check();
});

test("repeated ownership checks across a 12k roster only reparse changed accounts", (t) => {
  const rows = Array.from({ length: 12000 }, (_, i) => ({
    id: "b" + i,
    socialUrl: "https://x.com/x" + i,
    socialUrls: ["https://booth.pm/" + i],
    description: "詳細 https://pixiv.net/users/" + (100000 + i),
  }));
  assert.equal(sharedAccounts(rows).size, 0);
  const parse = t.mock.method(URL, "parse");
  rows.at(-1).socialUrls[0] = "https://mobile.twitter.com/X0";
  const shared = sharedAccounts(rows);
  assert.deepEqual(shared, new Set(["x/x0"]));
  assert.ok(parse.mock.callCount() < 12);
  shared.clear();
  assert.deepEqual(sharedAccounts(rows), new Set(["x/x0"]));
  assert.ok(parse.mock.callCount() < 12);
});

function setup(scan) {
  return {
    t: {
      id: "test",
      event: "C109",
      booths: [{ id: "a", socialUrl: account, marked: true }, { id: "b" }],
    },
    scan,
    writable: true,
  };
}
const failWrite = async () => assert.fail("unsafe write");

test("scans recheck account ownership, target identity and roster replacement after network wait", async () => {
  for (const change of ["shared", "removed", "replaced", "workspace"]) {
    const ctx = setup(async () => {
      if (change === "shared") ctx.t.booths[1].description = "作者 " + account;
      if (change === "removed") ctx.t.booths.shift();
      if (change === "replaced")
        ctx.t = {
          ...ctx.t,
          booths: [{ ...ctx.t.booths[0], name: "different" }],
        };
      if (change === "workspace") ctx.t = { ...ctx.t, id: "another" };
      return [{ id: "a", candidates: [candidate] }];
    });
    const scan = runMenuScan(
      { ids: ["a"], apply: true },
      ctx,
      undefined,
      failWrite,
    );
    if (change === "workspace") {
      await assert.rejects(scan, /切换/);
      continue;
    }
    const result = await scan;
    assert.equal(result.updated, 0);
    assert.equal(
      result.results[0].state,
      change === "shared" ? "review" : "incomplete",
    );
  }
});

test("long candidate lists bound preview work without dropping late ambiguity", async () => {
  let rendered = 0;
  const weak = {
    ...candidate,
    confident: false,
    get text() {
      rendered++;
      return "お品書き";
    },
  };
  const second = { ...candidate, menuUrl: "https://x.com/sample/status/2" };
  const entries = [null, ...Array(20000).fill(weak), candidate, second];
  const ctx = setup(async () => [
    { id: "a", status: "ready", candidates: entries },
  ]);
  const result = await runMenuScan(
    { ids: ["a"], apply: true },
    ctx,
    undefined,
    failWrite,
  );
  const row = result.results[0];
  assert.equal(row.state, "review");
  assert.equal(row.candidateCount, 20002);
  assert.equal(row.candidates.length, 3);
  assert.deepEqual(
    row.candidates.map((c) => c.menuUrl),
    [candidate.menuUrl, second.menuUrl, candidate.menuUrl],
  );
  assert.ok(rendered <= 6);
});
