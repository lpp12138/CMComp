import test from "node:test";
import assert from "node:assert/strict";
import { verifyMenuPost } from "../src/mcpPost.js";
import { readMenuImage } from "../src/mcpImage.js";

const media = "https://pbs.twimg.com/media/demo.jpg";
const url = (id) => "https://x.com/alice/status/" + id;
const post = (id) => ({
  menuUrl: url(id),
  handle: "alice",
  verified: true,
  images: [media],
  text: "C109 1日目 お品書き",
});
const context = () => ({
  t: {
    event: "C109",
    booths: [
      { id: "a", day: 1, socialUrl: "https://x.com/alice" },
      { id: "b", day: 2, socialUrl: "https://x.com/bob" },
    ],
  },
});
const imageOnly = { publicOnly: true };
function browser(t, request) {
  globalThis.window = {};
  t.after(() => {
    delete globalThis.window;
  });
  t.mock.method(globalThis, "fetch", request);
}

test("a public lookup serves image requests for 30s but verification refreshes and reassesses", async (t) => {
  const ctx = context();
  let now = 0,
    count = 0;
  t.mock.method(Date, "now", () => now);
  browser(t, async (target, { body }) => {
    assert.equal(target, "/api/agent/public-x-post");
    count++;
    return Response.json([post(JSON.parse(body).id)]);
  });
  const input = { url: url(1), id: "a" };
  const verified = await verifyMenuPost(input, ctx);
  assert.equal(verified.authorMatch, true);
  verified.images.length = 0;
  const alias = {
    url: "https://twitter.com/bob/status/1/photo/1?q=ignore",
    id: "b",
  };
  const image = await verifyMenuPost(alias, ctx, undefined, imageOnly);
  assert.equal(image.authorMatch, false);
  assert.equal(image.status, "conflict");
  assert.deepEqual(image.images, [media]);
  assert.equal(count, 1);
  now = 30_000;
  await verifyMenuPost(input, ctx, undefined, imageOnly);
  assert.equal(count, 2);
  await verifyMenuPost(input, ctx);
  assert.equal(count, 3);
  await verifyMenuPost(input, context(), undefined, imageOnly);
  assert.equal(count, 4);
  for (let id = 2; id <= 33; id++)
    await verifyMenuPost({ url: url(id) }, ctx, undefined, imageOnly);
  await verifyMenuPost(input, ctx, undefined, imageOnly);
  assert.equal(count, 37);
});

test("32 concurrent reads share the anonymous request and retain per-caller cancellation and verdicts", async (t) => {
  const ctx = context();
  const gate = Promise.withResolvers();
  let upstream,
    requests = 0;
  browser(t, async (target, { signal }) => {
    requests++;
    upstream = signal;
    await gate.promise;
    return Response.json([post(2)]);
  });
  const controllers = Array.from({ length: 32 }, () => new AbortController());
  const calls = controllers.map(({ signal }, i) =>
    verifyMenuPost(
      { url: url(2), id: i % 2 ? "a" : "b" },
      ctx,
      signal,
      i % 3 ? imageOnly : undefined,
    ),
  );
  controllers[0].abort();
  await assert.rejects(calls[0], { name: "AbortError" });
  assert.equal(upstream.aborted, false);
  gate.resolve();
  const results = await Promise.all(calls.slice(1));
  assert.equal(requests, 1);
  assert.ok(results.every((r, i) => r.authorMatch === (i % 2 === 0)));
});

test("one workspace limits concurrent public posts and drops cancelled queued and active reads", async (t) => {
  const ctx = context();
  const gate = Promise.withResolvers();
  const seen = [];
  let current = 0,
    peak = 0;
  browser(t, async (target, { body, signal }) => {
    const id = JSON.parse(body).id;
    peak = Math.max(++current, peak);
    seen.push(id);
    try {
      await Promise.race([
        gate.promise,
        new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          }),
        ),
      ]);
      return Response.json([post(id)]);
    } finally {
      current--;
    }
  });
  const controllers = Array.from({ length: 16 }, () => new AbortController());
  const calls = controllers.map(({ signal }, i) =>
    verifyMenuPost({ url: url(i + 1) }, ctx, signal, imageOnly),
  );
  controllers[15].abort();
  controllers[0].abort();
  await Promise.all([
    assert.rejects(calls[0], { name: "AbortError" }),
    assert.rejects(calls[15], { name: "AbortError" }),
  ]);
  gate.resolve();
  await Promise.all(calls.slice(1, 15));
  assert.equal(peak, 4);
  assert.equal(current, 0);
  assert.equal(seen.length, 15);
  assert.ok(!seen.includes("16"));
  const retry = await verifyMenuPost(
    { url: url(1) },
    ctx,
    undefined,
    imageOnly,
  );
  assert.equal(retry.postVerified, true);
  assert.equal(seen.filter((id) => id === "1").length, 2);
});

