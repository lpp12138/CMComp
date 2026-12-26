import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { build } from "vite";
import { valid } from "../agent/tools.js";
import { imageTool } from "../agent/mcpImage.js";
import { readMenuImage } from "../src/mcpImage.js";

const url = "https://x.com/alice/status/123?key=private";
const imageUrl = "https://pbs.twimg.com/media/sample.jpg";
const ctx = { t: { event: "C109", booths: [] } };

test("MCP image lookup only accepts original posts and checks index bounds", async (t) => {
  assert.equal(imageTool.annotations.readOnlyHint, true);
  assert.equal(valid({ url }, imageTool.inputSchema), true);
  assert.equal(valid({ url, imageUrl }, imageTool.inputSchema), false);
  const network = t.mock.method(globalThis, "fetch", () => {
    throw Error();
  });
  for (const index of [0, 1.1, 5, "1"]) {
    assert.equal(valid({ url, index }, imageTool.inputSchema), false);
    await assert.rejects(readMenuImage({ url, index }, ctx));
  }
  for (const link of [
    imageUrl,
    "http://localhost/",
    "blob:private",
    "/media/test",
  ])
    await assert.rejects(readMenuImage({ url: link }, ctx));
  await assert.rejects(readMenuImage({ url }, ctx, AbortSignal.abort()), {
    name: "AbortError",
  });
  assert.equal(network.mock.callCount(), 0);
});

test("public X lookup never falls back to a logged-in reader or arbitrary image URL", async (t) => {
  const calls = [];
  let photos = [];
  t.mock.method(globalThis, "fetch", async (target, opts) => {
    calls.push(String(target));
    if (String(target) === imageUrl)
      return new Response("<svg/>", {
        headers: { "Content-Type": "image/svg+xml" },
      });
    return Response.json({
      id_str: "123",
      user: { screen_name: "Alice" },
      text: "C109 お品書き",
      photos,
    });
  });
  photos = [
    { url: "https://private.example/pic" },
    { url: "https://pbs.twimg.com.evil/media/x.jpg" },
  ];
  const result = await readMenuImage({ url }, ctx);
  assert.equal(result.postVerified, true);
  assert.equal(result.imageCount, 0);
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0]).origin, "https://cdn.syndication.twimg.com");
  photos = [{ url: imageUrl }];
  const error = await readMenuImage({ url }, ctx);
  assert.equal(error.imageUrl, imageUrl);
  assert.equal(error.status, "unavailable");
  assert.equal(error.image, undefined);
  assert.doesNotMatch(JSON.stringify(error), /private/);
  assert.equal(calls.length, 3);
});

test("Chromium downsizes a chosen Bluesky photo into a bounded JPEG with no credentials", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: "image-test" } },
    plugins: [
      {
        name: "image-test",
        enforce: "pre",
        resolveId(id) {
          if (id === "image-test" || id === "./agent.js") return id;
        },
        load(id) {
          if (id === "image-test")
            return 'import {readMenuImage} from "/src/mcpImage.js"; window.readMenuImage=readMenuImage;';
          if (id === "./agent.js")
            return 'export function agentRequest(){throw Error("unexpected logged-in request")}';
        },
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  await page.addScriptTag({
    type: "module",
    content: output.find((chunk) => chunk.isEntry).code,
  });
  const outcome = await page.evaluate(async (ctx) => {
    const canvas = document.createElement("canvas");
    canvas.width = 2048;
    canvas.height = 1024;
    const paint = canvas.getContext("2d");
    const noise = paint.createImageData(canvas.width, canvas.height);
    for (let i = 0; i < noise.data.length; i += 65536)
      crypto.getRandomValues(noise.data.subarray(i, i + 65536));
    paint.putImageData(noise, 0, 0);
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    const did = "did:plc:abc";
    const fullsize =
      "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/second@jpeg";
    const calls = [];
    window.fetch = async (target, opts) => {
      calls.push([String(target), opts.credentials, opts.redirect]);
      if (String(target) === fullsize) return new Response(blob);
      return Response.json({
        posts: [
          {
            uri: "at://" + did + "/app.bsky.feed.post/key",
            author: { did },
            record: { text: "C109 お品書き" },
            embed: {
              images: [
                { fullsize: fullsize.replace("second", "first") },
                { fullsize },
              ],
            },
          },
        ],
      });
    };
    const result = await window.readMenuImage(
      { url: "https://bsky.app/profile/" + did + "/post/key", index: 2 },
      ctx,
    );
    const bytes = Uint8Array.from(atob(result.image.data), (c) =>
      c.charCodeAt(0),
    );
    const picture = await createImageBitmap(
      new Blob([bytes], { type: "image/jpeg" }),
    );
    return {
      calls,
      fullsize,
      width: picture.width,
      height: picture.height,
      size: bytes.length,
      wire: JSON.stringify(result).length,
      verified: result.menuVerified,
      mime: result.image.mimeType,
    };
  }, ctx);
  assert.equal(outcome.calls.length, 2);
  assert.deepEqual(outcome.calls[1], [outcome.fullsize, "omit", "error"]);
  assert.equal(outcome.mime, "image/jpeg");
  assert.equal(outcome.verified, false);
  assert.equal(outcome.width, outcome.height * 2);
  assert.ok(outcome.width <= 1800 && outcome.width >= 480);
  assert.ok(outcome.size <= 165 * 1024 && outcome.wire < 256 * 1024);
});

