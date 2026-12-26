import test from "node:test";
import assert from "node:assert/strict";
import { scanMenusAI } from "../src/menuSearch.js";
import { menuPatch } from "../src/menuDecision.js";
import { menuSearch } from "../agent/menuSearch.js";
import { searchXMenus } from "../agent/xMenus.js";
import { agentRequest } from "../src/agent.js";
const options = {
  base: "https://api.x.ai/v1",
  key: "fixture",
  model: "grok-4.7-latest",
};
const post = {
  handle: "snowflake",
  text: "C109 お品書き 白雪 ケ54a",
  images: ["https://pbs.twimg.com/media/fixture.jpg"],
  menuUrl: "https://x.com/snowflake/status/456",
  verified: true,
};
const booth = {
  id: "test",
  name: "白雪",
  day: 1,
  space: "ケ54a",
  sourceId: "C109:1",
  note: "private",
};
const scan = (bs, request, mode = "auto", signal) =>
  scanMenusAI(bs, "C109", options, signal, request, undefined, mode);
test("auto scan resolves missing account from matching official listing and profile without writing or transmitting personal fields", async () => {
  const calls = [];
  const request = async (route, body) => {
    calls.push([route, body]);
    if (route === "webcatalog")
      return {
        status: "ready",
        rows: [
          {
            day: 1,
            space: "ケ54a",
            name: "白雪",
            webId: "404",
            ...(body.profileId
              ? { socialUrls: ["https://twitter.com/Snowflake"] }
              : {}),
          },
        ],
      };
    return [post];
  };
  const [row] = await scan([booth], request);
  assert.deepEqual(
    calls.map(([route]) => route),
    ["webcatalog", "webcatalog", "menus"],
  );
  assert.equal(calls[1][1].profileId, "404");
  assert.deepEqual(calls[2][1].handles, ["snowflake"]);
  assert.doesNotMatch(JSON.stringify(calls), /private|C109:1/);
  assert.equal(menuPatch(booth, row.candidates).imageUrl, post.images[0]);
  assert.equal(booth.socialUrl, undefined);
  await scan([booth], request);
  assert.equal(calls.length, 3);
});
test("unrelated catalog rows, ambiguous accounts and login failures keep the circle in name-only review", async () => {
  for (const [i, change] of [
    { webId: "99" },
    { day: 2 },
    { space: "ケ54b" },
    { socialUrls: ["https://x.com/snowflake", "https://x.com/another"] },
    { socialUrl: "https://x.com/snowflake/status/456" },
    null,
  ].entries()) {
    const b = {
      ...booth,
      id: "bad" + i,
      webId: String(510 + i),
      name: "circle" + i,
    };
    const calls = [];
    const [r] = await scan([b], async (route, data) => {
      calls.push([route, data]);
      if (route === "webcatalog")
        return change
          ? {
              status: "ready",
              rows: [{ ...b, socialUrl: "https://x.com/snowflake", ...change }],
            }
          : { status: "login" };
      return [post];
    });
    assert.equal(calls.at(-1)[1].circle, b.name);
    assert.equal(menuPatch(b, r.candidates), undefined);
  }
});
test("cancel during catalog enrichment stops before model billing", async () => {
  const ctrl = new AbortController();
  let calls = 0;
  await assert.rejects(
    scan(
      [{ ...booth, webId: "777" }],
      async () => {
        calls++;
        ctrl.abort();
        return { status: "login" };
      },
      "auto",
      ctrl.signal,
    ),
    { name: "AbortError" },
  );
  assert.equal(calls, 1);
});
test("grouped names are assigned by normalized original text, never by position, and single retry is independent", async () => {
  const bs = ["雪", "雪花堂", "Moon Lab", "松", "竹", "梅"].map((name, id) => ({
    name,
    id,
    note: "private",
  }));
  const calls = [];
  const request = async (route, data) => {
    calls.push([route, data]);
    return [
      { ...post, text: "C109 雪花堂 お品書き" },
      {
        ...post,
        menuUrl: post.menuUrl + "2",
        text: "C109 ＭＯＯＮ　ＬＡＢ お品書き",
      },
    ];
  };
  const rows = await scan(bs, request);
  assert.equal(calls.length, 1);
  assert.deepEqual(
    calls[0][1].circles,
    bs.slice(0, 5).map((b) => b.name),
  );
  assert.deepEqual(
    rows.map((r) => r.candidates.length),
    [0, 1, 1, 0, 0, 0],
  );
  assert.equal(rows[5].status, "deferred");
  assert.ok(rows.every((r, i) => !menuPatch(bs[i], r.candidates)));
  await scan([bs[0]], async (route, data) => {
    calls.push([route, data]);
    return [];
  });
  assert.equal(calls[1][1].circle, "雪");
  assert.doesNotMatch(JSON.stringify(calls), /private/);
});
test("NONE and background annotations never trigger status reads, failed search gets only one retry", async (t) => {
  let calls = 0;
  const input = { ...options, event: "C109", handles: ["one", "two"] };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls++;
    const params = JSON.parse(init.body);
    assert.equal(params.max_turns, 1);
    assert.match(JSON.parse(params.input).query, /from:one OR from:two/);
    return Response.json({
      output: [
        {
          type: "custom_tool_call",
          name: "x_keyword_search",
          status: calls === 2 ? "completed" : "failed",
        },
        {
          type: "message",
          content: [
            {
              type: "output_text",
              text: "NONE",
              annotations: [
                {
                  type: "url_citation",
                  url: "https://x.com/i/status/123",
                  start_index: 0,
                  end_index: 0,
                },
              ],
            },
          ],
        },
      ],
    });
  });
  assert.deepEqual(await menuSearch(input), []);
  assert.equal(calls, 2);
  await assert.rejects(searchXMenus(input), /未完成/);
  assert.equal(calls, 4);
});
test("an anchored answer can use background citations for corroboration without verifying all unrelated sources", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      output: [
        {
          type: "message",
          content: [
            {
              type: "output_text",
              text: post.menuUrl + "\nC109 お品書き 白雪",
              annotations: [456, 123].map((id) => ({
                type: "url_citation",
                url: "https://x.com/i/status/" + id,
                start_index: 0,
                end_index: 0,
              })),
            },
          ],
        },
      ],
    }),
  );
  const leads = await searchXMenus(
    { ...options, event: "C109", handles: ["snowflake"] },
    undefined,
    true,
  );
  assert.equal(leads.length, 1);
  assert.match(leads[0].text, /白雪/);
});
test("gateway excerpts use connected extension for exact status only without forwarding the API key", async (t) => {
  const sent = [];
  globalThis.chrome = {
    runtime: {
      sendMessage: async (_, data) => {
        sent.push(data);
        return data.action === "status"
          ? { enabled: true, menuPost: true }
          : { post };
      },
    },
  };
  t.after(() => delete globalThis.chrome);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json([{ ...post, images: [], verified: false, text: "excerpt" }]),
  );
  const results = await agentRequest("menus", {
    ...options,
    event: "C109",
    handles: ["snowflake"],
  });
  assert.deepEqual(sent, [
    { action: "status" },
    { action: "post", status: "456" },
  ]);
  assert.equal(results[0].verified, true);
  assert.deepEqual(results[0].images, post.images);
});
test("a provisional edition never qualifies for automatic fill", async () => {
  const b = { ...booth, id: "draft", socialUrl: "https://x.com/preview" };
  const [row] = await scan([b], async (route) =>
    route === "chat"
      ? { text: "[1]" }
      : [
          {
            ...post,
            handle: "preview",
            menuUrl: "https://x.com/preview/status/12",
            text: post.text + "（暫定）",
          },
        ],
  );
  assert.equal(menuPatch(b, row.candidates), undefined);
});

