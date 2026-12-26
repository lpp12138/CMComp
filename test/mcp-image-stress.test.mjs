import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";
import { publicImage } from "../agent/publicImage.js";

// No credentials, account state, network access or real artwork are required.
async function setup(t) {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath())) {
    t.skip("Install Chromium first");
    return;
  }
  const { output } = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    build: { write: false, rolldownOptions: { input: "menu-preview-test" } },
    plugins: [
      {
        name: "menu-preview-test",
        enforce: "pre",
        resolveId(id) {
          if (id === "menu-preview-test" || id === "./agent.js") return id;
        },
        load(id) {
          if (id === "menu-preview-test")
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
  return page;
}

test("parallel MCP menu previews preserve high-contrast labels within the bridge budget", async (t) => {
  const page = await setup(t);
  if (!page) return;
  const results = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 3072;
    canvas.height = 2048;
    const g = canvas.getContext("2d");
    const tile = g.createImageData(512, 512);
    let seed = 0xdeadbeef;
    for (let i = 0; i < tile.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      tile.data[i] = (seed >> 24) & 255;
      tile.data[i + 1] = (seed >> 16) & 255;
      tile.data[i + 2] = (seed >> 8) & 255;
      tile.data[i + 3] = 255;
    }
    for (let x = 0; x < canvas.width; x += 512)
      for (let y = 0; y < canvas.height; y += 512) g.putImageData(tile, x, y);
    g.fillStyle = "white";
    g.fillRect(0, 0, canvas.width, 380);
    g.fillStyle = "black";
    g.font = "bold 92px sans-serif";
    g.fillText("C109 BOOK 1470 JPY", 60, 150);
    // Black strokes of known width beside the text, with white gaps.
    for (let x = 60; x < 800; x += 48) g.fillRect(x, 210, 24, 120);
    const source = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.91),
    );
    const did = "did:plc:abc";
    const url = "https://bsky.app/profile/" + did + "/post/";
    const ctx = { t: { booths: [], event: "C109" } };
    const bitmap = window.createImageBitmap.bind(window);
    const encode = HTMLCanvasElement.prototype.toBlob;
    let active = 0;
    let stats;
    window.createImageBitmap = async (...args) => {
      const img = await bitmap(...args);
      const pixels = img.width * img.height;
      active += pixels;
      stats.peakPixels = Math.max(stats.peakPixels, active);
      const close = img.close.bind(img);
      img.close = () => {
        active -= pixels;
        close();
      };
      return img;
    };
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      stats.encodes++;
      return encode.apply(this, args);
    };
    window.fetch = async (target) => {
      const link = new URL(target);
      if (link.hostname === "cdn.bsky.app") {
        stats.downloads++;
        return new Response(source);
      }
      stats.posts++;
      const uri = link.searchParams.get("uris");
      const fullsize =
        "https://cdn.bsky.app/img/feed_fullsize/plain/" +
        did +
        "/" +
        uri.split("/").at(-1) +
        "@jpeg";
      return Response.json({
        posts: [
          {
            uri,
            author: { did },
            record: { text: "C109 お品書き" },
            embed: { images: [{ fullsize }] },
          },
        ],
      });
    };
    const request = (key, signal) =>
      window.readMenuImage({ url: url + key }, ctx, signal);
    async function run(keys) {
      stats = { downloads: 0, posts: 0, encodes: 0, peakPixels: 0 };
      const start = performance.now();
      const rows = await Promise.all(keys.map((key) => request(key)));
      const elapsed = Math.round(performance.now() - start);
      const bytes = Uint8Array.from(atob(rows[0].image.data), (c) =>
        c.charCodeAt(0),
      );
      const decoded = await bitmap(new Blob([bytes], { type: "image/jpeg" }));
      g.drawImage(decoded, 0, 0);
      const k = decoded.width / canvas.width;
      const gray = (x) =>
        g.getImageData(Math.round(x * k), Math.round(270 * k), 1, 1).data[0];
      const contrast = Math.min(
        ...Array.from(
          { length: 14 },
          (_, i) => gray(96 + 48 * i) - gray(72 + 48 * i),
        ),
      );
      decoded.close();
      return {
        ...stats,
        elapsed,
        active,
        contrast,
        width: rows[0].width,
        height: rows[0].height,
        bytes: bytes.length,
        ok: rows.every(
          (r, i) =>
            r.image?.data === rows[0].image.data &&
            r.menuUrl === url + keys[i] &&
            !r.menuVerified &&
            JSON.stringify(r).length < 256 * 1024,
        ),
      };
    }
    const single = await run(["A"]);
    const duplicate = await run(["A", "A", "A", "A", "A", "A"]);
    const separate = await run(["A", "B", "C", "D"]);
    return { single, duplicate, separate };
  });
  t.diagnostic(JSON.stringify(results));
  for (const row of Object.values(results)) {
    assert.ok(row.ok);
    assert.ok(row.bytes <= 165 * 1024);
    assert.equal(row.active, 0);
    assert.ok(row.contrast >= 180);
    assert.ok(row.width >= 720 && row.width <= 1800);
    assert.equal(row.width * 2, row.height * 3);
  }
  assert.ok(results.single.encodes <= 6);
  assert.equal(results.duplicate.downloads, 1);
  assert.equal(results.duplicate.encodes, results.single.encodes);
  assert.equal(results.duplicate.peakPixels, results.single.peakPixels);
  assert.equal(results.separate.downloads, 4);
  assert.ok(results.separate.peakPixels <= results.single.peakPixels * 2);
});

