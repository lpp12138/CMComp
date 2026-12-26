import { tr } from "../src/i18n.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chatTools, runAgentTurn } from "../src/agentChat.js";
const id = "circle";
const booth = {
  id,
  name: "お花",
  space: "A01a",
  hall: "東1",
  day: 1,
  marked: true,
  menuUrl: "https://example.org/post",
};
function workspace(overrides = {}) {
  const t = {
    id: "personal",
    name: "个人版",
    event: "C109",
    booths: [booth],
    items: [],
  };
  return {
    t,
    isLocal: true,
    viewGit: false,
    capabilities: { catalog: false, scan: false },
    ...overrides,
  };
}
const call = (name, args) => ({
  id: crypto.randomUUID(),
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});
async function action(ctx, calls, options = {}) {
  const requests = [];
  const answer = await runAgentTurn({
    question: "读取品书",
    getContext: () => ctx,
    signal: new AbortController().signal,
    complete: async (body) => {
      requests.push(body);
      return requests.length === 1
        ? { content: null, tool_calls: calls }
        : { content: "已完成 お花" };
    },
    ...options,
  });
  if (calls.some(c=>c.function.name==="set_mark")) {
    assert.equal(requests.length, 1);
    assert.ok(answer.startsWith(tr("收藏操作未执行")),answer);
    return {answer,requests};
  }
  assert.equal(answer, "已完成 お花");
  const result = requests[1].messages.filter((m) => m.role === "tool");
  assert.deepEqual(
    result.map((m) => m.tool_call_id),
    calls.map((c) => c.id),
  );
  return { requests, results: result.map((m) => JSON.parse(m.content)) };
}
test("web tools use the current library with no running MCP and keep results in protocol order", async () => {
  let located;
  const ctx = workspace({
    showOnMap: (b) => {
      located = b.id;
    },
  });
  const { requests, results } = await action(ctx, [
    call("search_circles", { marked: true, hasMenu: true }),
    call("get_circle", { id }),
    call("locate_circle", { id }),
  ]);
  assert.deepEqual(
    requests[0].messages.map((m) => m.role),
    ["system", "user"],
  );
  assert.equal(results[0].results[0].id, id);
  assert.equal(results[1].menuUrl, booth.menuUrl);
  assert.equal(located, id);
  assert.equal(
    requests[0].tools.some((t) => t.function.name === "web_catalog"),
    false,
  );
});
test("Circle.ms search from an empty library shows linked cards, reuses one screen and withholds thumbnail data", async () => {
  const calls = [],
    steps = [];
  const ctrl = new AbortController();
  const found = {
    ...booth,
    thumbnailUrl: "blob:browser-cache",
    images: ["data:image/jpeg;base64,QUJD"],
  };
  const ctx = workspace({
    capabilities: { catalog: true },
    searchOfficial: async (...args) => {
      calls.push(args);
      return { message: "官网一屏", total: 1, results: [found] };
    },
  });
  ctx.t.booths = [];
  ctx.api = async (path) => {
    assert.equal(path, "team");
    return { ...ctx.t, booths: [found] };
  };
  const { requests, results } = await action(
    ctx,
    [
      call("web_catalog", { query: " ブルアカ ", day: 1 }),
      call("web_catalog", { query: "ブルアカ", day: 1, apply: false }),
      call("get_circle", { id }),
      call("web_catalog", { query: "ブルアカ", day: 4 }),
    ],
    {
      signal: ctrl.signal,
      approve: () =>
        assert.fail("Read-only official search should not ask to write"),
      report: (step) => steps.push(step),
    },
  );
  assert.deepEqual(calls, [["ブルアカ", 1, ctrl.signal]]);
  assert.match(requests[0].messages[0].content, /web_catalog/);
  assert.equal(steps[0].matches[0].id, id);
  assert.equal(steps.length, 1);
  assert.deepEqual(steps[0].catalogQuery, { query: "ブルアカ", day: 1 });

  assert.equal(results[0].results[0].name, booth.name);
  assert.deepEqual(results[1], results[0]);
  assert.equal(results[2].id, id);
  assert.match(results[3].error, /参数/);
  assert.doesNotMatch(JSON.stringify(requests), /blob:browser-cache|base64/);
});

test("Circle.ms searches distinguish days and preserve approval for explicit imports", async () => {
  const days = [],
    steps = [];
  const ctx = workspace({
    capabilities: { catalog: true },
    searchOfficial: async (q, day) => {
      days.push(day);
      return { message: "请登录", results: [] };
    },
  });
  let approvals = 0;
  const { results } = await action(
    ctx,
    [
      call("web_catalog", { query: "ブルアカ", day: 1 }),
      call("web_catalog", { query: "ブルアカ", apply: true }),
      call("web_catalog", { query: "ブルアカ", day: 2 }),
    ],
    {
      report: (step) => steps.push(step),
      approve: () => {
        approvals++;
        return false;
      },
    },
  );
  assert.deepEqual(days, [1, 2]);
  assert.ok(steps.every((step) => !step.catalogQuery));
  assert.equal(approvals, 1);
  assert.equal(results[0].message, "请登录");
  assert.match(results[1].error, /拒绝/);
});

