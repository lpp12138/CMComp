import test from "node:test";
import assert from "node:assert/strict";
import { runAgentTurn } from "../src/agentChat.js";
import { runMenuGroup } from "../src/chatMenuGroup.js";

const sample = {
  id: "a",
  day: 1,
  name: "雨",
  space: "ア01a",
  color: 18,
  marked: true,
  priority: 1,
  webId: "11",
  socialUrl: "https://x.com/ame",
};
const post = {
  menuUrl: "https://x.com/ame/status/42",
  images: ["https://pbs.twimg.com/media/sample"],
  classification: "matches",
  text: "C109 お品書き",
  evidence: "MENU | C109 | 価格表",
};
function scenario(booths = [{ ...sample }]) {
  const log = { scans: [], approvals: [], writes: [], groups: [] };
  const ctx = {
    isLocal: true,
    viewGit: false,
    t: {
      id: "personal",
      event: "C109",
      me: { id: "user1" },
      booths,
      items: [],
    },
    capabilities: { scan: true, menuAgent: true },
    async scan([b]) {
      log.scans.push(b.id);
      const candidate =
        b.socialUrl === "https://x.com/kumo"
          ? {
              ...post,
              menuUrl: b.socialUrl + "/status/43",
              images: ["https://pbs.twimg.com/media/kumo"],
            }
          : { ...post };
      return [{ id: b.id, status: "ready", candidates: [candidate] }];
    },
    async api(path, method, data) {
      if (path === "team") return ctx.t;
      log.writes.push([path, method, data]);
    },
    async load() {},
  };
  const options = {
    current: () => ctx,
    approve: async (proposal) => {
      log.approvals.push(proposal);
      return true;
    },
    onPhase: () => {},
    onMenus: (group) => log.groups.push(group),
    signal: new AbortController().signal,
  };
  return { ctx, log, options };
}
const apply = { allMarked: true, apply: true };

test("menu preview scopes all favorites by the intersection of requested filters", async () => {
  const rows = [
    {},
    { marked: false },
    { color: 1 },
    { priority: 2 },
    { day: 2 },
    { webId: null },
    { imageUrl: "blob:existing" },
    { corporate: true },
  ].map((override, i) => ({ ...sample, id: String(i), ...override }));
  const { options, log } = scenario(rows);
  const result = await runMenuGroup(
    {
      allMarked: true,
      day: 1,
      color: 18,
      priority: 1,
      source: "circle",
      missing: true,
    },
    options,
  );
  assert.equal(result.total, 1);
  assert.deepEqual(log.scans, ["0"]);
  assert.equal(log.approvals.length, 0);
  assert.equal(log.writes.length, 0);
});

test("the last menu evidence is scoped to the exact member, workspace and event", async () => {
  const { ctx, options, log } = scenario();
  const group = await runMenuGroup({ allMarked: true }, options);
  assert.equal(group.member, ctx.t.me.id);
  assert.ok(log.groups.every((entry) => entry.member === ctx.t.me.id));
  const original = ctx.t;
  for (const [diff, expected] of [
    [{}, true],
    [{ me: { id: "user2" } }, false],
    [{ me: undefined }, false],
    [{ id: "other" }, false],
    [{ event: "C110" }, false],
  ]) {
    ctx.t = { ...original, ...diff };
    let available;
    await runAgentTurn({
      question: "上次雨的品书？",
      lastMenus: group,
      signal: options.signal,
      getContext: options.current,
      complete: async ({ tools }) => {
        available = tools.some((t) => t.function.name === "last_menu_results");
        return { content: "结束" };
      },
    });
    assert.equal(available, expected, JSON.stringify(diff));
  }
  assert.equal(log.scans.length, 1);
});

test("two turns reuse only matching account evidence without rescanning", async () => {
  const { ctx, log, options } = scenario([
    { ...sample },
    {
      ...sample,
      id: "b",
      webId: "12",
      name: "雲",
      socialUrl: "https://x.com/kumo",
    },
    { ...sample, id: "c", webId: "13", name: "嵐" },
  ]);
  ctx.scan = async ([b]) => {
    log.scans.push(b.id);
    if (b.id === "c") throw Error("partial outage");
    return [
      {
        id: b.id,
        status: "ready",
        accounts: [b.socialUrl],
        candidates: [
          { ...post, classification: b.id === "a" ? "matches" : "review" },
        ],
      },
    ];
  };
  const turn = async (name, args, lastMenus) => {
    let result;
    await runAgentTurn({
      question: lastMenus ? "上次待核实的 Kumo 还有哪些？" : "查找收藏品书",
      lastMenus,
      getContext: options.current,
      onMenus: options.onMenus,
      signal: options.signal,
      complete: async ({ messages }) => {
        if (messages.at(-1).role === "tool") {
          result = JSON.parse(messages.at(-1).content);
          return { content: "已核对" };
        }
        return {
          tool_calls: [
            {
              id: "1",
              type: "function",
              function: { name, arguments: JSON.stringify(args) },
            },
          ],
        };
      },
    });
    return result;
  };
  await turn("find_group_menus", { allMarked: true });
  const result = await turn(
    "last_menu_results",
    { status: "review", query: "ＫＵＭＯ" },
    log.groups.at(-1),
  );
  assert.equal(result.total, 1);
  assert.equal(result.results[0].id, "b");
  assert.deepEqual(log.scans, ["a", "b", "c"]);
  assert.equal(log.writes.length, 0);
});

