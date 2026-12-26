import { test } from "node:test";
import assert from "node:assert/strict";
import { tr } from "../src/i18n.js";
import { runAgentTurn } from "../src/agentChat.js";

const tool = (name, args) => ({
  id: crypto.randomUUID(),
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});
const mark = (id) => tool("set_mark", { id, marked: true });
const edit = (id) => tool("edit_favorite", { id, color: 17 });
const batch = (ids) => tool("set_favorites", { ids, marked: true, color: 17 });

// Even the failure paths use in-memory transport. Every row has the same
// display name to make accidental name-based targeting detectable.
function setup(t) {
  const ctrl = new AbortController();
  const reviews = [],
    sent = [],
    saved = [];
  const booths = Array.from({ length: 11 }, (_, i) => ({
    id: "id-" + i,
    day: 1 + (i % 3),
    name: "同名",
    space: "A" + String(i + 1).padStart(2, "0") + "a",
    webId: String(i + 100),
    marked: false,
    color: 0,
    circleNote: "",
  }));
  const ctx = {
    isLocal: true,
    viewGit: false,
    capabilities: { catalog: true },
    t: { id: "personal", event: "C109", me: { id: "one" }, booths, items: [] },
    async api(path, method, data) {
      if (path === "team") return ctx.t;
      const booth = booths.find((row) => path === "confirmed/" + row.id);
      assert.equal(method, "PATCH");
      assert.equal(data.webId, booth.webId);
      saved.push(booth.id);
      return Object.assign(booth, data);
    },
    async load() {},
  };
  const state = { ctx, booths, sent, saved, reviews, ctrl };
  t.mock.method(globalThis, "fetch", async (path, { body, signal }) => {
    assert.equal(path, "/api/agent/webcatalog");
    const input = JSON.parse(body);
    sent.push(input.webId);
    const record = {
      webId: input.webId,
      marked: input.marked,
      color: input.marked ? (input.color ?? 1) : 0,
      circleNote: input.circleNote ?? "",
    };
    await state.beforeReply?.(record, signal, input);
    return Response.json(record);
  });
  state.run = (rounds, answer = "结束") => {
    let index = 0;
    return runAgentTurn({
      question: state.question || "帮我设置这些社团的收藏",
      signal: ctrl.signal,
      getContext: () => ctx,
      approve: (review) => {
        reviews.push(structuredClone(review));
        return state.confirm?.(review) ?? true;
      },
      complete: async () =>
        index < rounds.length
          ? { tool_calls: rounds[index++] }
          : { content: answer },
    });
  };
  return state;
}

test("wrong or ambiguous local ids never produce an approval, lookup or write", async (t) => {
  const s = setup(t);
  await s.run([[batch(s.booths.map((b) => b.id))]]);
  s.booths[10].id = "id-9";
  s.booths[7].preview = true;
  s.booths[6].webId = s.booths[5].webId;
  s.booths[3].sourceId = s.booths[4].sourceId = "C109:222";
  for (const id of [
    null,
    false,
    0,
    100,
    "100",
    "",
    "  ",
    " id-0",
    "id-0 ",
    "id-0\u200d",
    "id-0\n",
    "id-7",
    "id-9",
    "preview:100",
    "__proto__",
    ["id-0"],
    { id: "id-0" },
  ]) {
    for (const call of [mark(id), edit(id), batch(["id-1", id])])
      await s.run([[call]]);
  }
  for (const ids of [
    ["id-5", "id-6"],
    ["id-3", "id-4"],
  ])
    await s.run([[batch(ids)]]);
  assert.deepEqual(s.reviews, []);
  assert.deepEqual(s.sent, []);
  assert.deepEqual(s.saved, []);
});

test("replays cannot resubmit one target via a second tool, alias, or model round", async (t) => {
  const s = setup(t);
  s.booths[2].webId = s.booths[0].webId;
  const original = edit("id-0");
  await s.run([
    [original, original, mark("id-0")],
    [edit("id-2"), batch(["id-1", "id-0"])],
  ]);
  assert.equal(s.reviews.length, 1);
  assert.deepEqual(s.sent, ["100"]);
  assert.deepEqual(s.saved, ["id-0"]);
  assert.ok(!s.booths[1].marked);
  assert.ok(!s.booths[2].marked);
});