const sample = "https://pbs.twimg.com/media/demo.jpg";
test("picture transport releases stalled bodies on abort and refuses empty or oversized input", async (t) => {
  const ctrl = new AbortController();
  const stalled = Promise.withResolvers();
  let closed = false;
  const stream = new ReadableStream({
    pull() {
      stalled.resolve();
    },
    cancel() {
      closed = true;
    },
  });
  const type = { headers: { "Content-Type": "image/jpeg" } };
  let body = stream;
  t.mock.method(globalThis, "fetch", async () => new Response(body, type));
  const task = publicImage(sample, ctrl.signal);
  await stalled.promise;
  ctrl.abort();
  await assert.rejects(task, { name: "AbortError" });
  assert.ok(closed);
  assert.equal(stream.locked, false);
  for (const empty of [null, new Uint8Array(0)]) {
    body = empty;
    await assert.rejects(
      publicImage(sample, new AbortController().signal),
      /empty/,
    );
  }
  let stopped = false;
  const chunk = new Uint8Array(1024 * 1024);
  body = new ReadableStream({
    pull(c) {
      c.enqueue(chunk);
    },
    cancel() {
      stopped = true;
    },
  });
  await assert.rejects(
    publicImage(sample, new AbortController().signal),
    /size/,
  );
  assert.ok(stopped);
  assert.equal(body.locked, false);
});

test(
  "one caller can leave a shared preview, while final cancellation stops the download",
  { timeout: 5000 },
  async (t) => {
    const { readMenuImage } = await import("../src/mcpImage.js");
    const ctx = { t: { event: "C109", booths: [] } };
    const did = "did:plc:abc";
    const args = { url: "https://bsky.app/profile/" + did + "/post/pic" };
    const fullsize =
      "https://cdn.bsky.app/img/feed_fullsize/plain/" + did + "/pic@jpeg";
    const pending = Promise.withResolvers();
    let count = 0;
    t.mock.method(globalThis, "fetch", async (target, opts) => {
      if (String(target) === fullsize) {
        count++;
        pending.resolve(opts.signal);
        return new Promise((_, reject) =>
          opts.signal.addEventListener("abort", () =>
            reject(opts.signal.reason),
          ),
        );
      }
      return Response.json({
        posts: [
          {
            uri: "at://" + did + "/app.bsky.feed.post/pic",
            author: { did },
            record: { text: "C109 お品書き" },
            embed: { images: [{ fullsize }] },
          },
        ],
      });
    });
    const first = new AbortController(),
      second = new AbortController();
    const a = readMenuImage(args, ctx, first.signal);
    const b = readMenuImage(args, ctx, second.signal);
    const signal = await pending.promise;
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(count, 1);
    first.abort();
    await assert.rejects(a, { name: "AbortError" });
    assert.equal(signal.aborted, false);
    second.abort();
    await assert.rejects(b, { name: "AbortError" });
    assert.equal(signal.aborted, true);
  },
);

test(
  "queue cancellation skips the CDN and workspaces never share a preview",
  { timeout: 5000 },
  async (t) => {
    const { readMenuImage } = await import("../src/mcpImage.js");
    const ctx = () => ({ t: { event: "C109", booths: [] } });
    const did = "did:plc:abc";
    const prefix = "https://bsky.app/profile/" + did + "/post/";
    const gate = Promise.withResolvers();
    const full = Promise.withResolvers();
    const downloads = [];
    const cancelled = [];
    const chunk = new Uint8Array(1024 * 1024);
    t.mock.method(globalThis, "fetch", async (target) => {
      const url = new URL(target);
      if (url.hostname === "cdn.bsky.app") {
        downloads.push(url.pathname.split("/").at(-1));
        const position = downloads.length;
        if (position === 2) full.resolve();
        await gate.promise;
        // Both slots must be released even when the transport never
        // finishes cancelling an invalid response or an oversized stream.
        if (position <= 2) {
          const status = position === 1 ? 404 : 200;
          const body = new ReadableStream({
            pull(controller) {
              controller.enqueue(chunk);
            },
            cancel() {
              cancelled.push(status);
              return new Promise(() => {});
            },
          });
          return new Response(body, {
            status,
            headers: { "Content-Type": "image/jpeg" },
          });
        }
        return new Response(null, { status: 404 });
      }
      const uri = url.searchParams.get("uris");
      const fullsize =
        "https://cdn.bsky.app/img/feed_fullsize/plain/" +
        did +
        "/" +
        uri.split("/").at(-1) +
        "@jpeg";
      return Response.json({
        posts: [
          {
            uri,
            author: { did },
            record: { text: "C109 お品書き" },
            embed: { images: [{ fullsize }] },
          },
        ],
      });
    });
    const a = readMenuImage({ url: prefix + "A" }, ctx());
    const b = readMenuImage({ url: prefix + "A" }, ctx());
    await full.promise;
    const ctrl = new AbortController();
    const active = ctx();
    const c = readMenuImage({ url: prefix + "B" }, active, ctrl.signal);
    const d = readMenuImage({ url: prefix + "D" }, active);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(downloads, ["A@jpeg", "A@jpeg"]);
    ctrl.abort();
    await assert.rejects(c, { name: "AbortError" });
    gate.resolve();
    for (const row of await Promise.all([a, b, d]))
      assert.equal(row.status, "unavailable");
    assert.deepEqual(cancelled, [404, 200]);
    assert.deepEqual(downloads, ["A@jpeg", "A@jpeg", "D@jpeg"]);
    await readMenuImage({ url: prefix + "B" }, active);
    assert.deepEqual(downloads, ["A@jpeg", "A@jpeg", "D@jpeg", "B@jpeg"]);
  },
);
