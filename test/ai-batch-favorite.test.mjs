import assert from "node:assert/strict";
import { test } from "node:test";
import { tr } from "../src/i18n.js";
import { chatTools, runAgentTurn } from "../src/agentChat.js";

const batch = { ids: ["b", "a", "c"], marked: true, color: 18 };

function fixture(t) {
  const approvals = [],
    calls = [],
    turns = [];
  const booths = ["桃", "藤", "空"].map((name, i) => ({
    id: ["a", "b", "c"][i],
    webId: String(101 + i),
    name,
    day: 1,
    hall: "東1",
    space: "A0" + (i + 1) + "a",
    marked: false,
    color: 0,
  }));
  const ctx = {
    isLocal: true,
    viewGit: false,
    capabilities: { catalog: true },
    t: { id: "personal", name: "个人版", event: "C109", booths, items: [] },
    async load() {},
    async api(path, method, data) {
      if (path === "team") return ctx.t;
      calls.push([path, method, data]);
      const id = path.split("/")[1];
      ctx.t = {
        ...ctx.t,
        booths: ctx.t.booths.map((b) => (b.id === id ? { ...b, ...data } : b)),
      };
      return ctx.t.booths.find((b) => b.id === id);
    },
  };
  // Intercept even failed/unsupported calls. No authenticated network or storage.
  t.mock.method(globalThis, "fetch", async (path, { body }) => {
    const input = JSON.parse(body);
    calls.push([path, input]);
    const { webId, marked, color } = input;
    return Response.json({
      webId,
      marked,
      color: marked ? (color ?? 1) : 0,
      circleNote: "",
    });
  });
  async function run(args = batch, approve = () => true) {
    return runAgentTurn({
      question:
        args.marked === false ? "取消这些社团的收藏" : "请把这些社团加入收藏",
      signal: new AbortController().signal,
      getContext: () => ctx,
      approve(review) {
        approvals.push(review);
        return approve(review);
      },
      complete: async ({ messages }) => {
        turns.push(messages);
        return turns.length === 1
          ? {
              tool_calls: [
                {
                  id: "favorite-request",
                  type: "function",
                  function: {
                    name: "set_favorites",
                    arguments: JSON.stringify(args),
                  },
                },
              ],
            }
          : { content: "结束" };
      },
    });
  }
  return { ctx, approvals, calls, turns, run };
}

test("one approval lists exact current targets and verified color writes stay in order", async (t) => {
  const { ctx, approvals, calls, run } = fixture(t);
  assert.ok(
    chatTools(ctx).some((tool) => tool.function.name === "set_favorites"),
  );
  await run(batch, () => calls.length === 0);
  assert.equal(approvals.length, 1);
  const review = approvals[0];
  assert.deepEqual(review.args, batch);
  assert.equal(review.official, true);
  assert.deepEqual(
    review.favorites.map(({ id, name, space, marked, official }) => [
      id,
      name,
      space,
      marked,
      official,
    ]),
    [
      ["b", "藤", "A02a", false, true],
      ["a", "桃", "A01a", false, true],
      ["c", "空", "A03a", false, true],
    ],
  );
  assert.deepEqual(
    calls.map(([path]) => path),
    batch.ids.flatMap((id) => ["/api/agent/webcatalog", "confirmed/" + id]),
  );
  for (const i of [0, 2, 4]) {
    const request = calls[i][1];
    assert.equal(request.action, "favorite");
    assert.equal(request.webId, ["102", "101", "103"][i / 2]);
    assert.equal(request.color, 18);
    assert.equal(request.marked, true);
    assert.ok(!("circleNote" in request));
    assert.equal(calls[i + 1][1], "PATCH");
    assert.equal(calls[i + 1][2].webId, request.webId);
    assert.equal(calls[i + 1][2].color, 18);
  }
});

test("declining the batch leaves both the official and local favorites unchanged", async (t) => {
  const { run, approvals, calls } = fixture(t);
  await run(batch, () => false);
  assert.equal(approvals.length, 1);
  assert.deepEqual(calls, []);
});

test("invalid or unresolved batches fail before any prompt or mutation", async (t) => {
  for (const [label, fields] of Object.entries({
    duplicate: { ids: ["a", "a"] },
    unresolved: { ids: ["a", "preview:999"] },
    empty: { ids: [] },
    invalidColor: { color: 19 },
    colorOnRemoval: { marked: false },
    malformed: { marked: "true" },
  })) {
    await t.test(label, async (st) => {
      const { run, approvals, calls, turns } = fixture(st);
      const answer = await run({ ...batch, ...fields });
      assert.deepEqual(approvals, []);
      assert.deepEqual(calls, []);
      assert.equal(turns.length, 1);
      assert.ok(answer.startsWith(tr("收藏操作未执行")), answer);
    });
  }
});

