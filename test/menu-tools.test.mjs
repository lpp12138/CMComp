import test from "node:test";
import assert from "node:assert/strict";
import { scanMenusAI } from "../src/menuSearch.js";
import { menuPatch } from "../src/menuDecision.js";
import { macRequest } from "../src/macSession.js";

const booth = {
  id: 1,
  name: "雪",
  author: "snow",
  day: 1,
  space: "東01",
  note: "private",
};
const options = {
  model: "glm-5.3-flash",
  base: "https://ollama.com/v1",
  key: "secret",
  searchMode: "openai",
};
const scan = (request, signal) =>
  scanMenusAI([booth], "C109", options, signal, request, null, "tools");
function call(name, params) {
  return {
    message: {
      role: "assistant",
      content: "",
      tool_calls: [
        {
          type: "function",
          id: "tool-" + name,
          function: { name, arguments: JSON.stringify(params) },
        },
      ],
    },
  };
}
const final = {
  text: JSON.stringify({
    matches: ["img1", "img2", "fake"],
    review: ["img1"],
    reason: "ok",
  }),
  message: {},
};
const post = {
  menuUrl: "https://x.com/snow/status/123",
  text: "",
  date: "2026-12-18",
  images: [
    "https://pbs.twimg.com/media/a?name=small",
    "https://pbs.twimg.com/media/b",
  ],
};
test("Mac profile tool forwards only a handle and the timeline flag", async (t) => {
  globalThis.webkit = {
    messageHandlers: {
      cmcompSession: {
        postMessage: async ({ slot, input }) => {
          assert.equal(slot, "profile");
          assert.deepEqual(input, { handle: "snow", timeline: true });
          return { feed: [post] };
        },
      },
    },
  };
  t.after(() => delete globalThis.webkit);
  assert.deepEqual(
    await macRequest("timeline", { handle: "snow", key: "private" }),
    [post],
  );
});
test("agent selects its own web query, profile and image, preview contains only inspected media", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(
      String(url),
      "https://pbs.twimg.com/media/a?format=jpg&name=medium",
    );
    assert.equal(init.credentials, "omit");
    return new Response("jpeg", { headers: { "content-type": "image/jpeg" } });
  });
  const actions = [
    call("web_search", { query: "snow C109" }),
    call("read_x_timeline", { handle: "@Snow" }),
    call("inspect_image", { id: "img1" }),
    final,
  ];
  const [row] = await scan(async (route, b) => {
    if (route === "websearch") {
      assert.equal(b.query, "snow C109");
      assert.equal(b.searchMode, "auto");
      return { results: [] };
    }
    if (route === "timeline") {
      assert.deepEqual(b, { handle: "snow" });
      return [post, { ...post, menuUrl: "https://x.com/other/status/123" }];
    }
    assert.equal(route, "chat");
    assert.doesNotMatch(JSON.stringify(b.messages), /private|secret/);
    if (b.messages.length === 1) {
      assert.match(b.messages[0].content[1].image_url.url, /^data:image\/jpeg/);
      return { text: "MENU | C109 | 价格表" };
    }
    const names = b.tools.map((t) => t.function.name);
    assert.equal(names.includes("inspect_image"), actions.length <= 2);
    return actions.shift();
  });
  assert.equal(row.candidates.length, 1);
  assert.deepEqual(row.candidates[0].images, [post.images[0]]);
  assert.equal(row.candidates[0].confident, false);
  assert.equal(menuPatch(booth, row.candidates), undefined);
  assert.equal(row.status, "ready");
});
test("login failures are not empty results and forged image IDs do not fetch anything", async () => {
  const actions = [
    call("read_x_timeline", { handle: "snow" }),
    call("inspect_image", { id: "https://example.org" }),
    final,
  ];
  const [row] = await scan(async (route) => {
    if (route === "timeline") throw Error("x-login");
    return actions.shift();
  });
  assert.equal(row.status, "x-login");
  assert.deepEqual(row.unread, ["https://x.com/snow"]);
  assert.deepEqual(row.candidates, []);
  assert.equal(row.errors.length, 2);
});
test("tool limits cap external calls and cancellation interrupts tool execution", async () => {
  let searches = 0;
  await scan(async (route, b) => {
    if (route === "websearch") {
      searches++;
      return {};
    }
    return b.tools?.some((t) => t.function.name === "web_search")
      ? call("web_search", { query: "snow" + searches })
      : final;
  });
  assert.equal(searches, 5);
  const ctrl = new AbortController();
  await assert.rejects(
    scan(async (route) => {
      if (route === "timeline") {
        ctrl.abort();
        throw Error("cancel");
      }
      return call("read_x_timeline", { handle: "snow" });
    }, ctrl.signal),
    { name: "AbortError" },
  );
});
test("only a retrieved original can supply image IDs, with cached retries and author checks", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("jpeg", { headers: { "content-type": "image/jpeg" } }),
  );
  const other = "https://x.com/other/status/456";
  const actions = [
    call("web_search", { query: "雪" }),
    call("read_x_post", { url: "https://x.com/snow/status/999" }),
    call("read_x_post", { url: other }),
    call("read_x_post", { url: post.menuUrl }),
    call("read_x_post", { url: post.menuUrl }),
    call("inspect_image", { id: "img1" }),
    final,
  ];
  const ids = [];
  let searches = 0;
  const [r] = await scan(async (route, b) => {
    if (route === "websearch") {
      if (!searches++) throw Error("HTTP 503");
      return { results: [{ url: post.menuUrl }, { url: other }] };
    }
    if (route === "menu-post") {
      ids.push(b.status);
      return { ...post, menuUrl: "https://x.com/snow/status/" + b.status };
    }
    if (b.messages.length === 1) return { text: "MENU | C109" };
    if (actions.length === 5)
      assert.match(b.messages.at(-1).content, /snow\/status\/123/);
    return actions.shift();
  });
  assert.equal(searches, 2);
  assert.deepEqual(ids, ["456", "123"]);
  assert.equal(r.candidates.length, 1);
  assert.equal(r.candidates[0].menuUrl, post.menuUrl);
  assert.deepEqual(r.coverage, { posts: 1, images: 2, inspected: 1 });
  assert.match(r.errors[0].error, /作者/);
});
test("a missing account can be retrieved by the agent from the matching Circle profile", async () => {
  const b = {
    ...booth,
    space: "ケ54a",
    webId: "93821",
    circleNote: "secret note",
  };
  let requests = 0;
  const [r] = await scanMenusAI(
    [b],
    "C109",
    options,
    undefined,
    async (route, body) => {
      if (route === "webcatalog") {
        assert.equal(body.profileId, b.webId);
        return {
          status: "ready",
          rows: [
            {
              day: 1,
              space: b.space,
              webId: b.webId,
              socialUrl: "https://x.com/Snow",
            },
          ],
        };
      }
      if (route === "timeline") return [post];
      assert.doesNotMatch(
        JSON.stringify(body.messages),
        /93821|secret note|private/,
      );
      if (!requests++) return call("lookup_circle_profile", {});
      if (requests === 2) {
        assert.deepEqual(JSON.parse(body.messages.at(-1).content), {
          handle: "snow",
        });
        return call("read_x_timeline", { handle: "snow" });
      }
      return final;
    },
    undefined,
    "tools",
  );
  assert.deepEqual(r.accounts, ["https://x.com/snow"]);
  assert.equal(b.socialUrl, undefined);
});
test("public page reads use search result IDs, never a model-supplied URL or login cookie", async (t) => {
  const { fetchMenuPage, menuPageURL } = await import("../agent/webSearch.js");
  for (const url of [
    "https://localhost/",
    "https://pixiv.net@localhost",
    "https://pixiv.net.example.org",
    "http://www.pixiv.net/",
    "https://127.0.0.1/",
  ])
    assert.equal(menuPageURL(url), undefined);
  let requests = 0;
  const url = "https://www.pixiv.net/users/123";
  t.mock.method(globalThis, "fetch", async (endpoint, init) => {
    requests++;
    assert.equal(endpoint, "https://ollama.com/api/web_fetch");
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.deepEqual(JSON.parse(init.body), { url });
    return Response.json({
      title: "雪",
      content: "C109",
      links: [post.menuUrl, "https://localhost/"],
    });
  });
  await assert.rejects(
    fetchMenuPage({ ...options, base: "https://example.org", url }),
  );
  const actions = [
    call("web_search", { query: "snow" }),
    call("read_web_page", { pageId: "https://localhost" }),
    call("read_web_page", { pageId: "page1" }),
    call("read_x_post", { url: post.menuUrl }),
    final,
  ];
  const [r] = await scan(async (route, b, s) => {
    if (route === "websearch")
      return { results: [{ url }, { url: "https://localhost" }] };
    if (route === "webfetch") return fetchMenuPage(b, s);
    if (route === "menu-post") return post;
    if (actions.length === 4)
      assert.deepEqual(JSON.parse(b.messages.at(-1).content).results, [
        { url, pageId: "page1" },
        { url: "https://localhost" },
      ]);
    if (actions.length === 2)
      assert.deepEqual(JSON.parse(b.messages.at(-1).content).links, [
        post.menuUrl,
      ]);
    return actions.shift();
  });
  assert.equal(requests, 1);
  assert.equal(r.coverage.posts, 1);
  assert.equal(r.counts.read_web_page, 1);
});
test("conversation reads reuse exact accounts, pause blocked X calls and drop stale or logged-out data", async () => {
  const { chatMenuReader } = await import("../src/chatMenuReader.js");
  let time = 0,
    calls = 0,
    error;
  const reader = chatMenuReader(
    async () => {
      calls++;
      if (error) throw Error(error);
      return [post];
    },
    () => time,
  );
  const controller = new AbortController();
  const read = (handle = "snow", signal = new AbortController().signal) =>
    reader.read("timeline", { handle }, signal);
  await read("snow", controller.signal);
  assert.deepEqual(await read("snow", controller.signal), [post]);
  assert.equal(calls, 1);
  error = "blocked";
  assert.deepEqual((await read()).value, [post]);
  await assert.rejects(read("another"), /blocked/);
  await assert.rejects(read("other"), /blocked/);
  assert.equal((await read()).cachedAt, new Date(0).toISOString());
  assert.equal(calls, 4);
  controller.abort();
  await assert.rejects(read("snow", controller.signal), { name: "AbortError" });
  time = 61000;
  error = "x-login";
  await assert.rejects(read(), /x-login/);
  error = "blocked";
  await assert.rejects(read(), /blocked/);
  error = "";
  await read();
  time += 16 * 60 * 1000;
  error = "blocked";
  await assert.rejects(read(), /blocked/);
});
test("a timeline caption remains available when the direct post has no photo", async () => {
  const actions = [
    call("read_x_timeline", { handle: "snow" }),
    call("read_x_post", { url: post.menuUrl }),
    final,
  ];
  const [row] = await scan(async (route, body) => {
    if (route === "timeline")
      return [{ ...post, text: "See @another", images: [] }];
    if (route === "menu-post") return null;
    if (actions.length === 1)
      assert.equal(
        JSON.parse(body.messages.at(-1).content).text,
        "See @another",
      );
    return actions.shift();
  });
  assert.deepEqual(row.errors, []);
  assert.equal(row.coverage.posts, 1);
  assert.equal(row.candidates.length, 0);
});