test("approval is per operation, and a second tool can read a just-written purchase before React renders", async () => {
  const ctx = workspace({ load: async () => {} });
  const saved = [];
  ctx.api = async (path, method, data) => {
    if (path === "team") return { ...ctx.t, items: saved };
    assert.equal(path, "items/batch");
    assert.equal(method, "POST");
    saved.push(...data.rows.map((row) => ({ ...row, boothId: data.boothId })));
  };
  let approvals = 0;
  const row = { name: "新刊", price: 500, quantity: 2 };
  const add = () => call("add_items", { boothId: id, rows: [row] });
  const { results } = await action(
    ctx,
    [add(), add(), call("list_items", { boothId: id })],
    {
      approve: async (review) => {
        assert.match(review.target, /お花/);
        return ++approvals === 1;
      },
    },
  );
  assert.equal(approvals, 2);
  assert.equal(results[0].ok, true);
  assert.match(results[1].error, /拒绝/);
  assert.deepEqual(results[2], [{ ...row, boothId: id, progress: "pending" }]);
});
test("unsupported calls and malformed arguments cannot trigger writes on GitHub merged maps", async () => {
  const ctx = workspace({
    viewGit: true,
    isLocal: false,
    capabilities: { scan: true },
  });
  const names = chatTools(ctx).map((t) => t.function.name);
  assert.ok(!names.includes("set_mark"));
  let approvals = 0;
  const { answer } = await action(
    ctx,
    [
      call("scan_menus", { apply: true }),
      call("set_mark", { id, marked: false }),
      call("list_items", { x: true }),
    ],
    { approve: () => approvals++ },
  );
  assert.equal(approvals, 0);
  assert.ok(answer.includes(tr("当前清单或设备不支持此工具")));
});
test("vision sends only explicitly approved images, after all tool results", async (t) => {
  const url = URL.createObjectURL(new Blob(["PNG"], { type: "image/png" }));
  t.after(() => URL.revokeObjectURL(url));
  const ctx = workspace();
  ctx.t.booths = [{ ...booth, imageUrl: url }];
  const image = () => call("read_menu_image", { id });
  let approvals = 0;
  const { requests, results } = await action(
    ctx,
    [call("get_circle", { id }), image(), image()],
    {
      approve: async (review) => {
        assert.equal(review.imageUrl, url);
        return ++approvals === 2;
      },
    },
  );
  assert.equal(results[0].hasImage, true);
  assert.match(results[1].error, /拒绝/);
  assert.equal(JSON.stringify(requests).includes(url), false);
  const last = requests[1].messages.at(-1);
  assert.equal(last.role, "user");
  assert.deepEqual(
    last.content.filter((p) => p.type === "image_url"),
    [{ type: "image_url", image_url: { url: "data:image/png;base64,UE5H" } }],
  );
});
test("aborting before confirmation or switching workspace prevents later dispatch", async () => {
  const ctx = workspace();
  let writes = 0;
  ctx.api = async () => writes++;
  const ctrl = new AbortController();
  const calls = [call("set_mark", { id, marked: false })];
  await assert.rejects(
    action(ctx, calls, {
      signal: ctrl.signal,
      approve: () => {
        ctrl.abort();
        return true;
      },
    }),
    { name: "AbortError" },
  );
  let latest = ctx;
  await assert.rejects(
    action(ctx, calls, {
      getContext: () => latest,
      approve: () => {
        latest = workspace({ viewGit: true });
        return true;
      },
    }),
    /已切换/,
  );
  assert.equal(writes, 0);
});
test("vision prefers the offline trip cache without re-fetching linked media", async (t) => {
  const url = "https://example.org/menu.jpg";
  const ctx = workspace();
  ctx.t.booths = [{ ...booth, imageUrl: url }];
  const savedCache = globalThis.caches;
  t.after(() => {
    if (savedCache) globalThis.caches = savedCache;
    else delete globalThis.caches;
  });
  globalThis.caches = {
    match: async (key, { cacheName }) => {
      assert.equal(cacheName, "cmcomp-images-v1:/");
      return key === url
        ? new Response(new Blob(["cached"], { type: "image/jpeg" }))
        : null;
    },
  };
  const lookup = t.mock.method(globalThis, "fetch", () => {
    throw Error("unexpected network");
  });
  const { requests } = await action(ctx, [call("read_menu_image", { id })], {
    approve: async () => true,
  });
  assert.equal(lookup.mock.calls.length, 0);
  assert.match(
    requests[1].messages.at(-1).content[1].image_url.url,
    /^data:image\/jpeg;base64,/,
  );
});
test("browser → local chat gateway → model tool call → local library → approved image, without an MCP session", async (t) => {
  const { createApp } = await import("../server.mjs");
  const { once } = await import("node:events");
  const { chatCompletion } = await import("../src/model.js");
  const server = createApp(undefined, { CMCOMP_MODE: "web" });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const imageUrl = URL.createObjectURL(
    new Blob([new Uint8Array(300 * 1024)], { type: "image/png" }),
  );
  t.after(() => {
    server.close();
    URL.revokeObjectURL(imageUrl);
  });
  const ctx = workspace();
  ctx.t.booths = [{ ...booth, imageUrl }];
  const sent = [];
  const native = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url === imageUrl) return native(url, init);
    if (url === "/api/agent/chat") return native(new URL(url, base), init);
    assert.equal(String(url), "https://test.invalid/v1/chat/completions");
    const body = JSON.parse(init.body);
    sent.push(body);
    const message =
      sent.length === 1
        ? { content: null, tool_calls: [call("read_menu_image", { id })] }
        : { content: "一本新刊" };
    return Response.json({ choices: [{ message }] });
  });
  const answer = await runAgentTurn({
    question: "读这张品书",
    getContext: () => ctx,
    signal: new AbortController().signal,
    approve: async () => true,
    complete: (payload, signal) =>
      chatCompletion(
        { base: "https://test.invalid/v1", model: "vision", key: "test-only" },
        payload,
        signal,
      ),
  });
  assert.equal(answer, "一本新刊");
  assert.equal(sent.length, 2);
  assert.ok(sent[0].tools.some((t) => t.function.name === "read_menu_image"));
  assert.equal(
    sent[1].messages.at(-1).content[1].image_url.url.length > 300 * 1024,
    true,
  );
  assert.ok(!JSON.stringify(sent).includes("test-only"));
});
test("offline linked stars require Circle before asking for approval or writing", async () => {
  const ctx = workspace();
  ctx.t.booths = [{ ...booth, webId: "999" }];
  const operations = [];
  ctx.api = async (path, method, body) => {
    if (path === "team") return ctx.t;
    operations.push([path, method, body]);
  };
  ctx.load = async () => {};
  let approvals = 0;
  const { answer } = await action(
    ctx,
    [call("set_mark", { id, marked: false })],
    { approve: async () => ++approvals },
  );
  assert.ok(answer.includes(tr("请连接 Circle.ms 后重试")));
  assert.equal(approvals, 0);
  assert.deepEqual(operations, []);
});

test("name-only preference requests send no artwork or private fields, can search Circle, and follow the current language", async () => {
  const ctx = workspace({
    capabilities: { catalog: true },
    searchOfficial: async (q) => {
      assert.equal(q, "お花");
      return { total: 0, results: [], message: "no results" };
    },
  });
  ctx.t.booths = [
    {
      ...booth,
      note: "secret-note",
      thumbnailUrl: "https://example.org/private.png",
      imageUrl: "https://example.org/book.jpg",
    },
    { ...booth, id: "other", name: "not-starred", marked: false },
  ];
  const { results, requests } = await action(
    ctx,
    [
      call("get_starred_preferences", {}),
      call("web_catalog", { query: "お花" }),
    ],
    {
      question: "What kinds of circles might I like?",
      history: [{ role: "user", content: "前の質問" }],
      approve: ({ external, args }) => external && args.query === "お花",
    },
  );
  assert.deepEqual(results[0].names, [booth.name]);
  assert.equal(results[1].message, "no results");
  assert.match(requests[0].messages[0].content, /用户当前提问的语言/);
  assert.doesNotMatch(
    JSON.stringify(requests),
    /secret-note|not-starred|example\.org|base64|image_url/,
  );
});

test("with permission, preference analysis automatically sends both starred cuts and no menu images", async () => {
  const ctx = workspace({ capabilities: { starredCuts: true } });
  ctx.t.booths = [
    {
      ...booth,
      thumbnailUrl: "data:image/png;base64,QQ==",
      secondThumbnailUrl: "data:image/png;base64,Qg==",
      imageUrl: "data:image/png;base64,Qw==",
    },
    {
      ...booth,
      id: "other",
      name: "not-starred",
      marked: false,
      thumbnailUrl: "data:image/png;base64,RA==",
    },
  ];
  const { requests, results } = await action(
    ctx,
    [call("get_starred_preferences", {})],
    { approve: () => assert.fail("already authorized") },
  );
  assert.equal(results[0].sent, 2);
  assert.deepEqual(
    requests[1].messages
      .at(-1)
      .content.filter((p) => p.type === "image_url")
      .map((p) => p.image_url.url),
    [ctx.t.booths[0].thumbnailUrl, ctx.t.booths[0].secondThumbnailUrl],
  );
  assert.doesNotMatch(
    JSON.stringify(requests),
    /not-starred|base64,Qw==|base64,RA==/,
  );
  ctx.capabilities.starredCuts = false;
  const { requests: fallback } = await action(
    ctx,
    [call("web_catalog", { query: "sample" })],
    { analyzeStars: true },
  );
  assert.match(fallback[0].messages.at(-1).content, /お花/);
  assert.doesNotMatch(JSON.stringify(fallback), /base64/);
});