test("an unresolved, stale, mixed-edition or contradictory candidate is never proposed", async () => {
  const variants = [
    { text: "C108 価格表", evidence: "MENU | C109" },
    { evidence: "MENU | Ｃ１０８" },
    { text: "C108 C109 お品書き" },
    { text: "お品書き", evidence: "MENU | ?" },
    { verified: false },
    { cachedAt: "previous" },
    { text: "C109 お品書き", evidence: "MENU | 2日目" },
    { images: [] },
    { images: [...post.images, "https://pbs.twimg.com/media/other"] },
    { text: "お品書き", evidence: "MENU | C109" },
    { evidence: "MENU | ?" },
    { text: "C109 お品書きは準備中" },
  ];
  const { ctx, log, options } = scenario(
    variants.map((_, id) => ({
      ...sample,
      id: String(id),
      socialUrl: "https://x.com/sample_" + id,
    })),
  );
  ctx.scan = async ([b]) => [
    {
      id: b.id,
      status: "ready",
      candidates: [
        { ...post, menuUrl: b.socialUrl + "/status/42", ...variants[+b.id] },
      ],
    },
  ];
  options.approve = async (proposal) => {
    log.approvals.push(proposal.args.changes.map((b) => b.id));
    return false;
  };
  const result = await runMenuGroup(apply, options);
  assert.equal(result.results.length, variants.length);
  assert.deepEqual(log.approvals, [["9", "10"]]);
  assert.equal(log.writes.length, 0);
});

test("a same-id replacement cannot inherit menu evidence while lookup is in flight", async () => {
  const { ctx, log, options } = scenario();
  const scan = ctx.scan;
  ctx.scan = async (args) => {
    const response = await scan(args);
    ctx.t.booths[0].webId = "777";
    return response;
  };
  const result = await runMenuGroup(apply, options);
  assert.equal(log.approvals.length, 0);
  assert.equal(log.writes.length, 0);
  assert.equal(result.results[0].status, "incomplete");
});

test("the approved booth must retain its identity and placement before save", async () => {
  for (const diff of [
    { name: "new" },
    { webId: "99" },
    { space: "イ15b" },
    { day: 3 },
    { socialUrls: ["https://x.com/other"] },
    { color: 5 },
    { marked: false },
  ]) {
    const { ctx, log, options } = scenario();
    options.approve = async () => {
      Object.assign(ctx.t.booths[0], diff);
      return true;
    };
    const result = await runMenuGroup({ color: 18, apply: true }, options);
    assert.equal(result.updated, 0, JSON.stringify(diff));
    assert.equal(log.writes.length, 0);
  }
});

test("approval is invalid if the authoritative workspace changed before save", async () => {
  for (const override of [{ me: { id: "user2" } }, { event: "C110" }]) {
    const { ctx, log, options } = scenario();
    const api = ctx.api;
    ctx.api = async (...args) =>
      args[0] === "team" ? { ...ctx.t, ...override } : api(...args);
    await assert.rejects(runMenuGroup(apply, options), /切换/);
    assert.equal(log.writes.length, 0);
  }
});

test("a roster refresh can invalidate one proposal without losing the other", async () => {
  const { ctx, options, log } = scenario([
    { ...sample },
    {
      ...sample,
      id: "b",
      webId: "12",
      space: "イ12a",
      name: "雲",
      socialUrl: "https://x.com/kumo",
    },
  ]);
  const api = ctx.api;
  ctx.api = async (...args) =>
    args[0] === "team"
      ? {
          ...ctx.t,
          booths: ctx.t.booths.map((b) =>
            b.id === "a" ? { ...b, space: "Z12b" } : b,
          ),
        }
      : api(...args);
  const result = await runMenuGroup(apply, options);
  assert.equal(result.updated, 1);
  assert.deepEqual(
    log.writes.map((row) => row[0]),
    ["booths/b"],
  );
});

test("switching a member mid-scan discards results without publishing to the next user", async () => {
  const { ctx, options, log } = scenario();
  const scan = ctx.scan;
  ctx.scan = async (args) => {
    const response = await scan(args);
    ctx.t.me.id = "user2";
    return response;
  };
  await assert.rejects(runMenuGroup(apply, options), /切换/);
  assert.deepEqual(log.writes, []);
  assert.deepEqual(log.approvals, []);
  assert.deepEqual(
    log.groups.flatMap((g) => g.results),
    [],
  );
});

