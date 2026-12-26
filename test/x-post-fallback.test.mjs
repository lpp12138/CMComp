import test from "node:test";
import assert from "node:assert/strict";
import { verifyPosts } from "../agent/menuSearch.js";
import { createXReader } from "../agent/x.mjs";
import { readStatus, extensionScript } from "../agent/xpage.mjs";
const lead = {
  handle: "alice",
  menuUrl: "https://x.com/alice/status/123",
  text: "model",
  images: [],
};
const image = "https://pbs.twimg.com/media/example.jpg";
const post = {
  ...lead,
  text: "C109 お品書き",
  date: "2026-12-28",
  images: [image],
};
test("missing X images use exact original status with bounded fallback", async (t) => {
  const noPhoto = {
    user: { screen_name: "alice" },
    id_str: "123",
    text: "C109 お品書き",
  };
  const replies = [{ __typename: "TweetTombstone" }, noPhoto, {}, {}];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(replies.shift()),
  );
  let calls = 0;
  const results = await verifyPosts(
    [lead, lead, lead, lead],
    undefined,
    async (id, signal) => {
      assert.equal(id, "123");
      assert.ok(signal);
      calls++;
      return calls === 3
        ? { ...post, handle: "bob", menuUrl: "https://x.com/bob/status/123" }
        : post;
    },
  );
  assert.equal(calls, 3);
  assert.deepEqual(results, [
    { ...post, verified: true },
    { ...post, verified: true },
    { ...lead, verified: false },
  ]);
});
test("missing X session never opens visible browser or login", async () => {
  const reader = createXReader(async (opts) => {
    assert.equal(opts.headless, true);
    return { once() {}, cookies: async () => [], close: async () => {} };
  });
  await assert.rejects(reader.readPost("123", new AbortController().signal), {
    code: "x-login",
  });
  await reader.close();
});
test("rendered X thread uses only target status images, never replies or quoted media", async (t) => {
  const { chromium } = await import("playwright-core");
  let browser;
  for (const channel of [undefined, "chrome", "msedge"])
    try {
      browser = await chromium.launch({ channel, headless: true });
      break;
    } catch {}
  if (!browser) return t.skip("No local Chromium");
  t.after(() => browser.close());
  const page = await browser.newPage();
  const article = (id) => `<article data-testid="tweet">
 <a href="/Alice/status/${id}"><time datetime="2026-12-28">date</time></a>
 <div data-testid="tweetText">C109 お品書き</div>
 <div data-testid="quoteTweet"><a href="/Alice/status/${id}/photo/2"><div data-testid="tweetPhoto"><img src="${image}?quoted"></div></a></div>
 <a href="/Alice/status/${id}/photo/1"><div data-testid="tweetPhoto"><img src="${id === "123" ? image : image + "?reply"}"></div></a>
 </article>`;
  await page.route("**/*", (route) =>
    route.request().resourceType() === "document"
      ? route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: '<a href="/home">Home</a>' + article("456") + article("123"),
        })
      : route.abort(),
  );
  await page.goto("https://x.com/i/status/123");
  await page.evaluate(() => {
    globalThis.cmcompTarget = { status: "123" };
  });
  assert.deepEqual((await page.evaluate(extensionScript())).post, post);
  assert.deepEqual(
    await readStatus(page, "123", new AbortController().signal),
    post,
  );
});
test("the Mac agent can use an exact text-only original without treating it as an image", async () => {
  const item = {
    menuUrl: "https://x.com/alice/status/123",
    text: "Moved to @news",
    images: [],
  };
  const page = {
    evaluate: async () => ({
      empty: true,
      posts: [{ ...item, menuUrl: "https://x.com/other/status/456" }, item],
    }),
  };
  const signal = new AbortController().signal;
  assert.equal(await readStatus(page, "123", signal), undefined);
  assert.equal(await readStatus(page, "999", signal, true), undefined);
  assert.deepEqual(await readStatus(page, "123", signal, true), {
    ...item,
    handle: "alice",
  });
});