test("single name searches include normalized desk in semantic query, and a different booth bypasses the first miss", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push(JSON.parse(JSON.parse(init.body).input));
    return Response.json({
      output: [
        {
          type: "custom_tool_call",
          name: "x_semantic_search",
          status: "completed",
        },
        { type: "message", content: [{ type: "output_text", text: "NONE" }] },
      ],
    });
  });
  for (const space of ["ク５３ab", "ク５３ab", "ア18a"]) {
    await scan(
      [{ id: space, name: "月見", note: "never-send", space }],
      (_, body) => menuSearch(body),
      "name",
    );
  }
  assert.deepEqual(
    calls.map((c) => c.query),
    ["C109 月見 ク53 お品書き", "C109 月見 ア18 お品書き"],
  );
  assert.doesNotMatch(JSON.stringify(calls), /never-send/);
});

test("name-only search remains review-only on provider failure and does not switch to an unrelated source", async () => {
  let reads = 0;
  await assert.rejects(
    scanMenusAI(
      [{ ...booth, name: "failure", socialUrl: "https://x.com/fallback" }],
      "C109",
      options,
      undefined,
      async () => {
        throw Error("unavailable");
      },
      async () => {
        reads++;
        return [];
      },
      "name",
    ),
    /unavailable/,
  );
  assert.equal(reads, 0);
});

test("an incomplete batch preserves previous matches, reports failure and retries without a negative cache", async () => {
  const bs = Array.from({ length: 7 }, (_, i) => ({
    id: 1000 + i,
    name: "Example" + i,
  }));
  let count = 0;
  const request = async (route, body) => {
    count++;
    if (count === 1) return [{ ...post, text: "C109 Example0 お品書き" }];
    if (count === 2) throw Error("Grok X 搜索未完成，请缩小范围重试");
    assert.deepEqual(body.circles, ["Example5", "Example6"]);
    return [];
  };
  const first = await scan(bs, request);
  assert.equal(first[0].status, "ready");
  assert.equal(first[6].status, "deferred");
  const second = await scan(bs, request);
  assert.equal(second[0].candidates.length, 1);
  assert.equal(second[5].status, "incomplete");
  assert.equal(second[6].status, "incomplete");
  assert.equal((await scan(bs, request))[6].status, "empty");
  assert.equal(count, 3);
});
