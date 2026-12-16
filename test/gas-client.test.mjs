import test from "node:test";
import assert from "node:assert/strict";
import { gasSession, gasUrl } from "../src/gasClient.js";
import { writeCloud } from "../src/teamCloud.js";
import { publishChanges } from "../src/gitSync.js";

const url = "https://script.google.com/macros/s/Deploy_1-2/exec";
const credentials = { url, key: "test-key", id: " Ａ " };
const booth = [1, "東1", "J32a", "作者", "新刊", 500, 2, "未购买"];
function snapshot(rows = [], sha = "v1") {
  return {
    ok: true,
    id: "sheet1",
    title: "Team",
    members: [
      { login: "A", rows, sha },
      { login: "B", rows: [booth], sha: "v2" },
    ],
  };
}
function script(t, handler) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (endpoint, options) => {
    const payload = JSON.parse(options.body);
    calls.push({ endpoint, options, payload });
    const value = handler(payload, calls.length);
    return value instanceof Response ? value : Response.json(value);
  });
  return calls;
}

test("only published Apps Script endpoints can join, with a key and member ID", async () => {
  assert.equal(gasUrl("  " + url + "/?foo=bar#key  "), url);
  assert.equal(gasUrl(url.replace("/s/", "/u/1/s/")), url);
  for (const value of [
    url.replace("/exec", "/dev"),
    "https://docs.google.com",
    url + "/other",
    url.replace("https:", "http:"),
  ])
    assert.throws(() => gasUrl(value), /exec/);
  await assert.rejects(gasSession({ ...credentials, key: " " }), /密钥/);
  await assert.rejects(gasSession({ ...credentials, id: "a/b" }), /ID/);
});

test("direct browser join uses a simple anonymous POST, retaining event scope and sheet identity", async (t) => {
  const calls = script(t, () => snapshot());
  const session = await gasSession({ ...credentials, event: "C110" });
  assert.equal(session.kind, "sheets");
  assert.equal(session.branch, "CM·C110·A");
  assert.equal(session.team.id, "sheets:sheet1:C110");
  assert.equal(session.team.event, "C110");
  assert.equal(session.team.items[0].requesterId, "B");
  assert.deepEqual(session.gas, { url, key: credentials.key });
  assert.equal(
    session.url,
    "https://docs.google.com/spreadsheets/d/sheet1/edit",
  );
  assert.equal(calls.length, 1);
  const [{ endpoint, options, payload }] = calls;
  assert.equal(endpoint, url);
  assert.equal(options.credentials, "omit");
  assert.equal(options.method, "POST");
  assert.equal(options.redirect, "follow");
  assert.deepEqual(options.headers, {
    "Content-Type": "text/plain;charset=UTF-8",
  });
  assert.deepEqual(payload, {
    action: "join",
    event: "C110",
    login: "A",
    key: "test-key",
  });
  assert.equal(JSON.stringify(session.team).includes(credentials.key), false);
});

test("team edits publish my progress for a teammate's booth without replacing their purchases", async (t) => {
  const calls = script(t, (p) =>
    p.action === "write" ? snapshot(p.rows, "v3") : snapshot(),
  );
  const session = await gasSession(credentials);
  const { updated } = await writeCloud(session, {
    path: "booths/" + session.team.booths[0].id,
    method: "PATCH",
    data: { progress: "bought" },
    id: "op1",
  });
  assert.deepEqual(
    calls.map((c) => c.payload.action),
    ["join", "write"],
  );
  assert.deepEqual(calls[1].payload.progressVersions, { A: "v1", B: "v2" });
  assert.equal(calls[1].payload.expected, "v1");
  assert.equal(calls[1].payload.rows.length, 1);
  assert.equal(calls[1].payload.rows[0][14], "@CMComp-progress");
  assert.equal(updated.team.booths[0].progressBy, "A");
  assert.equal(updated.team.booths[0].progress, "bought");
  assert.equal(updated.team.items[0].requesterId, "B");
  assert.equal(updated.records[0].sha, "v3");
});