test("a burst of tool calls is bounded and only the final unstarred choices appear once", async () => {
  const ctx = workspace({ capabilities: { catalog: true } });
  const calls = [],
    reports = [],
    requests = [];
  ctx.searchOfficial = async (query) => {
    calls.push(query);
    return {
      results: [
        booth,
        ...["Alpha", "Beta", "Gamma", "Delta"].map((name) => ({
          id: name,
          name,
        })),
      ],
    };
  };
  const answer = await runAgentTurn({
    question: "推荐 3 个新社团",
    analyzeStars: true,
    approve: async ({ external }) => external === true,
    getContext: () => ctx,
    signal: new AbortController().signal,
    report: (row) => reports.push(row),
    complete: async (body) => {
      requests.push(body);
      assert.equal(reports.length, 0);
      if (requests.length === 1)
        return {
          content: "intermediate",
          tool_calls: Array.from({ length: 12 }, (_, i) =>
            call("web_catalog", { query: String(i) }),
          ),
        };
      assert.deepEqual(body.tools, []);
      assert.equal(body.messages.filter((m) => m.role === "tool").length, 6);
      assert.doesNotMatch(JSON.stringify(body), /intermediate/);
      return { content: "<think>hidden</think>Beta、Alpha、Gamma" };
    },
  });
  assert.equal(answer, "Beta、Alpha、Gamma");
  assert.deepEqual(calls, ["0", "1"]);
  assert.deepEqual(
    reports.map((r) => r.matches.map((m) => m.id)),
    [["Beta", "Alpha", "Gamma"]],
  );
});
test("Day 1 recommendations can check a second directory name and recover a tool-only final reply", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      results: [
        {
          title: "C109 Snow Garden",
          snippet: "笑笑教授",
          url: "https://example.org/book",
        },
      ],
    }),
  );
  const lookups = [],
    reports = [];
  const ctx = workspace({
    capabilities: { webSearch: true, catalog: true },
    modelSettings: () => ({ base: "https://ollama.com/v1", key: "fixture" }),
    searchOfficial: async (query, day) => {
      lookups.push([query, day]);
      return {
        results: query === "Snow Garden" ? [{ ...booth, name: query }] : [],
      };
    },
  });
  const question = "帮我在Day1推荐一点笑笑教授的本子";
  let turn = 0;
  const answer = await runAgentTurn({
    question,
    getContext: () => ctx,
    signal: new AbortController().signal,
    report: (r) => reports.push(r),
    complete: async ({ messages, tools }) => {
      turn++;
      if (turn <= 2)
        return {
          tool_calls: [
            call("web_search", {
              query: turn === 1 ? "C109 笑笑教授" : "笑笑教授",
            }),
          ],
        };
      if (turn === 3)
        return {
          tool_calls: [call("web_catalog", { query: "笑笑教授", day: 1 })],
        };
      if (turn === 4) {
        assert.deepEqual(
          tools.map((t) => t.function.name),
          ["web_catalog"],
        );
        return {
          reasoning_content: "private reasoning",
          tool_calls: [call("web_catalog", { query: "Snow Garden", day: 1 })],
        };
      }
      assert.deepEqual(tools, []);
      if (turn === 5)
        return { tool_calls: [call("set_mark", { id, marked: false })] };
      assert.equal(turn, 6);
      assert.ok(messages.every((m) => !m.tool_calls && m.role !== "tool"));
      const text = JSON.stringify(messages);
      assert.ok(text.includes(question) && text.includes("Snow Garden"));
      assert.doesNotMatch(text, /private reasoning|set_mark/);
      return { content: "Snow Garden，具体新刊待核实。[[cards:1]]" };
    },
  });
  assert.equal(answer, "Snow Garden，具体新刊待核实。");
  assert.deepEqual(lookups, [
    ["笑笑教授", 1],
    ["Snow Garden", 1],
  ]);
  assert.deepEqual(
    reports.map((r) => r.matches.map((m) => m.id)),
    [[id]],
  );
});

test("six calls end in a bounded summary even if the model keeps requesting tools", async () => {
  let turn = 0;
  const ctx = workspace();
  const answer = await runAgentTurn({
    question: "查找",
    getContext: () => ctx,
    signal: new AbortController().signal,
    complete: async ({ tools }) => {
      assert.ok(++turn <= 3);
      if (turn > 1) assert.deepEqual(tools, []);
      return {
        tool_calls: Array.from({ length: 7 }, () => call("search_circles", {})),
      };
    },
  });
  assert.equal(turn, 3);
  assert.equal(answer, tr("模型未能整理查询结果，已停止继续调用工具。"));
});

test("summary retry retains permitted images and rechecks permission before resending", async () => {
  for (const revoke of [true, false]) {
    const ctx = workspace({ capabilities: { starredCuts: true } });
    ctx.t.booths = [{ ...booth, thumbnailUrl: "data:image/png;base64,QQ==" }];
    let turns = 0;
    const answer = runAgentTurn({
      question: "分析星标",
      analyzeStars: true,
      getContext: () => ctx,
      signal: new AbortController().signal,
      complete: async ({ messages, tools }) => {
        turns++;
        if (turns === 2 && revoke) ctx.capabilities.starredCuts = false;
        if (turns === 3) {
          assert.deepEqual(tools, []);
          assert.equal(
            messages.at(-1).content.filter((p) => p.type === "image_url")
              .length,
            1,
          );
          return { content: "ok" };
        }
        return {
          tool_calls: Array.from({ length: 6 }, () =>
            call("search_circles", {}),
          ),
        };
      },
    });
    if (revoke) {
      await assert.rejects(answer, /权限已变更/);
      assert.equal(turns, 2);
    } else assert.equal(await answer, "ok");
  }
});

test("forces a final response after three tool rounds and bounds long text", async () => {
  const ctx = workspace();
  let requests = 0;
  const answer = await runAgentTurn({
    question: "查找",
    getContext: () => ctx,
    signal: new AbortController().signal,
    complete: async (body) => {
      requests++;
      return body.tools.length
        ? { tool_calls: [call("search_circles", {})] }
        : { content: "private</think>" + "🌸".repeat(1200) };
    },
  });
  assert.equal(requests, 4);
  assert.equal(answer, "🌸".repeat(899) + "…");
});

