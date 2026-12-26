import test from "node:test";
import assert from "node:assert/strict";
import { scanMenusAI } from "../src/menuSearch.js";
import { menuPatch } from "../src/menuDecision.js";
import { socialLinks } from "../src/social.js";
import { xHandle } from "../src/menuProfiles.js";

const options = {
  base: "https://api.x.ai/v1",
  key: "fixture",
  model: "grok-4.7-latest",
};
const guest = "https://x.com/guest72";
const pixiv = "https://www.pixiv.net/users/720";
const booth = {
  id: "072",
  webId: "720",
  name: "白雪",
  day: 1,
  space: "ケ54a",
  description: "ゲスト " + guest + " " + pixiv,
};
const post = {
  handle: "guest72",
  text: "C109 お品書き 白雪 ケ54a",
  images: ["https://pbs.twimg.com/media/fixture.jpg"],
  menuUrl: guest + "/status/456",
  verified: true,
};

test("guest-only descriptions cannot bypass Circle.ms and auto-write a menu", async () => {
  const calls = [];
  const [row] = await scanMenusAI(
    [booth],
    "C109",
    options,
    undefined,
    async (route, body) => {
      calls.push([route, body]);
      if (route === "webcatalog")
        return {
          status: "ready",
          rows: [
            {
              ...booth,
              socialUrl: guest,
              socialUrls: [guest],
              profileUrls: [],
            },
          ],
        };
      return [post];
    },
  );
  assert.equal(menuPatch(booth, row.candidates), undefined);
  assert.equal(row.candidates[0].menuUrl, post.menuUrl);
  assert.equal(calls[0][0], "webcatalog");
  assert.equal(calls[1][1].circle, booth.name);
});

test("exploration keeps guest links visible without identifying them as owners", async () => {
  assert.equal(socialLinks(booth).length, 2);
  await scanMenusAI(
    [booth],
    "C109",
    options,
    undefined,
    async (_, { target }) => {
      assert.equal(target.x, undefined);
      assert.equal(target.pixiv, undefined);
      return { accounts: [], posts: [] };
    },
    undefined,
    "explore",
  );
  const owner = "https://twitter.com/owner72";
  assert.equal(xHandle({ ...booth, rawRow: [...Array(14), owner] }), "owner72");
  assert.equal(
    xHandle({ ...booth, socialUrls: [guest, owner], profileUrls: [owner] }),
    "owner72",
  );
});

test("a reader's confident guest hit remains review-only", async () => {
  const [row] = await scanMenusAI(
    [booth],
    "C109",
    options,
    undefined,
    async () => ({ text: "[1]" }),
    async () => [{ id: booth.id, candidates: [{ ...post, confident: true }] }],
    "reader",
  );
  assert.equal(row.candidates[0].menuUrl, post.menuUrl);
  assert.equal(menuPatch(booth, row.candidates), undefined);
});