test("a refusal cannot be retried in the same turn using a different target or a larger batch", async (t) => {
  const s = setup(t);
  s.confirm = () => false;
  await s.run([[mark("id-0"), edit("id-1")], [batch(["id-1", "id-0"])]]);
  assert.equal(s.reviews.length, 1);
  assert.deepEqual(s.sent, []);
  assert.deepEqual(s.saved, []);
});

test("a timeout after dispatch cannot turn into an automatic retry", async (t) => {
  const s = setup(t);
  s.beforeReply = () => {
    throw Error("timeout");
  };
  await s.run([[edit("id-0"), mark("id-0")], [batch(["id-0", "id-1"])]]);
  assert.equal(s.reviews.length, 1);
  assert.deepEqual(s.sent, ["100"]);
  assert.deepEqual(s.saved, []);
});

test("cancelling during the second official lookup preserves the first and skips the third", async (t) => {
  const s = setup(t);
  const started = Promise.withResolvers();
  s.beforeReply = (record, signal) => {
    if (record.webId !== "100") return;
    return new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
      started.resolve();
    });
  };
  const running = s.run([[batch(["id-1", "id-0", "id-2"])]]);
  await Promise.race([
    started.promise,
    running.then(() => assert.fail("did not start second request")),
  ]);
  s.ctrl.abort();
  await assert.rejects(running, (error) => {
    assert.equal(error.name, "AbortError");
    assert.match(error.partialSummary, /1 \/ 3/);
    const lines = error.partialSummary.split("\n");
    for (const [label, space] of [
      ["已完成", "A02a"],
      ["未确认", "A01a"],
      ["未执行", "A03a"],
    ])
      assert.ok(
        lines.some((line) => line.includes(tr(label)) && line.includes(space)),
        error.partialSummary,
      );
    return true;
  });
  assert.equal(s.reviews.length, 1);
  assert.deepEqual(s.sent, ["101", "100"]);
  assert.deepEqual(s.saved, ["id-1"]);
  assert.ok(s.booths[1].marked);
  assert.ok(!s.booths[0].marked && !s.booths[2].marked);
});

test("a single pending review cannot authorize a later manual note or new revision", async (t) => {
  for (const change of [
    { circleNote: "手改" },
    { favoritePending: { revision: "manual", patch: { color: 4 } } },
    { marked: true, color: 8 },
    { day: 2 },
    { space: "A09b" },
  ]) {
    const s = setup(t);
    s.confirm = () => {
      Object.assign(s.booths[0], change);
      return true;
    };
    await s.run([[edit("id-0")]]);
    assert.equal(s.reviews.length, 1);
    assert.deepEqual(s.sent, []);
    assert.deepEqual(s.saved, []);
  }
});

test("switching an event, member, or workspace after one write stops all remaining targets", async (t) => {
  for (const next of [
    { event: "C110" },
    { me: { id: "other" } },
    { id: "team" },
  ]) {
    const s = setup(t);
    s.ctx.load = async () => {
      Object.assign(s.ctx.t, next);
    };
    await assert.rejects(s.run([[batch(["id-0", "id-1"])]]), /清单已切换/);
    assert.deepEqual(s.sent, ["100"]);
    assert.deepEqual(s.saved, ["id-0"]);
  }
});

test("an existing tool_call_id cannot authorize changed targets in one or several model responses", async (t) => {
  for (const sameResponse of [true, false]) {
    const s = setup(t);
    const original = mark("id-0");
    const replay = { ...edit("id-1"), id: original.id };
    await s.run(sameResponse ? [[original, replay]] : [[original], [replay]]);
    assert.ok(s.reviews.length <= 1);
    assert.ok(s.sent.length <= 1);
    assert.ok(!s.saved.includes("id-1"));
  }
});

