import { test } from "node:test";
import assert from "node:assert/strict";
import { postTool } from "../agent/mcpPost.js";
import { valid } from "../agent/tools.js";
import { verifyMenuPost } from "../src/mcpPost.js";
import { menuSearch } from "../agent/menuSearch.js";

const booth = {
  id: "a",
  name: "Circle",
  day: 1,
  space: "ア16a",
  socialUrl: "https://x.com/ALICE",
  socialUrls: ["https://bsky.app/profile/alice.example"],
  note: "private",
};
const ctx = { t: { booths: [booth], event: "C109" } };
const url =
  "https://mobile.twitter.com/Alice/status/123/photo/1?tracking=secret";
const image = "https://pbs.twimg.com/media/test.jpg";
const text = "C109 1日目 ア16a お品書き";
function tweet(t, data) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (target, opts) => {
    calls.push(String(target));
    if (target === "/api/agent/menus") {
      const input = JSON.parse(opts.body);
      assert.deepEqual(input, { links: ["https://x.com/i/status/123"] });
      return Response.json(await menuSearch(input, opts.signal));
    }
    const endpoint = new URL(target);
    assert.equal(endpoint.origin, "https://cdn.syndication.twimg.com");
    assert.equal(endpoint.searchParams.get("id"), "123");
    return Response.json({
      id_str: "123",
      user: { screen_name: "Alice" },
      text,
      photos: [{ url: image }, { url: "https://another.example/s.jpg" }],
      ...data,
    });
  });
  return calls;
}

test("post lookup requires an original link, no arbitrary hosts or unknown local IDs", async (t) => {
  const calls = tweet(t);
  assert.equal(postTool.annotations.readOnlyHint, true);
  assert.equal(valid({ url }, postTool.inputSchema), true);
  assert.equal(valid({ url, apply: true }, postTool.inputSchema), false);
  for (const input of [
    "https://x.com/",
    "https://x.com.evil.net/a/status/123",
    "https://x.com:4317/a/status/123",
    "https://secret@x.com/a/status/123",
    "https://bsky.app/profile/alice.example",
    "http://localhost/read",
    "https://bsky.app.evil/profile/alice.example/post/key",
  ]) {
    await assert.rejects(verifyMenuPost({ url: input }, ctx), /原帖链接/);
  }
  await assert.rejects(verifyMenuPost({ url, id: "missing" }, ctx), /找不到/);
  await assert.rejects(verifyMenuPost({ url }, ctx, AbortSignal.abort()), {
    name: "AbortError",
  });
  assert.equal(calls.length, 0);
});

test("X confirms publication by the linked account without claiming to read the image", async (t) => {
  const calls = tweet(t);
  const result = await verifyMenuPost({ url, id: "a" }, ctx);
  assert.equal(calls.length, 2);
  assert.equal(result.status, "hit");
  assert.equal(result.finding, "post");
  assert.equal(result.authorMatch, true);
  assert.equal(result.postVerified, true);
  assert.equal(result.menuVerified, false);
  assert.equal(result.text, text);
  assert.deepEqual(result.images, [image]);
  assert.equal(result.menuUrl, "https://x.com/alice/status/123");
  assert.doesNotMatch(JSON.stringify(result), /private|secret/);
  const noBooth = await verifyMenuPost(
    { url: "https://x.com/i/web/status/123" },
    ctx,
  );
  assert.equal(noBooth.status, "review");
  assert.equal(noBooth.authorMatch, null);
  assert.equal(noBooth.author, "alice");
});
test("X compares actual author against both cited handle and booth and checks day and event", async (t) => {
  tweet(t, { text: "C108 2日目 お品書き", user: { screen_name: "bob" } });
  const result = await verifyMenuPost({ url, id: "a" }, ctx);
  assert.equal(result.status, "conflict");
  assert.equal(result.authorMatch, false);
  assert.equal(result.conflicts.length, 4);
  assert.equal(result.menuVerified, false);
  assert.equal(result.author, "bob");
});
test("wrong post ID cannot supply evidence", async (t) => {
  tweet(t, { id_str: "999" });
  const result = await verifyMenuPost({ url }, ctx);
  assert.equal(result.status, "unavailable");
  assert.equal(result.postVerified, false);
  assert.equal(result.images, undefined);
});
test("Bluesky resolves identity and checks exact record, excluding quoted images", async (t) => {
  const did = "did:plc:abc",
    handle = "alice.example",
    uri = "at://" + did + "/app.bsky.feed.post/key";
  const img =
    "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/test@jpeg";
  let author = { did, handle };
  t.mock.method(globalThis, "fetch", async (target, opts) => {
    assert.equal(target.origin, "https://public.api.bsky.app");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.credentials, "omit");
    if (target.pathname.endsWith("resolveHandle")) {
      assert.equal(target.searchParams.get("handle"), handle);
      return Response.json({ did });
    }
    assert.equal(target.searchParams.get("uris"), uri);
    return Response.json({
      posts: [
        {
          uri,
          author,
          record: { text },
          embed: {
            media: {
              images: [
                { fullsize: img },
                { fullsize: "https://evil.example/img/test" },
              ],
            },
            record: { images: [{ fullsize: img + "?quoted" }] },
          },
        },
      ],
    });
  });
  const input = {
    url: "https://bsky.app/profile/alice.example/post/key",
    id: "a",
  };
  const result = await verifyMenuPost(input, ctx);
  assert.equal(result.authorMatch, true);
  assert.equal(result.status, "hit");
  assert.equal(result.finding, "post");
  assert.deepEqual(result.images, [img]);
  author = { did, handle: "bob.example" };
  assert.equal((await verifyMenuPost(input, ctx)).status, "unavailable");
});

test("multiple attachments prove publication but do not select an image or transfer a shared account", async (t) => {
  tweet(t, {
    photos: [{ url: image }, { url: "https://pbs.twimg.com/media/second.jpg" }],
  });
  const result = await verifyMenuPost({ url, id: "a" }, ctx);
  assert.equal(result.status, "hit");
  assert.equal(result.images.length, 2);
  assert.equal(result.menuVerified, false);
  for (const booths of [
    [booth, { ...booth, id: "b", day: 2 }],
    [{ ...booth, socialUrl: "", description: booth.socialUrl }],
  ]) {
    const row = await verifyMenuPost(
      { url, id: "a" },
      { t: { event: "C109", booths } },
    );
    assert.equal(row.status, "review");
  }
});