test("web-first recommendation waits for a matching event booth, never renders web hits or rejected matches", async (t) => {
  const config = { base: "https://ollama.com/v1", key: "fixture-search-key" };
  const order = [],
    reports = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "/api/agent/websearch");
    assert.deepEqual(JSON.parse(init.body), { ...config, query: "C109 花" });
    order.push("web");
    return Response.json({
      results: [
        {
          title: "Unverified",
          snippet: "Look for Target",
          url: "https://example.org",
        },
      ],
    });
  });
  const ctx = workspace({
    capabilities: { catalog: true, webSearch: true },
    modelSettings: () => config,
    searchOfficial: async (query) => {
      order.push(query);
      return {
        results: [
          { name: "Unrelated", id: "skip" },
          { name: "Target", id: "match" },
        ],
      };
    },
  });
  const answer = await runAgentTurn({
    question: "推荐 3 个新社团",
    analyzeStars: true,
    approve: async ({ external }) => external === true,
    getContext: () => ctx,
    signal: new AbortController().signal,
    report: (row) => reports.push(row),
    complete: async ({ tools, messages }) => {
      assert.equal(reports.length, 0);
      assert.doesNotMatch(JSON.stringify(messages), /fixture-search-key/);
      const names = tools.map((t) => t.function.name);
      if (!order.length) {
        assert.deepEqual(names, ["web_search"]);
        return { tool_calls: [call("web_search", { query: "C109 花" })] };
      }
      if (order.length === 1) {
        assert.ok(names.includes("web_search"));
        assert.match(messages.at(-1).content, /Look for Target/);
        return { tool_calls: [call("web_catalog", { query: "Target" })] };
      }
      return { content: "推荐 Target" };
    },
  });
  assert.equal(answer, "推荐 Target");
  assert.deepEqual(order, ["web", "Target"]);
  assert.deepEqual(
    reports.map((g) => g.matches.map((m) => m.id)),
    [["match"]],
  );
  const { finalCards } = await import("../src/chatResults.js");
  assert.equal(
    finalCards(
      [{ matches: [{ name: "Unrelated", id: "skip" }] }],
      "没有找到",
      false,
    ),
    undefined,
  );
});
test("Ollama Cloud uses the official Web Search protocol with only its own API key", async (t) => {
  const { searchWeb, supportsWebSearch } =
    await import("../agent/webSearch.js");
  const config = {
    base: "https://ollama.com/v1",
    key: "fixture-key",
    query: "夏コミ",
  };
  assert.equal(supportsWebSearch(config), true);
  assert.equal(
    supportsWebSearch({ ...config, base: "https://other.example/v1" }),
    false,
  );
  assert.equal(supportsWebSearch({ ...config, key: "" }), false);
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://ollama.com/api/web_search");
    assert.equal(init.headers.Authorization, "Bearer fixture-key");
    assert.deepEqual(JSON.parse(init.body), {
      query: "夏コミ",
      max_results: 6,
    });
    return Response.json({
      results: [{ title: "星花", content: "夏", url: "https://example.org" }],
    });
  });
  assert.deepEqual((await searchWeb(config)).results, [
    { title: "星花", snippet: "夏", url: "https://example.org" },
  ]);
});
test("search follows provider origin, regardless of the selected model", async (t) => {
  const { searchWeb } = await import("../agent/webSearch.js");
  const config = {
    base: "https://api.deepseek.com/v1",
    key: "test-key",
    query: "星花",
  };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://api.deepseek.com/v1/tools/search");
    assert.deepEqual(JSON.parse(init.body), { query: "星花", count: 6 });
    return Response.json({
      results: [{ title: "花", snippet: "夏", content: "" }],
    });
  });
  assert.equal((await searchWeb(config)).results[0].snippet, "夏");
  await assert.rejects(
    searchWeb({
      ...config,
      base: "https://proxy.example/v1",
      model: "deepseek-flash",
    }),
    /未启用/,
  );
});

test("a web-only lead gets a targeted lookup within the same budget and excludes favorites on follow-up", async (t) => {
  const config = { base: "https://ollama.com/v1", key: "fixture" };
  let requests = 0,
    web = 0;
  t.mock.method(globalThis, "fetch", async () => {
    web++;
    return Response.json({
      results: [{ title: "C109 · Moon Press", snippet: "Day 2 西1ケ03b" }],
    });
  });
  const ctx = workspace({
    capabilities: { catalog: true, webSearch: true },
    modelSettings: () => config,
    searchOfficial: async (query) => {
      assert.equal(query, "Moon Press");
      return {
        results: [
          booth,
          {
            id: "found",
            name: "ＭＯＯＮ　ＰＲＥＳＳ",
            day: 2,
            hall: "西1",
            space: "ケ03b",
            marked: false,
          },
        ],
      };
    },
  });
  const reports = [];
  const answer = await runAgentTurn({
    question: "再给我几个没有收藏的选择",
    history: [{ role: "assistant", cards: [booth] }],
    signal: new AbortController().signal,
    getContext: () => ctx,
    report: (r) => reports.push(r),
    complete: async ({ messages, tools }) => {
      requests++;
      if (requests === 1) {
        assert.match(messages[0].content, /未收藏/);
        assert.equal(JSON.parse(messages[1].content).cards[0].marked, true);
        return {
          tool_calls: [
            call("web_search", { query: "C109 game", marked: false }),
          ],
        };
      }
      if (requests === 2) return { content: "Unverified Moon Press" };
      if (requests === 3) {
        assert.ok(
          tools.every((t) =>
            ["get_circle", "web_catalog", "search_circles"].includes(
              t.function.name,
            ),
          ),
        );
        assert.equal(reports.length, 0);
        return { tool_calls: [call("web_catalog", { query: "Moon Press" })] };
      }
      assert.deepEqual(tools, []);
      const rows = JSON.parse(messages.at(-1).content).results;
      assert.deepEqual(
        rows.map((r) => r.id),
        ["found"],
      );
      return {
        content: "月亮社，具体商品未确认。\n[[cards:" + rows[0].card + "]]",
      };
    },
  });
  assert.equal(answer, "月亮社，具体商品未确认。");
  assert.equal(web, 1);
  assert.equal(requests, 4);
  assert.equal(reports[0].matches[0].evidence.status, "space");
  assert.deepEqual(
    reports.map((r) => r.matches.map((m) => m.id)),
    [["found"]],
  );
});

test("card selection separates same-name tables, works on follow-ups and drops stale references", async () => {
  const ctx = workspace();
  ctx.t.booths = [booth, { ...booth, id: "second", day: 2 }];
  const history = [
    { role: "assistant", cards: [booth, { id: "deleted" }, { id: "second" }] },
  ];
  const reports = [];
  const ask = (content) =>
    runAgentTurn({
      question: "第二天那个呢",
      history,
      getContext: () => ctx,
      signal: new AbortController().signal,
      report: (r) => reports.push(r),
      complete: async ({ messages }) => {
        assert.deepEqual(
          JSON.parse(messages[1].content).cards.map((r) => r.id),
          ["circle", "second"],
        );
        return { content };
      },
    });
  assert.equal(
    await ask("<think>[[cards:1]]</think>第二天这个。\n[[cards:2,99,2]]"),
    "第二天这个。",
  );
  assert.deepEqual(
    reports[0].matches.map((m) => m.id),
    ["second"],
  );
  assert.equal(await ask("お花 不符合。[[cards:none]]"), "お花 不符合。");
  assert.equal(await ask("[[cards:none]]"), tr("没有符合条件的摊位"));
  assert.equal(reports.length, 1);
  assert.equal(await ask("[[cards:2]]"), booth.name);
  assert.equal(reports[1].matches[0].id, "second");
});

test("plain answers tolerate width, whitespace and case variations without showing nearby matches", async () => {
  const { finalCards } = await import("../src/chatResults.js");
  const groups = [
    {
      matches: [
        { name: "ＡＲＴ　ＣＬＵＢ", id: "full" },
        { name: "Art", id: "short" },
        { name: "Lu", id: "partial" },
      ],
    },
  ];
  assert.deepEqual(
    finalCards(groups, "推荐 Art   Club", false).matches.map((r) => r.id),
    ["full"],
  );
  assert.equal(finalCards(groups, "Start here", false), undefined);
});

test("an empty search can pivot to past work and still check this event in three rounds", async (t) => {
  const config = { base: "https://ollama.com/v1", key: "fixture" };
  const queries = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    queries.push(JSON.parse(options.body).query);
    return Response.json({
      results:
        queries.length === 1
          ? []
          : [
              {
                title: "C108 Snow Garden",
                snippet: "Winter book",
                url: "https://example.org/book",
              },
            ],
    });
  });
  const ctx = workspace({
    capabilities: { webSearch: true, catalog: true },
    modelSettings: () => config,
    searchOfficial: async (query) => ({
      results: [{ id: "sg", name: query, day: 1, space: "A03b", hall: "东1" }],
    }),
  });
  const reports = [];
  let turn = 0;
  await runAgentTurn({
    question: "帮我找冬日主题的画集",
    getContext: () => ctx,
    signal: new AbortController().signal,
    report: (r) => reports.push(r),
    complete: async ({ messages, tools }) => {
      turn++;
      if (turn === 1)
        return {
          tool_calls: [call("web_search", { query: "C109 winter book" })],
        };
      if (turn === 2) {
        assert.match(messages.at(-1).content, /以往作品/);
        return { tool_calls: [call("web_search", { query: "winter book" })] };
      }
      if (turn === 3) {
        assert.ok(!tools.some((t) => t.function.name === "web_search"));
        return { tool_calls: [call("web_catalog", { query: "Snow Garden" })] };
      }
      assert.equal(
        JSON.parse(messages.at(-1).content).results[0].crossCheck.status,
        "past",
      );
      return {
        content:
          "Snow Garden 曾出版相关画集，本届是否再版尚未公布。[[cards:1]]",
      };
    },
  });
  assert.deepEqual(queries, ["C109 winter book", "winter book"]);
  assert.equal(reports[0].matches[0].evidence.edition, "C108");
});

