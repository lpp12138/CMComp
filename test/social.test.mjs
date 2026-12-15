import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "cmcomp-social-"));
const previous = process.env.XDG_CACHE_HOME;
process.env.XDG_CACHE_HOME = dir;
const { scanMenus } = await import("../agent/social.mjs");
if (previous) process.env.XDG_CACHE_HOME = previous;
else delete process.env.XDG_CACHE_HOME;
test.after(() => rmSync(dir, { recursive: true, force: true }));

const booth = { id: "1", socialUrl: "https://bsky.app/profile/alice.example" };
const params = { booths: [booth], event: "C109" };
test("reports missing, unsupported and unconfigured profiles without lookups", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => {
    throw Error("Unexpected request");
  });
  const results = await scanMenus(
    {
      booths: [
        { id: "1" },
        { id: "2", socialUrl: "https://example.com" },
        { id: "3", socialUrl: "https://x.com/user" },
      ],
      event: "C109",
    },
    undefined,
    async () => {
      throw Object.assign(Error(), { code: "x-login" });
    },
  );
  assert.deepEqual(
    results.map((r) => r.status),
    ["missing", "unsupported", "x-login"],
  );
  assert.equal(fetch.mock.calls.length, 0);
});
test("only original single-image current event menus eligible, reuse cache across events, cancel waiting", async (t) => {
  const texts = [
    "#Ｃ１０９ お品書きです！",
    "C108 お品書き",
    "C107 お品書き後日",
    "C106 おしながき",
    "C106 価格表",
    "C105 お品書き",
    "C104 おしながき",
    "C103 価格表",
  ];
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      feed: texts.map((text, i) => ({
        post: {
          author: { handle: "alice.example" },
          uri: "at://did:test/x/" + i,
          record: { text, createdAt: "2026-12-20" },
          embed: {
            images: Array.from(
              { length: i === 5 ? 2 : i === 6 ? 0 : 1 },
              () => ({
                fullsize:
                  i === 7
                    ? "https://other.test/photo"
                    : "https://cdn.bsky.app/img/1.jpg",
              }),
            ),
          },
        },
      })),
    }),
  );
  const [r] = await scanMenus(params);
  assert.equal(r.status, "ready");
  assert.equal(r.candidates[0].confident, true);
  assert.equal(r.candidates.filter((p) => p.confident).length, 1);
  for (const event of ["C107", "C106", "C105", "C104", "C103", "custom"]) {
    const [s] = await scanMenus({ ...params, event });
    assert.ok(s.candidates.every((p) => !p.confident));
  }
  const shared = await scanMenus({
    ...params,
    booths: [booth, { ...booth, id: "2" }],
  });
  assert.ok(shared.every((r) => r.candidates.every((p) => !p.confident)));
  const controller = new AbortController();
  const pending = scanMenus(
    {
      ...params,
      booths: [{ id: "2", socialUrl: "https://bsky.app/profile/bob.example" }],
    },
    controller.signal,
  );
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(fetch.mock.calls.length, 1);
});
test("X webpage preview matches original images and reuses the web cache", async () => {
  const opts = {
    event: "C109",
    booths: [{ id: "1", socialUrl: "https://twitter.com/ALICE" }],
  };
  let calls = 0;
  const reader = async (handle) => {
    assert.equal(handle, "alice");
    calls++;
    return [
      {
        text: "C109 お品書き",
        images: ["https://pbs.twimg.com/media/foo"],
        menuUrl: "https://x.com/alice/status/42",
      },
    ];
  };
  for (let i = 0; i < 2; i++) {
    const [r] = await scanMenus(opts, undefined, reader);
    assert.equal(r.candidates[0].confident, true);
  }
  assert.equal(calls, 1);
});
test("X web 429 defers subsequent requests including the next batch", async () => {
  let calls = 0;
  const reader = async () => {
    calls++;
    throw Object.assign(Error(), { until: Date.now() + 60000 });
  };
  const opts = {
    booths: [
      { id: "1", socialUrl: "https://x.com/author" },
      { id: "2", socialUrl: "https://twitter.com/another" },
    ],
    event: "C109",
  };
  for (let i = 0; i < 2; i++) {
    const result = await scanMenus(opts, undefined, reader);
    assert.deepEqual(
      result.map((r) => r.status),
      ["blocked", "deferred"],
    );
  }
  assert.equal(calls, 1);
});