for (const mode of ["refused", "unknown", "wrongReadback", "timeout"]) {
  test(
    "the model cannot claim a successful favorite change after " + mode,
    async (t) => {
      const s = setup(t);
      if (mode === "refused") s.confirm = () => false;
      if (mode === "wrongReadback")
        s.beforeReply = (record) => {
          record.webId = "999";
        };
      if (mode === "timeout")
        s.beforeReply = () => {
          throw Error("timeout");
        };
      const call = edit(mode === "unknown" ? "missing" : "id-0");
      const falseClaim = "已成功将全部社团改为17号色";
      const answer = await s.run([[call]], falseClaim);
      assert.equal(s.reviews.length, mode === "unknown" ? 0 : 1);
      assert.deepEqual(
        s.sent,
        ["refused", "unknown"].includes(mode) ? [] : ["100"],
      );
      assert.deepEqual(s.saved, []);
      assert.ok(answer?.trim());
      assert.ok(!answer.includes(falseClaim), answer);
    },
  );
}

test("a note-only edit can preserve line breaks or explicitly clear the note without changing color", async (t) => {
  const s = setup(t);
  const target = s.booths[2];
  Object.assign(target, { marked: true, color: 11, circleNote: "old note" });
  const requests = [];
  s.beforeReply = (record, signal, input) => {
    requests.push(input);
    record.color = target.color;
    record.circleNote = input.circleNote.replace(/\r\n/g, "\n");
  };
  s.question = "请修改或清空我的收藏备注";
  for (const circleNote of ["午前\r\n2冊 📚", ""]) {
    await s.run([[tool("edit_favorite", { id: target.id, circleNote })]]);
    const request = requests.at(-1);
    assert.equal(request.circleNote, circleNote);
    assert.equal("color" in request, false);
    assert.equal(s.reviews.at(-1).args.circleNote, circleNote);
    assert.equal(target.color, 11);
    assert.equal(target.circleNote, circleNote.replace(/\r\n/g, "\n"));
    assert.ok(target.marked);
  }
  assert.deepEqual(s.sent, ["102", "102"]);
  assert.deepEqual(s.saved, ["id-2", "id-2"]);
  assert.equal(s.reviews.length, 2);
});

test("parallel color edits from a real-model pattern share one exact approval", async (t) => {
  const s = setup(t);
  await s.run([[edit("id-1"), edit("id-0")]]);
  assert.equal(s.reviews.length, 1);
  assert.deepEqual(s.reviews[0].args, {
    ids: ["id-1", "id-0"],
    marked: true,
    color: 17,
  });
  assert.deepEqual(s.saved, ["id-1", "id-0"]);
  await s.run([s.booths.map((b) => mark(b.id))]);
  assert.equal(s.reviews.length, 1);
  assert.deepEqual(s.saved, ["id-1", "id-0"]);
});

test("unrequested model notes never enter the approval or official write", async (t) => {
  for (const question of [
    "改成17号色",
    "帮我改成17号色，别动备注",
    "17号色，保留原备注",
    "改为17号色，备注保持不变",
    "Change to color 17, keep the original note",
  ]) {
    const s = setup(t);
    s.question = question;
    s.beforeReply = (_, signal, input) => assert.ok(!("circleNote" in input));
    await s.run([
      [
        tool("edit_favorite", {
          id: "id-0",
          color: 17,
          circleNote: "invented",
        }),
      ],
    ]);
    assert.deepEqual(s.reviews[0].args, { id: "id-0", color: 17 });
    assert.deepEqual(s.saved, ["id-0"]);
  }
});

test("a model-only success receipt is never a substitute for a favorite write", async (t) => {
  const s = setup(t);
  s.question = "请取消第二天的收藏，保留第一天的";
  const answer = await s.run([], "已完成 · 已取消收藏 · 同名");
  assert.equal(answer, tr("收藏操作未执行"));
  assert.equal(s.reviews.length, 0);
  assert.deepEqual(s.sent, []);
});

test("a read-only question cannot trigger a favorite proposal", async (t) => {
  const s = setup(t);
  s.question = "只说明收藏步骤，不要操作";
  await s.run([[mark("id-1")]]);
  assert.equal(s.reviews.length, 0);
  assert.deepEqual(s.sent, []);
});