test("prompt follows the actual capabilities across all preference modes", async () => {
  const { assistantPrompt } = await import("../src/assistantPrompt.js");
  for (let mask = 0; mask < 16; mask++) {
    const [online, web, personal, analyzeStars] = [1, 2, 4, 8].map(
      (bit) => !!(mask & bit),
    );
    const prompt = assistantPrompt({
      event: "C109",
      online,
      web,
      personal,
      analyzeStars,
    });
    assert.equal(prompt.includes("web_catalog"), online);
    assert.equal(prompt.includes("web_search"), web);
    assert.equal(
      prompt.includes("get_starred_preferences"),
      personal && !analyzeStars,
    );
    assert.equal(prompt.includes("只推荐未收藏"), analyzeStars);
    if (!online) {
      assert.match(prompt, /无法实时核对/);
      assert.doesNotMatch(prompt, /核对当届目录/);
    }
    assert.match(prompt, /禁止用浏览缓存/);
    if (!online && !web) assert.match(prompt, /停止推荐/);
    assert.match(prompt, /只要本届确定发售/);
    assert.match(prompt, /始终给出正文/);
    assert.match(prompt, /【示例】.*首日摊位和旧刊.*\n\[\[cards:none\]\]/);
    assert.ok(prompt.length < 1100);
  }
});

for (const mode of ["empty second", "duplicate", "failed first"]) {
  test(
    "web lookup retains evidence and respects its budget: " + mode,
    async (t) => {
      const calls = [];
      t.mock.method(globalThis, "fetch", async (_, init) => {
        calls.push(JSON.parse(init.body).query);
        if (mode === "failed first") throw Error("offline");
        return Response.json({
          results:
            calls.length === 1
              ? [
                  {
                    title: "C108 Snow Garden",
                    url: "https://example.org/first",
                    snippet: "Book",
                  },
                ]
              : [],
        });
      });
      const ctx = workspace({
        capabilities: { catalog: true, webSearch: true },
        modelSettings: () => ({
          base: "https://ollama.com/v1",
          key: "fixture",
        }),
        searchOfficial: async () => ({
          results: [{ name: "Snow Garden", id: "sg" }],
        }),
      });
      const reports = [];
      let step = 0;
      await runAgentTurn({
        question: "推荐冬日画集",
        getContext: () => ctx,
        signal: new AbortController().signal,
        report: (r) => reports.push(r),
        complete: async ({ messages, tools }) => {
          step++;
          const web = (query) => call("web_search", { query });
          if (step === 1)
            return { tool_calls: [web("Snow Garden"), web("Parallel")] };
          if (step === 2) {
            assert.equal(calls.length, 1);
            assert.equal(
              tools.some((t) => t.function.name === "web_search"),
              mode !== "failed first",
            );
            if (mode === "failed first") return { content: "无法联网" };
            return {
              tool_calls: [
                web(mode === "duplicate" ? "ＳＮＯＷ   garden" : "winter"),
              ],
            };
          }
          if (step === 3) {
            if (mode === "duplicate")
              assert.match(messages.at(-1).content, /不同/);
            else
              assert.ok(!tools.some((t) => t.function.name === "web_search"));
            return {
              tool_calls: [call("web_catalog", { query: "Snow Garden" })],
            };
          }
          return { content: "推荐 Snow Garden。[[cards:none]]" };
        },
      });
      assert.deepEqual(
        calls,
        mode === "empty second" ? ["Snow Garden", "winter"] : ["Snow Garden"],
      );
      if (mode !== "failed first")
        assert.equal(
          reports[0].matches[0].evidence.url,
          "https://example.org/first",
        );
    },
  );
}

test("web-only recommendations resolve the consignment host using the remaining directory lookup and keep unverified leads separate", async (t) => {
  const calls = [],
    reports = [];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      results: [
        {
          title: "Organizer at Blue Desk!",
          snippet: "C109",
          url: "https://example.org/host",
        },
        {
          title: "Unknown Circle",
          snippet: "C109",
          url: "https://example.org/unknown",
        },
      ],
    }),
  );
  const ctx = workspace({
    capabilities: { catalog: true, webSearch: true },
    modelSettings: () => ({ base: "https://ollama.com/v1", key: "fixture" }),
    searchOfficial: async (query, day) => {
      calls.push([query, day]);
      return {
        results:
          query === "Blue Desk!"
            ? [
                {
                  id: "host",
                  name: "Blue Desk!",
                  day: 1,
                  hall: "东1",
                  space: "ア01b",
                },
              ]
            : [],
      };
    },
  });
  const replies = [
    { tool_calls: [call("web_search", { query: "book" })] },
    { tool_calls: [call("web_catalog", { query: "Organizer", day: 1 })] },
    {
      content:
        "1. **Organizer**（在 **Blue Desk!** 摊位寄售）\n2. **Unknown Circle**（待核实）",
    },
  ];
  await runAgentTurn({
    question: "推荐社团",
    getContext: () => ctx,
    signal: new AbortController().signal,
    report: (r) => reports.push(r),
    complete: async () => replies.shift(),
  });
  assert.deepEqual(calls, [
    ["Organizer", 1],
    ["Blue Desk!", undefined],
  ]);
  assert.deepEqual(
    reports[0].matches.map((m) => m.id),
    ["host"],
  );
  assert.deepEqual(reports[0].leads, [
    { name: "Unknown Circle", url: "https://example.org/unknown" },
  ]);
});

test("a batch seeking live candidates cannot leak local results first or fall back to old cards", async () => {
  for (const catalog of [true, false]) {
    const ctx = workspace({
      capabilities: { catalog },
      searchOfficial: async () => {
        throw Error("登录失效");
      },
    });
    const reports = [];
    const { requests, results } = await action(
      ctx,
      [
        call("recommend_circles", {}),
        call("web_catalog", { query: "花" }),
        call("search_circles", {}),
      ],
      {
        question: "推荐新社团",
        history: [{ role: "assistant", cards: [booth] }],
        report: (cards) => reports.push(cards),
      },
    );
    for (const result of results) assert.ok(result.error);
    assert.deepEqual(reports, []);
    assert.ok(
      !requests[1].tools.some(({ function: fn }) =>
        ["search_circles", "recommend_circles"].includes(fn.name),
      ),
    );
  }
});

test("personal search excludes transient directory and map rows", async () => {
  const ctx = workspace();
  ctx.t.booths.push({
    ...booth,
    id: "passive",
    name: "Cached",
    marked: false,
    catalog: true,
    webId: "1",
  });
  const { results } = await action(ctx, [
    call("search_circles", {}),
    call("recommend_circles", {}),
  ]);
  for (const result of results)
    assert.deepEqual(
      result.results.map((b) => b.id),
      ["circle"],
    );
});

