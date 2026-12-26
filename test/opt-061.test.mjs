import assert from "node:assert/strict";
import test from "node:test";
import { menuPatch } from "../src/menuDecision.js";
import { scanMenusAI } from "../src/menuSearch.js";

const scan = (booths, rows) =>
  scanMenusAI(
    booths,
    "C109",
    { base: "https://example.org/v1", model: "fixture" },
    new AbortController().signal,
    async () => ({ text: "[1]" }),
    async () => rows,
    "reader",
  );

const post = {
  menuUrl: "https://x.com/moon/status/123",
  images: ["https://pbs.twimg.com/media/menu.jpg"],
  text: "C109お品書き ク-53ab 月見本舗",
  verified: true,
  confident: true,
};

test("shared accounts stay manual even if only one row has a verified candidate and the judge accepts it", async () => {
  const booth = {
    id: 1,
    name: "月見本舗",
    space: "ク53",
    socialUrl: "https://x.com/moon",
  };
  const rows = [{ id: 1, candidates: [post] }];
  const [single] = await scan([booth], rows);
  assert.ok(menuPatch(booth, single.candidates));
  const [shared] = await scan(
    [booth, { id: 2, socialUrl: "https://twitter.com/MOON" }],
    rows,
  );
  assert.equal(menuPatch(booth, shared.candidates), undefined);
  assert.equal(post.confident, true);
});

test("manual candidates reuse one account lookup per booth across both checks", async () => {
  let reads = 0;
  const booths = Array.from({ length: 256 }, (_, id) => ({
    id,
    get socialUrl() {
      reads++;
      return "https://x.com/artist" + id;
    },
  }));
  const rows = booths.map(({ id }) => ({
    id,
    candidates: [{ ...post, confident: false }],
  }));
  const results = await scan(booths, rows.reverse());
  assert.equal(results.length, booths.length);
  assert.equal(reads, booths.length);
});