test("the image tool cannot consume private fallback data or stale metadata after a failed refresh", async (t) => {
  const ctx = context();
  let requests = 0,
    fallback = 0;
  browser(t, async (target) => {
    if (target === "/api/agent/menus") {
      fallback++;
      return Response.json([
        {
          ...post(3),
          text: "signed in",
          images: [media.replace("demo", "private")],
        },
      ]);
    }
    assert.equal(target, "/api/agent/public-x-post");
    requests++;
    return Response.json(requests === 1 || requests === 4 ? [post(3)] : []);
  });
  const input = { url: url(3) };
  assert.equal((await verifyMenuPost(input, ctx)).text, post(3).text);
  assert.equal((await verifyMenuPost(input, ctx)).text, "signed in");
  const result = await readMenuImage(input, ctx);
  assert.equal(result.postVerified, false);
  assert.equal(result.imageCount, 0);
  assert.doesNotMatch(JSON.stringify(result), /private|signed in/);
  assert.equal(
    (await verifyMenuPost(input, ctx, undefined, imageOnly)).postVerified,
    true,
  );
  assert.equal(requests, 4);
  assert.equal(fallback, 1);
});

test("Bluesky handle and DID follow-up reads share the same verified record, never a failed response", async (t) => {
  const ctx = context();
  const did = "did:plc:alice",
    handle = "alice.example";
  const uri = "at://" + did + "/app.bsky.feed.post/key";
  const fullsize =
    "https://cdn.bsky.app/img/feed_fullsize/plain/" + did + "/demo@jpeg";
  let requests = 0,
    fail = false;
  t.mock.method(globalThis, "fetch", async (target) => {
    requests++;
    if (target.pathname.endsWith("resolveHandle"))
      return Response.json({ did });
    return Response.json({
      posts: fail
        ? []
        : [
            {
              uri,
              author: { did, handle },
              record: { text: "C109 お品書き" },
              embed: { images: [{ fullsize }] },
            },
          ],
    });
  });
  const input = { url: "https://bsky.app/profile/" + handle + "/post/key" };
  const verified = await verifyMenuPost(input, ctx);
  const canonical = { url: verified.menuUrl };
  assert.equal(
    (await verifyMenuPost(canonical, ctx, undefined, imageOnly)).images[0],
    fullsize,
  );
  assert.equal(requests, 2);
  fail = true;
  assert.equal((await verifyMenuPost(input, ctx)).status, "unavailable");
  assert.equal(
    (await verifyMenuPost(canonical, ctx, undefined, imageOnly)).status,
    "unavailable",
  );
  assert.equal(requests, 5);
});

test("failed public request is not cached or multiplied into private reads", async (t) => {
  const ctx = context();
  const calls = [];
  browser(t, async (target) => {
    calls.push(target);
    if (calls.length === 1) throw Error("upstream unavailable");
    return Response.json([post(4)]);
  });
  const input = { url: url(4) };
  const results = await Promise.all(
    Array.from({ length: 16 }, () => verifyMenuPost(input, ctx)),
  );
  assert.ok(results.every((r) => r.status === "unavailable"));
  assert.deepEqual(calls, ["/api/agent/public-x-post"]);
  assert.equal((await verifyMenuPost(input, ctx)).postVerified, true);
  assert.equal(calls.length, 2);
});

test("a DID-first image lookup expires when a handle refresh finds no images", async (t) => {
  const ctx = context();
  const did = "did:plc:alice",
    handle = "alice.example";
  const input = (user) => ({
    url: "https://bsky.app/profile/" + user + "/post/key",
  });
  const fullsize =
    "https://cdn.bsky.app/img/feed_fullsize/plain/" + did + "/demo@jpeg";
  let reads = 0;
  t.mock.method(globalThis, "fetch", async (target) => {
    if (target.pathname.endsWith("resolveHandle"))
      return Response.json({ did });
    return Response.json({
      posts: [
        {
          uri: "at://" + did + "/app.bsky.feed.post/key",
          author: { did, handle },
          record: { text: "C109 お品書き" },
          embed: { images: ++reads === 1 ? [{ fullsize }] : [] },
        },
      ],
    });
  });
  assert.deepEqual(
    (await verifyMenuPost(input(did), ctx, undefined, imageOnly)).images,
    [fullsize],
  );
  assert.deepEqual((await verifyMenuPost(input(handle), ctx)).images, []);
  assert.deepEqual(
    (await verifyMenuPost(input(did), ctx, undefined, imageOnly)).images,
    [],
  );
  assert.equal(reads, 3);
});

test("a direct X verification clears prior public metadata without caching signed-in results", async (t) => {
  const ctx = context();
  const input = { url: url(5) };
  let reads = 0;
  browser(t, async (target) => {
    if (target === "/api/agent/menus")
      return Response.json([{ ...post(5), text: "signed in", images: [] }]);
    assert.equal(target, "/api/agent/public-x-post");
    return Response.json(++reads === 1 ? [post(5)] : []);
  });
  assert.deepEqual(
    (await verifyMenuPost(input, ctx, undefined, imageOnly)).images,
    [media],
  );
  delete globalThis.window;
  assert.equal((await verifyMenuPost(input, ctx)).text, "signed in");
  globalThis.window = {};
  const result = await verifyMenuPost(input, ctx, undefined, imageOnly);
  assert.equal(result.status, "unavailable");
  assert.equal(reads, 2);
});