test("gateway accepts only approved public photo paths from its own local UI and limits payloads", async (t) => {
  const { once } = await import("node:events");
  const { createApp } = await import("../server.mjs");
  const server = createApp(undefined, { CMCOMP_MODE: "web" }).listen(
    0,
    "127.0.0.1",
  );
  t.after(() => server.close());
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const native = fetch;
  const calls = [];
  let respond = () =>
    new Response("photo", { headers: { "Content-Type": "image/webp" } });
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push([url, opts]);
    return respond();
  });
  function call(url, origin = base, extra = {}) {
    return native(base + "/api/agent/public-image", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(origin ? { Origin: origin } : {}),
        Cookie: "ignored",
        Authorization: "Bearer ignored",
      },
      body: JSON.stringify({ url, ...extra }),
    });
  }
  for (const url of [
    "http://127.0.0.1/",
    "https://pbs.twimg.com/media/abc?token=private",
    "https://pbs.twimg.com/media/%2e%2e/other",
    "https://pbs.twimg.com/media/../media/photo",
    "https://pbs.twimg.com:444/media/abc",
    "https://cdn.bsky.app/img/avatar/plain/did:plc:abc/test",
    "https://cdn.bsky.app.evil/img/feed_fullsize/plain/did:plc:abc/test",
    "https://user@pbs.twimg.com/media/abc",
  ])
    assert.equal((await call(url)).status, 400);
  assert.equal((await call(imageUrl, null)).status, 400);
  assert.equal((await call(imageUrl, "https://another.example")).status, 403);
  assert.equal((await call(imageUrl, base, { cookie: "no" })).status, 400);
  assert.equal(calls.length, 0);
  for (const url of [
    imageUrl,
    "https://pbs.twimg.com/media/test?format=jpg&name=large",
    "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/xyz123",
  ]) {
    const r = await call(url);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(await r.text(), "photo");
    const [target, opts] = calls.at(-1);
    assert.equal(target, url);
    assert.equal(opts.credentials, "omit");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.headers, undefined);
    assert.equal(opts.referrerPolicy, "no-referrer");
    assert.ok(opts.signal);
  }
  respond = () =>
    new Response("x", {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": 1024 * 1024 * 11,
      },
    });
  assert.equal((await call(imageUrl)).status, 400);
  respond = () =>
    new Response(new Uint8Array(1024 * 1024 * 10 + 1), {
      headers: { "Content-Type": "image/jpeg" },
    });
  assert.equal((await call(imageUrl)).status, 400);
  respond = () =>
    new Response("<html>", { headers: { "Content-Type": "text/html" } });
  assert.equal((await call(imageUrl)).status, 400);
});