test("switching the event after one patch stops a second approved write", async () => {
  const { ctx, options, log } = scenario([
    { ...sample },
    {
      ...sample,
      id: "b",
      webId: "12",
      space: "イ12a",
      name: "雲",
      socialUrl: "https://x.com/kumo",
    },
  ]);
  const api = ctx.api;
  ctx.api = async (...args) => {
    const response = await api(...args);
    if (args[0] === "booths/a") ctx.t.event = "C110";
    return response;
  };
  await assert.rejects(runMenuGroup(apply, options), /切换/);
  assert.deepEqual(
    log.writes.map((row) => row[0]),
    ["booths/a"],
  );
});

test("cancelling during lookup never offers a save or publishes a late result", async () => {
  const { ctx, options, log } = scenario();
  const stop = new AbortController();
  options.signal = stop.signal;
  const scan = ctx.scan;
  ctx.scan = async (args) => {
    stop.abort();
    return scan(args);
  };
  await assert.rejects(runMenuGroup(apply, options), { name: "AbortError" });
  assert.deepEqual(log.approvals, []);
  assert.deepEqual(log.writes, []);
  assert.deepEqual(
    log.groups.flatMap((g) => g.results),
    [],
  );
});

const otherDay = {
  ...sample,
  id: "day2",
  day: 2,
  space: "イ12b",
  webId: "99",
  socialUrl: "https://twitter.com/AME",
};

test("one ambiguous image across two days is displayed but never offered for bulk approval", async () => {
  const { log, options } = scenario([{ ...sample }, { ...otherDay }]);
  const result = await runMenuGroup(apply, options);
  assert.deepEqual(
    result.results.map((r) => r.candidates[0].classification),
    ["review", "review"],
  );
  assert.deepEqual(log.writes, []);
  assert.deepEqual(log.approvals, []);
  assert.equal(result.updated, 0);
});

test("a second owner outside the filter blocks saving before, during and after approval", async () => {
  for (const stage of ["lookup", "approval", "team"]) {
    const { ctx, log, options } = scenario();
    const extra = { ...otherDay, marked: false };
    if (stage === "lookup") {
      const scan = ctx.scan;
      ctx.scan = async (rows) => {
        ctx.t.booths.push(extra);
        return scan(rows);
      };
    } else if (stage === "approval") {
      options.approve = async (proposal) => {
        log.approvals.push(proposal);
        ctx.t.booths.push(extra);
        return true;
      };
    } else {
      const api = ctx.api;
      ctx.api = async (...args) =>
        args[0] === "team"
          ? { ...ctx.t, booths: [...ctx.t.booths, extra] }
          : api(...args);
    }
    const result = await runMenuGroup({ ...apply, day: 1 }, options);
    assert.equal(log.approvals.length, stage === "lookup" ? 0 : 1, stage);
    assert.equal(result.updated, 0, stage);
    assert.equal(
      result.results[0].candidates[0].classification,
      "review",
      stage,
    );
    assert.equal(result.results[0].candidates[0].sharedAccount, true, stage);
    assert.deepEqual(log.writes, [], stage);
  }
});

test("one booth keeps both menu pages from the same post or separate posts without choosing one to save", async () => {
  const image = "https://pbs.twimg.com/media/second";
  for (const candidates of [
    [{ ...post, images: [...post.images, image] }],
    [post, { ...post, images: [image] }],
    [
      post,
      { ...post, menuUrl: "https://x.com/ame/status/43", images: [image] },
    ],
    [post, { ...post, classification: "review", images: [image] }],
  ]) {
    const { ctx, log, options } = scenario();
    ctx.scan = () => [{ id: "a", status: "ready", candidates }];
    const result = await runMenuGroup(apply, options);
    assert.deepEqual(
      result.results[0].candidates.map((c) => c.image),
      [post.images[0], image],
    );
    assert.equal(result.updated, 0);
    assert.deepEqual(log.writes, []);
    assert.deepEqual(log.approvals, []);
  }
});

test("an account shared during the first PATCH cannot receive a second write", async () => {
  const { ctx, options, log } = scenario([
    { ...sample },
    {
      ...sample,
      id: "b",
      socialUrl: "https://x.com/kumo",
      menuUrl: "https://x.com/i/status/43",
    },
  ]);
  const api = ctx.api;
  ctx.api = async (...args) => {
    const response = await api(...args);
    if (args[0] === "booths/a")
      ctx.t.booths.push({ ...otherDay, socialUrl: "https://twitter.com/KUMO" });
    return response;
  };
  await assert.rejects(runMenuGroup(apply, options), /收藏范围已变化/);
  assert.deepEqual(
    log.writes.map(([path]) => path),
    ["booths/a"],
  );
});