test("old cards and identical cached names never validate web leads, even with an explicit reference", async (t) => {
  const ctx = workspace({
    capabilities: { catalog: true, webSearch: true },
    modelSettings: () => ({ base: "https://ollama.com/v1", key: "fixture" }),
    searchOfficial: async () => ({ results: [] }),
  });
  ctx.t.booths = [
    { ...booth, webId: "123", catalog: true, marked: false, name: "Flower" },
  ];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      results: [
        {
          title: "C109 Flower",
          snippet: "Day 1",
          url: "https://example.org/flower",
        },
      ],
    }),
  );
  const reports = [];
  let step = 0;
  await runAgentTurn({
    question: "推荐社团",
    history: [{ role: "assistant", cards: ctx.t.booths }],
    signal: new AbortController().signal,
    getContext: () => ctx,
    report: (r) => reports.push(r),
    complete: async ({ tools }) => {
      if (++step === 1)
        return { tool_calls: [call("web_search", { query: "flowers" })] };
      assert.ok(
        !tools.some((t) =>
          ["search_circles", "recommend_circles"].includes(t.function.name),
        ),
      );
      if (step === 2)
        return { tool_calls: [call("web_catalog", { query: "Flower" })] };
      return { content: "1. **Flower**（待核实）\n[[cards:1]]" };
    },
  });
  assert.deepEqual(reports[0].matches, []);
  assert.equal(reports[0].leads[0].name, "Flower");
});

test("fresh Circle card and cross-check ignore older same-ID creator data", async (t) => {
  const ctx = workspace({
    capabilities: { catalog: true, webSearch: true },
    modelSettings: () => ({ base: "https://ollama.com/v1", key: "fixture" }),
    searchOfficial: async () => ({
      results: [
        { id, webId: "1", name: "Bloom", day: 2, hall: "东3", space: "ム39b" },
      ],
    }),
  });
  ctx.t.booths = [{ ...booth, webId: "1", socialUrl: "https://x.com/oldname" }];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      results: [
        {
          title: "C109",
          snippet: "Art",
          url: "https://x.com/oldname/status/321",
        },
      ],
    }),
  );
  const replies = [
    { tool_calls: [call("web_search", { query: "art" })] },
    { tool_calls: [call("web_catalog", { query: "Bloom" })] },
    { content: "Bloom [[cards:1]]" },
  ];
  let cards;
  await runAgentTurn({
    question: "推荐",
    signal: new AbortController().signal,
    getContext: () => ctx,
    report: (r) => (cards = r),
    complete: async () => replies.shift(),
  });
  assert.equal(cards.matches[0].directory.space, "ム39b");
  assert.equal(cards.matches[0].evidence.status, "unmatched");
});

test("Google search display is separate from follow-up model requests", async (t) => {
  const grounding = {
    text: "private-grounding",
    renderedContent: "<div>google suggestions</div>",
    annotations: [],
  };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ results: [], grounding }),
  );
  const ctx = workspace({
    capabilities: { webSearch: true },
    modelSettings: () => ({
      base: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: "gemini",
      key: "fixture",
    }),
  });
  let shown;
  const { requests } = await action(
    ctx,
    [call("web_search", { query: "花" })],
    { onGrounding: (g) => (shown = g) },
  );
  assert.deepEqual(shown, grounding);
  assert.doesNotMatch(
    JSON.stringify(requests),
    /private-grounding|google suggestions/,
  );
});

test("a denied public lookup after a private read sends no request, including in the same turn", async () => {
  const queries = [];
  const ctx = workspace({
    capabilities: { catalog: true },
    searchOfficial: async (q) => queries.push(q),
  });
  const confirmations = [];
  const { results, requests } = await action(
    ctx,
    [call("list_items", {}), call("web_catalog", { query: "items" })],
    {
      history: [
        { role: "assistant", content: "hello" },
        { role: "assistant", cards: [{ id }] },
        { role: "user", content: "prior" },
      ],
      approve: async (request) => {
        confirmations.push(request);
        return false;
      },
    },
  );
  assert.deepEqual(
    requests[0].messages.map((m) => m.role),
    ["system", "assistant", "user"],
  );
  assert.equal(confirmations[0].args.query, "items");
  assert.match(results[1].error, /拒绝/);
  assert.deepEqual(queries, []);
});

test("a mark approved for an unlinked booth cannot target a newly linked favorite", async () => {
  const ctx = workspace({ capabilities: { catalog: true } });
  const { answer } = await action(
    ctx,
    [call("set_mark", { id, marked: false })],
    {
      approve: async () => {
        ctx.t.booths = [{ ...booth, webId: "345" }];
        return true;
      },
    },
  );
  assert.ok(answer.includes(tr("摊位数据已变化，请重新核对")));
});

test("scan approval presents the actual proposed changes before any writes", async () => {
  const ctx = workspace({
    capabilities: { scan: true },
    scan: async () => [
      {
        id,
        candidates: [
          {
            confident: true,
            menuUrl: booth.menuUrl,
            images: ["https://example.org/book.jpg"],
            text: "menu",
          },
        ],
      },
    ],
  });
  let changes;
  const { results } = await action(ctx, [call("scan_menus", { apply: true })], {
    approve: async (request) => {
      changes = request.args.changes;
      return false;
    },
  });
  assert.equal(changes[0].menuUrl, booth.menuUrl);
  assert.equal(changes[0].imageUrl, "https://example.org/book.jpg");
  assert.match(results[0].error, /拒绝/);
});

test("card references keep mixed web leads, none suppresses lead recovery", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      results: [
        { title: "Garden Club C109", url: "https://example.org/known" },
        { title: "Winter Circle C109", url: "https://example.org/lead" },
      ],
    }),
  );
  for (const selection of ["1", "none"]) {
    const reports = [];
    const calls = [];
    const ctx = workspace({
      capabilities: { catalog: true, webSearch: true },
      modelSettings: () => ({ base: "https://ollama.com/v1", key: "fixture" }),
      searchOfficial: async (name) => {
        calls.push(name);
        return { results: [{ id: "known", name: "Garden Club" }] };
      },
    });
    const replies = [
      { tool_calls: [call("web_search", { query: "clubs" })] },
      { tool_calls: [call("web_catalog", { query: "Garden Club" })] },
      {
        content:
          "1. **Garden Club**\n2. **Winter Circle**\n[[cards:" +
          selection +
          "]]",
      },
    ];
    await runAgentTurn({
      question: "社团",
      getContext: () => ctx,
      signal: new AbortController().signal,
      report: (row) => reports.push(row),
      complete: async () => replies.shift(),
    });
    assert.deepEqual(calls, ["Garden Club"]);
    if (selection === "none") assert.deepEqual(reports, []);
    else {
      assert.deepEqual(
        reports[0].matches.map((row) => row.id),
        ["known"],
      );
      assert.deepEqual(
        reports[0].leads.map((row) => row.name),
        ["Winter Circle"],
      );
    }
  }
});

test("Mac chat scans priority 1 favorites only, once, using the agent preview", async () => {
  const ctx = workspace({ capabilities: { scan: true, menuAgent: true } });
  ctx.t.booths = [
    { ...booth, priority: 1, color: 8 },
    { ...booth, id: "other", color: 1 },
    { ...booth, id: "off", priority: 1, marked: false },
    { ...booth, id: "another", priority: 1 },
  ];
  const scans = [];
  ctx.scan = async ([b], signal, mode) => {
    scans.push([b.id, mode]);
    if (b.id === "circle") throw Error("blocked");
    return [{ status: "empty", candidates: [] }];
  };
  let approvals = 0;
  const { results } = await action(
    ctx,
    [
      call("find_group_menus", { priority: 1 }),
      call("find_group_menus", { priority: 1 }),
    ],
    {
      approve: async () => {
        approvals++;
        return true;
      },
    },
  );
  assert.equal(approvals, 0);
  assert.deepEqual(scans, [
    ["circle", "tools"],
    ["another", "tools"],
  ]);
  assert.equal(results[0].total, 2);
  assert.equal(results[0].updated, 0);
  assert.deepEqual(
    results[0].results.map((r) => r.status),
    ["incomplete", "empty"],
  );
  assert.deepEqual(results[0], results[1]);
});
test("empty priority group never falls back to color 1 or all favorites", async () => {
  const ctx = workspace({ capabilities: { scan: true, menuAgent: true } });
  ctx.t.booths = [{ ...booth, color: 1 }];
  const { results } = await action(ctx, [
    call("find_group_menus", { priority: 1 }),
  ]);
  assert.equal(results[0].total, 0);
  assert.deepEqual(results[0].results, []);
  assert.equal(
    chatTools({ ...ctx, viewGit: true }).some(
      (t) => t.function.name === "find_group_menus",
    ),
    false,
  );
});

