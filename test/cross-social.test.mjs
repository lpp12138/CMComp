import test from "node:test";
import assert from "node:assert/strict";
import { crossSocial } from "../src/crossSocial.js";

const pixiv = "https://www.pixiv.net/users/12345";
const x = "https://x.com/Mixed_01";
const skeb = "https://skeb.jp/@Mixed_01";

test("linked profiles retain case, compare aliases and reject conflicting owners", async () => {
  const calls = [];
  const lookup = (current) =>
    crossSocial({
      links: [pixiv],
      current,
      request: async (route, body) => {
        calls.push([route, body]);
        return { links: [x, skeb] };
      },
    });
  assert.deepEqual(await lookup([pixiv]), [x, skeb]);
  assert.deepEqual(
    await lookup([pixiv, "https://mobile.twitter.com/mixed_01"]),
    [skeb],
  );
  assert.deepEqual(await lookup([pixiv, "https://x.com/other"]), []);
  assert.deepEqual(await lookup([pixiv, x, "https://x.com/other"]), []);
  assert.deepEqual(await lookup([pixiv, "https://pixiv.net/users/22"]), []);
  assert.deepEqual(
    calls,
    Array(3).fill(["public-profile", { pixivId: "12345" }]),
  );
});

test("background X reader backs off after login, while manual refresh can retry", async (t) => {
  globalThis.cmcompProfileLinks = true;
  t.after(() => delete globalThis.cmcompProfileLinks);
  let calls = 0;
  const lookup = (force = false) =>
    crossSocial({
      links: [x],
      current: [x],
      force,
      request: async (route, { handle }, signal) => {
        assert.equal(route, "profile-links");
        assert.equal(handle, "mixed_01");
        assert.ok(signal instanceof AbortSignal);
        return ++calls === 1
          ? { stage: "login" }
          : { profileLinks: [skeb, pixiv] };
      },
    });
  await assert.rejects(lookup(), /x-login/);
  assert.deepEqual(await lookup(), []);
  assert.equal(calls, 1);
  assert.deepEqual(await lookup(true), [skeb, pixiv]);
  assert.equal(calls, 2);
});