test("read-only merged views never advertise or execute a forged batch tool call", async (t) => {
  const { ctx, run, approvals, calls } = fixture(t);
  ctx.viewGit = true;
  ctx.isLocal = false;
  assert.ok(
    !chatTools(ctx).some((tool) => tool.function.name === "set_favorites"),
  );
  await run();
  assert.deepEqual(approvals, []);
  assert.deepEqual(calls, []);
});

test("a target relinked while approval is open cannot receive the approved write", async (t) => {
  const { run, ctx, calls, approvals } = fixture(t);
  await run(batch, () => {
    ctx.t = {
      ...ctx.t,
      booths: ctx.t.booths.map((b) =>
        b.id === "b" ? { ...b, webId: "999" } : b,
      ),
    };
    return true;
  });
  assert.equal(approvals.length, 1);
  assert.deepEqual(calls, []);
});

test("an unconfirmed Circle readback stops the batch without retry or invented successes", async (t) => {
  const { run, calls, approvals, turns } = fixture(t);
  globalThis.fetch.mock.mockImplementationOnce(async (path, { body }) => {
    const input = JSON.parse(body);
    calls.push([path, input]);
    return Response.json({ webId: input.webId, marked: true, color: 17 });
  }, 1);
  const answer = await run();
  assert.equal(approvals.length, 1);
  assert.equal(turns.length, 1);
  assert.deepEqual(
    calls.map(([path]) => path),
    ["/api/agent/webcatalog", "confirmed/b", "/api/agent/webcatalog"],
  );
  assert.ok(answer.includes("1 / 3"), answer);
  for (const [status, target] of [
    ["已完成", "藤"],
    ["未确认", "桃"],
    ["未执行", "空"],
  ])
    assert.ok(answer.includes(tr(status) + " · " + target), answer);
});

test("unlinked local marks work without contacting Circle or assigning a favorite color", async (t) => {
  const { ctx, run, approvals, calls } = fixture(t);
  ctx.capabilities.catalog = false;
  for (const booth of ctx.t.booths) delete booth.webId;
  await run({ ids: ["b", "a"], marked: true });
  assert.equal(approvals.length, 1);
  assert.ok(approvals[0].favorites.every((b) => !b.official));
  assert.deepEqual(calls, [
    ["booths/b", "PATCH", { marked: true }],
    ["booths/a", "PATCH", { marked: true }],
  ]);
});

test("a pending edit on the last target blocks the entire proposal", async (t) => {
  const { ctx, run, calls, approvals } = fixture(t);
  ctx.t.booths[2].favoritePending = {
    revision: 4,
    patch: { marked: true, color: 3 },
  };
  await run();
  assert.deepEqual(approvals, []);
  assert.deepEqual(calls, []);
});

test("loss of catalog access after approval cannot silently turn into a local-only mark", async (t) => {
  const { ctx, run, calls, approvals } = fixture(t);
  await run({ ids: ["b", "c"], marked: true }, () => {
    ctx.capabilities = { catalog: false };
    return true;
  });
  assert.equal(approvals.length, 1);
  assert.deepEqual(calls, []);
});

test("a changed later target stops the remaining writes after the first confirmed edit", async (t) => {
  const { ctx, run, calls } = fixture(t);
  ctx.load = async () => {
    ctx.t.booths[0].space = "A99a";
  };
  const answer = await run();
  assert.deepEqual(
    calls.map(([path]) => path),
    ["/api/agent/webcatalog", "confirmed/b"],
  );
  assert.ok(answer.includes("1 / 3"), answer);
  assert.ok(answer.includes(tr("未执行") + " · 桃"), answer);
  assert.ok(answer.includes(tr("未执行") + " · 空"), answer);
});

test("removal sends explicit false only for approved targets and never sets color or notes", async (t) => {
  const { ctx, run, calls, approvals } = fixture(t);
  for (const b of ctx.t.booths) Object.assign(b, { marked: true, color: 4 });
  await run({ ids: ["a", "c"], marked: false });
  assert.equal(approvals.length, 1);
  assert.deepEqual(
    calls.map(([path]) => path),
    [
      "/api/agent/webcatalog",
      "confirmed/a",
      "/api/agent/webcatalog",
      "confirmed/c",
    ],
  );
  for (const i of [0, 2]) {
    const input = calls[i][1];
    assert.equal(input.marked, false);
    assert.ok(!("color" in input));
    assert.ok(!("circleNote" in input));
  }
  assert.deepEqual(
    ctx.t.booths.map((b) => b.marked),
    [false, true, false],
  );
});