test("color group previews preserve favorite order with independent Mac readers", async () => {
  const ctx = workspace({
    capabilities: { scan: true, menuAgent: true },
    menuWorkers: 4,
  });
  ctx.t.booths = [
    { ...booth, color: 5, name: "first" },
    { ...booth, id: "priority", color: 1, priority: 1 },
    { ...booth, id: "unmarked", color: 5, marked: false },
    { ...booth, id: "last", name: "second", color: 5, priority: 1 },
  ];
  const order = [];
  const gate = Promise.withResolvers();
  ctx.scan = async ([b], signal, mode) => {
    assert.equal(mode, "tools");
    if (b.name === "first") await gate.promise;
    order.push(b.name);
    gate.resolve();
    return [{ status: "empty", candidates: [] }];
  };
  const { results } = await action(
    ctx,
    [call("find_group_menus", { color: 5 })],
    { approve: async () => true },
  );
  assert.deepEqual(order, ["second", "first"]);
  assert.deepEqual(
    results[0].results.map((r) => r.name),
    ["first", "second"],
  );
  assert.equal(results[0].updated, 0);
});

test("all marked menus use one chat tool even for 263 favorites and mixed failures", async () => {
  const ctx = workspace({ capabilities: { scan: true, menuAgent: true } });
  ctx.t.booths = Array.from({ length: 264 }, (_, i) => ({
    ...booth,
    id: String(i),
    name: "Circle" + i,
    marked: i < 263,
  }));
  const scanned = [];
  ctx.scan = async ([b], signal, mode) => {
    scanned.push([b.id, mode]);
    if (b.id === "6") throw Error("blocked");
    return [
      { id: b.id, status: "empty", candidates: [], reason: "x".repeat(350) },
    ];
  };
  let rounds = 0;
  const answer = await runAgentTurn({
    question: "更新一下我所有标记社团的品书",
    getContext: () => ctx,
    signal: new AbortController().signal,
    approve: async () => assert.fail("read-only work should not prompt"),
    complete: async ({ tools }) => {
      rounds++;
      assert.ok(
        tools.some(
          (t) =>
            t.function.name === "find_group_menus" &&
            t.function.parameters.properties.allMarked,
        ),
      );
      return {
        tool_calls: [
          call("find_group_menus", { allMarked: true, apply: true }),
        ],
      };
    },
  });
  assert.equal(rounds, 1);
  assert.deepEqual(
    scanned,
    ctx.t.booths.slice(0, 263).map((b) => [b.id, "tools"]),
  );
  assert.match(answer, /未找到 262 个，未完成 1 个/);
  assert.match(answer, /Circle6/);
});
test("group update only proposes single verified images and requires separate write approval", async () => {
  for (const allow of [false, true]) {
    const ctx = workspace({ capabilities: { scan: true, menuAgent: true } });
    ctx.t.booths = [
      "one",
      "old",
      "multi",
      "other",
      "review",
      "conflict",
      "ocr",
    ].map((id) => ({
      ...booth,
      id,
      name: id,
      menuUrl: "",
      imageUrl: id === "old" ? "saved" : "",
    }));
    const post = {
      classification: "matches",
      text: "C109 お品書き",
      menuUrl: "https://x.com/artist/status/42",
      images: ["https://pbs.twimg.com/media/sample"],
      evidence: "MENU | C109",
    };
    ctx.scan = async ([b]) => [
      {
        id: b.id,
        status: "ready",
        candidates:
          b.id === "multi"
            ? [post, post]
            : [
                {
                  ...post,
                  classification: b.id === "review" ? "review" : "matches",
                  evidence:
                    b.id === "other"
                      ? "OTHER"
                      : b.id === "ocr"
                        ? "MENU | C109 2日目"
                        : post.evidence,
                  text: b.id === "conflict" ? "2日目" : post.text,
                },
              ],
      },
    ];
    const writes = [];
    ctx.api = async (path, method, body) => {
      if (path === "team") return ctx.t;
      writes.push([path, body]);
    };
    ctx.load = async () => {};
    const approvals = [];
    const answer = await runAgentTurn({
      question: "更新全部星标品书",
      getContext: () => ctx,
      signal: new AbortController().signal,
      complete: async () => ({
        tool_calls: [
          call("find_group_menus", { allMarked: true, apply: true }),
        ],
      }),
      approve: async (a) => {
        approvals.push(a);
        assert.equal(writes.length, 0);
        return allow;
      },
    });
    assert.equal(approvals.length, 1);
    assert.deepEqual(
      approvals[0].args.changes.map((b) => b.id),
      ["one"],
    );
    assert.deepEqual(
      writes,
      allow
        ? [["booths/one", { menuUrl: post.menuUrl, imageUrl: post.images[0] }]]
        : [],
    );
    assert.match(answer, allow ? /已更新 1/ : /取消写入/);
  }
});
test("Circle favorites include pending local edits, excluding removals, directory cache and companies", async () => {
  const { menuFavorites, menuScope } = await import("../src/chatMenuGroup.js");
  const rows = [
    {
      ...booth,
      id: "a",
      webId: "123",
      color: 5,
      favoritePending: { patch: { marked: true } },
    },
    {
      ...booth,
      id: "b",
      sourceId: "C109:2",
      color: 5,
      day: 2,
      priority: 1,
      imageUrl: "saved",
    },
    {
      ...booth,
      id: "c",
      webId: "3",
      marked: false,
      color: 5,
      favoritePending: { patch: { marked: false } },
    },
    { ...booth, id: "d", webId: "4", marked: false },
    { ...booth, id: "e", color: 5, corporate: true },
    { ...booth, id: "f", color: 3 },
  ];
  assert.deepEqual(menuScope(rows), {
    total: 3,
    circle: 2,
    colors: { 3: 1, 5: 2 },
    priority: 1,
    missing: 2,
  });
  const ids = (filter) => menuFavorites(rows, filter).map((b) => b.id);
  assert.deepEqual(
    ids({ allMarked: true, color: 5, source: "circle", missing: true }),
    ["a"],
  );
  assert.deepEqual(ids({ source: "local" }), ["f"]);
  assert.deepEqual(ids({ day: 2, priority: 1 }), ["b"]);
});
test("follow-up queries page through prior evidence without new scans and stay in the same library", async () => {
  const ctx = workspace({
    capabilities: { scan: true, menuAgent: true },
    scan: assert.fail,
  });
  const lastMenus = {
    workspace: "personal",
    event: "C109",
    results: Array.from({ length: 10 }, (_, i) => ({
      ...booth,
      id: String(i),
      accounts: ["https://x.com/snow"],
      candidates: [
        { classification: "matches", url: "https://x.com/snow/status/" + i },
      ],
    })),
  };
  const {
    results: [result],
  } = await action(
    ctx,
    [call("last_menu_results", { query: "Snow", status: "hit", offset: 8 })],
    { lastMenus, approve: assert.fail },
  );
  assert.equal(result.total, 10, JSON.stringify(result));
  assert.equal(result.results.length, 2);
  assert.match(result.results[1].candidates[0].url, /status\/9$/);
  const { requests } = await action(ctx, [call("last_menu_results", {})], {
    lastMenus: { ...lastMenus, event: "C108" },
  });
  assert.equal(
    requests[0].tools.some((t) => t.function.name === "last_menu_results"),
    false,
  );
});
test("general reference lookup uses no catalog, local records or chat credentials", async (t) => {
  const ctx = workspace({
    capabilities: { catalog: true, webSearch: true },
    searchOfficial: assert.fail,
    modelSettings: () => ({
      searchMode: "exa",
      base: "https://ollama.com/v1",
      key: "secret",
    }),
  });
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "/api/agent/websearch");
    assert.deepEqual(JSON.parse(init.body), {
      searchMode: "exa",
      query: "Vite",
    });
    return Response.json({
      results: [
        { title: "Vite docs", url: "https://vite.dev/", snippet: "Vite build" },
      ],
    });
  });
  const r = await action(
    ctx,
    [call("web_search", { query: "Vite", purpose: "reference" })],
    { question: "Vite是什么？", approve: assert.fail },
  );
  assert.equal(r.results[0].results[0].title, "Vite docs");
});
test("live public profile lookup by directory number supplies verified links without local notes", async () => {
  const ctx = workspace({
    capabilities: { catalog: true },
    searchOfficial: async () => ({
      results: [{ ...booth, webId: "123", note: "private" }],
    }),
    profileForChat: async () => ({ socialUrls: ["https://x.com/snow"] }),
  });
  const r = await action(ctx, [
    call("web_catalog", { query: "雪" }),
    call("get_circle", { id: "123" }),
  ]);
  assert.deepEqual(r.results[1].socialUrls, ["https://x.com/snow"]);
  assert.doesNotMatch(JSON.stringify(r.results), /private/);
});
test("one day and quantity constrain search, final prose and cards without a second lookup", async () => {
  const days = [],
    cards = [];
  const ctx = workspace({
    capabilities: { catalog: true },
    searchOfficial: async (q, day) => {
      days.push(day);
      return {
        results: [
          { ...booth, name: "Snow" },
          { ...booth, id: "other", name: "Moon" },
          { ...booth, id: "later", name: "Sun", day: 2 },
        ],
      };
    },
  });
  let round = 0;
  const answer = await runAgentTurn({
    question: "Day1 只要一家铁道摄影社团",
    getContext: () => ctx,
    signal: new AbortController().signal,
    report: (x) => cards.push(x),
    complete: async ({ tools, messages }) => {
      if (!round++)
        return {
          tool_calls: [
            call("web_catalog", { query: "鉄道写真", day: 2, marked: false }),
          ],
        };
      if (round === 2) {
        assert.match(messages.at(-1).content, /Snow/);
        assert.doesNotMatch(messages.at(-1).content, /Sun/);
        return { content: "1. Snow\n2. Moon\n另备选：Day2 Sun [[cards:1,2]]" };
      }
      assert.deepEqual(tools, []);
      return { content: "1. Snow 第一天 [[cards:1,2]]" };
    },
  });
  assert.deepEqual(days, [1]);
  assert.equal(answer, "1. Snow 第一天");
  assert.deepEqual(
    cards[0].matches.map((m) => m.id),
    [id],
  );
});
test("discovery preserves exclusions and rejects unrelated profile data", async () => {
  const { discoveryLimits, discoveryProfile, reviewDiscovery } =
    await import("../src/chatDiscovery.js");
  assert.deepEqual(discoveryLimits("推荐两家，只看第２天"), {
    day: 2,
    limit: 2,
  });
  for (const q of [
    "不要Day1",
    "Day1或Day2",
    "第1天优先",
    "第1天以外",
    "Day1-3",
  ])
    assert.equal(discoveryLimits(q).day, undefined);
  assert.ok(
    reviewDiscovery("1. 雪 东1 A02ab", { limit: 2 }, [
      { name: "雪", space: "ア02ab" },
    ]).length,
  );
  const row = { day: 1, space: "ケ54a", webId: "123" };
  assert.deepEqual(
    await discoveryProfile(row, async () => ({
      status: "ready",
      rows: [{ ...row, space: "ケ54b", author: "Wrong" }],
    })),
    {},
  );
});

