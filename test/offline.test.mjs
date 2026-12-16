import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  tripImages,
  updateTrip,
  saveImage,
  packReferences,
} from "../src/offline.js";
import config from "../vite.config.js";

test("trip packs deduplicate only image fields and keep uploads in the account database", () => {
  const t = {
    maps: { 1: "blob:map" },
    booths: [
      {
        marked: true,
        thumbnailUrl: "blob:cut",
        secondThumbnailUrl: "https://a.example/cut",
        imageUrl: "https://a.example/menu#crop",
      },
      {
        marked: true,
        thumbnailUrl: "https://a.example/cut",
        imageUrl: "https://a.example/menu",
        menuUrl: "https://x.com/post",
      },
      {
        marked: false,
        imageUrl: "https://b.example/poster",
        thumbnailUrl: "https://a.example/api/private",
      },
    ],
  };
  assert.deepEqual(tripImages(t, true), {
    local: 2,
    remote: ["https://a.example/menu", "https://a.example/cut"],
  });
  assert.equal(tripImages(t).remote.length, 3);
});

test("an interrupted trip can resume and only unreferenced downloads are pruned", async () => {
  const images = new Set(["obsolete", "other day"]);
  const controller = new AbortController();
  const cache = {
    keys: async () => Array.from(images, (url) => ({ url })),
    delete: async (url) => images.delete(url),
  };
  const save = async (_, url) => {
    assert.equal(images.has(url), false);
    images.add(url);
  };
  const urls = ["a", "b", "c", "d", "e"];
  const pack = { urls, keep: [...urls, "other day"], cache, save };
  await assert.rejects(
    updateTrip({
      ...pack,
      signal: controller.signal,
      progress: () => controller.abort(),
    }),
    { name: "AbortError" },
  );
  assert.ok(images.has("obsolete"));
  const result = await updateTrip({
    ...pack,
    signal: new AbortController().signal,
  });
  assert.equal(result.available, urls.length);
  assert.deepEqual(images, new Set(pack.keep));
});

test("failed validation restores the previous cached image", async (t) => {
  let stored = "good";
  const cache = {
    match: async () => stored,
    put: async (_, data) => {
      stored = data;
    },
  };
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("bad", { headers: { "Content-Type": "image/png" } }),
  );
  await assert.rejects(
    saveImage(
      cache,
      "https://example.com/photo",
      new AbortController().signal,
      async () => {
        throw Error("bad image");
      },
    ),
    /bad image/,
  );
  assert.equal(stored, "good");
});

async function serve(t, handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return "http://127.0.0.1:" + server.address().port;
}

async function openBrowser(t) {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium)
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel, headless: true });
        break;
      } catch {}
    }
  if (!browser) return t.skip("Chrome / Chromium unavailable");
  t.after(() => browser.close());
  return browser;
}

test("Pages project opens offline at its scope, including an opaque photo, never team APIs", async (t) => {
  const browser = await openBrowser(t);
  if (!browser) return;
  const context = await browser.newContext();
  const dir = "/CMComp/";
  let script;
  config({ mode: "pages" })
    .plugins.find((plugin) => plugin.name === "offline-buyer")
    .generateBundle.call(
      {
        emitFile: ({ source }) => {
          script = source;
        },
      },
      {},
      {},
    );
  const assets = new Set([
    "maskable-512.png",
    "icon-180.png",
    "icon-192.png",
    "icon-512.png",
    "logo.svg",
    "manifest.webmanifest",
  ]);
  const host = await serve(t, (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    const name = path.slice(dir.length);
    if (!path.startsWith(dir)) {
      res.writeHead(404);
      res.end();
      return;
    }
    if (["sw.js", "offline.js", "events.js"].includes(name)) {
      res.setHeader("Content-Type", "text/javascript");
      res.end(name === "sw.js" ? script : readFileSync("src/" + name));
    } else if (!name || name === "index.html") {
      res.setHeader("Content-Type", "text/html");
      res.end("<h1>CMComp</h1>");
    } else if (assets.has(name)) res.end(readFileSync("public/" + name));
    else {
      res.writeHead(404);
      res.end();
    }
  });
  let broken = false;
  const photos = await serve(t, (req, res) => {
    if (broken) {
      res.writeHead(403);
      res.end("expired");
      return;
    }
    res.setHeader("Content-Type", "image/png");
    res.end(readFileSync("public/icon-180.png"));
  });
  const page = await context.newPage();
  await page.goto(host + dir);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("./sw.js");
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {
    timeout: 5000,
  });
  const url = photos + "/photo";
  const result = await page.evaluate(async (url) => {
    const { tripCache, saveImage } = await import("./offline.js");
    const cache = await tripCache();
    await saveImage(cache, url, new AbortController().signal);
    return (await cache.match(url)).type;
  }, url);
  assert.equal(result, "opaque");
  broken = true;
  assert.equal(
    await page.evaluate(async (url) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const { tripCache, saveImage } = await import("./offline.js");
      const cache = await tripCache();
      return saveImage(cache, url, new AbortController().signal).then(
        () => false,
        () => true,
      );
    }, url),
    true,
  );
  await context.setOffline(true);
  await page.goto(host + dir + "?join=invite");
  assert.equal(await page.textContent("h1"), "CMComp");
  assert.equal(
    await page.evaluate(async (url) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img.naturalWidth;
    }, url),
    180,
  );
  assert.equal(
    await page.evaluate(() =>
      fetch("/api/team").then(
        () => true,
        () => false,
      ),
    ),
    false,
  );
  assert.equal(
    await page.evaluate(async () => {
      const cache = await caches.open(
        (await caches.keys()).find((n) => n.startsWith("cmcomp-shell-")),
      );
      return (await cache.keys()).every(
        (r) => r.url.includes("/CMComp/") && !r.url.includes("?"),
      );
    }),
    true,
  );
});

