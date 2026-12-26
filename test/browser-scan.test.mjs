import { test } from "node:test";
import assert from "node:assert/strict";
import { browserScan } from "../src/browserScan.js";

class ScanStorage {
  getItem(key) {
    return this[key] ?? null;
  }
  setItem(key, value) {
    this[key] = value;
  }
  removeItem(key) {
    delete this[key];
  }
}
Object.defineProperty(globalThis, "localStorage", {
  value: new ScanStorage(),
  configurable: true,
});

const x = (user) => ({ id: user, socialUrl: "https://x.com/" + user });
const team = (...names) => ({ booths: names.map(x), event: "C109" });
const post = {
  text: "C109 お品書きです",
  menuUrl: "https://x.com/author/status/1",
  images: ["https://pbs.twimg.com/media/menu"],
};

test("missing text from an older reader does not block this or the next account", async () => {
  const rows = await browserScan(team("mixed", "following"), async (handle) => {
    const menu = { ...post, menuUrl: `https://x.com/${handle}/status/2` };
    return handle === "mixed"
      ? [{ images: post.images, menuUrl: "https://x.com/mixed/status/1" }, menu]
      : [menu];
  });
  assert.deepEqual(rows.map((row) => row.status), ["ready", "ready"]);
  assert.deepEqual(rows.map((row) => row.candidates.length), [1, 1]);
});

test("browser scans preserve source order and reassess cached candidates per event and shared account", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let calls = 0;
  const read = async (handle) => {
    calls++;
    assert.equal(handle, "author");
    return [post, { ...post, text: "新刊のお知らせ" }];
  };
  const booths = [
    x("Author"),
    { id: "missing" },
    { id: "same", socialUrl: "https://twitter.com/author" },
    { id: "external", socialUrl: "https://example.org" },
  ];
  const rows = await browserScan({ booths, event: "C109" }, read);
  assert.deepEqual(
    rows.map((r) => r.status),
    ["ready", "missing", "ready", "unsupported"],
  );
  assert.equal(rows[0].candidates.length, 1);
  assert.equal(rows[0].candidates[0].confident, false);
  const [one] = await browserScan(team("author"), read);
  assert.equal(one.candidates[0].confident, true);
  const [old] = await browserScan({ ...team("author"), event: "C110" }, read);
  assert.equal(old.candidates[0].confident, false);
  assert.equal(calls, 1);
  now += 6 * 3600_000;
  await browserScan(team("author"), read);
  assert.equal(calls, 2);
});
test("batches process ten uncached X handles and resume remaining profiles on the next scan", async () => {
  let calls = 0;
  const read = async () => {
    calls++;
    return [];
  };
  const targets = team(...Array.from({ length: 12 }, (_, i) => "buyer" + i));
  const rows = await browserScan(targets, read);
  assert.equal(calls, 10);
  assert.equal(rows.filter((row) => row.status === "deferred").length, 2);
  const second = await browserScan(targets, read);
  assert.equal(calls, 12);
  assert.ok(second.every((row) => row.status === "empty"));
});
test("X login and unavailable statuses, cancellation, and blocked platform do not prevent Bluesky original matching", async (t) => {
  const [missing] = await browserScan(team("nouser"));
  assert.equal(missing.status, "x-login");
  const controller = new AbortController();
  await assert.rejects(
    browserScan(
      team("cancel"),
      async () => {
        controller.abort();
        return [];
      },
      controller.signal,
    ),
    { name: "AbortError" },
  );
  const bluesky = {
    author: { handle: "a.test" },
    record: { text: "C109 おしながき" },
    uri: "at://did/app/post",
    embed: { images: [{ fullsize: "https://cdn.bsky.app/view" }] },
  };
  const fake = t.mock.method(globalThis, "fetch", async (url) => {
    assert.match(url, /public\.api\.bsky\.app.+actor=a\.test/);
    return Response.json({
      feed: [
        { post: bluesky },
        { post: bluesky, reason: {} },
        { post: { ...bluesky, author: { handle: "wrong" } } },
      ],
    });
  });
  const stars = team("unavailable", "login", "later");
  stars.booths.push({ id: "b", socialUrl: "https://bsky.app/profile/a.test" });
  const rows = await browserScan(stars, async (handle) => {
    throw Object.assign(Error(), { code: "x-" + handle });
  });
  assert.deepEqual(
    rows.map((r) => r.status),
    ["x-unavailable", "x-login", "deferred", "ready"],
  );
  assert.equal(rows[3].candidates.length, 1);
  assert.equal(rows[3].candidates[0].confident, true);
  assert.equal(fake.mock.calls.length, 1);
});
test("a throttled X response blocks only uncached X targets through the specified reset", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const read = async () => {
    throw Object.assign(Error(), { until: now + 30000 });
  };
  const rows = await browserScan(team("limit", "limit2"), read);
  assert.deepEqual(
    rows.map((r) => r.status),
    ["blocked", "deferred"],
  );
  assert.equal(
    (await browserScan(team("limit2"), async () => []))[0].status,
    "blocked",
  );
  now += 30001;
  assert.equal(
    (await browserScan(team("limit2"), async () => []))[0].status,
    "empty",
  );
});