test("preserve caveats but drop extra backup recommendations past the requested count", async () => {
  const { capRecommendations } = await import("../src/chatDiscovery.js");
  assert.equal(
    capRecommendations("1. A\n2. B\n未确认项：B 未核实；另有 C 也可关注。", 2),
    "1. A\n2. B\n未确认项：B 未核实。",
  );
  assert.equal(capRecommendations("1. A\n2. B\n3. C", 2), "1. A\n2. B");
});
test("summary timeout uses a bounded tool-free retry and no more network searches", async () => {
  let queries = 0,
    round = 0;
  const ctx = workspace({
    capabilities: { catalog: true },
    searchOfficial: async () => {
      queries++;
      return { results: [{ ...booth, name: "お花</evidence>" }] };
    },
  });
  const answer = await runAgentTurn({
    question: "查找お花",
    getContext: () => ctx,
    signal: new AbortController().signal,
    complete: async (b) => {
      if (!round++)
        return { tool_calls: [call("web_catalog", { query: "お花" })] };
      if (round === 2) throw Error("模型请求超时");
      assert.deepEqual(b.tools, []);
      const summary = b.messages.at(-1).content;
      assert.match(summary, /<evidence source="web_catalog">/);
      assert.match(summary, /お花&lt;\/evidence&gt;/);
      assert.equal(summary.match(/<\/evidence>/g).length, 1);
      return { content: "お花 [[cards:1]]" };
    },
  });
  assert.equal(answer, "お花");
  assert.equal(queries, 1);
});
test("strict releases require direct evidence for every selected circle", async () => {
  const { releaseSupported } = await import("../src/chatDiscovery.js");
  const source = [
    { id: "snow", name: "Snow", description: "C109 新刊「雪」を頒布します。" },
  ];
  const line = "1. **Snow** 【新刊「雪」を頒布します】";
  assert.ok(releaseSupported(line, source));
  assert.ok(!releaseSupported(line, "C109 漫画作業中"));
  assert.ok(!releaseSupported(line + "\n2. 仅有摊位", source));
  assert.ok(
    !releaseSupported("1. Snow 【新刊を頒布しますかも】", [
      { id: "snow", name: "Snow", description: "新刊を頒布しますかも" },
    ]),
  );
});
test("an echoed search term cannot prove a release or display an unverified card", async (t) => {
  const ctx = workspace({
    capabilities: { webSearch: true },
    modelSettings: () => ({
      searchMode: "exa",
      base: "https://ollama.com/v1",
      key: "fixture",
    }),
  });
  const quote = "新刊「雪」を頒布します";
  let snippet = "C109 参加予定";
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      query: quote,
      results: [{ title: "Snow C109", url: "https://example.org/", snippet }],
    }),
  );
  const run = async () => {
    let step = 0;
    return runAgentTurn({
      getContext: () => ctx,
      question: "只要明确发售的新刊",
      signal: new AbortController().signal,
      report: assert.fail,
      complete: async () =>
        !step++
          ? {
              tool_calls: [
                call("web_search", { purpose: "discovery", query: quote }),
              ],
            }
          : { content: "1. **Snow** 【" + quote + "】\n[[cards:none]]" },
    });
  };
  assert.equal(await run(), "未找到可核实的本届新刊发售公告。");
  snippet = quote;
  assert.match(await run(), /Snow/);
});