test("updating the personal pack retains shared team images and drops stale links", async () => {
  const stored = new Map();
  const index = {
    put: (url, response) => stored.set(url, response),
    keys: () => Array.from(stored.keys(), (url) => ({ url })),
    match: ({ url }) => stored.get(url).clone(),
  };
  await packReferences(index, "me", ["old", "common"]);
  await packReferences(index, "team", ["common", "shared"]);
  assert.deepEqual(
    await packReferences(index, "me", ["new"]),
    new Set(["new", "shared", "common"]),
  );
  assert.deepEqual(await packReferences(index, "team", []), new Set(["new"]));
});

test("a background worker update prompts for manual reload without losing the settings form", async (t) => {
  const browser = await openBrowser(t);
  if (!browser) return;
  const { build } = await import("vite");
  const { output } = await build({
    mode: "pages",
    base: "/CMComp/",
    logLevel: "error",
    build: { write: false },
  });
  const files = new Map(output.map((f) => [f.fileName, f.code || f.source]));
  let version = 1;
  const host = await serve(t, (req, res) => {
    const name =
      new URL(req.url, "http://localhost").pathname.slice("/CMComp/".length) ||
      "index.html";
    const data =
      files.get(name) ??
      (/^[\w.-]+$/.test(name) && existsSync("public/" + name)
        ? readFileSync("public/" + name)
        : null);
    if (!data) return res.writeHead(404).end();
    res.setHeader(
      "Content-Type",
      name.endsWith(".js")
        ? "text/javascript"
        : name.endsWith(".css")
          ? "text/css"
          : name.endsWith(".html")
            ? "text/html"
            : "application/octet-stream",
    );
    res.end(name === "sw.js" ? data + "\n// version " + version : data);
  });
  const page = await browser.newPage({ locale: "zh-CN" });
  page.setDefaultTimeout(9000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(host + "/CMComp/");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await button("本地设置").click();
  await page.locator("#tab-offline").click();
  await button("检查更新").click();
  await page.getByText("已是最新版本").waitFor();
  await page.locator("#tab-model").click();
  const input = page.getByLabel("模型名称", { exact: true });
  await input.fill("unsaved");
  await page.locator("#tab-offline").click();
  version++;
  await page.evaluate(async () =>
    (await navigator.serviceWorker.ready).update(),
  );
  await button("重新加载新版本").waitFor();
  assert.equal(await input.inputValue(), "unsaved");
  assert.equal(await page.getByText("已是最新版本").count(), 0);
  assert.equal(await button("检查更新").count(), 0);
  await button("摊位地图").click();
  await button("本地设置").click();
  await page.locator("#tab-offline").click();
  await button("重新加载新版本").waitFor();
  await Promise.all([
    page.waitForEvent("load"),
    button("重新加载新版本").click(),
  ]);
  await button("本地设置").click();
  await page.locator("#tab-offline").click();
  await button("检查更新").waitFor();
  assert.equal(await button("重新加载新版本").count(), 0);
});
