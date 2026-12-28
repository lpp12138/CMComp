import assert from "node:assert/strict";
import test from "node:test";
import { publicProfile } from "../agent/publicProfile.js";

const pixivId = "251023";
const twitter = { url: "http://twitter.com/draw_42?lang=ja" };
const result = (fields) =>
  Response.json({ error: false, body: { userId: pixivId, ...fields } });
const lookup = (fields) =>
  publicProfile({ pixivId }, undefined, async () => result(fields));

test("public profile accepts only a numeric author ID and sends an anonymous fixed-origin request", async () => {
  let calls = 0;
  const load = async (url, options) => {
    calls++;
    assert.equal(url, "https://www.pixiv.net/ajax/user/251023?full=1");
    const { signal, ...rest } = options;
    assert.ok(signal instanceof AbortSignal);
    assert.deepEqual(rest, {
      method: "GET",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      headers: { Accept: "application/json" },
    });
    return result({
      social: { twitter },
      comment: "絵を描きます\nスケブ http://skeb.jp/@draw_42",
    });
  };
  for (const pixivId of [
    undefined,
    null,
    true,
    "0",
    0,
    -2,
    1.3,
    [],
    ["123"],
    {},
    "01",
    "1/2",
    "1?test",
    "test",
    " 42",
    "1234567890123456",
  ]) {
    await assert.rejects(publicProfile({ pixivId }, undefined, load), /Pixiv/);
  }
  assert.equal(calls, 0);
  const data = await publicProfile(
    {
      pixivId: +pixivId,
      headers: { Authorization: "private" },
      url: "https://example.org/",
      note: "private",
    },
    undefined,
    load,
  );
  assert.equal(calls, 1);
  assert.deepEqual(data, {
    links: ["https://x.com/draw_42", "https://skeb.jp/@draw_42"],
  });
});

test("a public bio can only supply an explicit Skeb link for the verified X author", async () => {
  for (const comment of [
    "",
    "@draw_42",
    "https://skeb.jp/@draw_420",
    "https://skeb.jp/@someone",
    "https://skeb.jp/@draw_42/works/321",
    "https://example.org/?q=https://skeb.jp/@draw_42",
    "https://skeb.jp.evil.example/@draw_42",
    "https://x.com/different",
  ]) {
    assert.deepEqual(await lookup({ social: { twitter }, comment }), {
      links: ["https://x.com/draw_42"],
    });
  }
  assert.deepEqual(
    await lookup({
      social: { twitter },
      comment: "https://skeb.jp/@other\n【https://skeb.jp/@draw_42】",
    }),
    { links: ["https://x.com/draw_42", "https://skeb.jp/@draw_42"] },
  );
  assert.deepEqual(
    await lookup({ social: { skeb: { url: "http://skeb.jp/@artist_7/" } } }),
    { links: ["https://skeb.jp/@artist_7"] },
  );
  assert.deepEqual(
    await lookup({ comment: "https://x.com/draw_42 https://skeb.jp/@draw_42" }),
    { links: [] },
  );
});

test("Japanese Skeb labels and adjacent status text preserve the verified handle", async () => {
  const url = "https://skeb.jp/@Draw_42";
  for (const comment of [
    `【Skeb】${url}`,
    `Skeb:${url}.`,
    `スケブ：${url}。`,
    `『${url}』`,
    `Skeb→${url}（募集中）`,
    `◆${url}募集中`,
    `▶︎${url}?lang=ja`,
    `▶️${url}/`,
    `◆https://skeb.jp/@other\n【Skeb】${url}。`,
  ]) {
    assert.deepEqual(
      await lookup({ social: { twitter }, comment }),
      { links: ["https://x.com/draw_42", url] },
      comment,
    );
  }
  for (const comment of [
    `${url}.evil`,
    `https://example.org/?q=redir:${url}`,
    `【Skeb】${url}/works/42`,
    `▶︎${url}0募集中`,
    "◆https://skeb.jp/@other（募集中）",
  ]) {
    assert.deepEqual(
      await lookup({ social: { twitter }, comment }),
      { links: ["https://x.com/draw_42"] },
      comment,
    );
  }
});

test("rejects lookalikes, reserved X paths, posts and unrelated external links", async () => {
  for (const url of [
    "https://x.com@example.org/alice",
    "https://x.com.evil.org/alice",
    "https://x.com/home",
    "https://twitter.com/intent",
    "https://x.com/draw_42/status/789",
    "https://x.com/1234567890123456",
    "javascript:alert(1)",
    "https://x.com/name%20space",
    null,
  ]) {
    assert.deepEqual(
      await lookup({
        social: { twitter: { url } },
        comment: "http://skeb.jp/@alice",
      }),
      { links: [] },
    );
  }
});

test("malformed, oversized, rate-limited and wrong-user responses do not become valid profiles", async () => {
  const type = { "content-type": "application/json" };
  for (const response of [
    result({ userId: "9911", social: { twitter } }),
    Response.json({ error: true, body: { userId: pixivId } }),
    Response.json(null),
    new Response("{}", { headers: { "content-type": "text/html" } }),
    new Response("{", { headers: type }),
    new Response("{}", { headers: { ...type, "content-length": "600000" } }),
    new Response(" ".repeat(530000), { headers: type }),
    new Response(null, { status: 302 }),
  ])
    await assert.rejects(
      publicProfile({ pixivId }, undefined, async () => response),
      /Pixiv/,
    );
  await assert.rejects(
    publicProfile(
      { pixivId },
      undefined,
      async () => new Response(null, { status: 429 }),
    ),
    { status: 429 },
  );
});

test("cancellation stops a profile lookup before or during the request", async () => {
  await assert.rejects(
    publicProfile({ pixivId }, AbortSignal.abort(), () => assert.fail()),
    { name: "AbortError" },
  );
  const ctrl = new AbortController();
  await assert.rejects(
    publicProfile({ pixivId }, ctrl.signal, async (_, { signal }) => {
      ctrl.abort();
      assert.ok(signal.aborted);
      return result({ social: { twitter } });
    }),
    { name: "AbortError" },
  );
});

test("gateway accepts bounded profile timeouts only and preserves the old default", async (t) => {
  const { createGateway } = await import("../agent/gateway.mjs");
  const { EventEmitter } = await import("node:events");
  const api = createGateway();
  t.after(() => api.close());
  const durations = [];
  t.mock.method(AbortSignal, "timeout", (ms) => {
    durations.push(ms);
    return new AbortController().signal;
  });
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "https://www.pixiv.net/ajax/user/251023?full=1");
    return result({ social: { twitter } });
  });
  const call = (extra) =>
    api.handle(
      {
        method: "POST",
        socket: { remoteAddress: "127.0.0.1" },
        headers: { host: "127.0.0.1:4317", "content-type": "application/json" },
      },
      new EventEmitter(),
      "/api/agent/public-profile",
      (code) => code,
      async () => ({ pixivId, ...extra }),
    );
  assert.equal(await call({}), 200);
  assert.equal(await call({ timeoutSeconds: 30 }), 200);
  for (const timeoutSeconds of [-1, 0, 99999, "30", null])
    assert.equal(await call({ timeoutSeconds }), 400);
  assert.equal(await call({ url: "https://example.org" }), 400);
  assert.deepEqual(durations, [8000, 30000]);
});
