import assert from "node:assert/strict";
import test from "node:test";
import { searchXMenus } from "../agent/xMenus.js";

const config = {
  base: "https://api.x.ai/v1",
  key: "test",
  model: "grok-4.7-latest",
  event: "C109",
  handles: ["alice", "bob", "Alice"],
};
test("Grok X menus use native X-only filters and reject uncited, conflicting, and unrelated posts", async (t) => {
  const stub = t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url.href, "https://api.x.ai/v1/responses");
    const params = JSON.parse(opts.body);
    assert.deepEqual(params.tools, [
      {
        type: "x_search",
        from_date: "2026-11-14",
        to_date: "2027-01-08",
        allowed_x_handles: ["alice", "bob"],
      },
    ]);
    assert.equal(params.reasoning.effort, "low");
    assert.equal(opts.headers.Authorization, "Bearer test");
    assert.equal(params.max_turns, 1);
    assert.ok(opts.signal);
    return Response.json({
      citations: [
        "https://x.com/i/status/1",
        "https://x.com/eve/status/3",
        "https://x.com/i/status/4",
        "https://x.com/bob/status/6",
      ],
      output: [
        {
          type: "message",
          content: [
            {
              type: "output_text",
              text: [
                "https://twitter.com/Alice/status/1?s=20 C109 お品書き [[1]](https://x.com/i/status/1)",
                "https://x.com/bob/status/2 uncited",
                "https://x.com/alice/status/3 wrong",
                "https://x.com/alice/status/4 ambiguous",
                "https://x.com/bob/status/4 ambiguous",
                "https://x.com/eve/status/3 other",
                "https://x.com.example/bob/status/6",
              ].join("\n"),
              annotations: [
                { type: "url_citation", url: "https://x.com/bob/status/5" },
              ],
            },
          ],
        },
      ],
    });
  });
  assert.deepEqual(await searchXMenus(config), [
    {
      handle: "alice",
      menuUrl: "https://x.com/alice/status/1",
      text: "C109 お品書き",
      date: "",
      images: [],
    },
    {
      handle: "bob",
      menuUrl: "https://x.com/bob/status/5",
      text: "",
      date: "",
      images: [],
    },
  ]);
  assert.equal(stub.mock.callCount(), 1);
});
test("relay honors proxy path, abort, empty searches and HTTP errors", async (t) => {
  const relay = {
    ...config,
    base: "https://example.org/sub/v1/chat/completions?q=1",
  };
  const responses = [
    Response.json({
      output: [
        {
          type: "custom_tool_call",
          name: "x_keyword_search",
          status: "completed",
        },
      ],
    }),
    Response.json({ output: [] }),
    new Response("private", { status: 403 }),
  ];
  const stub = t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url.href, "https://example.org/sub/v1/responses?q=1");
    assert.equal(JSON.parse(opts.body).reasoning, undefined);
    return responses.shift();
  });
  await assert.rejects(searchXMenus(relay, AbortSignal.abort()), {
    name: "AbortError",
  });
  assert.deepEqual(await searchXMenus(relay), []);
  await assert.rejects(searchXMenus(relay), /unavailable/);
  await assert.rejects(searchXMenus(relay), /HTTP 403$/);
  assert.equal(stub.mock.callCount(), 3);
});

import { verifyPosts, assessXBatch } from "../agent/menuSearch.js";
import { scanMenusAI } from "../src/menuSearch.js";
test("verify media on original posts and never auto-fill from generated text or a different author", async (t) => {
  const post = {
    handle: "alice",
    menuUrl: "https://x.com/alice/status/123",
    text: "C109 お品書き",
    images: [],
  };
  const image = "https://pbs.twimg.com/media/123.jpg";
  const tweet = {
    id_str: "123",
    user: { screen_name: "Alice" },
    text: "C109 お品書きです",
    mediaDetails: [{ type: "photo", media_url_https: image }],
  };
  const replies = [
    tweet,
    { ...tweet, user: { screen_name: "another" } },
    { ...tweet, text: "C108 お品書き" },
    {},
  ];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(replies.shift()),
  );
  const booths = [{ id: "a", handle: "alice" }];
  async function read() {
    return assessXBatch(booths, "C109", await verifyPosts([post]))[0]
      .candidates;
  }
  const hits = await read();
  assert.equal(hits[0].confident, true);
  assert.deepEqual(hits[0].images, [image]);
  assert.deepEqual(await read(), []);
  assert.equal((await read())[0].confident, false);
  assert.equal((await read())[0].confident, false);
});
test("Grok batches are bounded, advance on repeated scans, and ignore private fields", async () => {
  const booths = Array.from({ length: 7 }, (_, i) => ({
    id: i,
    socialUrls: ["https://www.pixiv.net/users/1", "https://x.com/user" + i],
    note: "never-send",
  }));
  const calls = [];
  const run = () =>
    scanMenusAI(
      booths,
      "C109",
      config,
      new AbortController().signal,
      async (route, body) => {
        assert.equal(route, "menus");
        assert.doesNotMatch(JSON.stringify(body), /never-send/);
        calls.push(body.handles);
        return [];
      },
    );
  assert.equal((await run()).filter((r) => r.status === "deferred").length, 2);
  assert.equal((await run()).filter((r) => r.status === "empty").length, 7);
  await run();
  assert.deepEqual(
    calls.map((c) => c.length),
    [5, 2],
  );
});

test("circle-name search sends no booth notes and never auto-fills an inferred account", async (t) => {
  t.mock.method(globalThis, "fetch", async (_, init) => {
    const body = JSON.parse(init.body);
    assert.deepEqual(body.tools, [
      { type: "x_search", from_date: "2026-11-14", to_date: "2027-01-08" },
    ]);
    assert.deepEqual(JSON.parse(body.input).targets, ["例"]);
    return Response.json({
      citations: ["https://x.com/i/status/321"],
      output: [
        {
          type: "message",
          content: [
            {
              type: "output_text",
              text: "https://x.com/creator/status/321 C109 お品書き",
            },
          ],
        },
      ],
    });
  });
  const [row] = await scanMenusAI(
    [{ id: 4, name: "例", note: "private" }],
    "C109",
    config,
    new AbortController().signal,
    (route, body) => (route === "chat" ? { text: "[1]" } : searchXMenus(body)),
  );
  assert.equal(row.candidates[0].handle, "creator");
  assert.equal(row.candidates[0].confident, false);
});

test("Grok bare status IDs require the matching author on the original post", async (t) => {
  const { menuSearch } = await import("../agent/menuSearch.js");
  t.mock.method(globalThis, "fetch", async (url) =>
    String(url).includes("tweet-result")
      ? Response.json({
          id_str: "987",
          text: "C109 お品書き",
          user: { screen_name: "Alice" },
          photos: [{ url: "https://pbs.twimg.com/media/example.jpg" }],
        })
      : Response.json({
          output: [],
          citations: ["https://x.com/i/status/987"],
        }),
  );
  assert.equal((await menuSearch(config))[0].handle, "alice");
  assert.deepEqual(await menuSearch({ ...config, handles: ["bob"] }), []);
});