test("a lost write response retries the exact version and serialized rows", async (t) => {
  const calls = script(t, (p, n) => {
    if (n === 2) throw TypeError("Failed to fetch");
    return p.action === "write" ? snapshot(p.rows, "v4") : snapshot();
  });
  const session = await gasSession(credentials);
  const next = await publishChanges(session, session.records[1].table);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].options.body, calls[2].options.body);
  assert.deepEqual(
    next.team.items.map((i) => i.requesterId),
    ["A", "B"],
  );
  assert.equal(next.records[0].sha, "v4");
});

test("a conflicting write reloads the changed table without resubmitting", async (t) => {
  const calls = script(t, (p) =>
    p.action === "write"
      ? { ok: false, error: "版本冲突", code: "CONFLICT" }
      : p.action === "read"
        ? snapshot([booth], "v5")
        : snapshot(),
  );
  const session = await gasSession(credentials);
  await assert.rejects(session.client.write(session.records[0].table, "v1"), {
    status: 409,
  });
  assert.equal(session.client.rows()[0].sha, "v5");
  assert.deepEqual(
    calls.map((c) => c.payload.action),
    ["join", "write", "read"],
  );
});

test("wrong key, private deployments and throttling report distinct errors", async (t) => {
  const calls = script(
    t,
    (p, n) =>
      [
        { ok: false, error: "错误密钥", code: "AUTH" },
        new Response("<html>Please sign in</html>"),
        new Response("", { status: 429 }),
        snapshot([], "v1"),
      ][n - 1],
  );
  await assert.rejects(gasSession(credentials), {
    status: 401,
    retryable: false,
    message: "错误密钥",
  });
  await assert.rejects(gasSession(credentials), {
    status: 401,
    retryable: false,
    message: /部署/,
  });
  await assert.rejects(gasSession(credentials), {
    status: 429,
    retryable: true,
  });
  assert.equal(calls.length, 3);
});

test("overlapping sheet pulls share a request and a late response cannot undo a write", async (t) => {
  let finish;
  const actions = [];
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    const { action, rows } = JSON.parse(opts.body);
    actions.push(action);
    if (action === "read")
      return new Promise((resolve) => {
        finish = () => resolve(Response.json(snapshot()));
      });
    return Response.json(
      action === "write" ? snapshot(rows, "v3") : snapshot(),
    );
  });
  const session = await gasSession(credentials);
  const first = session.client.read(),
    second = session.client.read();
  const { updated } = await writeCloud(session, {
    path: "booths/" + session.team.booths[0].id,
    method: "PATCH",
    data: { progress: "queued" },
    id: "progress",
  });
  finish();
  assert.deepEqual(actions, ["join", "read", "write"]);
  assert.equal(await first, updated.records);
  assert.equal(await second, updated.records);
  assert.equal(session.client.rows()[0].sha, "v3");
  assert.equal(updated.records[1], session.records[1]);
});

test("a later pull cannot silently advance the progress versions of an earlier edit", async (t) => {
  const calls = script(t, ({ action }) => {
    if (action === "write")
      return { ok: false, code: "CONFLICT", error: "conflict" };
    const data = snapshot();
    if (action === "read") data.members[1].sha = "newer";
    return data;
  });
  const session = await gasSession(credentials);
  await session.client.read();
  await assert.rejects(
    writeCloud(session, {
      path: "booths/" + session.team.booths[0].id,
      method: "PATCH",
      data: { progress: "bought" },
      id: "progress",
    }),
    { status: 409 },
  );
  assert.equal(calls[2].payload.progressVersions.B, "v2");
  assert.equal(session.client.rows()[1].sha, "newer");
});

test("quota errors and truncated JSON are retryable without treating them as expired logins", async (t) => {
  const replies = [
    new Response('{"error":{"reason":"rateLimitExceeded"}}', { status: 403 }),
    new Response('{"ok":true,"members":['),
    { ok: false, code: "UNEXPECTED", error: "unknown" },
  ];
  script(t, () => replies.shift());
  for (const status of [403, 502, 502])
    await assert.rejects(gasSession(credentials), { status, retryable: true });
});
